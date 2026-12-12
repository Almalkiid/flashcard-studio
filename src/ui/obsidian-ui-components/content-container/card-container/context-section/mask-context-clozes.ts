import { ClozePattern } from "clozecraft/dist/implementation/ClozePattern";
import { ClozeTypesPriority } from "clozecraft/dist/implementation/ClozeTypeEnum";

import { tokenizeMathClozes } from "src/math/math-cloze";

const MASK = "[...]";

interface Span {
    start: number;
    end: number;
}

/** Every cloze of one pattern in the text, of each cloze kind; a pattern clozecraft cannot read gives none. */
function patternSpans(text: string, raw: string): Span[] {
    let pattern: ClozePattern;
    try {
        pattern = new ClozePattern(raw);
    } catch {
        return [];
    }
    return ClozeTypesPriority.flatMap((type) => {
        const regex = new RegExp(pattern.getClozeRegex(type).regex.source, "g");
        return Array.from(text.matchAll(regex), (m) => ({
            start: m.index,
            end: m.index + m[0].length,
        }));
    });
}

/**
 * A heading with each cloze answer replaced by [...], for the question side of a cloze card. Ported from the Spaced
 * Repetition plugin (pull request 1684): every configured pattern, matches taken in order and never overlapping. With
 * `latexClozes` on, `\cloze{...}` inside math is masked too.
 */
export function maskContextClozes(
    heading: string,
    patterns: string[],
    latexClozes: boolean,
): string {
    const spans = patterns.flatMap((raw) => patternSpans(heading, raw));
    if (latexClozes) {
        for (const cloze of tokenizeMathClozes(heading).clozes) {
            if (cloze.inMath) spans.push({ start: cloze.start, end: cloze.end });
        }
    }
    if (spans.length === 0) return heading;
    spans.sort((a, b) => a.start - b.start || b.end - a.end);

    let result = "";
    let end = 0;
    for (const span of spans) {
        // A cloze that starts inside the one already hidden: hide the rest of it too, so none of its answer shows
        if (span.start < end) {
            end = Math.max(end, span.end);
            continue;
        }
        result += heading.slice(end, span.start) + MASK;
        end = span.end;
    }
    return result + heading.slice(end);
}
