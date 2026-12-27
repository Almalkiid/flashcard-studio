/** What the independent review of #104 found: absent card numbers, outer fences, the export, and schedules in code. */
import { cardOrd } from "src/anki-sync/review-sync";
import { CardFrontBackUtil } from "src/cards/expand";
import { parse, parserOptionsFromSettings } from "src/cards/parse";
import { CardType } from "src/data/data-structures/card/question";
import { StudioSettings } from "src/data/settings-model";
import { collectExportNotes, collectLinkedCards } from "src/import-export/export-collector";
import { markdownToHtml } from "src/import-export/markdown-to-html";
import { keptHistories, removeKeptHistories } from "src/scheduling/kept-history";
import { ReviewResponse } from "src/scheduling/schedule/review-item";
import { unsuspendCards } from "src/scheduling/suspended-cards";

import { ReviewSessionContext } from "../helpers/review-session-context";
import { deckFromText } from "../import-export/helpers/deck-from-text";
import { load, settingsWith, setUp } from "../storage/helpers";

const block = (...code: string[]) => ["```flashcards py", ...code, "```"].join("\n");
const C1 = "2026-12-01,3,250,id=aaaa";
const C2 = "2026-12-02,4,260,id=bbbb,flag=2";
const C3 = "2026-12-03,5,270,id=cccc";
const comment = (...segments: string[]) => `<!--SR:${segments.map((s) => "!" + s).join("")}-->`;

async function loaded(body: string, changes: Partial<StudioSettings> = {}) {
    const settings = settingsWith({ flashcardTags: ["#deck"], ...changes });
    setUp(settings);
    const { vault, note } = await load(`#deck\n\n${body}\n`, settings);
    return { vault, note, settings, question: note.questionList[0] };
}
const srOf = (text: string) => /<!--SR:.*-->/.exec(text)?.[0] ?? "";

describe("numbers no cloze has make no card", () => {
    const fronts = (lines: string[], changes: Partial<StudioSettings> = {}) =>
        CardFrontBackUtil.expand(CardType.Cloze, block(...lines), settingsWith(changes));

    test.each([
        ["only c2", ["{{c2::APPLE_SECRET}}(1)"], 1],
        ["c1 and c3", ["{{c1::A_SECRET}}", "{{c3::B_SECRET}}"], 2],
        ["an overlapping cloze that asks on its second card", ["==sa;;SECRET=="], 1],
        ["a number too high to be meant", ["{{c1::SECRET}} {{c999999999::x}}"], 1],
    ])("%s", (_name, lines, count) => {
        const cards = fronts(lines);
        expect(cards).toHaveLength(count);
        for (const card of cards) expect(card.front).toContain("[...]");
    });

    test("the first review asks c2, and its schedule goes in the second place", async () => {
        const note = `#flashcards\n\n${block("{{c2::APPLE_SECRET}}(1)")}\n`;
        const context = await ReviewSessionContext.create(note);
        expect(context.currentFront).toContain("[...]");
        expect(context.currentFront).not.toContain("APPLE_SECRET");
        await context.reviewSession.processReview(ReviewResponse.Easy, 1000);
        expect(srOf(context.text)).toMatch(/^<!--SR:!fsrs,-,[^!]*!fsrs,\d{4}-[^!]*,id=\w+-->$/);
        expect(srOf(context.text)).not.toMatch(/!fsrs,-[^!]*id=/);

        // Overdue, the same card comes back, and its answer goes in the same place
        context.file.content = context.text.replace(/!fsrs,\d{4}/, "!fsrs,2020");
        await context.reopen();
        expect(context.reviewSession.currentQuestion.cards).toHaveLength(1);
        const [card] = context.reviewSession.currentQuestion.cards;
        expect(card.hasSchedule).toBe(true);
        await context.reviewSession.processReview(ReviewResponse.Easy, 1000);
        expect(context.text).not.toContain("!fsrs,2020");
        expect(srOf(context.text)).toMatch(/^<!--SR:!fsrs,-,[^!]*!fsrs,\d{4}-[^!]*,id=\w+-->$/);
        expect(context.text.match(/<!--SR:/g)).toHaveLength(1);
        expect(context.text).toContain(`id=${card.meta.id}`);
    });

    test("every card reads its own place, and a write keeps the place between as it is", async () => {
        const body = `${block("{{c1::a}} {{c3::b}}")}\n${comment(C1, C2, C3)}`;
        const { question, settings, vault } = await loaded(body);
        expect(question.cards.map((card) => [card.cardIdx, card.meta.id])).toEqual([
            [0, "aaaa"],
            [2, "cccc"],
        ]);
        const before = vault.texts.get("N.md") ?? "";
        await question.writeQuestion(settings);
        expect(vault.texts.get("N.md")).toBe(before);
    });

    test("a cloze taken out and put back gets its history back, wherever it was", async () => {
        const all = ["{{c1::a}}", "{{c2::b}}", "{{c3::c}}"];
        for (const out of [0, 1, 2]) {
            const less = all.map((line, at) => (at === out ? "x" : line));
            const { question, settings, vault } = await loaded(
                `${block(...less)}\n${comment(C1, C2, C3)}`,
            );
            expect(question.cards.map((card) => card.meta.id)).toEqual(
                ["aaaa", "bbbb", "cccc"].filter((_id, at) => at !== out),
            );
            await question.writeQuestion(settings);
            const text = (vault.texts.get("N.md") ?? "").replace(block(...less), block(...all));
            const again = await loaded(text.replace("#deck\n\n", "").trimEnd());
            expect(again.question.cards.map((card) => card.meta.id)).toEqual([
                "aaaa",
                "bbbb",
                "cccc",
            ]);
            expect(again.question.cards[1].meta.flag).toBe(2);
        }
    });

    test("the history of a number that is gone is kept, listed, and removed only when asked", async () => {
        const { question, settings, vault } = await loaded(
            `${block("{{c1::a}} {{c3::b}}")}\n${comment(C1, C2, C3)}`,
        );
        expect(keptHistories(question.cards).map(({ numbers }) => numbers)).toEqual([[2]]);
        expect(await removeKeptHistories([question], settings)).toEqual({ done: 1, failed: 0 });
        const sr = srOf(vault.texts.get("N.md") ?? "");
        expect(sr).not.toContain("bbbb");
        expect(sr.split("!")).toHaveLength(1 + 1 + 3);
        expect(keptHistories(question.cards)).toEqual([]);
    });

    test("clozes without numbers keep no place behind the last, as ever", async () => {
        const { question, settings, vault } = await loaded(`${block("==a==")}\n${comment(C1, C2)}`);
        await question.writeQuestion(settings);
        expect(srOf(vault.texts.get("N.md") ?? "")).toBe(comment(C1));
    });

    test("one card is unsuspended in its own place", async () => {
        const { question, settings, vault } = await loaded(
            `${block("{{c1::a}} {{c3::b}}")}\n${comment(C1 + ",susp", C2 + ",susp", C3 + ",susp")}`,
        );
        await unsuspendCards([question.cards[1]], settings);
        expect(srOf(vault.texts.get("N.md") ?? "")).toBe(comment(C1 + ",susp", C2 + ",susp", C3));
    });

    test("an edit in a review that gives a card another number is refused", async () => {
        const note = `#flashcards\n\n${block("{{c1::a}} {{c3::b}}")}\n`;
        const context = await ReviewSessionContext.create(note);
        await context.reviewSession.updateCurrentQuestionTextAndCards(block("{{c1::a}} {{c2::b}}"));
        expect(context.text).toBe(note);
        await context.reviewSession.updateCurrentQuestionTextAndCards(
            block("{{c1::a}} {{c3::changed}}"),
        );
        expect(context.text).toContain("changed");
    });

    test("with an image cloze block, a number is a card when text or picture asks it", async () => {
        const image = (field: string) =>
            `\`\`\`image-cloze\nimage: x.png\nmask: ${field} | m rect 0 0 .1 .1 |\n\`\`\``;
        const at = async (field: string) =>
            (await loaded(`${block("{{c1::a}} {{c4::b}}")}\n${image(field)}`)).question.cards.map(
                (card) => card.meta.cardNumber,
            );
        expect(await at("2")).toEqual([1, 2, 4]);
        expect(await at("5")).toEqual([1, 4, 5]);

        // The comment of the block alone becomes a numbered one: the place no card has keeps its history
        const { question, settings, vault } = await loaded(
            `${block("{{c1::a}} {{c3::b}}")}\n${image("1")}\n${comment(C1, C2, C3)}`,
        );
        expect(question.cards.map((card) => card.meta.id)).toEqual(["aaaa", "cccc"]);
        await question.writeQuestion(settings);
        expect(srOf(vault.texts.get("N.md") ?? "")).toMatch(
            /2026-12-02,4,260,[^!]*id=bbbb[^!]*c=2/,
        );
    });

    test("a comment with card numbers in it binds by them", async () => {
        const { question } = await loaded(
            `${block("{{c1::a}} {{c3::b}}")}\n${comment(C3 + ",c=3", C1 + ",c=1")}`,
        );
        expect(question.cards.map((card) => card.meta.id)).toEqual(["aaaa", "cccc"]);
    });

    test("the sync and the export find each card under its own number", async () => {
        const settings = settingsWith();
        setUp(settings);
        const text = `#flashcards/A\n\n${block("{{c1::a}} {{c3::b}}")}\n${comment(C1, C2, C3)}\n<!--anki:g-->\n`;
        const deck = await deckFromText(text, settings, "N.md");
        const [card] = (await collectLinkedCards(deck, settings, ["A"])).cards;
        expect(card.srSegments).toBe(3);
        expect([0, 1, 2].map((segment) => cardOrd(card, segment))).toEqual([0, null, 2]);
        const { notes } = await collectExportNotes(deck, settings, true);
        expect([0, 2].map((ord) => notes[0].progress?.[ord]?.meta.id)).toEqual(["aaaa", "cccc"]);
        expect(notes[0].progress?.[1]).toBeUndefined();
    });

    test("one line per cloze: a removed last number does not merge the block with the line above", () => {
        const options = { ...parserOptionsFromSettings(settingsWith()), atomicClozes: true };
        const shell = block("{{c1::a}} {{c2::b}}");
        const lines = (above: string) => [above, shell, comment(C1, C2, C3)].join("\n");
        const cut = (text: string) =>
            parse(text, options).map((q) => [q.firstLineNum, q.lastLineNum]);
        expect(cut(lines(`An ==x== line\n${comment(C1)}\n`))).toEqual([
            [0, 1],
            [3, 6],
        ]);
        // With no comment or blank line between them, the comment below is the line's: it always was
        expect(cut(lines("An ==x== line"))).toEqual([[0, 4]]);
    });
});

describe("a flashcards block in another block is an example", () => {
    const example = block("{{c1::a}}");
    const count = (text: string) =>
        parse(text, parserOptionsFromSettings(settingsWith())).filter(
            ({ cardType }) => cardType === CardType.Cloze,
        ).length;

    test.each(["", " ", "  ", "   "])("with %j before the outer fence", (indent) => {
        for (const fence of ["````", "~~~", "~~~~"]) {
            const outer = `${indent}${fence}markdown\n${example}\n${indent}${fence}`;
            expect(count(outer)).toBe(0);
            expect(count(`${indent}${fence}markdown\n\n${example}\n\n${indent}${fence}`)).toBe(0);
            expect(count(`${outer}\n\n${example}`)).toBe(1);
        }
    });

    test("four spaces are not a fence", () => {
        expect(count(`    ~~~\n\n${example}`)).toBe(1);
    });

    test("a list item's block does not swallow the blocks after it", () => {
        expect(count(`- a\n\n  \`\`\`js\n  x\n  \`\`\`\n\n${example}`)).toBe(1);
        expect(count(`- \`\`\`js\n  x\n  \`\`\`\n\n${example}`)).toBe(1);
        expect(count(`1. \`\`\`js\n   x\n\nout of the list\n\n${example}`)).toBe(1);
    });

    test("a fence in an HTML comment is none", () => {
        expect(count(`<!--\n\`\`\`js\n-->\n\n${example}`)).toBe(1);
    });

    test("beside a real block it stays as it is written", () => {
        const outer = `  ~~~markdown\n${block("{{c2::kept}}")}\n  ~~~`;
        const cards = CardFrontBackUtil.expand(
            CardType.Cloze,
            `${example}\n${outer}`,
            settingsWith(),
        );
        expect(cards).toHaveLength(1);
        expect(cards[0].front).toContain(outer);
    });
});

describe("code blocks in the export", () => {
    const html = (markdown: string) => markdownToHtml(markdown, { embed: () => null });

    test.each([
        ["````flashcards html", "```", "````"],
        ["~~~~html", "~~~", "~~~~"],
        ["```flashcards", "```js", "```"],
        ["```", "~~~", "```"],
    ])("%s with %s in it is one block, all of it escaped", (open, inner, close) => {
        expect(html(`${open}\n{{c1::a}}\n${inner}\n<b>x</b>\n${close}\nafter`)).toBe(
            `<pre><code>{{c1::a}}\n${inner}\n&lt;b&gt;x&lt;/b&gt;</code></pre>after`,
        );
    });

    test("a longer closing fence closes, and one that never comes runs to the end", () => {
        expect(html("```\na\n`````\nb")).toBe("<pre><code>a</code></pre>b");
        expect(html("````\n<i>\n```")).toBe("<pre><code>&lt;i&gt;\n```</code></pre>");
    });
});

describe("a schedule comment in the code of a flashcards block", () => {
    const inside = block("x", comment(C1), "y");
    const quoted = inside.replace(/^/gm, "> ");

    test.each([
        ["multi-line", `Question\n?\n${inside}`],
        ["multi-line, in the question", `${inside}\n?\nAnswer`],
        ["multi-line reversed", `Question\n??\n${inside}`],
        ["cloze", `A ==cloze==\n${inside}`],
        ["callout", `> [!question] Q\n${quoted}`],
        ["indented", `Question\n?\n${inside.replace(/^/gm, "  ")}`],
    ])("is no card's: %s", async (_name, body) => {
        for (const text of [body, `${body}\n${comment(C2)}`]) {
            const { note, vault } = await loaded(text);
            expect((note?.questionList ?? []).flatMap((question) => question.cards)).toEqual([]);
            expect(vault.texts.get("N.md")).toBe(`#deck\n\n${text}\n`);
        }
    });

    test("other cards of the note, and ordinary blocks, are read as ever", async () => {
        const { note } = await loaded(`Question\n?\n${inside}\n\na::b\n${comment(C2)}`);
        expect(note.questionList.flatMap((q) => q.cards.map((card) => card.meta.id))).toEqual([
            "bbbb",
        ]);
        const basic = await loaded(`Question\n?\n${block("x")}\n${comment(C1)}`);
        expect(basic.question.cards[0].meta.id).toBe("aaaa");
    });
});

describe("a block right after an indented ordinary block that questions are cut from", () => {
    const example = block("{{c2::SECRET}}");

    test.each([
        ["one line per cloze", true, `  \`\`\`js\n==x==\n  \`\`\`\n\n${example}`],
        ["a blank line in it", false, `  \`\`\`js\n\nx\n  \`\`\`\nProse\n${example}`],
        ["a one-line card in it", false, `  \`\`\`js\na::b\n  \`\`\`\n${example}`],
    ])("is still read: %s", async (_name, atomicClozes, body) => {
        const { note } = await loaded(body, { atomicClozes });
        const question = note.questionList[note.questionList.length - 1];
        expect(question.cards.map((card) => card.cardIdx)).toEqual([1]);
        expect(question.cards[0].front).toContain("[...]");
        expect(question.cards[0].front).not.toContain("SECRET");
        expect(question.questionText.original).not.toContain("  ```");
        expect(question.questionText.original.endsWith(example)).toBe(true);
    });

    test("$$ in a block without clozes opens no math past a blank line", () => {
        const options = { ...parserOptionsFromSettings(settingsWith()), atomicClozes: true };
        const cut = parse(`${block("$$")}\n\nAn ==a== line\nAn ==b== line`, options);
        expect(cut.map((q) => [q.firstLineNum, q.lastLineNum])).toEqual([
            [4, 4],
            [5, 5],
        ]);
    });
});
