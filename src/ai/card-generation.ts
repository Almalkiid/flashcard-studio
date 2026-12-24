import { ClozeCrafter, IClozeFormatter } from "clozecraft";

import { AiError } from "src/ai/ai-provider";
import { CardFrontBackUtil } from "src/cards/expand";
import { closesFence, openingFence, parse, parserOptionsFromSettings } from "src/cards/parse";
import { CardType } from "src/data/data-structures/card/question";
import type { StudioSettings } from "src/data/settings-model";
import { t } from "src/lang/translate";
import { scanImageClozeFences } from "src/occlusion/image-cloze-block";

/*
 * The parts of "Generate cards with AI" that are plain text handling: the prompt, reading the model's reply, and
 * writing cards in the note's own syntax. The model returns structured JSON and this code writes the syntax, so a
 * card is never malformed because a model forgot a separator.
 */

export type GeneratedKind = "basic" | "reversed" | "cloze" | "choice";

export interface GeneratedCard {
    kind: GeneratedKind;
    front: string;
    back: string;
    options?: { text: string; correct: boolean }[];
    explanation?: string;
}

export interface GenerationOptions {
    count: number;
    kinds: GeneratedKind[];
    instructions: string;
    sourceText: string;
    noteTitle: string;
    /** Ask for cards from every part of the text: `count` is then the most there may be. */
    coverAll?: boolean;
    /** The name of the language to write in, listed or typed; the note's own language when left out. */
    language?: string;
}

type SyntaxSettings = Pick<
    StudioSettings,
    | "singleLineCardSeparator"
    | "singleLineReversedCardSeparator"
    | "multilineCardSeparator"
    | "multilineReversedCardSeparator"
    | "multilineCardEndMarker"
    | "clozePatterns"
>;

const SCHEDULE_COMMENT = /[ \t]*<!--SR:.*?-->/g;
/** A schedule comment that is not closed on its line: everything from it to the end of the line goes. */
const OPEN_SCHEDULE_COMMENT = /[ \t]*<!--SR:.*$/;
/** An HTML or Obsidian comment on one line, which a note does not show. */
const HIDDEN_COMMENT = /<!--.*?-->|%%.*?%%/g;
const CLOZE_MARKER = /\{\{\s*[^{}\s][^{}]*\}\}/;
/** `{{answer}}`, also as a model may write it with Anki's numbering: `{{c1::answer}}`. */
const CLOZE_MARKERS = /\{\{\s*(?:c\d+::)?\s*([^{}]*?)\s*\}\}/g;
/** How many characters of a reply the JSON search may look at: a few times its length, and never less than this. */
const SCAN_BUDGET_MIN = 1_000_000;
const SCAN_BUDGET_PER_CHAR = 8;

/** The note without a leading `---` frontmatter block. */
export function stripFrontmatter(text: string): string {
    const match = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    return match === null ? text : text.slice(match[0].length);
}

/**
 * The text without `<!--SR:...-->` scheduling comments, which mean nothing to a model, and which a model must not be
 * able to plant in a note: a comment that is not closed on its line goes too, from its start to the end of the line.
 * A line that held only the comment goes with it.
 */
export function stripScheduleComments(text: string): string {
    return text
        .split("\n")
        .flatMap((line) => {
            if (!line.includes("<!--SR:")) return [line];
            const stripped = line.replace(SCHEDULE_COMMENT, "").replace(OPEN_SCHEDULE_COMMENT, "");
            return stripped.trim() === "" ? [] : [stripped];
        })
        .join("\n");
}

// MARK: prompt

export { buildGenerationPrompt } from "src/ai/card-prompt";

// MARK: reading the reply

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One field, without schedule comments, blank lines and trailing spaces (a blank line would end a card). */
function tidy(text: string): string {
    return stripScheduleComments(text.replace(/\r\n?/g, "\n"))
        .split("\n")
        .map((line) => line.trimEnd())
        .filter((line) => line !== "")
        .join("\n")
        .trim();
}

function oneLine(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}

function readKind(value: unknown): GeneratedKind | null {
    if (value === undefined || value === null) return "basic";
    if (typeof value !== "string") return null;
    switch (value.toLowerCase().replace(/[^a-z]/g, "")) {
        case "basic":
        case "qa":
            return "basic";
        case "reversed":
        case "reverse":
            return "reversed";
        case "cloze":
            return "cloze";
        case "choice":
        case "multiplechoice":
        case "mcq":
            return "choice";
        default:
            return null;
    }
}

/**
 * The options of a choice card, or null when any of them has no text or does not say whether it is right. Leaving one
 * out, or taking it for a wrong one, would change the answer key.
 */
function readOptions(value: unknown): { text: string; correct: boolean }[] | null {
    if (!Array.isArray(value)) return null;
    const options: { text: string; correct: boolean }[] = [];
    for (const item of value) {
        if (!isRecord(item) || typeof item.text !== "string") return null;
        const text = oneLine(stripScheduleComments(item.text));
        // An option that is only a comment would be shown blank
        if (text.replace(HIDDEN_COMMENT, "").trim() === "") return null;
        if (typeof item.correct !== "boolean") return null;
        options.push({ text, correct: item.correct });
    }
    return options;
}

/**
 * A card from an object of unknown shape, or null when it is not a usable card. Also used on what the person
 * edited in the preview, so a card is checked the same way wherever it comes from.
 */
export function readGeneratedCard(raw: unknown): GeneratedCard | null {
    if (!isRecord(raw)) return null;
    const kind = readKind(raw.kind);
    if (kind === null || typeof raw.front !== "string") return null;
    if (raw.back !== undefined && raw.back !== null && typeof raw.back !== "string") return null;

    const front = tidy(raw.front);
    const back = typeof raw.back === "string" ? tidy(raw.back) : "";
    if (front === "") return null;

    if (kind === "basic" || kind === "reversed") {
        return back === "" ? null : { kind, front, back };
    }
    if (kind === "cloze") {
        return CLOZE_MARKER.test(front) ? { kind, front, back } : null;
    }

    const options = readOptions(raw.options);
    if (options === null || options.length < 2 || !options.some((option) => option.correct))
        return null;
    const card: GeneratedCard = { kind, front, back: "", options };
    const explanation = typeof raw.explanation === "string" ? tidy(raw.explanation) : "";
    if (explanation !== "") card.explanation = explanation;
    return card;
}

/**
 * The index of the bracket that closes the one at `start`, knowing about JSON strings; -1 when it never closes, or
 * when the shared budget of characters to look at is used up. The budget keeps the search linear in the size of the
 * reply: a looping model can write thousands of openers that never close, and looking for the end of each one from
 * the start would take minutes.
 */
function closingIndex(text: string, start: number, budget: { left: number }): number {
    const expected: string[] = [];
    let inString = false;
    for (let i = start; i < text.length; i++) {
        if (--budget.left < 0) return -1;
        const char = text[i];
        if (inString) {
            if (char === "\\") i++;
            else if (char === '"') inString = false;
        } else if (char === '"') {
            inString = true;
        } else if (char === "{") {
            expected.push("}");
        } else if (char === "[") {
            expected.push("]");
        } else if (char === "}" || char === "]") {
            if (expected.pop() !== char) return -1;
            if (expected.length === 0) return i;
        }
    }
    return -1;
}

function parseJson(text: string): { value: unknown } | null {
    try {
        return { value: JSON.parse(text) as unknown };
    } catch {
        return null;
    }
}

function validCards(items: unknown[]): GeneratedCard[] {
    return items.map(readGeneratedCard).filter((card): card is GeneratedCard => card !== null);
}

/** The cards in a model's reply, and how many more it held that were not usable. */
export interface GeneratedReply {
    cards: GeneratedCard[];
    dropped: number;
}

/** The usable cards in a model's reply (see readGeneratedReply). */
export function parseGeneratedCards(text: string): GeneratedCard[] {
    return readGeneratedReply(text).cards;
}

/**
 * The cards in a model's reply. The reply may have prose or code fences around the JSON, be a bare array, or be cut
 * off; only valid cards are returned, and a reply with none is an error, so nothing broken is ever written.
 *
 * @throws AiError of kind "format" when there is no usable card.
 */
export function readGeneratedReply(text: string): GeneratedReply {
    const budget = { left: Math.max(SCAN_BUDGET_MIN, text.length * SCAN_BUDGET_PER_CHAR) };

    // The reply as JSON: the first value, in prose or in a fence, that holds cards
    for (let start = 0; start < text.length && budget.left > 0; start++) {
        if (text[start] !== "{" && text[start] !== "[") continue;
        const end = closingIndex(text, start, budget);
        if (end < 0) continue;
        const parsed = parseJson(text.slice(start, end + 1));
        if (parsed === null) continue;
        const value = parsed.value;
        const items = Array.isArray(value)
            ? value
            : isRecord(value) && Array.isArray(value.cards)
              ? (value.cards as unknown[])
              : null;
        const cards = items === null ? [] : validCards(items);
        if (cards.length > 0) return { cards, dropped: items.length - cards.length };
    }

    // A reply that was cut off, or that names the list differently: keep every complete card object
    const found: unknown[] = [];
    for (let start = 0; start < text.length && budget.left > 0; start++) {
        if (text[start] !== "{") continue;
        const end = closingIndex(text, start, budget);
        if (end < 0) continue;
        const parsed = parseJson(text.slice(start, end + 1));
        if (parsed !== null && isRecord(parsed.value) && "front" in parsed.value) {
            found.push(parsed.value);
            start = end;
        }
    }
    const salvaged = validCards(found);
    if (salvaged.length > 0) return { cards: salvaged, dropped: found.length - salvaged.length };

    throw new AiError("format", t("AI_ERR_NO_CARDS"));
}

/** A choice card's options as the lines the person edits in the preview: `[x] text` for a right one. */
export function optionsToLines(options: { text: string; correct: boolean }[]): string {
    return options.map((option) => `[${option.correct ? "x" : " "}] ${option.text}`).join("\n");
}

/** The options from those lines. A line without a marker is a wrong option; a line without text is skipped. */
export function linesToOptions(text: string): { text: string; correct: boolean }[] {
    const options: { text: string; correct: boolean }[] = [];
    for (const line of text.split("\n")) {
        const match = /^\s*(?:[-*]\s+)?(?:\[([ xX])\])?\s*(.*)$/.exec(line);
        const label = oneLine(match?.[2] ?? "");
        if (label !== "") options.push({ text: label, correct: match?.[1]?.toLowerCase() === "x" });
    }
    return options;
}

// MARK: writing cards

/** The two ends of a cloze in the first cloze form that is switched on; `{{answer}}` when none is. */
function clozeEnds(patterns: string[]): [string, string] {
    for (const pattern of patterns) {
        const template = pattern.replace("[123;;]", "").replace("[;;hint]", "");
        const at = template.indexOf("answer");
        if (at < 0) continue;
        const open = template.slice(0, at);
        const close = template.slice(at + "answer".length);
        if (open !== "" || close !== "") return [open, close];
    }
    return ["{{", "}}"];
}

/**
 * A card in the note's syntax. Text that would break the syntax is avoided: blank lines (they end a card), a
 * separator inside the text, and a single-line form for anything that needs two lines. With an end marker set, a
 * card that needs it is closed with it (see closeCard).
 */
export function formatGeneratedCard(card: GeneratedCard, s: SyntaxSettings): string {
    return closeCard(card, cardText(card, s), s);
}

/**
 * The card's text with the end marker on a line after it, when one is set and the card is a multi-line or a cloze
 * card. Such a card then goes on over blank lines up to a marker: without one of its own, it would take in whatever
 * follows it in the note, such as the next section.
 */
function closeCard(card: GeneratedCard, text: string, s: SyntaxSettings): string {
    const marker = s.multilineCardEndMarker;
    return marker !== "" && (card.kind === "cloze" || text.includes("\n"))
        ? `${text}\n${marker}`
        : text;
}

/** The card in the note's syntax, without an end marker: the text the parser reads as the card. */
function cardText(card: GeneratedCard, s: SyntaxSettings): string {
    const front = tidy(card.front);
    const back = tidy(card.back);

    if (card.kind === "cloze") {
        const [open, close] = clozeEnds(s.clozePatterns);
        return front.replace(CLOZE_MARKERS, (marker, answer: string) =>
            answer === "" ? marker : `${open}${answer}${close}`,
        );
    }

    if (card.kind === "choice") {
        const options = (card.options ?? []).filter((option) => oneLine(option.text) !== "");
        const lines = [
            front,
            s.multilineCardSeparator,
            ...options.map((option) => `- [${option.correct ? "x" : " "}] ${oneLine(option.text)}`),
        ];
        const explanation = tidy(card.explanation ?? "");
        if (explanation !== "") lines.push(`Explanation: ${explanation}`);
        return lines.join("\n");
    }

    const reversed = card.kind === "reversed";
    const single = reversed ? s.singleLineReversedCardSeparator : s.singleLineCardSeparator;
    const multiline = reversed ? s.multilineReversedCardSeparator : s.multilineCardSeparator;
    const clashes = (text: string) =>
        text.includes(s.singleLineCardSeparator) ||
        text.includes(s.singleLineReversedCardSeparator);
    // "Term:" + "::" would read as ":::", the separator of reversed cards
    const colonRuns = front.endsWith(":") || back.startsWith(":");
    const oneLineForm =
        !front.includes("\n") &&
        !back.includes("\n") &&
        !clashes(front) &&
        !clashes(back) &&
        !colonRuns;

    return oneLineForm ? `${front}${single}${back}` : `${front}\n${multiline}\n${back}`;
}

/** The cards as one block of the note: a blank line between two cards. */
export function formatGeneratedCards(cards: GeneratedCard[], s: SyntaxSettings): string {
    return cards.map((card) => formatGeneratedCard(card, s)).join("\n\n");
}

// MARK: checking that a card reads back as itself

/** Shows every cloze as its plain answer, to compare the text a cloze card holds. */
const plainAnswers: IClozeFormatter = {
    asking: (answer?: string) => answer ?? "",
    showingAnswer: (answer: string) => answer,
    hiding: (answer?: string) => answer ?? "",
};

/**
 * Whether the text of a card, read by the real parser (closed with the end marker, as it is written) and expanded the
 * way the review screen does, is the card that was meant: one question, of the type its form has, with the sides (or
 * the cloze text) that were written.
 */
function readsBackAsCard(card: GeneratedCard, text: string, settings: StudioSettings): boolean {
    const parsed = parse(closeCard(card, text, settings), parserOptionsFromSettings(settings));
    if (parsed.length !== 1 || parsed[0].text !== text) return false;
    const { cardType } = parsed[0];
    const front = tidy(card.front);
    const back = tidy(card.back);
    const multiline = text.includes("\n");

    if (card.kind === "cloze") {
        // A generated card never holds an image cloze block: its masks would be read as part of the cloze
        if (cardType !== CardType.Cloze || scanImageClozeFences(text.split("\n")).length > 0)
            return false;
        const answers = Array.from(front.matchAll(CLOZE_MARKERS)).filter(
            (match) => match[1] !== "",
        );
        const plain = front.replace(CLOZE_MARKERS, (marker, answer: string) =>
            answer === "" ? marker : answer,
        );
        const note = new ClozeCrafter(settings.clozePatterns).createClozeNote(text);
        return (
            note !== null &&
            note.numCards === answers.length &&
            note.getCardBack(0, plainAnswers) === plain &&
            CardFrontBackUtil.expand(cardType, text, settings).length === answers.length
        );
    }

    if (card.kind === "choice") {
        // The list and the explanation are the answer: everything after the separator line
        const lines = text.split("\n");
        const frontLines = front.split("\n").length;
        if (cardType !== CardType.MultiLineBasic) return false;
        const sides = CardFrontBackUtil.expand(cardType, text, settings);
        return (
            sides.length === 1 &&
            sides[0].front === front &&
            sides[0].back === lines.slice(frontLines + 1).join("\n")
        );
    }

    if (card.kind === "reversed") {
        if (cardType !== (multiline ? CardType.MultiLineReversed : CardType.SingleLineReversed)) {
            return false;
        }
        const sides = CardFrontBackUtil.expand(cardType, text, settings);
        return (
            sides.length === 2 &&
            sides[0].front === front &&
            sides[0].back === back &&
            sides[1].front === back &&
            sides[1].back === front
        );
    }

    if (cardType !== (multiline ? CardType.MultiLineBasic : CardType.SingleLineBasic)) return false;
    const sides = CardFrontBackUtil.expand(cardType, text, settings);
    return sides.length === 1 && sides[0].front === front && sides[0].back === back;
}

/** Whether the text has a code fence that the parser would open and never close. */
function hasUnclosedFence(lines: string[]): boolean {
    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].startsWith("```") && !lines[i].startsWith("~~~")) continue;
        const marker = /`+|~+/.exec(lines[i])?.[0] ?? "";
        let closed = false;
        while (i + 1 < lines.length) {
            i++;
            if (lines[i].startsWith(marker)) {
                closed = true;
                break;
            }
        }
        if (!closed) return true;
    }
    return false;
}

/** Why a card that does not read back as itself does not, in words the person can act on. */
function explainWhy(card: GeneratedCard, text: string, settings: StudioSettings): string {
    const cloze = card.kind === "cloze";
    if (cloze && !settings.clozePatterns.some((p) => p.includes("answer"))) {
        return t("AI_WRITE_NO_CLOZE");
    }
    const marker = settings.multilineCardStartMarker;
    if (marker !== "" && (cloze || text.includes("\n"))) return t("AI_WRITE_REGION", { marker });

    const lines = text.split("\n");
    if (lines.some((line) => line.startsWith("<!--"))) return t("AI_WRITE_COMMENT");
    if (hasUnclosedFence(lines)) return t("AI_WRITE_FENCE");

    // The lines the person wrote: the front, and for a cloze or a choice card the rest of it too
    const written = [card.front, cloze ? "" : card.back, card.explanation ?? ""]
        .flatMap((field) => tidy(field).split("\n"))
        .concat((card.options ?? []).map((option) => option.text));
    const lone = [settings.multilineCardSeparator, settings.multilineReversedCardSeparator].find(
        (separator) => written.some((line) => line.trim() === separator),
    );
    if (lone !== undefined) return t("AI_WRITE_LONE_SEPARATOR", { separator: lone });

    const inline = [settings.singleLineReversedCardSeparator, settings.singleLineCardSeparator]
        .sort((a, b) => b.length - a.length)
        .find((separator) => written.some((line) => line.includes(separator)));
    if (inline !== undefined) return t("AI_WRITE_SEPARATOR", { separator: inline });

    return t("AI_WRITE_OTHER");
}

/**
 * Why a card cannot be written to a note, or null when it can. The real parser is the judge: a card is only written if
 * its text reads back as exactly one card of the type it should be, with the sides that were meant. That catches what no
 * list of rules would: a `::` in a front (it turns the card into a one-line card and the answer is lost), a line with
 * only `?`, a code fence that is never closed, a line that starts an HTML comment.
 */
export function writeProblem(card: GeneratedCard, settings: StudioSettings): string | null {
    const text = cardText(card, settings);
    return readsBackAsCard(card, text, settings) ? null : explainWhy(card, text, settings);
}

export interface CardCheck {
    /** The card, or null when it is not complete (a side is empty, a choice has no right answer). */
    card: GeneratedCard | null;
    /** Why the card cannot be added as it is, or null when it can. */
    problem: string | null;
}

/**
 * A card as the person edited it: complete, and writable. Used on every edit in the preview, so the answer is always
 * about what would be written.
 */
export function checkCard(raw: unknown, settings: StudioSettings): CardCheck {
    const card = readGeneratedCard(raw);
    if (card === null) return { card: null, problem: t("AI_CARD_INVALID") };
    return { card, problem: writeProblem(card, settings) };
}

/**
 * Whether the block that is about to be added reads back as exactly these cards, in order. Every card is checked on
 * its own, and then all of them together as they would stand in the note.
 *
 * @returns The first card that would not read back, with why, or null when the block is safe to write.
 */
export function appendProblem(
    cards: GeneratedCard[],
    settings: StudioSettings,
): { index: number; message: string } | null {
    for (let index = 0; index < cards.length; index++) {
        const message = writeProblem(cards[index], settings);
        if (message !== null) return { index, message };
    }

    const texts = cards.map((card) => cardText(card, settings));
    const parsed = parse(
        formatGeneratedCards(cards, settings),
        parserOptionsFromSettings(settings),
    );
    if (parsed.length === texts.length && parsed.every((card, i) => card.text === texts[i])) {
        return null;
    }
    const index = texts.findIndex((text, i) => parsed[i]?.text !== text);
    return { index: Math.max(0, index), message: t("AI_WRITE_OTHER") };
}

/** The first `count` cards of a reply, and how many more the model wrote than were asked for. */
export function capCards(
    cards: GeneratedCard[],
    count: number,
): { cards: GeneratedCard[]; extra: number } {
    return { cards: cards.slice(0, count), extra: Math.max(0, cards.length - count) };
}

const FLASHCARDS_HEADING = "## Flashcards";

/** The fence that is open after a line, given the one open before it (null for none), by the parser's own rule. */
function nextFence(line: string, open: string | null): string | null {
    if (open === null) return openingFence(line);
    return closesFence(line, open) ? null : open;
}

/** The cards of a text, as the parser reads them. */
const cardTexts = (text: string, settings: StudioSettings): string[] =>
    parse(text, parserOptionsFromSettings(settings)).map((card) => card.text);

/**
 * The note with the cards added at the end of its "Flashcards" section (level 2 heading), or in a new section at the
 * end of the note when there is none. A heading inside a code block does not count.
 *
 * With `settings`, the whole note is read back by the parser: the cards that were there must be the same cards, and
 * the new ones must read as themselves. An end marker can make a card at the end of the section go on into the new
 * cards. When that happens the end marker is written after the old cards; and if that does not help, the cards go in a
 * new section at the end of the note. When no place reads back right, the result is null and nothing should be
 * written.
 *
 * @param tag - A flashcard tag to put above the new cards, for a note that has none; null for none.
 */
export function insertFlashcardsSection(
    noteText: string,
    cardsText: string,
    tag: string | null,
    settings?: StudioSettings,
): string | null {
    // A note keeps its own line endings: with Windows ones, the heading has a "\r" after it to look through
    const eol = noteText.includes("\r\n") ? "\r\n" : "\n";
    const block = `${tag === null ? "" : `${tag}\n\n`}${cardsText}\n`.replace(/\n/g, eol);
    const lines = noteText.split(/\r?\n/);

    let heading = -1;
    let fence: string | null = null;
    for (let i = 0; i < lines.length && heading < 0; i++) {
        const inside = fence !== null;
        fence = nextFence(lines[i], fence);
        if (!inside && fence === null && /^##[ \t]+Flashcards[ \t]*#*[ \t]*$/i.test(lines[i]))
            heading = i;
    }

    const marker = settings?.multilineCardEndMarker ?? "";
    // The note with the block after `before`, and `after` below it; `closing` is a marker line that ends the old cards
    const joined = (before: string, after: string[], closing: boolean): string => {
        const closed = closing ? `${before}${eol}${marker}` : before;
        return `${closed}${eol}${eol}${block}${after.length === 0 ? "" : `${eol}${after.join(eol)}`}`;
    };
    const atEnd = (closing: boolean): string => {
        const body = noteText.trimEnd();
        const section = `${FLASHCARDS_HEADING}${eol}${eol}${block}`;
        if (body === "") return section;
        return `${closing ? `${body}${eol}${marker}` : body}${eol}${eol}${section}`;
    };

    const candidates: (() => string)[] = [];
    if (heading < 0) {
        candidates.push(
            () => atEnd(false),
            () => atEnd(true),
        );
    } else {
        let end = lines.length;
        fence = null;
        for (let i = heading + 1; i < lines.length; i++) {
            const inside = fence !== null;
            fence = nextFence(lines[i], fence);
            if (!inside && fence === null && /^#{1,2}[ \t]/.test(lines[i])) {
                end = i;
                break;
            }
        }
        const before = lines.slice(0, end).join(eol).trimEnd();
        const after = lines.slice(end);
        candidates.push(
            () => joined(before, after, false),
            () => joined(before, after, true),
            () => atEnd(false),
            () => atEnd(true),
        );
    }
    if (settings === undefined) return candidates[0]();

    const existing = cardTexts(noteText, settings);
    const added = cardTexts(cardsText, settings);
    const readsBack = (text: string): boolean => {
        const found = cardTexts(text, settings);
        return found.some(
            (_card, at) =>
                found.slice(at, at + added.length).join("\0") === added.join("\0") &&
                [...found.slice(0, at), ...found.slice(at + added.length)].join("\0") ===
                    existing.join("\0") &&
                found.length === existing.length + added.length,
        );
    };
    for (const candidate of marker === ""
        ? candidates.filter((_c, i) => i % 2 === 0)
        : candidates) {
        const text = candidate();
        if (readsBack(text)) return text;
    }
    return null;
}

/**
 * The text of a new note that holds only the cards. With a source, its properties link back to the note (or PDF
 * pages) the cards came from, so that note's backlinks show its cards.
 */
export function newFlashcardsNoteText(
    cardsText: string,
    tag: string | null,
    source?: { link: string; pages?: { first: number; last: number } },
): string {
    const body = `${tag === null ? "" : `${tag}\n\n`}${cardsText}\n`;
    if (source === undefined) return body;
    const pages =
        source.pages === undefined ? "" : `pages: "${source.pages.first}–${source.pages.last}"\n`;
    return `---\nsource: ${JSON.stringify(source.link)}\n${pages}---\n\n${body}`;
}

/** `<title> - flashcards.md` in the folder, or with a number when that name is taken. */
export function freeFlashcardsNotePath(
    folder: string,
    title: string,
    exists: (path: string) => boolean,
): string {
    const prefix = folder === "" ? "" : `${folder}/`;
    for (let n = 1; ; n++) {
        const path = `${prefix}${title} - flashcards${n === 1 ? "" : ` ${n}`}.md`;
        if (!exists(path)) return path;
    }
}
