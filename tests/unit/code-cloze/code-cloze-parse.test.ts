import { parse, ParserOptions, parserOptionsFromSettings } from "src/cards/parse";
import { CardType } from "src/data/data-structures/card/question";
import { cloneDefaultSettings } from "src/data/settings-model";

function options(changes: Partial<ParserOptions> = {}): ParserOptions {
    return { ...parserOptionsFromSettings(cloneDefaultSettings()), ...changes };
}

/** Each question as [type name, first line, last line]. */
function shape(lines: string[], opts = options()): [string, number, number][] {
    return parse(lines.join("\n"), opts).map((q) => [
        CardType[q.cardType],
        q.firstLineNum,
        q.lastLineNum,
    ]);
}

const PRINT = '{{c1::print}} "Hello World"';

describe.each([false, true])("a flashcards block (latexClozes %p)", (latexClozes) => {
    const opts = options({ latexClozes });

    test("with a cloze is one cloze question, blank lines and all", () => {
        const lines = ["```flashcards", PRINT, "", "x = 1", "```"];
        expect(shape(lines, opts)).toEqual([["Cloze", 0, 4]]);
        expect(parse(lines.join("\n"), opts)[0].text).toBe(lines.join("\n"));
    });

    test.each([
        "```flashcards python",
        "``` flashcards python",
        "````flashcards",
        "~~~flashcards js",
        "```flashcards python title=x",
    ])("opens with %s", (open) => {
        const fence = /^[`~]+/.exec(open)?.[0] ?? "";
        expect(shape([open, PRINT, fence], opts)).toEqual([["Cloze", 0, 2]]);
    });

    test.each(["```", "```python", "```flashcards-x", "```Flashcards", "```python flashcards"])(
        "an ordinary block (%s) with the same cloze is no card",
        (open) => {
            expect(shape([open, PRINT, "x ==a== y", "```"], opts)).toEqual([]);
        },
    );

    test("shown as an example inside a longer fence is no card", () => {
        expect(shape(["````markdown", "```flashcards", PRINT, "```", "````"], opts)).toEqual([]);
        expect(shape(["~~~", "```flashcards", PRINT, "```", "~~~"], opts)).toEqual([]);
    });

    test("without a cloze is no card", () => {
        expect(shape(["```flashcards python", "print(1)", "```"], opts)).toEqual([]);
    });

    test("only closes at a bare fence that is long enough", () => {
        const lines = ["````flashcards", PRINT, "```", "````python", "`````", "", "a::b"];
        expect(shape(lines, opts)).toEqual([
            ["Cloze", 0, 4],
            ["SingleLineBasic", 6, 6],
        ]);
        expect(parse(lines.join("\n"), opts)[0].text).toBe(lines.slice(0, 5).join("\n"));
    });

    test("that is never closed makes no card, and leaves the cards above it alone", () => {
        expect(shape(["a::b", "", "```flashcards", PRINT, "", "c::d"], opts)).toEqual([
            ["SingleLineBasic", 0, 0],
        ]);
    });

    test("takes its schedule comment, and the next card is its own", () => {
        const lines = ["```flashcards", PRINT, "```", "<!--SR:!2026-01-01,1,250-->", "", "a::b"];
        expect(shape(lines, opts)).toEqual([
            ["Cloze", 0, 3],
            ["SingleLineBasic", 5, 5],
        ]);
    });

    test("separators in its code are code", () => {
        const lines = ["```flashcards", "{{c1::std}}::cout", "?", "a:::b", "```"];
        expect(shape(lines, opts)).toEqual([["Cloze", 0, 4]]);
    });
});

test("the cloze patterns of the settings work in a block", () => {
    const curly = options({ clozePatterns: ["{{[123;;]answer[;;hint]}}"] });
    expect(shape(["```flashcards", "{{print}} 1", "```"], curly)).toEqual([["Cloze", 0, 2]]);
    expect(shape(["```flashcards", "==print== 1", "```"], curly)).toEqual([]);
    expect(shape(["```flashcards", "==print== 1", "```"])).toEqual([["Cloze", 0, 2]]);
});

test("template braces are no cloze when the settings have no curly pattern", () => {
    expect(shape(["```flashcards", "Hello {{ name }}", "```"])).toEqual([]);
});

test("prose around a block is in its question", () => {
    expect(shape(["In Python:", "```flashcards", PRINT, "```", "prints"])).toEqual([
        ["Cloze", 0, 4],
    ]);
});

test("a block in a multi-line card belongs to that card", () => {
    expect(shape(["How?", "?", "```flashcards", PRINT, "```"])).toEqual([["MultiLineBasic", 0, 4]]);
    expect(shape(["```flashcards", PRINT, "```", "?", "Answer"])).toEqual([
        ["MultiLineBasic", 0, 4],
    ]);
});

test("with card regions on, only a block in a region is a card", () => {
    const regions = options({ multilineCardStartMarker: "+++", multilineCardEndMarker: "---" });
    const block = ["```flashcards", PRINT, "```"];
    expect(shape(block, regions)).toEqual([]);
    expect(shape(["+++", ...block, "---"], regions)).toEqual([["Cloze", 1, 3]]);
});

describe("one line per cloze", () => {
    const atomic = options({ atomicClozes: true });
    const block = ["```flashcards", PRINT, "", "{{c2::exit}}", "```"];

    test("a block is one card, apart from the cloze lines around it", () => {
        const lines = ["An ==a== line", ...block, "A ==b== line"];
        expect(shape(lines, atomic)).toEqual([
            ["Cloze", 0, 0],
            ["Cloze", 1, 5],
            ["Cloze", 6, 6],
        ]);
    });

    test("schedule comments do not change how the cards are cut", () => {
        const one = "<!--SR:!2026-01-01,1,250-->";
        const two = "<!--SR:!2026-01-01,1,250!2026-01-01,1,250-->";
        const lines = ["An ==a== line", one, ...block, two, "A ==b== line", one];
        expect(shape(lines, atomic)).toEqual([
            ["Cloze", 0, 1],
            ["Cloze", 2, 7],
            ["Cloze", 8, 9],
        ]);
        expect(shape(["An ==a== line", ...block, two], atomic)).toEqual([
            ["Cloze", 0, 0],
            ["Cloze", 1, 6],
        ]);
    });

    test("$$ in the code is not math that runs on into the lines around the block", () => {
        const shell = ["```flashcards sh", "{{c1::kill}} $$", "```"];
        expect(shape([...shell, "An ==a== line"], atomic)).toEqual([
            ["Cloze", 0, 2],
            ["Cloze", 3, 3],
        ]);
        expect(shape(["$$ ==a==", ...shell], atomic)).toEqual([["Cloze", 0, 3]]);
    });

    test("a paragraph reviewed as one question stays one", () => {
        const three = "<!--SR:!2026-01-01,1,250!2026-01-01,1,250!2026-01-01,1,250-->";
        expect(shape(["An ==3;;a== line", ...block, three], atomic)).toEqual([["Cloze", 0, 6]]);
    });
});
