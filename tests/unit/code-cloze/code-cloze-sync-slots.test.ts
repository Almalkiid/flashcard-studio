/** Anki's schedule for a cloze in code goes to the slot it was planned for, or nowhere (#104). */
import { applyScheduleUpdates, CHANGED_SINCE_PLANNING } from "src/anki-sync/apply-notes";
import { ScheduleUpdate } from "src/anki-sync/review-sync";
import { StudioSettings } from "src/data/settings-model";
import { collectLinkedCards, LinkedCard } from "src/import-export/export-collector";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";

import { deckFromText } from "../import-export/helpers/deck-from-text";
import { FakeHost } from "../import-export/helpers/fake-host";
import { load, settingsWith, setUp } from "../storage/helpers";

const A = "2026-12-03,3,250,id=aaa";
const B = "2026-12-04,4,250,id=bbb";
const C = "2026-12-05,5,250,id=ccc";
const NEW = "2026-12-09,9,250";
const sr = (...slots: string[]) => `<!--SR:${slots.map((slot) => `!${slot}`).join("")}-->`;

const BLOCK = "```flashcards js\n{{c1::ONE}} {{c2::TWO}} {{c3::THREE}}\n```";
const noteOf = (comment: string, question = BLOCK) =>
    `#deck\n\n${question}\n${comment === "" ? "" : `${comment}\n`}<!--anki:g-->\n`;

/** A vault in which the note changes after it was read, right before the write that takes place in one step. */
class ChangingHost extends FakeHost {
    constructor(private readonly change: (text: string) => string) {
        super();
    }

    async processText(path: string, transform: (text: string) => string): Promise<void> {
        this.texts.set(path, this.change(await this.readText(path)));
        await super.processText(path, transform);
    }
}

const settingsOf = (changes: Partial<StudioSettings> = {}) => {
    const settings = settingsWith({
        flashcardTags: ["#deck"],
        algorithm: SchedulerKind.SM2,
        ...changes,
    });
    setUp(settings);
    return settings;
};

const collect = async (text: string, settings: StudioSettings) =>
    collectLinkedCards(await deckFromText(text, settings, "N.md"), settings, ["deck"]);

async function sync(
    planned: string,
    change: (text: string) => string,
    updatesOf: (card: LinkedCard) => ScheduleUpdate[] = (card) => [
        { card, segment: 1, srSegment: `!${NEW}` },
    ],
) {
    const settings = settingsOf();
    const { cards } = await collect(planned, settings);
    expect(cards).toHaveLength(1);
    const host = new ChangingHost(change);
    host.texts.set("N.md", planned);
    const updates = updatesOf(cards[0]);
    const result = await applyScheduleUpdates(host, updates, { settings });
    return { result, updates, text: host.texts.get("N.md") ?? "", settings };
}

/** Each card of the note as `number:id:interval`. */
async function slots(text: string, settings: StudioSettings): Promise<string[]> {
    const { note } = await load(text, settings);
    return (note?.questionList ?? []).flatMap(({ cards }) =>
        cards.map(
            ({ cardIdx, meta, scheduleInfo }) =>
                `${cardIdx + 1}:${meta.id}:${scheduleInfo?.interval ?? "-"}`,
        ),
    );
}

describe("the note changed between the plan and the write", () => {
    const LATER = "2026-12-24,20,250";
    test.each([
        ["the slot is empty now", sr(A, "", C)],
        ["the slot before it is empty now", sr("", B, C)],
        ["the slot after it is empty now", sr(A, B, "")],
        ["all of them are empty now", sr("", "", "")],
        ["the slot was taken out, and the next one is in its place", sr(A, C)],
        ["the first slot was taken out", sr(B, C)],
        ["a slot was put before it", sr("2026-12-06,6,250,id=ddd", A, B, C)],
        ["two slots changed places", sr(A, C, B)],
        ["its neighbours changed places", sr(C, B, A)],
        ["the slot has another card's id", sr(A, "2026-12-04,4,250,id=zzz", C)],
        ["the slot lost its id", sr(A, "2026-12-04,4,250", C)],
        ["the card was answered in the meantime", sr(A, `${LATER},id=bbb`, C)],
        ["the card was suspended in the meantime", sr(A, `${B},susp`, C)],
    ])("%s: nothing is written, and the update is reported", async (_name, comment) => {
        const changed = noteOf(comment);
        const { result, updates, text, settings } = await sync(noteOf(sr(A, B, C)), () => changed);
        expect(text).toBe(changed);
        expect(result.done).toEqual([]);
        expect(result.failed).toEqual([{ update: updates[0], error: CHANGED_SINCE_PLANNING }]);
        expect(result.written.size).toBe(0);
        expect(await slots(text, settings)).toEqual(await slots(changed, settings));
    });

    test("without ids, slots that moved are told by their schedules", async () => {
        const bare = [A, B, C].map((slot) => slot.replace(/,id=.*/, ""));
        for (const comment of [sr(bare[0], "", bare[2]), sr(bare[2], bare[1], bare[0])]) {
            const { result, text } = await sync(noteOf(sr(...bare)), () => noteOf(comment));
            expect(text).toBe(noteOf(comment));
            expect(result.failed.map(({ error }) => error)).toEqual([CHANGED_SINCE_PLANNING]);
        }
    });

    test("the same goes for a change that takes only the state, or resets the card", async () => {
        const changed = noteOf(sr(A, "", C));
        const { result, text } = await sync(
            noteOf(sr(A, B, C)),
            () => changed,
            (card) => [
                { card, segment: 1, srSegment: null, meta: { suspended: true } },
                { card, segment: 1, srSegment: null, toNew: true },
            ],
        );
        expect(text).toBe(changed);
        expect(result.done).toEqual([]);
        expect(result.failed).toHaveLength(2);
    });

    test("a block with a cloze in prose beside it", async () => {
        const question = `Keep ==1;;PROSE==.\n${BLOCK}`;
        const changed = noteOf(sr(A, "", C), question);
        const { result, text } = await sync(noteOf(sr(A, B, C), question), () => changed);
        expect(text).toBe(changed);
        expect(result.failed.map(({ error }) => error)).toEqual([CHANGED_SINCE_PLANNING]);
    });

    test("only the question that changed is refused: another one of the note is written", async () => {
        const other = "q::a\n<!--SR:!2026-12-01,1,250,id=qqq-->\n<!--anki:h-->\n";
        const planned = `${noteOf(sr(A, B, C))}\n${other}`;
        const settings = settingsOf();
        const { cards } = await collect(planned, settings);
        const host = new ChangingHost((text) => text.replace(`!${B}`, "!"));
        host.texts.set("N.md", planned);
        const [code, basic] = ["cloze", "basic"].map((kind) =>
            cards.find((card) => card.kind === kind),
        );
        const updates = [
            { card: code, segment: 1, srSegment: `!${NEW}` },
            { card: basic, segment: 0, srSegment: `!${NEW}` },
        ];
        const result = await applyScheduleUpdates(host, updates, { settings });
        expect(result.done).toEqual([updates[1]]);
        expect(result.failed.map(({ update }) => update)).toEqual([updates[0]]);
        expect(host.texts.get("N.md")).toBe(
            planned.replace(`!${B}`, "!").replace("2026-12-01,1,250", NEW),
        );
    });
});

test("a slot that is empty from the start: the card is left out, and an older plan is refused", async () => {
    const empty = noteOf(sr(A, "", C));
    const settings = settingsOf();
    const { cards, notSynced } = await collect(empty, settings);
    expect(cards).toEqual([]);
    expect(notSynced.map(({ path, line }) => [path, line])).toEqual([["N.md", 2]]);

    const [card] = (await collect(noteOf(sr(A, B, C)), settings)).cards;
    const host = new FakeHost();
    host.texts.set("N.md", empty);
    const update = { card, segment: 1, srSegment: `!${NEW}` };
    const result = await applyScheduleUpdates(host, [update], { settings });
    expect(result.done).toEqual([]);
    expect(result.failed).toEqual([{ update, error: CHANGED_SINCE_PLANNING }]);
    expect(host.texts.get("N.md")).toBe(empty);
    expect(host.log).toEqual([]);
});

describe("the note is as it was planned: only the slot that was planned changes", () => {
    test.each([0, 1, 2])("slot %d", async (segment) => {
        const { result, text } = await sync(
            noteOf(sr(A, B, C)),
            (note) => note,
            (card) => [{ card, segment, srSegment: `!${NEW}` }],
        );
        expect(result.failed).toEqual([]);
        const after = [A, B, C];
        after[segment] = after[segment].replace(/^[^,]*,\d,250/, NEW);
        expect(text).toBe(noteOf(sr(...after)));
        expect([...result.written.values()]).toEqual([NEW]);
    });

    test("several updates of one question, two of them for one slot", async () => {
        const { result, text } = await sync(
            noteOf(sr(A, B, C)),
            (note) => note,
            (card) => [
                { card, segment: 1, srSegment: `!${NEW}` },
                { card, segment: 1, srSegment: null, meta: { flag: 3 } },
                { card, segment: 2, srSegment: `!${NEW}` },
            ],
        );
        expect(result.done).toHaveLength(3);
        expect(text).toBe(noteOf(sr(A, `${NEW},id=bbb,flag=3`, `${NEW},id=ccc`)));
    });

    test("a neighbour that was answered in the meantime keeps its answer", async () => {
        const answered = "2026-12-30,25,250,id=ccc";
        const { result, text } = await sync(noteOf(sr(A, B, C)), (note) =>
            note.replace(C, answered),
        );
        expect(result.failed).toEqual([]);
        expect(text).toBe(noteOf(sr(A, `${NEW},id=bbb`, answered)));
    });

    test("a placeholder, a comment with fewer slots, and no comment at all", async () => {
        const blank = "2000-01-01,1,250";
        for (const [before, after] of [
            [sr(A, blank, C), sr(A, NEW, C)],
            [sr(A), sr(A, NEW)],
            ["", sr(blank, NEW)],
        ]) {
            const { result, text } = await sync(noteOf(before), (note) => note);
            expect(result.failed).toEqual([]);
            // A first comment goes under the hidden line, as for any cloze question
            const first = `#deck\n\n${BLOCK}\n<!--anki:g-->\n${after}\n`;
            expect(text).toBe(before === "" ? first : noteOf(after));
        }
    });

    test("a number that no cloze has keeps its slot", async () => {
        const question = BLOCK.replace("{{c2::TWO}}", "two");
        const { result, text } = await sync(
            noteOf(sr(A, B, C), question),
            (note) => note,
            (card) => [{ card, segment: 2, srSegment: `!${NEW}` }],
        );
        expect(result.failed).toEqual([]);
        expect(text).toBe(noteOf(sr(A, B, `${NEW},id=ccc`), question));
    });
});

test("an ordinary cloze question is written as ever, also when its slot changed in the meantime", async () => {
    const question = "==ONE== ==TWO== ==THREE==";
    const answered = "2026-12-24,20,250,id=bbb";
    const { result, text } = await sync(noteOf(sr(A, B, C), question), (note) =>
        note.replace(B, answered),
    );
    expect(result.failed).toEqual([]);
    expect(text).toBe(noteOf(sr(A, `${NEW},id=bbb`, C), question));
});
