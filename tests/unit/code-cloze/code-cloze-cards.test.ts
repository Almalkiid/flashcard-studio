import { CODE_CLOZE_CARD_LANG, codeClozeText, parseCodeClozeCard } from "src/cards/code-cloze";
import { CardFrontBackUtil } from "src/cards/expand";
import { CardType } from "src/data/data-structures/card/question";
import { cloneDefaultSettings, StudioSettings } from "src/data/settings-model";
import { suspendedCardText } from "src/scheduling/suspended-cards";
import { cardInfoFrontText } from "src/ui/obsidian-ui-components/modals/card-info-modal";

const settingsOf = (changes: Partial<StudioSettings> = {}): StudioSettings => ({
    ...cloneDefaultSettings(),
    ...changes,
});
const expand = (lines: string[], changes: Partial<StudioSettings> = {}) =>
    CardFrontBackUtil.expand(CardType.Cloze, lines.join("\n"), settingsOf(changes));

/** The code of the one code card in a side: its language and pieces. */
function codeOf(side: string) {
    const match = new RegExp(
        `(?:^|\\n)([\`~]{3,})${CODE_CLOZE_CARD_LANG}\\n([\\s\\S]*?)\\n\\1`,
    ).exec(side);
    if (match === null) throw new Error(`no code card in: ${side}`);
    return parseCodeClozeCard(match[2]);
}

test("the example of issue #104: the front hides the answer, the back marks it", () => {
    const cards = expand(["```flashcards", '{{c1::print}} "Hello World"', "```"]);
    expect(cards).toHaveLength(1);
    expect(cards[0].front).not.toContain("print");
    expect(codeOf(cards[0].front)).toEqual({
        language: "",
        pieces: [
            { kind: "ask", text: "[...]" },
            { kind: "code", text: ' "Hello World"' },
        ],
    });
    expect(codeOf(cards[0].back)).toEqual({
        language: "",
        pieces: [
            { kind: "show", text: "print" },
            { kind: "code", text: ' "Hello World"' },
        ],
    });
});

test("several clozes over several lines, with hints, blank lines and indentation kept", () => {
    const cards = expand([
        "```flashcards python title=x",
        "{{c1::def}} f():",
        "",
        "    {{c2::return::keyword}} {{c1::1}}",
        "```",
    ]);
    expect(cards).toHaveLength(2);
    expect(codeOf(cards[0].front)).toEqual({
        language: "python",
        pieces: [
            { kind: "ask", text: "[...]" },
            { kind: "code", text: " f():\n\n    return " },
            { kind: "ask", text: "[...]" },
        ],
    });
    expect(codeOf(cards[1].front)).toEqual({
        language: "python",
        pieces: [
            { kind: "code", text: "def f():\n\n    " },
            { kind: "ask", text: "[keyword]" },
            { kind: "code", text: " 1" },
        ],
    });
    expect(cards[1].front).not.toContain("return");
});

test("HTML, dollars and replacement patterns in code are only text", () => {
    const [card] = expand(["```flashcards html", "<b>{{c1::$&$1<i>}}</b> $x$", "```"], {
        latexClozes: true,
    });
    expect(codeOf(card.back).pieces).toEqual([
        { kind: "code", text: "<b>" },
        { kind: "show", text: "$&$1<i>" },
        { kind: "code", text: "</b> $x$" },
    ]);
});

test("numbered clozes leave the == and ** of the code alone", () => {
    const patterns = ["==[123;;]answer[;;hint]==", "**[123;;]answer[;;hint]**"];
    const cards = expand(["```flashcards", "{{c1::if}} a == b or c == d ** 2 ** 3:", "```"], {
        clozePatterns: patterns,
    });
    expect(cards).toHaveLength(1);
    expect(codeOf(cards[0].front).pieces[1].text).toBe(" a == b or c == d ** 2 ** 3:");
});

test("a curly pattern in the settings does not read the c1:: as part of the answer", () => {
    const [card, ...rest] = expand(["```flashcards", "{{c1::print}} 1", "```"], {
        clozePatterns: ["{{[123;;]answer[;;hint]}}"],
    });
    expect(rest).toEqual([]);
    expect(codeOf(card.back).pieces[0]).toEqual({ kind: "show", text: "print" });
});

test("an overlapping cloze hides what the pattern hides", () => {
    const cards = expand(["```flashcards", "==ah;;one== ==ha;;two==", "```"]);
    expect(codeOf(cards[0].front).pieces).toEqual([
        { kind: "ask", text: "[...]" },
        { kind: "code", text: " " },
        { kind: "hide", text: "[...]" },
    ]);
});

test("typing in the answer: a field on the front, an answer to compare on the back", () => {
    const [card] = expand(["```flashcards", "{{c1::print::name}}(1)", "```"], {
        convertClozePatternsToInputs: true,
    });
    expect(card.front).not.toContain("print");
    expect(codeOf(card.front).pieces[0]).toEqual({ kind: "input", text: "[name]", size: 5 });
    expect(codeOf(card.back).pieces[0]).toEqual({ kind: "typed", text: "print" });
});

test("prose clozes beside a block are drawn as ever and share its numbers", () => {
    const cards = expand([
        "Use ==1;;print==:",
        "~~~flashcards py",
        "{{c1::print}}({{c2::1}})",
        "~~~",
    ]);
    expect(cards).toHaveLength(2);
    expect(cards[0].front.split("\n")[0]).toBe("Use <span style='color:#2196f3'>[...]</span>:");
    expect(cards[0].back.split("\n")[0]).toBe("Use <span style='color:#2196f3'>print</span>:");
    expect(cards[1].front.split("\n")[0]).toBe("Use print:");
    expect(codeOf(cards[1].front).pieces).toEqual([
        { kind: "code", text: "print(" },
        { kind: "ask", text: "[...]" },
        { kind: "code", text: ")" },
    ]);
});

test("an ordinary block beside a flashcards block is kept as it is written", () => {
    const ordinary = ["```js", "a ==1;;b== {{c3::x}}", "", "```"];
    const cards = expand(["```flashcards", "{{c1::a}}", "```", ...ordinary]);
    expect(cards).toHaveLength(1);
    expect(cards[0].front).toContain("\n" + ordinary.join("\n"));
});

test("a cloze question with only ordinary blocks reads as it always has", () => {
    const text = ["The ==a== one", "```js", "x ==b== y", "```"];
    expect(expand(text).map((card) => card.front)).toEqual([
        "The <span style='color:#2196f3'>[...]</span> one\n```js\nx b y\n```",
        "The a one\n```js\nx <span style='color:#2196f3'>[...]</span> y\n```",
    ]);
});

test("math clozes and a block in one question", () => {
    const cards = expand(["$\\cloze[1]{x}{}$", "```flashcards", "{{c2::y}} = $x", "```"], {
        latexClozes: true,
    });
    expect(cards).toHaveLength(2);
    expect(cards[0].front.split("\n")[0]).toContain("\\color{#2196f3}");
    expect(codeOf(cards[0].front).pieces).toEqual([{ kind: "code", text: "y = $x" }]);
    expect(cards[1].front.split("\n")[0]).toBe("$x$");
});

test("an image cloze block and a flashcards block in one question", () => {
    const image = [
        "```image-cloze",
        "image: x.png",
        "mask: 2 | a rect 0 0 .1 .1 | {{c9::h}}",
        "```",
    ];
    const cards = expand(["```flashcards", "{{c1::a}} b", "```", ...image]);
    expect(cards.map((card) => card.cardNumber)).toEqual([1, 2]);
    expect(codeOf(cards[0].front).pieces[0]).toEqual({ kind: "ask", text: "[...]" });
    expect(codeOf(cards[1].front).pieces).toEqual([{ kind: "code", text: "a b" }]);
    for (const { front } of cards)
        for (const listed of [cardInfoFrontText(front), suspendedCardText({ front })])
            expect(listed).not.toMatch(/[\uFDD0-\uFDEF]|fs-code-cloze-card/);
});

test("the text of a code card, for lists and card info, has no marks in it", () => {
    const [card] = expand(["```flashcards py", "{{c1::print}}(1)", "```"]);
    expect(codeClozeText(card.front)).toBe("```py\n[...](1)\n```");
    expect(cardInfoFrontText(card.front)).toBe("py [...](1)");
    const [typed] = expand(["```flashcards", "{{c1::print}}(1)", "```"], { typeAnswers: true });
    expect(codeClozeText(typed.front)).toBe("```\n[...](1)\n```");
});
