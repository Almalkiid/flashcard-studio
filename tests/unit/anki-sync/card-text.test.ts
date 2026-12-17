import { cardHash, looseFrontKey, looseHash, newGuid } from "src/anki-sync/card-text";
import { fieldToMarkdown } from "src/import-export/field-to-markdown";
import { markdownToHtml } from "src/import-export/markdown-to-html";

import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";

describe("cardHash", () => {
    it("ignores an SR comment, an anki comment and trailing spaces", () => {
        const plain = cardHash("Q", "A");
        expect(cardHash("Q  ", "A <!--SR:!2026-01-01,3,250-->")).toBe(plain);
        expect(cardHash("Q\n<!--anki:x-->", "A \n")).toBe(plain);
    });

    it("reads *italic* and _italic_ as the same (Obsidian's htmlToMarkdown writes italics with underscores)", () => {
        expect(cardHash("Q", "**bold** and _italic_ text")).toBe(
            cardHash("Q", "**bold** and *italic* text"),
        );
        expect(cardHash("_Q_", "A")).toBe(cardHash("*Q*", "A"));
    });

    it.each([
        ["math", "so $(a)_{i} (b)_{j}$ holds", "so $(a)*{i} (b)*{j}$ holds"],
        ["display math", "so $$(a)_{i} (b)_{j}$$ holds", "so $$(a)*{i} (b)*{j}$$ holds"],
        ["a code span", "call `_init_` first", "call `*init*` first"],
        ["a URL", "see https://x.com/_foo_/bar now", "see https://x.com/*foo*/bar now"],
        ["two lines", "_one\ntwo_", "*one\ntwo*"],
    ])("keeps _..._ as written inside %s", (_name, withUnderscore, withStar) => {
        expect(cardHash("Q", withUnderscore)).not.toBe(cardHash("Q", withStar));
    });

    it("still reads _italic_ as *italic* beside maths, code and a URL", () => {
        expect(cardHash("Q", "_it_ and $x_{1}$ and `a` at https://x.com/y")).toBe(
            cardHash("Q", "*it* and $x_{1}$ and `a` at https://x.com/y"),
        );
    });

    it("leaves underscores inside words alone", () => {
        expect(cardHash("Q", "a snake_case_word")).not.toBe(cardHash("Q", "a snake*case*word"));
        expect(cardHash("Q", "x_1 and y_2")).not.toBe(cardHash("Q", "x*1 and y*2"));
    });

    it("differs when the text differs and does not mix front into back", () => {
        expect(cardHash("Q", "A")).not.toBe(cardHash("Q", "B"));
        expect(cardHash("QA", "")).not.toBe(cardHash("Q", "A"));
    });
});

describe("newGuid", () => {
    it("is fs- and twelve base36 characters", () => {
        expect(newGuid()).toMatch(/^fs-[0-9a-z]{12}$/);
    });
});

describe("the .apkg round trip keeps the back's hash (first pairing needs the same back)", () => {
    // Export: Markdown to the HTML an .apkg field holds. Import: that HTML back to Markdown, as the sync reads a note.
    // The stand-in for Obsidian's `htmlToMarkdown` is used, as in the other unit tests.
    const viaApkg = (markdown: string): string =>
        fieldToMarkdown(markdownToHtml(markdown, { embed: (target) => target }), {
            htmlToMarkdown: simpleHtmlToMarkdown,
            resolveMedia: (reference) => reference,
        });

    test.each([
        ["inline math", "area is $\\pi r^2$ here"],
        ["display math", "so\n$$\\frac{a}{b}=c$$\nholds"],
        ["image embed", "see ![[pic.png]] above"],
        ["bold and italic", "**bold** and *italic* text"],
        ["a list", "- one\n- two\n- three"],
        ["a line break", "first line\nsecond line"],
    ])("%s", (_name, back) => {
        expect(cardHash("q", viaApkg(back))).toBe(cardHash("q", back));
    });
});

describe("cardHash: fenced code blocks", () => {
    test("a line of inline code that starts with three backticks opens no block", () => {
        expect(cardHash("```x```  a\nb   c", "y")).toBe(cardHash("```x``` a\nb c", "y"));
    });

    test("a line indented four spaces is not a fence", () => {
        expect(cardHash("    ```\na   b\n    ```", "y")).toBe(
            cardHash("    ```\na b\n    ```", "y"),
        );
    });

    test("a four-backtick fence is closed only by four or more backticks", () => {
        const text = (inner: string) => "````\n```\n" + inner + "\n```\n````\nafter   text";
        expect(cardHash(text("a  b"), "x")).not.toBe(cardHash(text("a b"), "x"));
        expect(cardHash("````\ncode\n````\nafter   text", "x")).toBe(
            cardHash("````\ncode\n````\nafter text", "x"),
        );
    });

    test("a backtick fence is not closed by tildes", () => {
        const text = (inner: string) => "```\n~~~\n" + inner + "\n```";
        expect(cardHash(text("a  b"), "x")).not.toBe(cardHash(text("a b"), "x"));
        const unclosed = (gap: string) => "```\nx\n~~~\nlast" + gap + "line";
        expect(cardHash(unclosed("  "), "x")).not.toBe(cardHash(unclosed(" "), "x"));
    });

    test("literal underscores in a fenced code block are not considered Markdown italics", () => {
        const before = "```python\n_value_\n```";
        const after = "```python\n*value*\n```";
        expect(cardHash(before, "answer")).not.toBe(cardHash(after, "answer"));
    });
});

describe("looseHash and looseFrontKey (matching a vault card to an Anki note by text)", () => {
    it("read the importer's adjustments as the text Anki holds: a protected separator, a numbered or percent-encoded picture", () => {
        expect(looseHash("a:&#58;b", "c")).toBe(looseHash("a::b", "c"));
        expect(looseFrontKey("Flag? ![[flag 2.png]]")).toBe(looseFrontKey("Flag? ![[flag.png]]"));
        expect(looseHash("![[my flag.png]]", "x")).toBe(looseHash("![[my%20flag.png]]", "x"));
        expect(looseHash("![[café.png|200]]", "x")).toBe(looseHash("![[caf%C3%A9.png|200]]", "x"));
    });

    it("still tell different text and different pictures apart", () => {
        expect(looseHash("![[flag.png]]", "x")).not.toBe(looseHash("![[dog.png]]", "x"));
        expect(looseHash("a::b", "c")).not.toBe(looseHash("a:b", "c"));
        expect(looseFrontKey("Q 2")).not.toBe(looseFrontKey("Q"));
    });

    it("leave cardHash, which link records store, as it was", () => {
        expect(cardHash("a:&#58;b", "c")).not.toBe(cardHash("a::b", "c"));
        expect(cardHash("![[flag 2.png]]", "")).not.toBe(cardHash("![[flag.png]]", ""));
    });
});

describe("the loose key's picture rule is the importer's numbering only", () => {
    const key = (name: string) => looseFrontKey(`Q ![[${name}]]`);
    it("drops ' 2' to ' 99' before the extension, nothing else", () => {
        expect(key("flag 2.png")).toBe(key("flag.png"));
        expect(key("flag 99.png")).toBe(key("flag.png"));
        expect(key("Figure 1.png")).not.toBe(key("Figure.png"));
        expect(key("Figure 1.png")).not.toBe(key("Figure 2.png"));
        expect(key("slide 120.png")).not.toBe(key("slide.png"));
        expect(key("Pasted image 20231105142311.png")).not.toBe(
            key("Pasted image 20240101093000.png"),
        );
    });
});
