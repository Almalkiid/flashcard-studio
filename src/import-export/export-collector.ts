import { CardFrontBackUtil } from "src/cards/expand";
import { hasImageClozeBlock } from "src/cards/image-cloze-question";
import { settingsFor } from "src/cards/parse";
import {
    CardMeta,
    emptyCardMeta,
    parseCommentMeta,
    parseCommentSchedules,
} from "src/data/card-meta";
import { Card } from "src/data/data-structures/card/flashcard";
import { CardType, Question } from "src/data/data-structures/card/question";
import type { INoteFile } from "src/data/data-structures/file/vault-note";
import { Deck } from "src/data/decks/deck";
import { TopicPath } from "src/data/decks/topic-path";
import { segmentsByPlace } from "src/data/segment-binding";
import { SettingsUtil, StudioSettings } from "src/data/settings-model";
import { hasAnkiCloze } from "src/import-export/anki-cloze";
import type { ExportProgress } from "src/import-export/anki-export-progress";
import { ANKI_DECK_SEPARATOR } from "src/import-export/anki-types";
import { BLANK_LINE_IN_CARD } from "src/import-export/card-builder";
import { convertClozesToAnki } from "src/import-export/export-cloze";
import { decodeGuid } from "src/import-export/guid-comment";
import en from "src/lang/en-strings";
import { fillParameters } from "src/lang/translate";
import type { CodeCards } from "src/math/math-cloze";
import { imagePathOf, occlusionSourceOf, parseOcclusionBlock } from "src/occlusion/occlusion-block";
import { ReviewItemState } from "src/scheduling/schedule/review-item";
import { cyrb53 } from "src/utils/hash";

export type ExportKind = "basic" | "reversed" | "cloze";

/** One flashcard note, ready to be written as an Anki note. Front and back are still Markdown. */
export interface ExportNote {
    /** Deck name with `::` between the levels. */
    deck: string;
    kind: ExportKind;
    /** The text of a cloze note for a cloze, else the front. */
    front: string;
    /** The back. For a cloze note, what Anki shows after the text on the back ("Back Extra"). */
    back: string;
    tags: string[];
    guid: string;
    /** The note the card is in, which the files it embeds are found from. */
    sourcePath: string;
    /** Opt in when building a personal package. Never included in a text export. */
    progress?: (ExportProgress | undefined)[];
}

export interface Collected {
    notes: ExportNote[];
    /** Cards Anki cannot show: a cloze whose deletions cannot be read under the current cloze patterns. */
    skipped: number;
}

const GUID_LINE = /^\s*<!--anki:(.*?)-->\s*$/;

/**
 * The Anki guid an import left after a card, so that exporting the card again updates the note in Anki instead of
 * adding a copy. The comment is on the line after the card's last line, or on its last line for a card that ends
 * before a blank line. The result also says which line the comment is on.
 */
function importedGuid(
    lines: string[],
    firstLine: number,
    lastLine: number,
): { guid: string; guidLine: number } | null {
    for (let i = firstLine; i <= lastLine + 1 && i < lines.length; i++) {
        const found = GUID_LINE.exec(lines[i]);
        if (found !== null) return { guid: decodeGuid(found[1]), guidLine: i };
    }
    return null;
}

/**
 * An imported cloze note has its Anki "Back Extra" field after the text, in paragraphs of their own. The extra is the
 * paragraphs at the end that have no cloze deletion in them, which Anki shows on the back only.
 */
function splitClozeExtra(text: string): { text: string; extra: string } {
    const paragraphs = text.split(`\n${BLANK_LINE_IN_CARD}\n`);
    let keep = paragraphs.length;
    while (keep > 1 && !hasAnkiCloze(paragraphs[keep - 1])) keep--;
    return {
        text: paragraphs.slice(0, keep).join(`\n${BLANK_LINE_IN_CARD}\n`),
        extra: paragraphs.slice(keep).join(`\n${BLANK_LINE_IN_CARD}\n`),
    };
}

/**
 * The notes of an image occlusion block: one basic note for each mask, with the question and the picture on the front
 * and the mask's label on the back. Anki has no such card in its basic model, so the masks themselves are not drawn:
 * the picture is shown whole. This is an honest fallback, not a copy of the card.
 */
function occlusionSides(text: string): { front: string; back: string }[] {
    const source = occlusionSourceOf(text);
    const block = source === null ? null : parseOcclusionBlock(source);
    if (block === null) return [];

    // English in every language: the note's id is made from these words
    const front = `${block.question || en.OCCLUSION_DEFAULT_QUESTION}\n\n![[${imagePathOf(block.image)}]]`;
    return block.masks.map((mask, index) => ({
        front,
        back: mask.label || fillParameters(en.OCCLUSION_MASK_NUMBER, { n: index + 1 }),
    }));
}

/**
 * The name of a deck in Anki. The plugin's deck path starts with the flashcard tag (`flashcards/Spanish`), which
 * says nothing about the deck, so it is left out when something follows it.
 */
export function ankiDeckName(path: string[], flashcardTags: string[]): string {
    const roots = flashcardTags.map((tag) => tag.replace(/^#/, "").split("/")[0].toLowerCase());
    const levels = path.length > 1 && roots.includes(path[0].toLowerCase()) ? path.slice(1) : path;
    return levels.length === 0 ? "Default" : levels.join(ANKI_DECK_SEPARATOR);
}

/** The tags of a note file that are not what makes it flashcards or notes to review, as Anki tags. */
function ankiTagsOf(fileTags: string[], settings: StudioSettings): string[] {
    const tags = fileTags
        .filter((tag) => !SettingsUtil.isTagInList(settings.flashcardTags, tag))
        .filter((tag) => !SettingsUtil.isTagInList(settings.tagsToReview, tag))
        .map((tag) => tag.replace(/^#/, "").split("/").join(ANKI_DECK_SEPARATOR));
    return Array.from(new Set(tags)).sort();
}

/**
 * The notes one question makes, as the export and the sync read it: one note per question, except an occlusion block,
 * which is one note for each mask. Null when Anki cannot show the question (an image cloze, a cloze that cannot be
 * read under the cloze patterns, or an occlusion block with `occlusion` set to `skip`).
 */
export function questionSides(
    type: CardType,
    text: string,
    settings: StudioSettings,
    occlusion: "export" | "skip",
): { kind: ExportKind; front: string; back: string }[] | null {
    const sides: { kind: ExportKind; front: string; back: string }[] = [];
    // An image cloze has no Anki form yet, and the picture without its masks would give the answers away
    if (
        type === CardType.ImageCloze ||
        (type === CardType.Cloze && hasImageClozeBlock(text)) ||
        (type === CardType.ImageOcclusion && occlusion === "skip")
    ) {
        return null;
    }
    if (type === CardType.Cloze) {
        const converted = convertClozesToAnki(text, settings.clozePatterns, settings.latexClozes);
        if (converted === null) return null;
        const parts = splitClozeExtra(converted.trim());
        sides.push({ kind: "cloze", front: parts.text, back: parts.extra });
    } else if (type === CardType.ImageOcclusion) {
        for (const side of occlusionSides(text)) sides.push({ kind: "basic", ...side });
    } else {
        const side = CardFrontBackUtil.expand(type, text, settings)[0];
        sides.push({
            kind:
                type === CardType.SingleLineReversed || type === CardType.MultiLineReversed
                    ? "reversed"
                    : "basic",
            front: side.front.trim(),
            back: side.back.trim(),
        });
    }
    return sides;
}

/** A question read from the deck hierarchy, with the notes it makes and the guid comment after it. */
interface QuestionEntry {
    question: Question;
    deckName: string;
    sides: { kind: ExportKind; front: string; back: string }[];
    path: string;
    imported: { guid: string; guidLine: number } | null;
}

/** A mixed prose/math cloze could already be exported before math macros were supported.
 * Keep the old identity for Anki to find that note, while rendering all its deletions now.
 * A math-only card that used to be skipped has no previous identity to preserve. */
function generatedGuid(
    entry: QuestionEntry,
    side: QuestionEntry["sides"][number],
    settings: StudioSettings,
): string {
    let { front, back } = side;
    if (side.kind === "cloze" && settings.latexClozes) {
        const text = entry.question.questionText.actualQuestion;
        if (text.includes("$") || text.includes("\\cloze")) {
            const { clozePatterns } = settingsFor(entry.question.parsedQuestionInfo, settings);
            const legacy = convertClozesToAnki(text, clozePatterns, false);
            if (legacy !== null) ({ text: front, extra: back } = splitClozeExtra(legacy.trim()));
        }
    }
    return "cw-" + cyrb53([entry.deckName, side.kind, front, back].join("\u001f"));
}

/**
 * The questions of a deck hierarchy (and its subdecks) as notes to write, each question once, in the order of the deck
 * hierarchy, and in each deck in the order of their notes and lines. The part of the export that linked cards share.
 *
 * @param occlusion - What to do with an image occlusion block: `export` makes a basic note of each mask, `skip` leaves
 *                    the block out as not synced.
 * @param include - Decks to leave out, by their Anki name (none left out when not given).
 * @param perDeck - Include shared questions once per deck when checking all possible export identities.
 * @returns The questions, and the ones Anki cannot show (an image cloze, a cloze that cannot be read, a skipped occlusion).
 */
async function readQuestionEntries(
    root: Deck,
    settings: StudioSettings,
    occlusion: "export" | "skip",
    include: (deckName: string) => boolean = () => true,
    perDeck = false,
): Promise<{ entries: QuestionEntry[]; skipped: NotSynced[] }> {
    const entries: QuestionEntry[] = [];
    const skipped: NotSynced[] = [];
    const seenQuestions = new Set<Question>();
    const fileLines = new Map<string, string[]>();

    for (const deck of root.toDeckArray()) {
        const deckName = ankiDeckName(deck.getTopicPath().path, settings.flashcardTags);
        if (!include(deckName)) continue;
        if (perDeck) seenQuestions.clear();
        const questions: Question[] = [];
        for (const item of [...deck.newReviewItems, ...deck.dueReviewItems]) {
            if (!(item instanceof Card) || seenQuestions.has(item.question)) continue;
            seenQuestions.add(item.question);
            questions.push(item.question);
        }
        questions.sort(
            (a, b) => a.note.filePath.localeCompare(b.note.filePath) || a.lineNo - b.lineNo,
        );

        for (const question of questions) {
            const type = question.questionType;
            const text = question.questionText.actualQuestion;
            const path = question.note.filePath;
            const sides = questionSides(
                type,
                text,
                settingsFor(question.parsedQuestionInfo, settings),
                occlusion,
            );
            if (!fileLines.has(path)) {
                fileLines.set(path, (await question.note.file.cachedRead()).split("\n"));
            }
            const imported = importedGuid(
                fileLines.get(path),
                question.parsedQuestionInfo.firstLineNum,
                question.parsedQuestionInfo.lastLineNum,
            );
            if (sides === null) {
                skipped.push({
                    path,
                    line: question.lineNo,
                    ...(imported === null ? {} : { guid: imported.guid }),
                    cardIds: parseCommentMeta(question.questionText.original).flatMap(({ id }) =>
                        id ? [id] : [],
                    ),
                });
                continue;
            }
            entries.push({ question, deckName, sides, path, imported });
        }
    }
    return { entries, skipped };
}

/** Each repeated card in a deck needs its own stable Anki identity. */
function exportGuid(
    entry: QuestionEntry,
    side: QuestionEntry["sides"][number],
    settings: StudioSettings,
    seen: Set<string>,
): string {
    const base = entry.imported?.guid ?? generatedGuid(entry, side, settings);
    let guid = base;
    for (let repeat = 2; seen.has(guid); repeat++) guid = `${base}-${repeat}`;
    seen.add(guid);
    return guid;
}

/** A question in two decks is exported only once, but either deck can be selected
 * alone. Recognise both possible identities without changing normal export order. */
export async function collectExportGuids(
    root: Deck,
    settings: StudioSettings,
): Promise<Set<string>> {
    const { entries } = await readQuestionEntries(root, settings, "export", undefined, true);
    const guids = new Set<string>();
    const linked = new Set<Question>();
    for (const entry of entries) {
        // A stored Anki GUID is independent of deck selection. A second placement
        // of the same question must not claim the GUID of a second copy.
        if (entry.imported) {
            if (linked.has(entry.question)) continue;
            linked.add(entry.question);
        }
        for (const side of entry.sides) exportGuid(entry, side, settings, guids);
    }
    return guids;
}

/**
 * Reads the flashcards of a deck hierarchy (and its subdecks) as notes to export. A question with several cards, such
 * as a reversed card or a cloze, is one note. Notes come in the order of the deck hierarchy, and in each deck in the order of
 * their notes and lines.
 *
 * @param root - The deck to export: the root of the tree for everything, or one deck of it.
 */
export async function collectExportNotes(
    root: Deck,
    settings: StudioSettings,
    withProgress = false,
): Promise<Collected> {
    const { entries, skipped } = await readQuestionEntries(root, settings, "export");
    const collected: Collected = { notes: [], skipped: skipped.length };
    const seenGuids = new Set<string>();
    const shared = new Set<string>();
    if (withProgress) {
        // A copy outside the selected deck can carry the same id. Never attach its private log.
        let vault = root;
        while (vault.parent) vault = vault.parent;
        const seen = new Set<string>();
        for (const card of new Set(
            vault.getFlattenedReviewItemArray(ReviewItemState.AnyItem, true),
        )) {
            if (!card.meta?.id) continue;
            if (seen.has(card.meta.id)) shared.add(card.meta.id);
            seen.add(card.meta.id);
        }
    }

    for (const entry of entries) {
        const { question, deckName, sides, path } = entry;
        for (const side of sides) {
            const { kind, front, back } = side;
            const guid = exportGuid(entry, side, settings, seenGuids);

            collected.notes.push({
                deck: deckName,
                kind,
                front,
                back,
                tags: ankiTagsOf(question.note.file.getAllTagsFromCache(), settings),
                guid,
                sourcePath: path,
                ...(withProgress &&
                question.questionType !== CardType.ImageOcclusion &&
                !question.cards.some((card) => shared.has(card.meta.id))
                    ? {
                          progress: progressByPlace(question.cards),
                      }
                    : {}),
            });
        }
    }
    return collected;
}

/** The progress of each card at the card's place, which is its `ord` in Anki; undefined where there is no card. */
function progressByPlace(cards: Card[]): (ExportProgress | undefined)[] {
    const places: (ExportProgress | undefined)[] = [];
    for (const { cardIdx, meta, scheduleInfo } of cards)
        places[cardIdx] = { meta, schedule: scheduleInfo };
    return Array.from(places);
}

/**
 * A card of a linked deck, with where it is in its note: what the sync needs to read it, to find its `<!--anki:...-->`
 * comment and to write one.
 *
 * @property guid - The id in the card's `<!--anki:` comment, null while it has none.
 * @property firstLine - The first line of the card (0-based).
 * @property lastLine - The last line of the card (0-based).
 * @property guidLine - The line of the `<!--anki:` comment, null when there is none.
 * @property srSegments - How many cards (schedule segments) the question makes.
 * @property clozeNumbers - The cloze numbers in the text, sorted; empty for other cards.
 * @property segments - One entry per schedule segment, in segment order: the card's id, metadata and schedule (its
 *           fixed fields) from the `<!--SR:...-->` comment, or no id, empty metadata and no schedule for a card that
 *           has none yet.
 */
export interface LinkedCard extends ExportNote {
    guid: string | null;
    firstLine: number;
    lastLine: number;
    guidLine: number | null;
    srSegments: number;
    clozeNumbers: number[];
    segments: { cardId: string | null; meta: CardMeta; schedule?: string }[];
}

/**
 * The cards of an image occlusion block or other kind Anki cannot show, by where they are, with the guid of their
 * `<!--anki:` comment when they have one (a card that was synced before it became one Anki cannot show).
 */
export interface NotSynced {
    path: string;
    line: number;
    guid?: string;
    /** The `id=` tokens of the card's schedule segments: answers to them are not meant for Anki. */
    cardIds?: string[];
    /** Why it is not synced, when it is not a kind Anki cannot show: `no-single-deck`, a card with no link in a note with no single deck (see `planSync`); `unreadable`, a linked card whose hidden line is still in its note but that is no longer read as a card. */
    reason?: "no-single-deck" | "unreadable";
}

/** The cloze numbers (`{{c1::`) in an Anki cloze text, sorted and without repeats. */
export function clozeNumbersOf(text: string): number[] {
    const numbers = new Set<number>();
    for (const found of text.matchAll(/\{\{c(\d+)::/g)) numbers.add(Number(found[1]));
    return [...numbers].sort((a, b) => a - b);
}

/** The schedule segments of a question's comment as the sync knows them, at least `count` of them. */
export function linkedSegmentsOf(original: string, count: number): LinkedCard["segments"] {
    const metas = parseCommentMeta(original);
    const schedules = parseCommentSchedules(original);
    return Array.from({ length: Math.max(count, metas.length) }, (_, at) => {
        const meta = metas[at] ?? emptyCardMeta();
        return {
            cardId: meta.id,
            meta,
            ...(schedules[at] === undefined ? {} : { schedule: schedules[at] }),
        };
    });
}

/** Whether a question whose clozes are all in code has an empty slot in its comment: a place that is still a card's. */
export function hasEmptySlot(original: string, code: CodeCards | null): boolean {
    return code?.hasProse === false && segmentsByPlace(original).includes("");
}

/**
 * Whether a deck is a linked deck or one of its subdecks.
 *
 * `linkedDecks` holds Flashcard Studio deck paths with `/` or `::` between the levels. Each is turned into an Anki deck
 * name with the same rule as the export ({@link ankiDeckName}: the flashcard tag at the start is left out when
 * something follows it), and a deck belongs when its name is that name or starts with it plus `::`.
 */
function inLinkedDeck(deckName: string, linkedNames: string[]): boolean {
    return linkedNames.some(
        (linked) => deckName === linked || deckName.startsWith(linked + ANKI_DECK_SEPARATOR),
    );
}

/** The Anki deck names of linked Flashcard Studio deck paths (`/` or `::` between the levels), each once. */
export function linkedAnkiDeckNames(linkedDecks: string[], flashcardTags: string[]): string[] {
    const names = linkedDecks.map((path) =>
        ankiDeckName(
            path.split(/\/|::/).filter((level) => level !== ""),
            flashcardTags,
        ),
    );
    return [...new Set(names)];
}

/**
 * The linked deck that already has the Anki deck name `candidate` would have, or null when none does. Two Flashcard
 * Studio decks that become one Anki deck (`flashcards/Biology` and `syntax/Biology` are both "Biology") cannot both be
 * linked: their cards would share one Anki deck and each sync would move them back and forth.
 */
export function linkedDeckClash(
    linkedDecks: string[],
    candidate: string,
    flashcardTags: string[],
): string | null {
    const [name] = linkedAnkiDeckNames([candidate], flashcardTags);
    return (
        linkedDecks.find(
            (linked) =>
                linked !== candidate && linkedAnkiDeckNames([linked], flashcardTags)[0] === name,
        ) ?? null
    );
}

/**
 * Whether a note's deck (its tag or folder, as {@link TopicPath.getTopicPathOfFile} reads it) is a linked deck or one of
 * its subdecks, by the same rule as {@link collectLinkedCards}. A note with a tag ignored for flashcards has no cards,
 * so it is in no deck.
 */
export function noteInLinkedDecks(
    file: Pick<INoteFile, "path" | "getAllTagsFromCache">,
    settings: StudioSettings,
    linkedDecks: string[],
): boolean {
    // As the scan loads a note's cards (`VaultCore.processFile`): a deck, and no ignored tag
    const deck = TopicPath.getTopicPathOfFile(file as INoteFile, settings);
    if (
        deck.isEmptyPath ||
        SettingsUtil.isAnyTagIgnoredForFlashcards(settings, file.getAllTagsFromCache())
    )
        return false;
    return inLinkedDeck(
        ankiDeckName(deck.path, settings.flashcardTags),
        linkedAnkiDeckNames(linkedDecks, settings.flashcardTags),
    );
}

/**
 * Reads the cards of the linked decks (and their subdecks) as notes with their places in the note files, for the sync.
 * Reuses the card loop of the export, so a card is read the same way for both. A question that makes several notes
 * does not occur here, because an image occlusion block is left out.
 *
 * @param linkedDecks - Flashcard Studio deck paths.
 * @returns The cards, and where the cards are that cannot be synced (image occlusion, image cloze, unreadable cloze).
 */
export async function collectLinkedCards(
    root: Deck,
    settings: StudioSettings,
    linkedDecks: string[],
): Promise<{ cards: LinkedCard[]; notSynced: NotSynced[] }> {
    const linkedNames = linkedAnkiDeckNames(linkedDecks, settings.flashcardTags);
    const { entries, skipped } = await readQuestionEntries(root, settings, "skip", (name) =>
        inLinkedDeck(name, linkedNames),
    );

    const cards: LinkedCard[] = [];
    for (const { question, deckName, sides, path, imported } of entries) {
        // The sync counts segments and has no word for an empty one: it leaves such a card alone until an answer in
        // Obsidian has filled the place in
        if (hasEmptySlot(question.questionText.original, question.codeCards)) {
            skipped.push({ path, line: question.lineNo });
            continue;
        }
        const info = question.parsedQuestionInfo;
        // A card is at the place of its number, so with numbers left out there are more places than cards
        const srSegments = Math.max(0, ...question.cards.map((card) => card.cardIdx + 1));
        const segments = linkedSegmentsOf(question.questionText.original, srSegments);
        for (const { kind, front, back } of sides) {
            cards.push({
                deck: deckName,
                kind,
                front,
                back,
                tags: ankiTagsOf(question.note.file.getAllTagsFromCache(), settings),
                guid: imported?.guid ?? null,
                sourcePath: path,
                firstLine: info.firstLineNum,
                lastLine: info.lastLineNum,
                guidLine: imported?.guidLine ?? null,
                srSegments,
                clozeNumbers: kind === "cloze" ? clozeNumbersOf(front) : [],
                segments,
            });
        }
    }
    return { cards, notSynced: skipped };
}
