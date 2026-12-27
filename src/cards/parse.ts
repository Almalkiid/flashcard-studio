import { ClozeCrafter } from "clozecraft";

import {
    CODE_CLOZE_LANG,
    codeClozeCount,
    codeOfBlocks,
    fencesOf,
    readsCodeAsText,
    withCodeAsText,
} from "src/cards/code-cloze";
import { parseCommentMeta } from "src/data/card-meta";
import { CardType } from "src/data/data-structures/card/question";
import {
    isBlockquoteLine,
    isCompleteCalloutCard,
    normalizeCalloutTypes,
    parseCalloutHeader,
} from "src/data/data-structures/card/questions/callout-card";
import { CARD_METADATA_CALLOUT } from "src/data/formats";
import { StudioSettings } from "src/data/settings-model";
import { readDeckLine } from "src/import-export/guid-comment";
import { clozeTypeReader, containsMathCloze, createClozeNote } from "src/math/math-cloze";
import { splitMath } from "src/math/math-spans";
import { FenceSpan, scanImageClozeFences } from "src/occlusion/image-cloze-block";
import {
    closingFenceLine,
    isOcclusionFenceStart,
    parseOcclusionBlock,
} from "src/occlusion/occlusion-block";

export let debugParser = false;

export function setDebugParser(value: boolean): void {
    debugParser = value;
}

export interface ParserOptions {
    singleLineCardSeparator: string;
    singleLineReversedCardSeparator: string;
    multilineCardSeparator: string;
    multilineReversedCardSeparator: string;
    multilineCardEndMarker: string;
    clozePatterns: string[];
    multilineCardStartMarker?: string;
    calloutCardTypes?: string[];
    atomicClozes?: boolean;
    latexClozes?: boolean;
}

export class ParsedQuestionInfo {
    /**
     * Set when the question's text has a flashcards block in it that is none in the note (see `withCodeAsText`): the
     * text alone does not show it, so whatever reads the text again has to be told, with `settingsFor`.
     */
    codeIsText?: true;

    constructor(
        public cardType: CardType,
        public text: string,
        public firstLineNum: number,
        public lastLineNum: number,
    ) {}

    isQuestionLineNum(lineNum: number): boolean {
        return this.firstLineNum <= lineNum && lineNum <= this.lastLineNum;
    }
}

/** The settings to read a question's text with: the question knows what of it is code (`codeIsText`). */
export function settingsFor(
    question: Pick<ParsedQuestionInfo, "codeIsText"> | undefined,
    settings: StudioSettings,
): StudioSettings {
    return question?.codeIsText === true ? withCodeAsText(settings) : settings;
}

export function parserOptionsFromSettings(settings: StudioSettings): ParserOptions {
    return {
        singleLineCardSeparator: settings.singleLineCardSeparator,
        singleLineReversedCardSeparator: settings.singleLineReversedCardSeparator,
        multilineCardSeparator: settings.multilineCardSeparator,
        multilineReversedCardSeparator: settings.multilineReversedCardSeparator,
        multilineCardEndMarker: settings.multilineCardEndMarker,
        clozePatterns: settings.clozePatterns,
        multilineCardStartMarker: settings.multilineCardStartMarker,
        calloutCardTypes: settings.calloutCardTypes,
        atomicClozes: settings.atomicClozes,
        latexClozes: settings.latexClozes,
    };
}

function endsWithScheduleComment(text: string): boolean {
    return /<!--SR:.+-->(?:\s+\^[a-zA-Z0-9-]+)?\s*$/.test(text.slice(text.lastIndexOf("\n") + 1));
}

function countDisplayMathDelimiters(line: string): number {
    let count = 0;
    for (let index = 0; index < line.length - 1; index++) {
        if (line[index] === "\\") index++;
        else if (line[index] === "$" && line[index + 1] === "$") {
            count++;
            index++;
        }
    }
    return count;
}

/** The fence a line opens, as the parser reads it (at the start of the line, three or more of one character), or null. */
export function openingFence(line: string): string | null {
    if (!line.startsWith("```") && !line.startsWith("~~~")) return null;
    return /^(`+|~+)/.exec(line)?.[1] ?? null;
}

/** Whether a line ends the fenced block that `fence` opened, as the parser reads it. */
export function closesFence(line: string, fence: string): boolean {
    return line.startsWith(fence);
}

function separatorOutsideInlineCode(line: string, separator: string): boolean {
    if (!separator) return false;
    const at = line.indexOf(separator);
    if (at < 0) return false;
    const before = line.slice(0, at).split("`").length - 1;
    const after = line.slice(at + separator.length).split("`").length - 1;
    return !(before % 2 === 1 && after % 2 === 1);
}

function hasEmptyMultilineAnswer(text: string, separator: string): boolean {
    const lines = text.split("\n");
    const divider = lines.findIndex((line) => line.trim() === separator);
    return divider >= 0 && lines.slice(divider + 1).every((line) => line.trim() === "");
}

/** Parse note text into question-sized source slices. This deliberately preserves legacy syntax quirks. */
export function parse(text: string, options: ParserOptions): ParsedQuestionInfo[] {
    if (debugParser) console.debug("Text to parse:\n<<<" + text + ">>>");
    const cards = parseWithCode(text.replace(/\r\n/g, "\n").split("\n"), options);
    if (debugParser) console.debug("Parsed cards:\n", cards);
    return cards;
}

/**
 * Reads a note with its flashcards blocks, and checks the outcome against the reading without them, which is how the
 * note was read before there were any. Every schedule that had a card then has the same one now; a note where that
 * cannot be is read as it was.
 */
function parseWithCode(lines: string[], options: ParserOptions): ParsedQuestionInfo[] {
    const before = () => parseLines(lines, withCodeAsText(options), false).cards;
    const mayHaveBlocks =
        !readsCodeAsText(options.clozePatterns) &&
        lines.some((line) => line.includes(CODE_CLOZE_LANG));
    const blocks = mayHaveBlocks ? fencesOf(lines).blocks : [];
    if (blocks.length === 0) return parseLines(lines, options, false).cards;

    // A question that a grade can write: the note has its text as it was read
    const earlier = before().filter(({ text, lastLineNum }) => {
        const first = lastLineNum + 1 - text.split("\n").length;
        // A line of a block's code that was read as a card because the fence above it was not seen to close, such as
        // `{{c1::a}}` with its `::`. Without a comment it has no history to keep
        const isCode = blocks.some(({ open, close }) => open < first && first <= close);
        if (isCode && !text.includes("<!--SR:")) return false;
        const inNote = lines.slice(Math.max(0, first), lastLineNum + 1);
        return inNote.map((line) => line.trimEnd()).join("\n") === trimLines(text);
    });
    const asBefore = withCodeAsText(options).clozePatterns;
    const typeOf = clozeTypeReader(options.latexClozes === true);
    // The line of the comment a question reads its schedules from, or -1
    const commentLine = ({ text, lastLineNum }: ParsedQuestionInfo) => {
        const at = text.split("\n").findIndex((line) => line.includes("<!--SR:"));
        return at < 0 ? -1 : lastLineNum + 1 - text.split("\n").length + at;
    };
    // Whether a question has the cards another one had, in the same places: it is the same text, or a part of it with
    // nothing that made a card before it, and the clozes in it are still of the kind that counted
    const hasCardsOf = (is: ParsedQuestionInfo, was: ParsedQuestionInfo) => {
        // Clozes in code beside an image cloze make it a cloze question, with the picture's cards as they were
        const sameKind =
            is.cardType === was.cardType ||
            (was.cardType === CardType.ImageCloze && is.cardType === CardType.Cloze);
        if (!sameKind || commentLine(is) !== commentLine(was)) return false;
        const [now, then] = [trimLines(is.text), trimLines(was.text)];
        if (now === then) return is.lastLineNum === was.lastLineNum;
        const from = then.indexOf(now);
        return (
            was.cardType === CardType.Cloze &&
            is.lastLineNum >= was.firstLineNum &&
            is.lastLineNum <= was.lastLineNum &&
            from >= 0 &&
            typeOf(then.slice(0, from), asBefore) === null &&
            typeOf(now, asBefore) === typeOf(then, asBefore)
        );
    };
    // Also those without a comment: what a note's blocks are is not to change with the first answer
    const keeps = (cards: ParsedQuestionInfo[]) => {
        // Nearly all are the same in both readings: only the others are looked for among all cards
        const key = ({ cardType, lastLineNum, text }: ParsedQuestionInfo) =>
            `${cardType} ${lastLineNum} ${text}`;
        const same = new Set(cards.map(key));
        return earlier.every(
            (was) => same.has(key(was)) || cards.some((is) => hasCardsOf(is, was)),
        );
    };
    // An ordinary block that is closed by an indented fence ran on to the next fence, and took a flashcards block with
    // it. It ends where it ends in Obsidian only when that takes no card away
    const inStep = parseLines(lines, options, true);
    if (inStep.endedEarlier && keeps(inStep.cards)) return inStep.cards;
    const cards = inStep.endedEarlier ? parseLines(lines, options, false).cards : inStep.cards;
    return keeps(cards) ? cards : markCodeAsText(lines, before(), []);
}

const trimLines = (text: string): string =>
    text
        .split("\n")
        .map((line) => line.trimEnd())
        .join("\n")
        .trimEnd();

/**
 * Marks the questions whose text shows other flashcards blocks than the note has there. The blocks of the note that are
 * in a question are the last ones on its lines: a one-line card before it can leave its first line too early.
 */
function markCodeAsText(
    lines: string[],
    cards: ParsedQuestionInfo[],
    blocks: { open: number; close: number }[],
): ParsedQuestionInfo[] {
    for (const card of cards) {
        const inText = codeOfBlocks(card.text);
        const inNote = blocks
            .filter(({ open, close }) => open >= card.firstLineNum && close <= card.lastLineNum)
            .map(({ open, close }) => lines.slice(open + 1, close).join("\n"));
        const same =
            inNote.length >= inText.length &&
            inText.every((code, at) => code === inNote[inNote.length - inText.length + at]);
        if (!same) card.codeIsText = true;
    }
    return cards;
}

/** @param endEarlier - End an ordinary block at its indented closing fence where a flashcards block comes after it. */
function parseLines(
    lines: string[],
    options: ParserOptions,
    endEarlier: boolean,
): { cards: ParsedQuestionInfo[]; endedEarlier: boolean } {
    let endedEarlier = false;
    // Image cloze blocks first. What is inside one is never read as a card, a cloze or math: every stage that looks
    // for syntax reads `read`, where the content of each block line is one private-use character (its indent and quote
    // markers kept, so quotes and callouts end where they did, and no blank line cuts a paragraph). Card text is
    // always taken from `lines`. A note without a block reads `lines` itself, exactly as before.
    const spans = scanImageClozeFences(lines);
    const spanAt = new Map<number, FenceSpan>(spans.map((span) => [span.open, span]));
    const read = spans.length === 0 ? lines : maskImageClozeLines(lines, spans);
    const cards: ParsedQuestionInfo[] = [];
    const startMarker = options.multilineCardStartMarker ?? "";
    const endMarker = options.multilineCardEndMarker ?? "";
    const calloutTypes = normalizeCalloutTypes(options.calloutCardTypes);
    const inline = [
        { separator: options.singleLineCardSeparator, type: CardType.SingleLineBasic },
        { separator: options.singleLineReversedCardSeparator, type: CardType.SingleLineReversed },
    ].sort((left, right) => right.separator.length - left.separator.length);
    const clozecrafter = new ClozeCrafter(options.clozePatterns);

    let inRegion = false;
    let cardType: CardType | null = null;
    let cardText = "";
    let firstLine = 0;
    const regionsOnly = () => startMarker.length > 0 && !inRegion;
    // The text so far has a flashcards block with clozes and nothing that makes it another card: it is a cloze question,
    // unless a card that the lines below always made comes first. That card is not the block's, nor is its schedule
    let hasCode = false;
    const append = (line: string) => {
        cardText += (cardText.length > 0 ? "\n" : "") + line.trimEnd();
    };
    const finish = (lastLine: number) => {
        if (cardType === null && hasCode) cardType = CardType.Cloze;
        hasCode = false;
        if (
            cardType !== null &&
            !(
                (cardType === CardType.MultiLineBasic &&
                    hasEmptyMultilineAnswer(cardText, options.multilineCardSeparator)) ||
                (cardType === CardType.MultiLineReversed &&
                    hasEmptyMultilineAnswer(cardText, options.multilineReversedCardSeparator))
            )
        ) {
            cards.push(new ParsedQuestionInfo(cardType, cardText.trimEnd(), firstLine, lastLine));
        }
        cardType = null;
        cardText = "";
    };
    const pickup = (from: number, source: string): [string, number] => {
        let last = from;
        if (read[from + 1]?.startsWith("<!--SR:"))
            return [source + "\n" + lines[from + 1], from + 1];
        if (read[from + 1]?.startsWith(CARD_METADATA_CALLOUT)) {
            let result = source;
            for (let at = from + 1; at < lines.length && read[at].trim() !== ""; at++) {
                result += "\n" + lines[at];
                if (read[at].includes("<!--SR:")) return [result, at];
            }
        }
        return [source, last];
    };
    const endsParagraph = (line: string) => {
        const trimmed = line.trim();
        return (
            trimmed.length === 0 ||
            (endMarker.length > 0 && trimmed === endMarker) ||
            (startMarker.length > 0 && trimmed === startMarker)
        );
    };
    const textOnlyLines: string[] = options.latexClozes ? [] : read;
    if (options.latexClozes) {
        for (let start = 0; start < lines.length;) {
            let end = start;
            while (end + 1 < lines.length && !endsParagraph(read[end + 1])) end++;
            textOnlyLines.push(
                ...splitMath(read.slice(start, end + 1).join("\n")).textOnly.split("\n"),
            );
            start = end + 1;
        }
    }
    const isClozeLine = (at: number) =>
        clozecrafter.isClozeNote(textOnlyLines[at]) ||
        (options.latexClozes === true && containsMathCloze(read[at]));
    // The flashcards blocks (#104), by the line they open on: where each closes (-1 for never) and how many cards it
    // makes. One inside another block or an HTML comment is an example, and is not among them
    const fences = readsCodeAsText(options.clozePatterns)
        ? { blocks: [], ordinary: [] }
        : fencesOf(read);
    const codeBlocks = new Map(
        fences.blocks.map(({ open, close }) => {
            const code = lines.slice(open + 1, Math.max(open + 1, close)).join("\n");
            const cards = close < 0 ? 0 : codeClozeCount(code, options.clozePatterns);
            return [open, { open, close, cards }] as const;
        }),
    );
    const codeBlockAt = (open: number) => {
        const block = codeBlocks.get(open);
        return block !== undefined && block.cards > 0 ? block : null;
    };
    // With one line per cloze, a block in the paragraph of a cloze line is text, whatever comments are there: where a
    // comment stands decides if the paragraph is one card, which reads the first comment in it for its own. An answer
    // that adds a comment would hand a block's schedule to the line, or the line's to a block. A blank line parts them
    const leaveBlocksOfClozeLines = () => {
        const fenceAt = new Map(
            [...fences.blocks, ...fences.ordinary]
                .filter(({ open }) => openingFence(read[open]) !== null)
                .map((fence) => [fence.open, fence]),
        );
        let hasClozeLine = false;
        let blocks: number[] = [];
        const endParagraph = () => {
            if (hasClozeLine) for (const open of blocks) codeBlocks.delete(open);
            hasClozeLine = false;
            blocks = [];
        };
        for (let line = 0; line < lines.length; line++) {
            const fence = fenceAt.get(line);
            if (fence?.close === -1) break;
            if (fence !== undefined) {
                if (codeBlocks.has(line)) blocks.push(line);
                line = fence.close;
            } else if (endsParagraph(read[line])) endParagraph();
            else hasClozeLine ||= isClozeLine(line);
        }
        endParagraph();
    };
    if (options.atomicClozes && !startMarker) leaveBlocksOfClozeLines();
    // What atomic clozes need to know of the paragraph around a line, worked out for every line in one pass the first
    // time it is asked for: reading the paragraph again for each of its cloze lines is quadratic in a long list.
    // `last` is the last line of the line's paragraph, `openBefore` the line of a display math block that is still
    // open above it in its paragraph (-1 for none)
    let paragraphs: { last: number[]; openBefore: number[] } | null = null;
    const paragraphInfo = () => {
        if (paragraphs !== null) return paragraphs;
        // The code of a flashcards block is in no paragraph: a `$$` in it opens no math
        const inCode = new Set<number>();
        for (const { open, close } of codeBlocks.values())
            for (let line = open; line <= close; line++) inCode.add(line);
        const ends = (line: number) => inCode.has(line) || endsParagraph(read[line]);
        const last = new Array<number>(lines.length);
        for (let line = lines.length - 1; line >= 0; line--) {
            last[line] = line + 1 < lines.length && !ends(line + 1) ? last[line + 1] : line;
        }
        const openBefore = new Array<number>(lines.length);
        for (let line = 0; line < lines.length; line++) {
            let opener = -1;
            if (line > 0 && !ends(line - 1)) {
                opener = openBefore[line - 1];
                for (let count = countDisplayMathDelimiters(read[line - 1]); count > 0; count--)
                    opener = opener === -1 ? line - 1 : -1;
            }
            openBefore[line] = opener;
        }
        paragraphs = { last, openBefore };
        return paragraphs;
    };
    const atomicRange = (at: number): [number, number] | null => {
        const { last, openBefore } = paragraphInfo();
        const end = last[at];
        let opener = openBefore[at];
        const start = opener === -1 ? at : opener;
        for (let count = countDisplayMathDelimiters(read[at]); count > 0; count--)
            opener = opener === -1 ? at : -1;
        if (opener === -1) return [start, at];
        for (let line = at + 1; line <= end; line++)
            if (countDisplayMathDelimiters(read[line]) % 2 === 1) return [start, line];
        return null;
    };
    const atomicCardStart = (last: number) => {
        if (countDisplayMathDelimiters(read[last]) % 2 === 1)
            for (let line = last - 1; line >= 0 && !endsParagraph(read[line]); line--)
                if (countDisplayMathDelimiters(read[line]) % 2 === 1) return line;
        return last;
    };
    // The last line of a block that is a card of its own: the line after it when that holds the block's schedules
    const endOfCodeCard = (close: number) =>
        read[close + 1]?.startsWith("<!--SR:") ? close + 1 : close;
    // Whether a line keeps the paragraph it is in one card: a multi-line separator, or a schedule comment that is not
    // the atomic cloze's above it (no cloze there, or more entries than it has cards). It depends on the line only
    const keepsParagraph = (line: number) => {
        const trimmed = read[line].trim();
        if (
            trimmed === options.multilineCardSeparator ||
            trimmed === options.multilineReversedCardSeparator
        )
            return true;
        // A paragraph with an image cloze block is one question: its text and its masks share card numbers
        if (spanAt.get(line)?.leftEdge === true) return true;
        if (!read[line].startsWith("<!--SR:")) return false;
        const first = atomicCardStart(line - 1);
        const cardsInAtomic =
            createClozeNote(
                read.slice(first, line).join("\n"),
                options.clozePatterns,
                options.latexClozes === true,
                { asking: () => "", showingAnswer: () => "", hiding: () => "" },
            ).note?.numCards ?? 0;
        return (
            !read.slice(first, line).some((_value, at) => isClozeLine(first + at)) ||
            cardsInAtomic < parseCommentMeta(lines[line]).length
        );
    };
    // For a line, the first line from it to the end of its paragraph that keeps the paragraph one card (-1 for none).
    // Every cloze line of a paragraph asks about the lines below it, so each line is looked at once and remembered
    const keeperFrom = new Map<number, number>();
    const mustStayParagraph = (end: number) => {
        const seen: number[] = [];
        let keeper = -1;
        for (let line = end + 1; line < lines.length && !endsParagraph(read[line]); line++) {
            const known = keeperFrom.get(line);
            if (known !== undefined) {
                keeper = known;
                break;
            }
            seen.push(line);
            // A flashcards block is a card of its own, and what is in it is code
            const block = codeBlockAt(line);
            if (block !== null) {
                line = endOfCodeCard(block.close);
                continue;
            }
            if (keepsParagraph(line)) {
                keeper = line;
                break;
            }
        }
        for (const line of seen) keeperFrom.set(line, keeper);
        return keeper !== -1;
    };

    // Whether a line below a block, in its paragraph, makes it all one card: a multi-line separator or an image cloze
    const isInUnsplitParagraph = (end: number) => {
        for (let line = end + 1; line < lines.length && !endsParagraph(read[line]); line++) {
            const block = codeBlockAt(line);
            if (block !== null) line = endOfCodeCard(block.close);
            else if (!read[line].startsWith("<!--SR:") && keepsParagraph(line)) return true;
        }
        return false;
    };

    // Whether the paragraph goes on below a line with what always made it one question with the lines above
    const isJoinedFromBelow = (at: number) => {
        for (let line = at + 1; line < lines.length && !endsParagraph(read[line]); line++) {
            const block = codeBlocks.get(line);
            if (block !== undefined && block.close >= 0) line = block.close;
            else if (
                isClozeLine(line) ||
                (!read[line].startsWith("<!--SR:") && keepsParagraph(line))
            )
                return true;
        }
        return false;
    };

    // For the line that opens or closes an ordinary block, where the block ends, when the parser would run past that and
    // over the start of a flashcards block, or is in the question of one, which has to be found in the note as it is read;
    // null otherwise
    const endOfOrdinary = (line: number): number | null => {
        const fence = openingFence(read[line]);
        if (fence === null) return null;
        const block = fences.ordinary.find(({ open, close }) => open === line || close === line);
        if (block === undefined || !block.closed) return null;
        let close = line + 1;
        while (close < lines.length && !closesFence(read[close], fence)) close++;
        const runsOver = [...codeBlocks.keys()].some((open) => open > block.close && open <= close);
        return runsOver || hasCode ? block.close : null;
    };

    for (let index = 0; index < lines.length; index++) {
        const current = read[index];
        const trimmed = current.trim();
        const marker =
            (startMarker.length > 0 && trimmed === startMarker) ||
            (endMarker.length > 0 && trimmed === endMarker);
        if (marker) {
            finish(index - 1);
            const opens = startMarker.length > 0 && trimmed === startMarker;
            inRegion = opens && (startMarker !== endMarker || !inRegion);
            firstLine = index + 1;
            continue;
        }
        // A deck line with spaces before it is read as the note's deck line (line 2), so it is skipped as one too
        const indentedDeckLine =
            index === 1 && current !== current.trimStart() && readDeckLine(current) !== null;
        if ((current.startsWith("<!--") && !current.startsWith("<!--SR:")) || indentedDeckLine) {
            const hadText = cardText.length > 0;
            while (index < lines.length && !read[index].includes("-->")) index++;
            if (!hadText) firstLine = index + 1;
            continue;
        }
        if (inRegion && trimmed === "") {
            if (cardText) append("");
            else firstLine = index + 1;
            continue;
        }
        if (
            (trimmed === "" && endMarker.length === 0) ||
            (trimmed === "" && cardType === null) ||
            (endMarker.length > 0 && trimmed === endMarker) ||
            (trimmed === "" && cardType !== null && endsWithScheduleComment(cardText))
        ) {
            finish(index - 1);
            firstLine = index + 1;
            continue;
        }

        if (cardType === null && !inRegion && calloutTypes.length > 0) {
            const header = parseCalloutHeader(current);
            if (header && calloutTypes.includes(header.type.toLowerCase())) {
                let end = index;
                while (end + 1 < lines.length && isBlockquoteLine(read[end + 1])) end++;
                const block = read.slice(index, end + 1);
                const followedBySeparator =
                    read[end + 1]?.trim() === options.multilineCardSeparator ||
                    read[end + 1]?.trim() === options.multilineReversedCardSeparator;
                const hasInline = block.some((line) =>
                    inline.some(({ separator }) => separatorOutsideInlineCode(line, separator)),
                );
                const hasCloze = block.some((_line, at) => isClozeLine(index + at));
                if (
                    isCompleteCalloutCard(block) &&
                    !followedBySeparator &&
                    !hasInline &&
                    !hasCloze
                ) {
                    if (hasCode) finish(index - 1);
                    const [source, last] = pickup(
                        end,
                        lines
                            .slice(index, end + 1)
                            .map((line) => line.trimEnd())
                            .join("\n"),
                    );
                    cards.push(new ParsedQuestionInfo(CardType.Callout, source, index, last));
                    index = last;
                    firstLine = index + 1;
                    continue;
                }
            }
        }

        // An image cloze block: its lines are card text, never read. One at the left edge makes the paragraph an
        // image cloze question (a cloze question when it has text clozes); one that is never closed runs to the end of
        // the note, as Obsidian shows it, and makes no question
        const span = spanAt.get(index);
        if (span !== undefined) {
            if (span.leftEdge && !span.closed) {
                cardType = null;
                cardText = "";
                break;
            }
            for (let at = index; at <= span.close; at++) append(lines[at]);
            if (span.leftEdge && cardType === null && !regionsOnly())
                cardType = hasCode ? CardType.Cloze : CardType.ImageCloze;
            index = span.close;
            continue;
        }

        // A flashcards block (#104). One that is never closed runs to the end of the note, and makes no question
        if (codeBlocks.get(index)?.close === -1) {
            cardType = null;
            cardText = "";
            break;
        }
        const code = codeBlockAt(index);
        if (code !== null) {
            // The text above can begin inside an ordinary block, one that is indented: its lines are read for cards.
            // Without the line that opens it, the one that closes it would take in this block: the question starts
            // after it
            const start = index - (cardText.length > 0 ? cardText.split("\n").length : 0);
            const cut = fences.ordinary.find(
                ({ open, close }) => open < start && close >= start && close < index,
            );
            if (cut !== undefined && cardType === null) {
                cardText = "";
                hasCode = false;
                firstLine = cut.close + 1;
                for (let at = firstLine; at < index; at++) append(lines[at]);
            }
            // A schedule comment above the block is not its own: it is of a card that is gone, or of what was above
            if (cardType === null && !hasCode && !inRegion && !isJoinedFromBelow(code.close)) {
                const above = cardText.split("\n");
                const comment = above.map((line) => line.includes("<!--SR:")).lastIndexOf(true);
                if (comment >= 0) {
                    cardText = above.slice(comment + 1).join("\n");
                    firstLine = index - (above.length - 1 - comment);
                }
            }
            append(lines[index]);
            for (let at = index + 1; at < code.close; at++) cardText += "\n" + lines[at];
            append(lines[code.close]);
            index = code.close;
            if (regionsOnly()) continue;
            if (cardType === CardType.ImageCloze) cardType = CardType.Cloze;
            if (cardType !== null) continue;
            hasCode = true;
            if (
                options.atomicClozes &&
                !startMarker &&
                !isInUnsplitParagraph(endOfCodeCard(code.close))
            ) {
                const [source, last] = pickup(index, cardText);
                cardText = source;
                index = last;
                finish(last);
                firstLine = index + 1;
            }
            continue;
        }

        const fenceClose = isOcclusionFenceStart(current) ? closingFenceLine(lines, index) : -1;
        const occlusionClose =
            fenceClose >= 0 &&
            parseOcclusionBlock(lines.slice(index + 1, fenceClose).join("\n")) !== null
                ? fenceClose
                : -1;
        if (cardType === null && !inRegion && occlusionClose >= 0) {
            if (hasCode) finish(index - 1);
            const [source, last] = pickup(
                occlusionClose,
                lines
                    .slice(index, occlusionClose + 1)
                    .map((line) => line.trimEnd())
                    .join("\n"),
            );
            cards.push(new ParsedQuestionInfo(CardType.ImageOcclusion, source, index, last));
            index = last;
            firstLine = index + 1;
            continue;
        }

        // The indented fence that closes an ordinary block: it is not the start of another
        const closing = endEarlier ? endOfOrdinary(index) : null;
        const hasEarlierLine = cardText.length > 0;
        const textAbove = cardText;
        append(lines[index]);
        if (cardType === null) {
            const match = inline.find(({ separator }) =>
                separatorOutsideInlineCode(current, separator),
            );
            if (match) cardType = match.type;
        }
        if (cardType === CardType.SingleLineBasic || cardType === CardType.SingleLineReversed) {
            if (hasCode) {
                const type = cardType;
                cardType = null;
                cardText = textAbove;
                finish(index - 1);
                cardType = type;
            }
            let source: string;
            let last: number;
            [source, last] = pickup(index, lines[index]);
            cards.push(new ParsedQuestionInfo(cardType, source, index, last));
            index = last;
            cardType = null;
            cardText = "";
            continue;
        }
        // The schedule comment of flashcards blocks is where their question ends: a block right below is another one
        if (
            hasCode &&
            cardType === null &&
            !inRegion &&
            endsWithScheduleComment(cardText) &&
            !isClozeLine(index) &&
            !isJoinedFromBelow(index)
        ) {
            finish(index);
            firstLine = index + 1;
            continue;
        }
        if (trimmed === options.multilineCardSeparator && !regionsOnly() && hasEarlierLine)
            cardType = CardType.MultiLineBasic;
        else if (
            trimmed === options.multilineReversedCardSeparator &&
            !regionsOnly() &&
            hasEarlierLine
        )
            cardType = CardType.MultiLineReversed;
        else if (
            (current.startsWith("```") || current.startsWith("~~~")) &&
            !(isOcclusionFenceStart(current) && fenceClose === -1)
        ) {
            if (closing !== null) {
                endedEarlier = true;
                for (let at = index + 1; at <= closing; at++) append(lines[at]);
                index = closing;
                continue;
            }
            const fence = openingFence(current) ?? "";
            let close = index + 1;
            while (close < lines.length && !closesFence(read[close], fence)) {
                cardText += "\n" + lines[close];
                close++;
            }
            cardText += "\n" + fence;
            index = close < lines.length ? close : lines.length - 1;
        } else if (
            (cardType === null || cardType === CardType.ImageCloze) &&
            isClozeLine(index) &&
            !regionsOnly()
        ) {
            // A cloze line in a paragraph that already has an image cloze block joins it, unsplit
            const atomic =
                options.atomicClozes && !startMarker && cardType === null
                    ? atomicRange(index)
                    : null;
            if (atomic !== null && !mustStayParagraph(atomic[1])) {
                const [start, end] = atomic;
                if (hasCode) {
                    cardText = textAbove;
                    finish(index - 1);
                }
                const [source, last] = pickup(
                    end,
                    lines
                        .slice(start, end + 1)
                        .map((line) => line.trimEnd())
                        .join("\n"),
                );
                cards.push(new ParsedQuestionInfo(CardType.Cloze, source, start, last));
                index = last;
                cardText = "";
                firstLine = index + 1;
            } else cardType = CardType.Cloze;
        }
    }
    if ((cardType !== null || hasCode) && cardText) finish(lines.length - 1);
    const blocks = [...codeBlocks.values()].filter(({ close }) => close >= 0);
    return { cards: markCodeAsText(lines, cards, blocks), endedEarlier };
}

/** The lines with the content of every image cloze block line turned into one private-use character, its lead kept. */
function maskImageClozeLines(lines: string[], spans: FenceSpan[]): string[] {
    const masked = [...lines];
    for (const span of spans)
        for (let at = span.open; at <= span.close; at++) {
            const lead = /^\s*(?:>\s*)*/.exec(lines[at])?.[0] ?? "";
            masked[at] = lead + "\uE1FF";
        }
    return masked;
}
