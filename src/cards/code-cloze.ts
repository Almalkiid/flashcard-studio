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
    /** The other blocks; one that is not `closed` ends with the text, or with its list item. */
    ordinary: { open: number; close: number; closed: boolean }[];
}

const readAsText = new WeakSet<string[]>();

/**
 * The same settings (or parser options) for a text whose flashcards blocks are only text: everything that is given
 * them reads it exactly as it was read before clozes in code were a thing. It is for a question that is cut from inside
 * another block, or beside a card whose schedule would change hands: what a block is, only the whole note can say.
 */
export function withCodeAsText<T extends { clozePatterns: string[] }>(settings: T): T {
    const clozePatterns = [...settings.clozePatterns];
    readAsText.add(clozePatterns);
    return { ...settings, clozePatterns };
}

/** Whether these patterns came from `withCodeAsText`. */
export const readsCodeAsText = (patterns: string[]): boolean => readAsText.has(patterns);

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
        else found.ordinary.push({ open, close: end, closed: close >= 0 });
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

/** Whether a line of a text opens a flashcards block, inside another block or not: a quick look at a whole note. */
export function mayHaveCodeClozes(text: string): boolean {
    return /^(?:`{3,}|~{3,})[ \t]*flashcards(?=[ \t]|$)/m.test(text);
}

/** The code of the flashcards blocks in a text that are closed, in order. */
export function codeOfBlocks(text: string): string[] {
    const lines = text.split("\n");
    return fencesOf(lines)
        .blocks.filter(({ close }) => close >= 0)
        .map(({ open, close }) => lines.slice(open + 1, close).join("\n"));
}

/**
 * Whether a schedule comment is right under a flashcards block whose own clozes make no cards, because a cloze in the
 * prose further down does. It was the block's, before the prose had a cloze, and is not to become the prose's: such a
 * question makes no cards until a blank line keeps the two apart.
 */
export function hasScheduleOfBlock(
    text: string,
    patterns: string[],
    typeOf: (text: string, patterns: string[]) => ClozeTypeEnum | null,
): boolean {
    if (!text.includes(CODE_CLOZE_LANG) || readsCodeAsText(patterns)) return false;
    const lines = text.split("\n");
    return fencesOf(lines).blocks.some(({ open, close }) => {
        if (close < 0 || !lines[close + 1]?.startsWith("<!--SR:")) return false;
        const code = lines.slice(open + 1, close).join("\n");
        return (
            codeClozeCount(code, patterns) > 0 &&
            typeOf(lines.slice(0, open).join("\n"), patterns) === null &&
            patternsForCode(code, patterns) !== patterns &&
            (prepareCodeClozes(text, patterns, typeOf)?.patterns ?? patterns) === patterns
        );
    });
}

/** What a cloze is drawn as in code, for a formatter whose clozes are HTML in prose. */
export interface CodeAwareFormatter extends IClozeFormatter {
    inCode?: IClozeFormatter;
}

export interface CodeClozes {
    /**
     * Whether the question has clozes in its prose too. It was a question before clozes in code were read, and its
     * comment can hold schedules from then: its cards are the ones it had, in the same places.
     */
    hasProse: boolean;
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

/**
 * Prepares a question that has a flashcards block with a cloze in it; null for any other, which is read as ever.
 *
 * @param typeOf - The kind of clozes some text has under some patterns, math clozes included; null for none.
 */
export function prepareCodeClozes(
    text: string,
    patterns: string[],
    typeOf: (text: string, patterns: string[]) => ClozeTypeEnum | null,
): CodeClozes | null {
    if (!text.includes(CODE_CLOZE_LANG) || readsCodeAsText(patterns)) return null;
    const lines = text.split("\n");
    const fences = fencesOf(lines);
    const code = clozedCode(lines, fences, patterns);
    if (code === null) return null;

    // Prose as it was always read: only a block that opens at the left edge is not prose
    const inBlock = new Set(
        [...fences.blocks, ...fences.ordinary.filter(({ open }) => ANY_FENCE.test(lines[open]))]
            .filter(({ close }) => close >= 0)
            .flatMap(({ open, close }) =>
                Array.from({ length: close - open + 1 }, (_unused, at) => open + at),
            ),
    );
    const prose = lines.filter((_line, at) => !inBlock.has(at)).join("\n");
    const hasProse = typeOf(prose, patterns) !== null;
    let reads = patternsForCode(code, patterns);
    if (hasProse) {
        // Numbered clozes take the place of all others: Anki's in the code may join numbered prose, card by card, but
        // not make the cards of any other prose vanish and take over their schedules
        if (reads !== patterns && typeOf(text, patterns) !== ClozeTypeEnum.CLASSIC)
            reads = patterns;
        if (reads === patterns && typeOf(code, patterns) === null) return null;
        // An ordinary block with clozes in it always counted beside a cloze in prose: left out, it would shift the rest
        fences.ordinary = fences.ordinary.filter(
            ({ open, close }) => typeOf(lines.slice(open, close + 1).join("\n"), patterns) === null,
        );
    }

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
        hasProse,
        text: masked.join("\n"),
        patterns: reads,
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
