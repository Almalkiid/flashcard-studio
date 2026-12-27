/** Flashcards blocks right under one another: an answer is written only where every card reads back as it was (#104). */
import { Notice } from "obsidian";

import { applyScheduleUpdates } from "src/anki-sync/apply-notes";
import { StudioSettings } from "src/data/settings-model";
import { collectLinkedCards } from "src/import-export/export-collector";
import { t } from "src/lang/translate";
import { ReviewResponse } from "src/scheduling/schedule/review-item";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";

import { ReviewSessionContext } from "../helpers/review-session-context";
import { deckFromText } from "../import-export/helpers/deck-from-text";
import { FakeHost } from "../import-export/helpers/fake-host";
import { load, scheduleFor, settingsWith, setUp } from "../storage/helpers";

const notices = Notice as unknown as jest.Mock;
beforeEach(() => notices.mockClear());
afterEach(() => jest.restoreAllMocks());

const HISTORY = "<!--SR:!2023-01-02,17,260,id=orig01-->";
const ALPHA = "```flashcards python\n{{c1::ALPHA}}()\n```";
const beta = (number: number) => `~~~flashcards js\n{{c${number}::BETA}}()\n~~~`;

const read = async (text: string, changes: Partial<StudioSettings> = {}) => {
    const settings = settingsWith(changes);
    setUp(settings);
    const { note, vault } = await load(text, settings);
    const questions = note?.questionList ?? [];
    return { settings, vault, questions, cards: questions.flatMap(({ cards }) => cards) };
};
/** Which block a card shows, by its language, and that its answer is hidden. */
const asked = (front: string): string => {
    expect(front).toContain("[...]");
    expect(front).not.toMatch(/ALPHA|BETA/);
    return front.includes("python") ? "ALPHA" : "BETA";
};

describe.each([
    [1, "\n"],
    [2, "\n"],
    [1, "\n\n"],
    [2, "\n\n"],
])("a reviewed block, then a block with c%d after %j", (number, gap) => {
    const text = `#flashcards\n\n${ALPHA}\n${HISTORY}${gap}${beta(number)}\n`;

    test.each([
        [SchedulerKind.SM2, false],
        [SchedulerKind.FSRS, false],
        [SchedulerKind.SM2, true],
    ])(
        "each is asked once and keeps its own history (%s, atomic %p)",
        async (algorithm, atomicClozes) => {
            const context = await ReviewSessionContext.create(text, {
                algorithm,
                settings: { atomicClozes },
            });
            const answered: string[] = [];
            while (context.reviewSession.hasCurrentCard && answered.length < 3) {
                answered.push(asked(context.currentFront));
                await context.reviewSession.processReview(ReviewResponse.Easy, 1000);
                await context.reopen();
            }
            expect(answered.sort()).toEqual(["ALPHA", "BETA"]);
            expect(notices).not.toHaveBeenCalled();
            expect(context.log.entries).toHaveLength(2);
            const { cards } = await read(context.text, {
                atomicClozes,
                flashcardTags: ["#flashcards"],
            });
            const ids = Object.fromEntries(cards.map(({ front, meta }) => [asked(front), meta.id]));
            expect(ids.ALPHA).toBe("orig01");
            expect(context.log.entries.map(({ c }) => c).sort()).toEqual(
                [ids.ALPHA, ids.BETA].sort(),
            );
            // Only comments changed: the first in its place, the other right under its block
            const code = context.text.replace(/<!--SR:.*-->/g, "SR");
            const rest = `${beta(number)}\nSR\n`;
            expect(code).toBe(`#flashcards\n\n${ALPHA}\nSR${gap}${rest}`);
        },
    );
});

test("an undone answer to the first block puts the note back", async () => {
    const text = `#flashcards\n\n${ALPHA}\n${HISTORY}\n${beta(1)}\n`;
    const context = await ReviewSessionContext.create(text);
    await context.reviewSession.processReview(ReviewResponse.Easy, 1000);
    expect(context.text).not.toBe(text);
    await context.reviewSession.undoLastAnswer();
    expect(context.text).toBe(text);
});

test("blocks with no comment between them are one question, and stay it", async () => {
    for (const [number, places] of [
        [2, [0, 1]],
        [1, [0]],
    ] as const) {
        let text = `#deck\n\n${ALPHA}\n${beta(number)}\n`;
        const changes = { flashcardTags: ["#deck"] };
        for (const place of places) {
            const { cards, questions, settings, vault } = await read(text, changes);
            expect(questions).toHaveLength(1);
            expect(cards.map(({ cardIdx }) => cardIdx)).toEqual(places);
            cards[place].scheduleInfo = scheduleFor({ set: "sm2" });
            expect(await questions[0].writeQuestion(settings)).toBe(true);
            text = vault.texts.get("N.md") ?? "";
        }
        const again = await read(text, changes);
        expect(again.cards.every(({ hasSchedule }) => hasSchedule)).toBe(true);
    }
});

test("a comment above a block is not the block's", async () => {
    for (const above of ["", "Prose\n"]) {
        const text = `#deck\n\n${above}${HISTORY}\n${ALPHA}\n`;
        const { cards, questions, settings, vault } = await read(text, {
            flashcardTags: ["#deck"],
        });
        expect(cards.map(({ meta, hasSchedule }) => [meta.id, hasSchedule])).toEqual([
            [null, false],
        ]);
        cards[0].scheduleInfo = scheduleFor({ set: "sm2" });
        expect(await questions[0].writeQuestion(settings)).toBe(true);
        expect(vault.texts.get("N.md")?.startsWith(text.trimEnd())).toBe(true);
    }
});

describe("where a card would not read back as the same one, nothing is saved", () => {
    const block = "```flashcards\n==ALPHA==\n```";
    const text = `#flashcards\n\n${block}\n${HISTORY}\nKeep ==PROSE==.\n`;

    test("an answer: no change, no log, no limit, no undo, and a notice that says what to do", async () => {
        const context = await ReviewSessionContext.create(text, {
            limits: { newCardsPerDay: 5, reviewsPerDay: 5 },
        });
        const card = context.reviewSession.currentCard;
        const before = card.scheduleInfo;
        await context.reviewSession.processReview(ReviewResponse.Easy, 1000);
        expect(context.text).toBe(text);
        expect(card.scheduleInfo).toBe(before);
        expect(context.log.entries).toEqual([]);
        expect(context.limits.remainingNew()).toBe(5);
        expect(context.reviewSession.canUndo).toBe(false);
        expect(notices.mock.calls).toEqual([[t("NOT_SAVED_CODE_BLOCK_TOO_CLOSE")]]);
        expect(t("NOT_SAVED_CODE_BLOCK_TOO_CLOSE")).toContain("blank line above and below");

        // Done as it says, both cards are there and can be answered
        const parted = text.replace("-->\nKeep", "-->\n\nKeep");
        const { cards } = await read(parted, { flashcardTags: ["#flashcards"] });
        expect(cards.map(({ meta }) => meta.id)).toEqual(["orig01", null]);
    });

    test("a flag, and an edit", async () => {
        const context = await ReviewSessionContext.create(text);
        await context.reviewSession.setFlagCurrentCard(2);
        const { actualQuestion } = context.reviewSession.currentQuestion.questionText;
        await context.reviewSession.updateCurrentQuestionTextAndCards(
            actualQuestion.replace("Keep", "Do keep"),
        );
        expect(context.text).toBe(text);
        expect(context.reviewSession.currentCard.meta.flag).toBe(0);
        const notice = [t("NOT_SAVED_CODE_BLOCK_TOO_CLOSE")];
        expect(notices.mock.calls).toEqual([notice, notice]);
    });

    test("a card with a block in its answer, and the comment above that block", async () => {
        const basic = `#deck\n\nQ\n?\nA\n${HISTORY}\n${ALPHA}\n`;
        const { cards, questions, settings, vault } = await read(basic, {
            flashcardTags: ["#deck"],
        });
        cards[0].scheduleInfo = scheduleFor({ set: "sm2" });
        expect(await questions[0].writeQuestion(settings)).toBe(false);
        expect(questions[0].wouldMoveSchedules).toBe(true);
        expect(vault.texts.get("N.md")).toBe(basic);
    });

    test("an ordinary card that can only be written because of a block further down", async () => {
        const fence = "```js\ncode\n  ```";
        const basic = `#deck\n\nQ\n?\nA\n${HISTORY}\n${fence}\n\n${ALPHA}\n`;
        const { cards, questions, settings, vault } = await read(basic, {
            flashcardTags: ["#deck"],
        });
        expect(cards[0].meta.id).toBe("orig01");
        cards[0].scheduleInfo = scheduleFor({ set: "sm2" });
        expect(await questions[0].writeQuestion(settings)).toBe(false);
        expect(vault.texts.get("N.md")).toBe(basic);
    });

    test("a note that did change is still reported as changed", async () => {
        jest.spyOn(console, "warn").mockImplementation(() => {});
        const context = await ReviewSessionContext.create(`#flashcards\n\n${ALPHA}\n`);
        context.file.content = context.text.replace("ALPHA", "OTHER");
        await context.reviewSession.processReview(ReviewResponse.Easy, 1000);
        expect(notices.mock.calls).toEqual([[t("ANSWER_NOT_SAVED_NOTE_CHANGED")]]);
    });
});

test("the sync writes a schedule in the block's own comment", async () => {
    const settings = settingsWith({ flashcardTags: ["#deck"], algorithm: SchedulerKind.SM2 });
    setUp(settings);
    const text = `#deck\n\n${ALPHA}\n${HISTORY}\n${beta(1)}\n<!--anki:b-->\n`;
    const deck = await deckFromText(text, settings, "N.md");
    const linked = (await collectLinkedCards(deck, settings, ["deck"])).cards;
    const card = linked.find(({ front }) => front.includes("BETA"));
    const host = new FakeHost();
    host.texts.set("N.md", text);
    const result = await applyScheduleUpdates(
        host,
        [{ card, segment: 0, srSegment: "2026-10-20,12,260" }],
        { settings },
    );
    expect(result.failed).toEqual([]);
    const after = host.texts.get("N.md") ?? "";
    expect(after).toContain(
        `${ALPHA}\n${HISTORY}\n${beta(1)}\n<!--anki:b-->\n<!--SR:!2026-10-20,12,260`,
    );
});

describe("every pair of neighbours", () => {
    const parts = [
        "```flashcards\n{{c1::WORD}}()\n```",
        "~~~flashcards\n{{c2::WORD}}()\n\nx\n~~~",
        "```flashcards\n==WORD==\n```",
        "Keep ==WORD==.",
        "Prose",
        "WORDq\n?\nWORD",
        "```js\ncode\n```",
        "```js\ncode\n  ```",
        " ````md\nx\n ````",
    ];
    const gaps = ["\n", "\n<!--SR:!2023-01-02,17,260,id=ID-->\n"];

    test.each([
        [false, {}],
        [true, {}],
        [false, { useCalloutsForSchedulingComments: true }],
        [false, { cardCommentOnSameLine: true }],
    ])("a saved answer to a block keeps every card (atomic %p, %j)", async (atomicClozes, more) => {
        jest.spyOn(console, "warn").mockImplementation(() => {});
        const changes = { flashcardTags: ["#deck"], atomicClozes, ...more };
        const plain = (front: string) =>
            front.replace(/\n> \[!sr\|card-metadata\]\s*\n>\s*(?=\n|$)/, "").trimEnd();
        const state = (cards: { front: string; meta: { id: string | null } }[]) =>
            cards.filter(({ meta }) => meta.id).map((c) => `${c.meta.id} ${plain(c.front)}`);
        let saved = 0;
        let refused = 0;
        for (const first of parts)
            for (const second of parts)
                for (const between of gaps)
                    for (const last of gaps) {
                        const text = `#deck\n\n${first.replace(/WORD/g, "ONE")}${between.replace("ID", "id1")}${second.replace(/WORD/g, "TWO")}${last.replace("ID", "id2")}`;
                        const count = (await read(text, changes)).cards.length;
                        for (let at = 0; at < count; at++) {
                            const { cards, settings, vault } = await read(text, changes);
                            const card = cards[at];
                            if (!card.front.includes("fs-code-cloze-card")) continue;
                            card.scheduleInfo = scheduleFor({ set: "sm2" });
                            card.meta = { ...card.meta, id: card.meta.id ?? "new" };
                            const wanted = state(cards);
                            const written = await card.question.writeQuestion(settings);
                            const after = vault.texts.get("N.md") ?? "";
                            if (written) {
                                saved++;
                                const again = await read(after, changes);
                                expect({ text, cards: state(again.cards) }).toEqual({
                                    text,
                                    cards: wanted,
                                });
                            } else {
                                refused++;
                                expect(card.question.wouldMoveSchedules).toBe(true);
                                expect(after).toBe(text);
                            }
                        }
                    }
        expect(saved).toBeGreaterThan(80);
        expect(refused).toBeLessThan(saved / 4);
    });
});
