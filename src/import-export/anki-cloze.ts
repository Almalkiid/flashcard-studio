/**
 * Anki writes clozes as `{{c1::answer::hint}}`. The `::` collides with the single-line card separator, so the
 * flashcard parser reads such a line as a `front::back` card and never as a cloze. Imported clozes are therefore
 * written in the plugin's own curly-bracket cloze syntax, `{{1;;answer;;hint}}`, or a math macro inside
 * a formula when the vault masks ordinary cloze patterns there.
 */
import type { SettingsManager } from "src/data/stored-data";
import { findMathSpans } from "src/math/math-spans";
import { isTexHint, splitAtAlignment } from "src/math/tex-format";

/** The cloze pattern that reads the curly-bracket syntax. It is one of the plugin's cloze presets. */
export const CURLY_CLOZE_PATTERN = "{{[123;;]answer[;;hint]}}";

export interface ClozeSpan {
    text: string;
    /** The cloze numbers this text is hidden on. Text inside nested clozes is hidden on the numbers of all of them. */
    ids: number[];
    hint: string;
    inMath?: boolean;
}

export type Piece = string | ClozeSpan;

const CLOZE_START = /^\{\{c(\d+(?:,\d+)*)::/;

/**
 * The highest cloze number a note can have and be imported. A note makes a card for each number up to its highest, and
 * an overlapping cloze has a letter for each, so a crafted number in a shared file would make the import hang. Real
 * notes stay far below this.
 */
const MAX_CLOZE_NUMBER = 500;

/** True when the text has an Anki cloze deletion. */
export function hasAnkiCloze(text: string): boolean {
    return /\{\{c\d+(?:,\d+)*::/.test(text);
}

/** Splits text into plain text and cloze spans, flattening nested clozes. Null when the braces do not balance. */
export function splitClozes(
    text: string,
    latexClozes = false,
    mode: "import" | "sync" = "import",
): Piece[] | null {
    const pieces: Piece[] = [];
    const math = latexClozes ? findMathSpans(text) : [];
    let formula = 0;
    const open: { ids: number[]; firstSpan: number; hint: string | null }[] = [];
    let buffer = "";

    const activeIds = (): number[] => [...new Set(open.flatMap((frame) => frame.ids))];
    const flush = (): void => {
        if (buffer === "") return;
        const top = open[open.length - 1];
        if (top !== undefined && top.hint !== null) {
            top.hint += buffer;
        } else if (open.length === 0) {
            pieces.push(buffer);
        } else {
            if (top.firstSpan < 0) top.firstSpan = pieces.length;
            const start = i - buffer.length;
            while (formula < math.length && math[formula].end <= start) formula++;
            const span: ClozeSpan = { text: buffer, ids: activeIds(), hint: "" };
            const range = math[formula];
            if (range && range.start < start && i < range.end) span.inMath = true;
            // Sync compares with the author's original spelling before undoing any padding.
            if (span.inMath && mode === "import") {
                // Undo the spaces export adds to keep a TeX command apart from a letter (export-cloze.ts)
                const before = pieces[pieces.length - 1];
                if (
                    top.firstSpan === pieces.length &&
                    typeof before === "string" &&
                    /\\[A-Za-z]+$/.test(before) &&
                    /^ [A-Za-z]/.test(span.text)
                )
                    span.text = span.text.slice(1);
                // What follows the whole deletion: past its hint and any enclosing clozes' ends
                let after = text.startsWith("::", i) ? text.indexOf("}}", i + 2) : i;
                if (after >= 0 && text.startsWith("}}", after)) {
                    while (text.startsWith("}}", after)) after += 2;
                    if (
                        /\\[A-Za-z]+ $/.test(span.text) &&
                        /^(?:[A-Za-z]|\{\{c\d)/.test(text.slice(after))
                    )
                        span.text = span.text.slice(0, -1);
                }
            }
            pieces.push(span);
        }
        buffer = "";
    };

    let i = 0;
    while (i < text.length) {
        const start = CLOZE_START.exec(text.slice(i));
        if (start !== null) {
            flush();
            open.push({ ids: start[1].split(",").map(Number), firstSpan: -1, hint: null });
            i += start[0].length;
        } else if (open.length > 0 && text.startsWith("}}", i)) {
            flush();
            const closed = open.pop();
            if (closed && closed.hint !== null && closed.firstSpan >= 0) {
                (pieces[closed.firstSpan] as ClozeSpan).hint = closed.hint;
            }
            i += 2;
        } else if (
            open.length > 0 &&
            open[open.length - 1].hint === null &&
            text.startsWith("::", i)
        ) {
            flush();
            open[open.length - 1].hint = "";
            i += 2;
        } else {
            buffer += text[i];
            i++;
        }
    }
    flush();
    return open.length === 0 ? pieces : null;
}

/** An overlapping cloze's label: a letter for each card up to the last that asks it, `a` where asked, `s` where shown. */
export function overlappingLabel(ids: number[]): string {
    const letters: string[] = [];
    for (const id of ids) {
        while (letters.length < id) letters.push("s");
        if (id > 0) letters[id - 1] = "a";
    }
    return letters.join("");
}

// Restrict both transformations to the second :: of a cloze. The answer may itself
// contain a TeX text group or a matrix, and must pass through unchanged.
const MATH_HINT = /(\{\{c\d+::(?:(?!\{\{c|\}\}|::)[\s\S])*::)((?:(?!\{\{c|\}\})[\s\S])+)(?=\}\})/g;

/**
 * Anki replaces a deletion with [...] or its answer before MathJax sees it. Without a
 * TeX group, x^12 raises only the 1 and a square root reads [...] as an optional index.
 * Group the whole deletion including nested clozes. HTML character references distinguish
 * our braces from the author's literal braces when the field comes back from Anki.
 */
function groupMathArguments(tex: string): string {
    let depth = 0;
    let start = 0;
    let from = 0;
    let result = "";
    for (const token of tex.matchAll(/\{\{c\d+(?:,\d+)*::|\}\}/g)) {
        if (token[0] !== "}}") {
            if (depth === 0) start = token.index;
            depth++;
            continue;
        }
        if (depth === 0) continue;
        depth--;
        if (depth !== 0) continue;
        const end = token.index + 2;
        const before = tex.slice(from, start);
        // A closing bracket or brace can end an optional index or a preceding argument.
        const prefix = before.trimEnd();
        const cloze = tex.slice(start, end);
        // Grouping across cells would hide the separators from the enclosing matrix.
        // An overlapping deletion has one answer inside its nested cloze prefixes.
        const answer = cloze.replace(/^(?:\{\{c\d+(?:,\d+)*::)+/, "").split(/\}\}|::/, 1)[0];
        const argument =
            ((prefix === "" && from > 0) || /(?:[_^}\]]|\\[A-Za-z]+)$/.test(prefix)) &&
            !/\\(?:begin|end|text)\{[^{}]*\}$/.test(prefix) &&
            splitAtAlignment(answer).length === 1;
        result += before + (argument ? "&#123;" + cloze + "&#125;" : cloze);
        from = end;
    }
    return result + tex.slice(from);
}

// Plain labels such as "Width #1" need text mode. Use the same test for escaped
// punctuation as review. The empty group marks our wrapper for import.
function needsTextMode(hint: string): boolean {
    return /[&#%]/.test(hint) && !isTexHint(hint);
}

/** Apply presentation markup only after the note identity has been computed. */
export function renderMathClozes(tex: string): string {
    if (!tex.includes("{{c")) return tex;
    const labels = tex.replace(MATH_HINT, (raw, prefix: string, hint: string) =>
        needsTextMode(hint) ? prefix + "\\text{" + hint + "}{} " : raw,
    );
    return groupMathArguments(labels);
}

/** Undo presentation markup before sync compares fields or the importer reads clozes. */
export function restoreMathClozesFromAnki(tex: string): string {
    if (!tex.includes("{{c")) return tex;
    return tex
        .replace(/&#123;(?=\{\{c\d+(?:,\d+)*::)/g, "")
        .replace(/\}\}&#125;/g, "}}")
        .replace(MATH_HINT, (raw, prefix: string, hint: string) => {
            const wrapped = /^\\text\{([\s\S]+)\}\{\} $/.exec(hint);
            return wrapped && needsTextMode(wrapped[1]) ? prefix + wrapped[1] : raw;
        });
}

/** Include an empty hint when needed so a following TeX group is never consumed as a hint. */
export function asMathCloze(piece: Pick<ClozeSpan, "text" | "hint">, label: string | null): string {
    const number = label === null ? "" : `[${label}]`;
    return `\\cloze${number}{${piece.text}}{${piece.hint}}`;
}

/**
 * Rewrites the Anki clozes of a text as curly-bracket clozes or math macros.
 *
 * Clozes with one number each become `{{1;;answer;;hint}}`. Nested clozes and clozes with several numbers
 * (`{{c1,2::x}}`) have no such form, so every cloze of the text becomes an overlapping cloze whose letters tell, card
 * by card, whether it is asked (`a`) or shown (`s`): `{{as;;answer}}`. Text inside a nested cloze is split into
 * separate clozes, so a card can show several blanks where Anki shows one.
 *
 * @returns The converted text, or null when the text has no cloze, its braces do not balance or a cloze number is
 * above 500, so that it is left as it is.
 */
export function convertAnkiClozes(
    text: string,
    latexClozes = false,
    mode: "import" | "sync" = "import",
): string | null {
    if (!hasAnkiCloze(text)) return null;
    const pieces = splitClozes(text, latexClozes, mode);
    if (pieces === null) return null;

    const spans = pieces.filter((piece): piece is ClozeSpan => typeof piece !== "string");
    if (spans.some((span) => span.ids.some((id) => id > MAX_CLOZE_NUMBER))) return null;
    const simple = spans.every((span) => span.ids.length === 1);

    return pieces
        .map((piece) => {
            if (typeof piece === "string") return piece;
            if (piece.text === "") return "";
            const hint = piece.hint === "" ? "" : `;;${piece.hint}`;
            const label = simple ? String(piece.ids[0]) : overlappingLabel(piece.ids);
            if (piece.inMath) return asMathCloze(piece, label);
            return `{{${label};;${piece.text}${hint}}}`;
        })
        .join("");
}

/**
 * Makes sure the settings can read imported clozes, mirroring the "curly brackets to clozes" toggle of the settings
 * page. Returns true when the settings changed, so the caller can save them and tell the user.
 */
export function ensureCurlyClozePattern(settings: {
    clozePatterns: string[];
    convertCurlyBracketsToClozes: boolean;
}): boolean {
    if (settings.clozePatterns.includes(CURLY_CLOZE_PATTERN)) return false;
    settings.clozePatterns = [...settings.clozePatterns, CURLY_CLOZE_PATTERN];
    settings.convertCurlyBracketsToClozes = true;
    return true;
}

/** A failed save must leave the next import able to retry the same change. */
export async function saveCurlyClozePattern(manager: SettingsManager): Promise<boolean> {
    const { settings } = manager;
    const { clozePatterns, convertCurlyBracketsToClozes } = settings;
    if (!ensureCurlyClozePattern(settings)) return false;
    try {
        await manager.saveOrThrow();
        return true;
    } catch (error) {
        settings.clozePatterns = clozePatterns;
        settings.convertCurlyBracketsToClozes = convertCurlyBracketsToClozes;
        throw error;
    }
}
