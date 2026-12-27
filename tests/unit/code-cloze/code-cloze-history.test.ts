/** No answer to a card with a flashcards block near it may land in the history of another card (#104). */
import { applyToNotes, FORMAT_NOT_SUPPORTED } from "src/anki-sync/apply-notes";
import { parse, parserOptionsFromSettings } from "src/cards/parse";
import { StudioSettings } from "src/data/settings-model";
import { collectExportNotes, collectLinkedCards } from "src/import-export/export-collector";
import { ReviewResponse } from "src/scheduling/schedule/review-item";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";

import { ReviewSessionContext } from "../helpers/review-session-context";
import { deckFromText } from "../import-export/helpers/deck-from-text";
import { FakeHost } from "../import-export/helpers/fake-host";
import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";
import { load, scheduleFor, settingsWith, setUp } from "../storage/helpers";

const HISTORY = "<!--SR:!2023-01-02,17,260,id=orig01-->";
const EXAMPLE = "```flashcards python\n{{c1::EXAMPLE}}()\n```";

/** The note of the review: a question that is cut from inside a block that shows how flashcards blocks are written. */
const nested = (indent = " ", fence = "````", example = EXAMPLE) =>
    `#flashcards\n\n${indent}${fence}markdown\n\nKeep ==ORIGINAL==.\n${example}\n${indent}${fence}\n${HISTORY}\n`;

const read = async (text: string, changes: Partial<StudioSettings> = {}) => {
    const settings = settingsWith(changes);
    setUp(settings);
    const { note, vault } = await load(text, settings);
    const questions = note?.questionList ?? [];
    return { settings, vault, questions, cards: questions.flatMap((question) => question.cards) };
};

const variants = [" ", "  ", "   "].flatMap((indent) =>
    ["````", "~~~", "~~~~"].flatMap((fence) =>
        [EXAMPLE, EXAMPLE.replace("{{c1::EXAMPLE}}", "==EXAMPLE==")].flatMap((example) =>
            [false, true].flatMap((atomicClozes) =>
                [false, true].map(
                    (latexClozes) => [indent, fence, example, atomicClozes, latexClozes] as const,
                ),
            ),
        ),
    ),
);

describe("a question cut from inside an ordinary block keeps its card and its history", () => {
    test("the exact note: asked, answered and read again", async () => {
        const context = await ReviewSessionContext.create(nested(), {
            algorithm: SchedulerKind.SM2,
        });
        expect(context.reviewSession.currentQuestion.cards).toHaveLength(1);
        expect(context.currentFront).not.toContain("ORIGINAL");
        expect(context.currentFront).toContain("{{c1::EXAMPLE}}()");

        await context.reviewSession.processReview(ReviewResponse.Good, 1000);
        const [before, after] = [nested(), context.text].map((text) => text.split(/<!--SR:.*-->/));
        expect(after).toEqual(before);
        expect(context.text).toMatch(/<!--SR:!(?!2023-01-02)\d{4}-\d\d-\d\d,\d+,\d+,id=orig01-->/);

        const { cards } = await read(context.text, { flashcardTags: ["#flashcards"] });
        expect(cards.map(({ meta }) => meta.id)).toEqual(["orig01"]);
        expect(cards[0].front).not.toContain("ORIGINAL");
        expect(cards[0].front).toContain("{{c1::EXAMPLE}}()");
    });

    test.each(variants)(
        "indent %j, fence %s, example %j, atomic %p, latex %p",
        async (indent, fence, example, atomicClozes, latexClozes) => {
            const text = nested(indent, fence, example);
            const { cards, questions, vault, settings } = await read(text, {
                atomicClozes,
                latexClozes,
            });
            const owner = cards.find(({ meta }) => meta.id === "orig01");
            expect(owner?.front).not.toContain("ORIGINAL");
            expect(owner?.front).toContain("EXAMPLE");
            expect(questions[0].codeCards).toBeNull();

            owner.scheduleInfo = scheduleFor({ set: "sm2" });
            await questions[0].writeQuestion(settings);
            const written = vault.texts.get("N.md") ?? "";
            expect(written.replace(/<!--SR:.*-->/, HISTORY)).toBe(text);
            const again = await read(written, { atomicClozes, latexClozes });
            const same = again.cards.find(({ meta }) => meta.id === "orig01");
            expect(same?.front).toBe(owner.front);
            expect(same?.scheduleInfo?.interval).toBe(12);
        },
    );

    test("the export, the linked sync and an edit in the review read it the same way", async () => {
        const settings = settingsWith({ flashcardTags: ["#flashcards"] });
        setUp(settings);
        const text = nested().replace(HISTORY, `${HISTORY}\n<!--anki:g-->`);
        const deck = await deckFromText(text, settings, "N.md");
        const { notes } = await collectExportNotes(deck, settings, true);
        // As it was exported before there were flashcards blocks
        expect(notes[0].front).toBe(`Keep {{c1::ORIGINAL}}.\n${EXAMPLE}\n \`\`\`\``);
        const { cards } = await collectLinkedCards(deck, settings, ["flashcards"]);
        expect(cards).toHaveLength(1);

        const context = await ReviewSessionContext.create(nested());
        const actual = context.reviewSession.currentQuestion.questionText.actualQuestion;
        await context.reviewSession.updateCurrentQuestionTextAndCards(
            actual.replace("Keep", "Always keep"),
        );
        expect(context.text).toBe(nested().replace("Keep", "Always keep"));
        expect(context.currentFront).not.toContain("ORIGINAL");
        expect(context.currentFront).toContain("EXAMPLE");
    });
});

// Anki cannot tell the example from a cloze: as ever, the text does not read back as the same card
test("a change pulled from Anki into such a question is refused, and the note is as it was", async () => {
    const settings = settingsWith({ flashcardTags: ["#flashcards"] });
    setUp(settings);
    const text = nested().replace(HISTORY, `${HISTORY}\n<!--anki:g-->`);
    const deck = await deckFromText(text, settings, "Notes/a.md");
    const [card] = (await collectLinkedCards(deck, settings, ["flashcards"])).cards;
    const host = new FakeHost();
    host.texts.set("Notes/a.md", text);
    const note = {
        noteId: 100,
        fsId: "g",
        deck: "flashcards",
        modelName: "Flashcard Studio Cloze",
        fieldsMarkdown: { front: card.front.replace("ORIGINAL", "CHANGED"), back: "" },
        tags: [] as string[],
        mod: 50,
    };
    const result = await applyToNotes(host, [{ kind: "pull-update", card, note }], {
        settings,
        targetFolder: "Flashcards/Imported",
        flashcardTag: "#flashcards",
        htmlToMarkdown: simpleHtmlToMarkdown,
    });
    expect(result.failed.map(({ error }) => error)).toEqual([FORMAT_NOT_SUPPORTED]);
    expect(host.texts.get("Notes/a.md")).toBe(text);
});

test("a long note with blocks is read in good time", () => {
    const options = parserOptionsFromSettings(settingsWith());
    const part = `\`\`\`js\ncode()\n \`\`\`\n${EXAMPLE}\n\nA ==b== line\n\nq::a\n\n`;
    const start = performance.now();
    expect(parse(part.repeat(1000), options)).toHaveLength(3000);
    expect(performance.now() - start).toBeLessThan(5000);
});

describe("clozes in prose beside a flashcards block keep their places", () => {
    test.each([
        ["Keep ==ORIGINAL==.\n" + EXAMPLE, "ORIGINAL"],
        [EXAMPLE + "\nKeep ==ORIGINAL==.", "ORIGINAL"],
        ["Keep ==1;;ORIGINAL==.\n```flashcards\n{{c1::EXAMPLE}}\n```", "ORIGINAL"],
        ["Keep ==ORIGINAL==.\n\n" + EXAMPLE.replace(/^/gm, ""), null],
    ])("%j", async (body, asked) => {
        for (const atomicClozes of [false, true]) {
            const { cards } = await read(`#deck\n\n${body}\n${HISTORY}\n`, {
                flashcardTags: ["#deck"],
                atomicClozes,
            });
            const owner = cards.find(({ meta }) => meta.id === "orig01");
            // A blank line apart, the comment under the block is the block's
            expect(owner?.front).not.toContain(asked ?? "EXAMPLE");
        }
    });

    test("a schedule under a block does not go to a cloze that is written below it later", async () => {
        const text = `#deck\n\n${EXAMPLE}\n${HISTORY}\nKeep ==ORIGINAL==.\n`;
        const { cards, vault } = await read(text, { flashcardTags: ["#deck"] });
        expect(cards).toEqual([]);
        expect(vault.texts.get("N.md")).toBe(text);
        const parted = await read(text.replace("\nKeep", "\n\nKeep"), { flashcardTags: ["#deck"] });
        expect(parted.cards.map(({ meta }) => meta.id)).toEqual(["orig01", null]);
        expect(parted.cards[0].front).not.toContain("EXAMPLE");
    });

    test("one line per cloze: answers in any order leave every card its own schedule", async () => {
        const changes = { flashcardTags: ["#deck"], atomicClozes: true };
        let text = `#deck\n\nA ==ONE== line\n${EXAMPLE}\nB ==TWO== line\n\n${EXAMPLE}\nProse\n`;
        const fronts = new Map<string, string>();
        const total = (await read(text, changes)).cards.length;
        expect(total).toBe(3);
        for (let at = 0; at < total; at++) {
            const { questions, settings, vault } = await read(text, changes);
            const question = [...questions].reverse().find(({ cards }) => !cards[0].hasSchedule);
            const [card] = question.cards;
            card.scheduleInfo = scheduleFor({ set: "sm2" });
            card.meta = { ...card.meta, id: `id${at}` };
            fronts.set(`id${at}`, card.front);
            await question.writeQuestion(settings);
            text = vault.texts.get("N.md") ?? "";
            const { cards } = await read(text, changes);
            for (const [id, front] of fronts)
                expect(cards.find(({ meta }) => meta.id === id)?.front).toBe(front);
        }
    });
});

describe("an ordinary block closed by an indented fence does not take in the block after it", () => {
    const changes = { flashcardTags: ["#deck"] };

    test.each(
        [" ", "  ", "   "].flatMap((indent) =>
            ["```", "~~~"].flatMap((fence) =>
                ["", "\n"].flatMap((gap) =>
                    [EXAMPLE, EXAMPLE.replace("{{c1::EXAMPLE}}", "==EXAMPLE==")].flatMap(
                        (example) =>
                            [false, true].map(
                                (atomic) => [indent, fence, gap, example, atomic] as const,
                            ),
                    ),
                ),
            ),
        ),
    )(
        "close %j%s, gap %j, block %j, atomic %p",
        async (indent, fence, gap, example, atomicClozes) => {
            const text = `#deck\n\n${fence}js\ncode()\n${indent}${fence}\n${gap}${example}\n`;
            const { questions, cards, settings, vault } = await read(text, {
                ...changes,
                atomicClozes,
            });
            expect(cards).toHaveLength(1);
            expect(cards[0].front).toContain("[...]");
            expect(cards[0].front).not.toContain("EXAMPLE");

            cards[0].scheduleInfo = scheduleFor({ set: "sm2" });
            cards[0].meta = { ...cards[0].meta, id: "new001" };
            await questions[0].writeQuestion(settings);
            const written = vault.texts.get("N.md") ?? "";
            expect(written).toMatch(/^<!--SR:!2026-10-20,12,260,id=new001-->$/m);
            expect(written.replace(/<!--SR:.*-->\n/, "")).toBe(text);
            const again = await read(written, { ...changes, atomicClozes });
            expect(again.cards.map(({ meta, front }) => [meta.id, front])).toEqual([
                ["new001", cards[0].front],
            ]);
        },
    );

    test("the mirrored case: an indented opening fence", async () => {
        const { cards } = await read(`#deck\n\n  \`\`\`js\ncode()\n\`\`\`\n${EXAMPLE}\n`, changes);
        expect(cards).toHaveLength(1);
        expect(cards[0].front).not.toContain("EXAMPLE");
    });

    test("a card that the old reading made there keeps its schedule, and the block is text", async () => {
        const text = `#deck\n\nKeep ==ORIGINAL==.\n\`\`\`js\ncode()\n \`\`\`\n==OTHER==\n\`\`\`\n${HISTORY}\n\n${EXAMPLE}\n`;
        const { cards } = await read(text, changes);
        const owner = cards.find(({ meta }) => meta.id === "orig01");
        expect(owner?.front).not.toContain("ORIGINAL");
    });
});

describe("an empty place in a block's comment", () => {
    const text = [
        "#deck\n",
        "```flashcards",
        "{{c1::ONE}} {{c2::TWO}} {{c3::THREE}}",
        "```",
        "<!--SR:!2023-01-01,1,250,id=a!!2023-01-03,3,250,id=c-->\n",
    ].join("\n");
    const changes = { flashcardTags: ["#deck"] };

    test("is the place of a card without a schedule, and stays one when another card is answered", async () => {
        const { cards, questions, settings, vault } = await read(text, changes);
        expect(cards.map(({ meta }) => meta.id)).toEqual(["a", null, "c"]);
        expect(cards.map(({ hasSchedule }) => hasSchedule)).toEqual([true, false, true]);
        cards[2].scheduleInfo = scheduleFor({ set: "sm2" });
        await questions[0].writeQuestion(settings);
        const again = await read(vault.texts.get("N.md") ?? "", changes);
        expect(again.cards.map(({ meta }) => meta.id)).toEqual(["a", null, "c"]);
        expect(again.cards[2].scheduleInfo?.interval).toBe(12);
        expect(again.cards[0].scheduleInfo?.interval).toBe(1);
    });

    test("leaves the card out of the sync, which counts only what is there", async () => {
        const settings = settingsWith({ flashcardTags: ["#deck"] });
        setUp(settings);
        const linked = async (note: string) => {
            const deck = await deckFromText(`${note}<!--anki:g-->\n`, settings, "N.md");
            return (await collectLinkedCards(deck, settings, ["deck"])).cards.length;
        };
        expect(await linked(text)).toBe(0);
        expect(await linked(text.replace("!!", "!2023-01-02,2,250!"))).toBe(1);
    });
});

test("reading a note with blocks gives the same questions whether or not the flag is needed", () => {
    const options = parserOptionsFromSettings(settingsWith());
    expect(parse(EXAMPLE, options)[0]).not.toHaveProperty("codeIsText");
    const [question] = parse(nested().split("\n").slice(2).join("\n"), options);
    expect(question.codeIsText).toBe(true);
});

test("a comment above a callout stays with the question below it, as ever", () => {
    // No block is a card here: the marked one is an example
    const text = `~~~md\n${EXAMPLE}\n~~~\n\n${HISTORY}\n> [!question] Q\n> A\n==a== b`;
    const options = parserOptionsFromSettings(settingsWith());
    expect(parse(text, options).map((question) => question.text)).toEqual([
        "> [!question] Q\n> A",
        `${HISTORY}\n==a== b`,
    ]);
});
