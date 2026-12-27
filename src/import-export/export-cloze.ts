import { ClozeCrafter, ClozeTypeEnum } from "clozecraft";
import { ClozePattern } from "clozecraft/dist/implementation/ClozePattern";

import { prepareCodeClozes } from "src/cards/code-cloze";
import { asMathCloze } from "src/import-export/anki-cloze";
import {
    clozeTypeReader,
    MathCloze,
    mathClozeOf,
    prepareMathClozes,
    restoreMathClozes,
    tokenizeMathClozes,
} from "src/math/math-cloze";

/** Anki takes two closing braces for the end of a deletion, even when one closes a TeX group. */
function clozeArgument(value: string): string {
    return value.replace(/}(?=}|$)/g, "} ").replace(/::/g, ":&#58;");
}

/** Anki strips the cloze markup inside MathJax. Keep adjacent TeX commands and letters separate. */
function macroAnswer(text: string, macro: MathCloze): string {
    let answer = clozeArgument(macro.answer);
    if (!macro.inMath) return answer;
    if (/^[A-Za-z]/.test(answer) && /\\[A-Za-z]+$/.test(text.slice(0, macro.start)))
        answer = " " + answer;
    if (/\\[A-Za-z]+$/.test(answer) && /^(?:[A-Za-z]|\\cloze)/.test(text.slice(macro.end)))
        answer += " ";
    return answer;
}

/** Preserve spaces the author typed, including between adjacent TeX braces.
 * Only undo separators that the exporter had to add to the original argument. */
function withoutPadding(original: string, exported: string, edited: string): string {
    if (original === exported) return edited;
    if (edited === exported) return original;
    let value = edited;
    if (exported.startsWith(" ") && !original.startsWith(" ")) value = value.replace(/^ /, "");
    if (exported.endsWith(" ") && !original.endsWith(" ")) value = value.replace(/ $/, "");
    const closings = original.match(/} *(?=})/g) ?? [];
    // If the edit changed how groups nest, the old gaps no longer identify the new ones.
    if (closings.length !== (value.match(/} +(?=})/g)?.length ?? 0)) return value;
    let index = 0;
    return value.replace(/} +(?=})/g, (gap) =>
        closings[index++] === "}" && gap === "} " ? "}" : gap,
    );
}

/** On a sync pull the existing note tells us which spaces were added for Anki.
 * Keep the received spelling if the macro moved or removing a space would
 * change the field on the next push. Standalone imports have no such evidence. */
export function restoreMathSpacing(original: string, edited: string): string {
    if (!original.includes("\\cloze")) return edited;
    const macros = (text: string) => tokenizeMathClozes(text).clozes.filter((m) => m.inMath);
    const before = macros(original);
    const after = macros(edited);
    if (before.length !== after.length) return edited;

    let result = "";
    let from = 0;
    for (const [index, macro] of after.entries()) {
        const prior = before[index];
        if (prior.seq !== null && prior.seq !== macro.seq) continue;
        const answer = withoutPadding(prior.answer, macroAnswer(original, prior), macro.answer);
        const hint = withoutPadding(prior.hint, clozeArgument(prior.hint), macro.hint);
        if (answer === macro.answer && hint === macro.hint) continue;
        if (
            macroAnswer(edited, { ...macro, answer }) !== macro.answer ||
            clozeArgument(hint) !== macro.hint
        )
            continue;
        result += edited.slice(from, macro.start) + asMathCloze({ text: answer, hint }, macro.seq);
        from = macro.end;
    }
    return result + edited.slice(from);
}

/**
 * Rewrites the cloze deletions of a card, written in any of the cloze patterns of the settings, as Anki clozes:
 * `{{c1::answer::hint}}`.
 *
 * The numbers follow the cards the plugin makes of the text, so an exported cloze note has the same cards. A cloze
 * that is asked on several cards (an overlapping cloze) is written with nested clozes, `{{c1::{{c2::answer}}}}`,
 * which every Anki since 2.1.56 shows right. The shorter `{{c1,2::answer}}` is only in the newest Anki versions:
 * Anki 25.9 shows it as text and makes no card for the second number. Anki cannot hide a cloze on some cards and
 * only show it on others, so that part of an overlapping cloze is lost.
 *
 * @returns The text with Anki clozes, or null when the text is not a cloze note under these patterns.
 */
export function convertClozesToAnki(
    text: string,
    patterns: string[],
    latexClozes = false,
): string | null {
    // Use the review parser's masked source and pattern order, so a segment still refers to the
    // same deletion after export. Plain TeX groups must never count as curly-bracket clozes.
    const code = prepareCodeClozes(text, patterns, clozeTypeReader(latexClozes));
    const prose = code?.text ?? text;
    const read = code?.patterns ?? patterns;
    const math = latexClozes ? prepareMathClozes(prose, read, true) : null;
    const source = math?.text ?? prose;
    const all = math?.patterns ?? read;
    let note;
    let compiled: ClozePattern[];
    try {
        note = new ClozeCrafter(all).createClozeNote(source);
        compiled = all.map((pattern) => new ClozePattern(pattern));
    } catch {
        return null;
    }
    if (note === null) return null;

    const type = note.clozeType;
    let result = source;
    let simpleNumber = 0;
    for (const pattern of compiled) {
        const regex = pattern.getClozeRegex(type);
        for (let match = regex.exec(source); match !== null; match = regex.exec(source)) {
            let numbers: number[];
            if (type === ClozeTypeEnum.SIMPLE) {
                // Text without numbers: each cloze is the next card, in the order the plugin finds them
                numbers = [++simpleNumber];
            } else if (type === ClozeTypeEnum.CLASSIC) {
                numbers = [Number(match.seq)];
            } else {
                numbers = Array.from(String(match.seq)).flatMap((action, index) =>
                    action === "a" ? [index + 1] : [],
                );
            }
            const macro = math && mathClozeOf(math.clozes, match.answer);
            const answer = macro ? macroAnswer(prose, macro) : match.answer;
            const clue = macro ? clozeArgument(macro.hint) : match.hint;
            const hint = clue ? `::${clue}` : "";
            // The innermost cloze holds the answer and the hint, the others wrap it
            const replacement = numbers.reduceRight(
                (inner, number, index) =>
                    index === numbers.length - 1
                        ? `{{c${number}::${inner}${hint}}}`
                        : `{{c${number}::${inner}}}`,
                answer,
            );
            // A function, so that `$` in the text is not read as a replacement pattern
            result = result.replace(match.raw, () => replacement);
        }
    }
    if (math) result = restoreMathClozes(math.restore(result), math.clozes);
    return code?.restore(result) ?? result;
}
