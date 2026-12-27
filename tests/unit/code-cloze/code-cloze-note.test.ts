/** A flashcards block in a note: its schedules, reviews, edits, export and sync, and what leaves the note alone. */
import { applyToNotes } from "src/anki-sync/apply-notes";
import { CardType } from "src/data/data-structures/card/question";
import { StudioSettings } from "src/data/settings-model";
import { ExamSetup, pickExamQuestions } from "src/exam/exam";
import { collectExamCards } from "src/exam/exam-cards";
import { convertClozesToAnki } from "src/import-export/export-cloze";
import { collectLinkedCards } from "src/import-export/export-collector";
import { markdownToHtml } from "src/import-export/markdown-to-html";
import { ReviewResponse } from "src/scheduling/schedule/review-item";
import { unsuspendCards } from "src/scheduling/suspended-cards";
import { readsBackAsOneQuestion } from "src/ui/obsidian-ui-components/modals/card-text-split";

import { ReviewSessionContext } from "../helpers/review-session-context";
import { deckFromText } from "../import-export/helpers/deck-from-text";
import { FakeHost } from "../import-export/helpers/fake-host";
import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";
import { load, settingsWith, setUp } from "../storage/helpers";

const BLOCK = [
    "```flashcards python",
    "{{c1::print}}({{c2::1}})  ",
    "",
    "\tpass # a::b",
    "```",
].join("\n");
const SR = "<!--SR:!2026-12-01,3,250,id=aaaa!2026-12-05,4,270,id=bbbb-->";

async function loaded(body: string, changes: Partial<StudioSettings> = {}) {
    const settings = settingsWith({ flashcardTags: ["#deck"], ...changes });
    setUp(settings);
    const { vault, note } = await load(`#deck\n\n${body}\n`, settings);
    return { vault, note, settings };
}

describe("schedules", () => {
    test("each card reads its own segment, and writing it back changes nothing", async () => {
        const body = `${BLOCK}\n${SR}`;
        const { note, vault, settings } = await loaded(body);
        const [question] = note.questionList;
        expect(question.cards.map((card) => card.scheduleInfo?.interval)).toEqual([3, 4]);
        expect(question.cards.map((card) => card.meta.id)).toEqual(["aaaa", "bbbb"]);

        const before = vault.texts.get("N.md") ?? "";
        expect(question.updateQuestionWithinNoteText(before, settings)).toBe(before);
    });

    test("an edit of the code around the clozes keeps ids and schedules", async () => {
        const body = `${BLOCK.replace("pass", "return")}\n${SR}`;
        const [question] = (await loaded(body)).note.questionList;
        expect(question.cards.map((card) => card.meta.id)).toEqual(["aaaa", "bbbb"]);
    });

    test("unsuspending one card leaves the other", async () => {
        const body = `${BLOCK}\n<!--SR:!2026-12-01,3,250,susp!2026-12-05,4,270,susp-->`;
        const { note, vault, settings } = await loaded(body);
        await unsuspendCards([note.questionList[0].cards[1]], settings);
        expect(vault.texts.get("N.md")).toBe(
            `#deck\n\n${BLOCK}\n<!--SR:!2026-12-01,3,250,susp!2026-12-05,4,270-->\n`,
        );
    });

    test("a schedule comment inside the code is never read as the card's: no cards, no writes", async () => {
        const inside = BLOCK.replace("\tpass", "<!--SR:!2026-12-01,3,250-->");
        expect((await loaded(inside)).note?.questionList.flatMap((q) => q.cards) ?? []).toEqual([]);
    });

    test("an HTML comment inside the code is code", async () => {
        const html = ["```flashcards html", "<!-- {{c1::note}} -->", "```"].join("\n");
        expect((await loaded(html)).note.questionList[0].cards).toHaveLength(1);
    });
});

describe.each([
    ["LF", "\n", BLOCK],
    ["CRLF", "\r\n", BLOCK],
    ["a longer closing fence", "\n", BLOCK + "``"],
])("a review of a note with %s", (_name, ending, block) => {
    test.each([false, true])("writes only the comment (same line %p)", async (sameLine) => {
        const note = ["#flashcards", "", block, "", "a::b", ""].join("\n").replace(/\n/g, ending);
        const context = await ReviewSessionContext.create(note, {
            settings: { cardCommentOnSameLine: sameLine },
        });
        expect(context.currentFront).not.toContain("print");
        await context.reviewSession.processReview(ReviewResponse.Easy, 1000);

        const comment = /<!--SR:.*?-->/.exec(context.text)?.[0] ?? "no comment";
        expect(context.text.replace(ending + comment, "")).toBe(note);
        const lines = context.text.split(ending);
        expect(lines[lines.indexOf(comment) - 1]).toMatch(/^`{3,}$/);

        // The second review is of the second card, after the note is read again
        await context.reopen();
        const id = context.reviewSession.currentQuestion.cards[0].meta.id;
        expect(context.reviewSession.currentCard.cardIdx).toBe(1);
        await context.reviewSession.processReview(ReviewResponse.Easy, 1000);
        await context.reopen();
        expect(context.text.match(/<!--SR:/g)).toHaveLength(1);
        expect(context.text).toContain(`id=${id}`);
        const without = context.text
            .replace(/<!--SR:.*?-->/, "")
            .replace(ending + ending + ending, ending + ending);
        expect(without).toBe(note);
    });
});

test("undo of the first answer gives the note back as it was", async () => {
    const note = `#flashcards\n\n${BLOCK}\n`;
    const context = await ReviewSessionContext.create(note);
    await context.reviewSession.processReview(ReviewResponse.Easy, 1000);
    expect(context.text).not.toBe(note);
    await context.reviewSession.undoLastAnswer();
    expect(context.text).toBe(note);
});

describe("editing the card in a review", () => {
    test.each([false, true])(
        "reads back as one question (one line per cloze %p)",
        (atomicClozes) => {
            const settings = settingsWith({ atomicClozes });
            setUp(settings);
            expect(readsBackAsOneQuestion(CardType.Cloze, BLOCK, settings)).toBe(true);
            expect(readsBackAsOneQuestion(CardType.Cloze, "In Python:\n" + BLOCK, settings)).toBe(
                true,
            );
        },
    );

    test("an edit that takes the marker off is refused", async () => {
        const note = `#flashcards\n\n${BLOCK}\n`;
        const context = await ReviewSessionContext.create(note);
        await context.reviewSession.updateCurrentQuestionTextAndCards(
            BLOCK.replace("flashcards ", ""),
        );
        expect(context.text).toBe(note);
        await context.reviewSession.updateCurrentQuestionTextAndCards(BLOCK.replace("1}}", "2}}"));
        expect(context.text).toBe(note.replace("1}}", "2}}"));
    });
});

test("an exam leaves out a block's cards, as it does every cloze, and asks the others", async () => {
    const settings = settingsWith();
    setUp(settings);
    const deck = await deckFromText(`#flashcards\n\n${BLOCK}\n\na::b\n`, settings, "N.md");
    const cards = collectExamCards(deck);
    expect(cards).toHaveLength(3);
    const setup = {
        decks: [] as string[],
        count: 5,
        minutes: null as number | null,
        filter: "all",
        passPercent: 50,
        title: "",
    } satisfies ExamSetup;
    const asked = pickExamQuestions(cards, setup, () => 0);
    expect(asked.map((question) => question.front)).toEqual(["a"]);
});

describe("Anki", () => {
    test("a block is exported as a cloze in a code block, ordinary blocks as they are", () => {
        const text = `${BLOCK}\n\`\`\`js\n==x==\n\`\`\``;
        const front = convertClozesToAnki(text, settingsWith().clozePatterns);
        expect(front).toBe(text);
        expect(markdownToHtml(front, { embed: () => null })).toContain(
            "<pre><code>{{c1::print}}({{c2::1}})",
        );
        expect(convertClozesToAnki("```flashcards\n==a==\n```", settingsWith().clozePatterns)).toBe(
            "```flashcards\n{{c1::a}}\n```",
        );
    });

    async function pull(block: string, front: string) {
        const settings = settingsWith();
        setUp(settings);
        const text = `#flashcards/Spanish\n\n${block}\n<!--anki:c1-->\n\nnext::card\n`;
        const deck = await deckFromText(text, settings, "Notes/a.md");
        const [card] = (await collectLinkedCards(deck, settings, ["Spanish"])).cards;
        const host = new FakeHost();
        host.texts.set("Notes/a.md", text);
        const note = {
            noteId: 100,
            fsId: "c1",
            deck: "Spanish",
            modelName: "Flashcard Studio Cloze",
            fieldsMarkdown: { front, back: "" },
            tags: [] as string[],
            mod: 50,
        };
        const result = await applyToNotes(host, [{ kind: "pull-update", card, note }], {
            settings,
            targetFolder: "Flashcards/Imported",
            flashcardTag: "#flashcards",
            htmlToMarkdown: simpleHtmlToMarkdown,
        });
        return { text, result, after: host.texts.get("Notes/a.md") };
    }

    test("a change pulled from Anki keeps the marker, the language and the cloze syntax", async () => {
        const { text, result, after } = await pull(
            BLOCK,
            "```\n{{c1::echo}}({{c2::1}})  \n\n\tpass # a::b\n```",
        );
        expect(result.failed).toEqual([]);
        expect(after).toBe(text.replace("print", "echo"));
    });

    test("a pulled text that lost its code block is refused, and the note is as it was", async () => {
        const { text, result, after } = await pull(BLOCK, "{{c1::echo}}({{c2::1}})");
        expect(result.failed).toHaveLength(1);
        expect(after).toBe(text);
    });
});
