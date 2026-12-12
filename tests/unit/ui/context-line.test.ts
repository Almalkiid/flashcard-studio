import type { Question } from "src/data/data-structures/card/question";
import { DEFAULT_SETTINGS } from "src/data/settings-model";
import type { Note } from "src/note-review/note";
import { contextText } from "src/ui/obsidian-ui-components/content-container/card-container/context-section/context-line";
import { maskContextClozes } from "src/ui/obsidian-ui-components/content-container/card-container/context-section/mask-context-clozes";

const DEFAULTS = DEFAULT_SETTINGS.clozePatterns;
const CURLY = ["{{[123::]answer[::hint]}}"];
const ANKI_IMPORT = [...DEFAULTS, "{{[123;;]answer[;;hint]}}"];

describe("cloze answers in a heading", () => {
    test("a highlight cloze, with or without its number and hint, becomes [...]", () => {
        expect(maskContextClozes("Nmap: ==network scan==", DEFAULTS, false)).toBe("Nmap: [...]");
        expect(maskContextClozes("==1;;port==s and ==2;;scan;;how==", DEFAULTS, false)).toBe(
            "[...]s and [...]",
        );
    });

    test("only the patterns that are on: curly braces stay with the defaults", () => {
        expect(maskContextClozes("Anki {{c1::port}}", DEFAULTS, false)).toBe("Anki {{c1::port}}");
        expect(maskContextClozes("Anki {{1;;port}} and ==scan==", ANKI_IMPORT, false)).toBe(
            "Anki [...] and [...]",
        );
        expect(maskContextClozes("Anki {{port}}", CURLY, false)).toBe("Anki [...]");
    });

    test("no cloze, no patterns, or a pattern that cannot be read: the heading as written", () => {
        expect(maskContextClozes("Plain heading", DEFAULTS, false)).toBe("Plain heading");
        expect(maskContextClozes("==a==", [], false)).toBe("==a==");
        expect(maskContextClozes("==a==", ["no answer here", ...DEFAULTS], false)).toBe("[...]");
    });

    test("math clozes are masked when they are on, nested braces included, and only in math", () => {
        const heading =
            "Growth $e^{\\cloze{k t}}$ and $\\cloze[2]{\\frac{1}{2}}{half}$ but \\cloze{text}";
        expect(maskContextClozes(heading, DEFAULTS, true)).toBe(
            "Growth $e^{[...]}$ and $[...]$ but \\cloze{text}",
        );
        expect(maskContextClozes(heading, DEFAULTS, false)).toBe(heading);
    });

    test("clozes of two patterns that overlap are hidden as one, with nothing of either left showing", () => {
        expect(maskContextClozes("==a {{b== c}} end", ANKI_IMPORT, false)).toBe("[...] end");
    });

    test("a cloze around a link stays hidden", () => {
        expect(maskContextClozes("See ==[[Port scan|scanning]]==", DEFAULTS, false)).toBe(
            "See [...]",
        );
    });
});

describe("the line above a card", () => {
    const note = { file: { basename: "Security" } } as unknown as Note;
    const question = (context: string[]) => ({ questionContext: context }) as unknown as Question;

    test("the note, then each heading; links read as their alias", () => {
        expect(contextText(question(["Tools", "[[Nmap|nmap]] ==scans=="]), note, null)).toBe(
            " Security > Tools > nmap ==scans==",
        );
    });

    test("with a mask, cloze answers are hidden before links are unwrapped", () => {
        const mask = { patterns: DEFAULTS, latex: false };
        expect(contextText(question(["Tools", "Nmap ==[[Port scan|scans]]=="]), note, mask)).toBe(
            " Security > Tools > Nmap [...]",
        );
    });
});
