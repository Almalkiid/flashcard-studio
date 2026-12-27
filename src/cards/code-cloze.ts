/**
 * Clozes in code (#104). A fenced block whose first word is `flashcards` is read for clozes; the word after it is the
 * language the code is coloured as:
 *
 * ```flashcards python
 * {{c1::print}}("Hello World")
 * ```
 *
 * Every other fenced block is code and nothing else, as always. A block is found at the left edge of a line only, and
 * it has to be closed. Its clozes are those of the cloze patterns, and also Anki's `{{c1::answer::hint}}`, which the
 * single-line separator rules out in prose.
 *
 * HTML is not drawn in a code block, so the clozes of one are not spans, as in prose: a card holds its code in an
 * `fs-code-cloze-card` block, with a mark around each cloze, and `code-cloze-view.ts` draws it. The marks are Unicode
 * noncharacters, which no text has (icon fonts in code do use the private-use characters).
 */
import { ClozeCrafter, ClozeTypeEnum, IClozeFormatter } from "clozecraft";
import { ClozePattern } from "clozecraft/dist/implementation/ClozePattern";

export const CODE_CLOZE_LANG = "flashcards";
export const CODE_CLOZE_CARD_LANG = "fs-code-cloze-card";

/** Anki's own cloze syntax, as a cloze pattern. */
export const ANKI_CLOZE_PATTERN = "{{[c123::]answer[::hint]}}";

const OPENING = /^(?:(`{3,})(?!.*`)|(~{3,}))[ \t]*flashcards(?:[ \t]+(\S+).*)?[ \t]*$/;
/** The marks of a quote, also of a quote in a quote. */
const QUOTE = /^(?: {0,3}> ?)+/;
const CLOSING = /^(`{3,}|~{3,})[ \t]*$/;
const ANY_FENCE = /^(`{3,}|~{3,})/;
/** The fence of any block, after up to three spaces or the marker of a list item. */
const ORDINARY_OPENING = /^ {0,3}((?:[-*+]|\d{1,9}[.)]) +)?(`{3,}(?!.*`)|~{3,})/;
const ANKI_CLOZE = /\{\{c\d+::.+?\}\}/;

// Stand-ins in the text while its clozes are read: a cloze, and an ordinary fenced block
const TOKEN = /\uFDD0(\d+)\uFDD1/g;
const ORDINARY = /\uFDD2(\d+)\uFDD3/g;

// The marks in a card's code
const ASK = "\uFDD4";
const INPUT = "\uFDD5";
const SHOW = "\uFDD6";
const TYPED = "\uFDD7";
const HIDE = "\uFDD8";
const SIZE_END = "\uFDD9";
const END = "\uFDDA";
const LANGUAGE = "\uFDDB";

/** The flashcards block a line opens, by its fence and its language, or null when it opens none. */
export function codeClozeOpening(line: string): { fence: string; language: string } | null {
    const opening = OPENING.exec(line);
    return opening === null
        ? null
        : { fence: opening[1] ?? opening[2], language: opening[3] ?? "" };
}

/** Whether a pattern reads Anki's numbered clozes as they are. */
function readsAnkiClozes(pattern: string): boolean {
    try {
        return new ClozePattern(pattern).getClozeRegex(ClozeTypeEnum.CLASSIC).test("{{c1::a}}");
    } catch {
        return false;
    }
}

/**
 * The patterns that read some code. Anki's is added only for code that has a numbered cloze in it: without its number
 * it would read `{{ name }}` in a template as a cloze.
 */
function patternsForCode(code: string, patterns: string[]): string[] {
    return ANKI_CLOZE.test(code) && !patterns.some(readsAnkiClozes)
        ? [...patterns, ANKI_CLOZE_PATTERN]
        : patterns;
}

/** The number of cards the clozes in some code make; 0 for none. */
export function codeClozeCount(code: string, patterns: string[]): number {
    return new ClozeCrafter(patternsForCode(code, patterns)).createClozeNote(code)?.numCards ?? 0;
}

interface Fences {
    /** The flashcards blocks; `close` is -1 for one that is never closed. */
    blocks: { open: number; close: number; language: string }[];
    ordinary: { open: number; close: number }[];
}

/**
 * The fenced blocks of a text, as Markdown has them: up to three spaces before a fence, or a list item's marker, and
 * closed by a line with nothing but the same character, at least as often. A flashcards block inside another block is
 * that block's text, an example, and so is not found. Nor is one in an HTML comment.
 */
export function fencesOf(lines: string[]): Fences {
    const found: Fences = { blocks: [], ordinary: [] };
    for (let open = 0; open < lines.length; open++) {
        if (lines[open].startsWith("<!--")) {
            while (open < lines.length && !lines[open].includes("-->")) open++;
            continue;
        }
        const opening = ORDINARY_OPENING.exec(lines[open]);
        if (opening === null) continue;
        const [, item, fence] = opening;
        const block = codeClozeOpening(lines[open]);
        let close = -1;
        let end = lines.length - 1;
        for (let at = open + 1; at < lines.length; at++) {
            if (closesStrictly(lines[at], fence)) {
                close = end = at;
                break;
            }
            // A block in a list item also ends where the item does: at a line that is not indented as far
            if (item !== undefined && lines[at].trim() !== "" && !lines[at].startsWith("  ")) {
                end = at - 1;
                break;
            }
        }
        if (block !== null) found.blocks.push({ open, close, language: block.language });
        else found.ordinary.push({ open, close: end });
        open = end;
    }
    return found;
}

/** Whether a line closes a fence as Markdown closes one, whatever is before it. */
export function closesStrictly(line: string, fence: string): boolean {
    const closing = CLOSING.exec(line.trimStart())?.[1];
    return closing !== undefined && closing[0] === fence[0] && closing.length >= fence.length;
}

/** The code of every flashcards block of a question that has a cloze in one, or null for any other question. */
function clozedCode(lines: string[], fences: Fences, patterns: string[]): string | null {
    const codes = fences.blocks
        .filter(({ close }) => close >= 0)
        .map(({ open, close }) => lines.slice(open + 1, close).join("\n"));
    return codes.some((code) => codeClozeCount(code, patterns) > 0) ? codes.join("\n") : null;
}

/**
 * Whether a flashcards block has a schedule comment in its code, also one that is indented or in a quote. It would be
 * read as the question's own, and moved out of the code at the next answer, so such a question is not a card.
 */
export function hasScheduleInCode(text: string): boolean {
    if (!text.includes(CODE_CLOZE_LANG)) return false;
    const lines = text.split("\n");
    for (let from = 0; from < lines.length;) {
        // The lines of a quote are read by themselves: a block in it ends with it
        const quoted = QUOTE.test(lines[from]);
        let to = from;
        while (to < lines.length && QUOTE.test(lines[to]) === quoted) to++;
        const part = lines
            .slice(from, to)
            .map((line) => line.replace(QUOTE, "").replace(/^ {1,3}(?=`{3}|~{3})/, ""));
        for (const { open, close } of fencesOf(part).blocks) {
            const end = close < 0 && quoted ? part.length : close;
            if (
                part
                    .slice(open + 1, Math.max(open + 1, end))
                    .some((line) => line.includes("<!--SR:"))
            )
                return true;
        }
        from = to;
    }
    return false;
}

/** The patterns that read a question: with Anki's when a flashcards block in it is written in that syntax. */
export function patternsForQuestion(text: string, patterns: string[]): string[] {
    const lines = text.split("\n");
    const code = clozedCode(lines, fencesOf(lines), patterns);
    return code === null ? patterns : patternsForCode(code, patterns);
}

/** What a cloze is drawn as in code, for a formatter whose clozes are HTML in prose. */
export interface CodeAwareFormatter extends IClozeFormatter {
    inCode?: IClozeFormatter;
}

export interface CodeClozes {
    /** The text to read for clozes: the ordinary fenced blocks beside a flashcards block are left out of it. */
    text: string;
    patterns: string[];
    /** Puts the ordinary blocks back. */
    restore: (text: string) => string;
    /** Notes where each cloze is; `render` writes it, which depends on whether that is in code. */
    recorder: IClozeFormatter;
    /** A side of a card made with `recorder`, with its clozes written by `formatter` and its code as a card's. */
    render: (side: string, formatter: CodeAwareFormatter) => string;
}

/** Prepares a question that has a flashcards block with a cloze in it; null for any other, which is read as ever. */
export function prepareCodeClozes(text: string, patterns: string[]): CodeClozes | null {
    if (!text.includes(CODE_CLOZE_LANG)) return null;
    const lines = text.split("\n");
    const fences = fencesOf(lines);
    const code = clozedCode(lines, fences, patterns);
    if (code === null) return null;

    const kept = fences.ordinary.map(({ open, close }) => lines.slice(open, close + 1).join("\n"));
    const masked = [...lines];
    // From the end, so that the lines before keep their places
    for (let at = kept.length - 1; at >= 0; at--) {
        const { open, close } = fences.ordinary[at];
        masked.splice(open, close - open + 1, `\uFDD2${at}\uFDD3`);
    }
    const restore = (side: string): string =>
        side.replace(ORDINARY, (whole, at: string) => kept[Number(at)] ?? whole);

    const clozes: ((formatter: IClozeFormatter) => string)[] = [];
    const record =
        (how: keyof IClozeFormatter) =>
        (answer: string, hint: string): string => {
            clozes.push((formatter) => formatter[how](answer, hint));
            return `\uFDD0${clozes.length - 1}\uFDD1`;
        };

    return {
        text: masked.join("\n"),
        patterns: patternsForCode(code, patterns),
        restore,
        recorder: {
            asking: record("asking"),
            showingAnswer: record("showingAnswer"),
            hiding: record("hiding"),
        },
        render: (side, formatter) => {
            const write = (part: string[], how: IClozeFormatter): string[] =>
                part.map((line) =>
                    line.replace(TOKEN, (whole, at: string) => clozes[Number(at)]?.(how) ?? whole),
                );
            const drawn = side.split("\n");
            const out: string[] = [];
            let from = 0;
            for (const { open, close, language } of fencesOf(drawn).blocks) {
                if (close < 0) continue;
                const fence = ANY_FENCE.exec(drawn[open])?.[1] ?? "";
                out.push(
                    ...write(drawn.slice(from, open), formatter),
                    fence + CODE_CLOZE_CARD_LANG,
                    LANGUAGE + language + LANGUAGE,
                    ...write(drawn.slice(open + 1, close), formatter.inCode ?? formatter),
                    drawn[close],
                );
                from = close + 1;
            }
            out.push(...write(drawn.slice(from), formatter));
            return restore(out.join("\n"));
        },
    };
}

const hintText = (hint?: string): string => `[${hint ?? "..."}]`;

/** The marks of a card's code; with `typed`, an asked cloze is a field to type the answer in. */
export function codeClozeMarks(typed: boolean): IClozeFormatter {
    return {
        asking: (answer?: string, hint?: string) =>
            typed
                ? `${INPUT}${Math.max(1, answer?.length ?? 0)}${SIZE_END}${hint ? `[${hint}]` : ""}${END}`
                : ASK + hintText(hint) + END,
        showingAnswer: (answer: string) => (typed ? TYPED : SHOW) + answer + END,
        hiding: (_answer?: string, hint?: string) => HIDE + hintText(hint) + END,
    };
}

/** A run of a card's code: as written, or one cloze. `size` is how wide the field to type in is. */
export interface CodePiece {
    kind: "code" | "ask" | "input" | "show" | "typed" | "hide";
    text: string;
    size?: number;
}

export interface CodeClozeCard {
    language: string;
    pieces: CodePiece[];
}

const KINDS: Record<string, CodePiece["kind"]> = {
    [ASK]: "ask",
    [INPUT]: "input",
    [SHOW]: "show",
    [TYPED]: "typed",
    [HIDE]: "hide",
};
const MARK = /(?:\uFDD5(\d+)\uFDD9)|[\uFDD4\uFDD6-\uFDD8\uFDDA]/g;
const LANGUAGE_LINE = /^\uFDDB([^\uFDDB\n]*)\uFDDB(?:\n|$)/;

/** Reads what is between the fences of an `fs-code-cloze-card` block. A cloze in a cloze is part of the outer one. */
export function parseCodeClozeCard(source: string): CodeClozeCard {
    const head = LANGUAGE_LINE.exec(source);
    const code = head === null ? source : source.slice(head[0].length);
    const pieces: CodePiece[] = [];
    let piece: CodePiece = { kind: "code", text: "" };
    let depth = 0;
    let from = 0;
    const next = (following: CodePiece): void => {
        if (piece.kind !== "code" || piece.text !== "") pieces.push(piece);
        piece = following;
    };
    for (const mark of code.matchAll(MARK)) {
        piece.text += code.slice(from, mark.index);
        from = mark.index + mark[0].length;
        if (mark[0] === END) {
            depth = Math.max(0, depth - 1);
            if (depth === 0) next({ kind: "code", text: "" });
        } else if (depth++ === 0) {
            next({ kind: KINDS[mark[0][0]], text: "" });
            if (mark[1] !== undefined) piece.size = Number(mark[1]);
        }
    }
    piece.text += code.slice(from);
    next({ kind: "code", text: "" });
    return { language: head?.[1] ?? "", pieces };
}

const CARD_BLOCK = /^(`{3,}|~{3,})fs-code-cloze-card\n([\s\S]*?)\n\1(?=[`~]*(?:\n|$))/gm;

/** A side of a card as plain Markdown, its code cards ordinary blocks: for what lists cards or sends their text on. */
export function codeClozeText(markdown: string): string {
    return markdown.replace(CARD_BLOCK, (_match, fence: string, source: string) => {
        const { language, pieces } = parseCodeClozeCard(source);
        const code = pieces.map(({ kind, text }) =>
            kind === "input" && text === "" ? "[...]" : text,
        );
        return `${fence}${language}\n${code.join("")}\n${fence}`;
    });
}

/**
 * A question's text as Anki gave it back, with what follows the opening fences in the note: Anki has only the code, and
 * without its marker a flashcards block is no card. Unchanged when the question has no such block, or when the number of
 * blocks changed, so that it is not known which is which.
 */
export function withFenceInfo(original: string, edited: string): string {
    const before = original.split("\n");
    const after = edited.split("\n");
    const fences = fencesOf(before);
    const openings = ({ blocks, ordinary }: Fences): number[] =>
        [...blocks, ...ordinary].map(({ open }) => open).sort((a, b) => a - b);
    const from = openings(fences);
    const to = openings(fencesOf(after));
    if (fences.blocks.length === 0 || from.length !== to.length) return edited;
    to.forEach((line, at) => {
        const fence = ANY_FENCE.exec(after[line])?.[1] ?? "";
        if (after[line].trim() === fence)
            after[line] = fence + before[from[at]].replace(ANY_FENCE, "");
    });
    return after.join("\n");
}
