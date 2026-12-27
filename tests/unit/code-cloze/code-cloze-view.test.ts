import { parseCodeClozeCard } from "src/cards/code-cloze";
import { plainCodeOf, PrismLike, renderCodePieces } from "src/cards/code-cloze-view";
import { cloneDefaultSettings } from "src/data/settings-model";

// The helpers Obsidian adds to every element
beforeAll(() => {
    Object.assign(HTMLElement.prototype, {
        createEl(
            this: HTMLElement,
            tag: string,
            o: { cls?: string; type?: string; attr?: Record<string, string> } = {},
        ): HTMLElement {
            const el = this.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml", tag);
            if (o.cls !== undefined) el.setAttribute("class", o.cls);
            if (o.type !== undefined) el.setAttribute("type", o.type);
            for (const [name, value] of Object.entries(o.attr ?? {})) el.setAttribute(name, value);
            this.appendChild(el);
            return el;
        },
        createDiv(this: HTMLElement): HTMLElement {
            return this.appendChild(this.ownerDocument.createElement("div"));
        },
        createSpan(this: HTMLElement, o: { cls: string }): HTMLElement {
            const el = this.appendChild(this.ownerDocument.createElement("span"));
            el.className = o.cls;
            return el;
        },
        appendText(this: HTMLElement, text: string): void {
            this.append(text);
        },
    });
});

/** As much of Prism as the renderer uses: `if` is a keyword, a quoted text a string with its quotes in it. */
const prism: PrismLike = {
    languages: { py: {} },
    tokenize: (code) =>
        code
            .split(/(\bif\b|"[^"]*")/)
            .map((part) =>
                part === "if"
                    ? { type: "keyword", content: part }
                    : part.startsWith('"')
                      ? { type: "string", alias: "text", content: ['"', part.slice(1)] }
                      : part,
            ),
};

const draw = (
    pieces: Parameters<typeof renderCodePieces>[1]["pieces"],
    with_ = prism,
    language = "py",
) => {
    const el = document.body.createDiv();
    renderCodePieces(el, { language, pieces }, with_);
    return el;
};

test("colours the code and keeps each cloze one element", () => {
    const el = draw([
        { kind: "code", text: 'if "a' },
        { kind: "show", text: "b if c" },
        { kind: "code", text: 'd" if' },
    ]);
    expect(el.textContent).toBe('if "ab if cd" if');
    expect(el.querySelectorAll(".token.keyword")).toHaveLength(2);
    expect(Array.from(el.querySelectorAll(".token.string.text"), (e) => e.textContent)).toEqual([
        '"a',
        'd"',
    ]);
    const [cloze, ...more] = Array.from(el.querySelectorAll(".fs-cloze-accent"));
    expect(more).toEqual([]);
    expect(cloze.innerHTML).toBe("b if c");
});

test("a hidden cloze's hint does not change how the code around it is coloured", () => {
    const el = draw([
        { kind: "ask", text: '["]' },
        { kind: "code", text: ' if "x"' },
    ]);
    expect(el.querySelector(".token.string")?.textContent).toBe('"x"');
    expect(el.querySelector(".fs-cloze-accent")?.textContent).toBe('["]');
});

test("a field to type in, an answer to compare, a cloze that stays hidden", () => {
    const el = draw([
        { kind: "input", text: "[hint]", size: 5 },
        { kind: "typed", text: "<b>x</b>" },
        { kind: "hide", text: "[...]" },
    ]);
    const input = el.querySelector<HTMLInputElement>(".fs-cloze-accent input.cloze-input");
    expect(input?.size).toBe(5);
    expect(input?.parentElement?.textContent).toBe("[hint]");
    expect(el.querySelector(".cloze-answer.fs-cloze-accent")?.textContent).toBe("<b>x</b>");
    expect(el.querySelector(".fs-code-cloze-hidden")?.textContent).toBe("[...]");
});

test("plain code without Prism, with an unknown language, or a name every object has", () => {
    const pieces = [{ kind: "code" as const, text: "if <i>" }];
    for (const el of [
        draw(pieces, null),
        draw(pieces, prism, "nope"),
        draw(pieces, prism, "constructor"),
    ]) {
        expect(el.querySelector("pre > code")?.textContent).toBe("if <i>");
        expect(el.querySelector(".token")).toBeNull();
    }
});

test("text that is not a code card is drawn as it is", () => {
    expect(parseCodeClozeCard("a\nb")).toEqual({
        language: "",
        pieces: [{ kind: "code", text: "a\nb" }],
    });
});

test("the note shows a block without its cloze syntax", () => {
    const settings = cloneDefaultSettings();
    expect(plainCodeOf('{{c1::print}} "Hello {{c2::World::who}}"\n\n  x', settings)).toBe(
        'print "Hello World"\n\n  x',
    );
    expect(plainCodeOf("Hello {{ name }}", settings)).toBe("Hello {{ name }}");
});
