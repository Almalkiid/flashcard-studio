import { ClozeTypeEnum } from "clozecraft";
import { ClozePattern } from "clozecraft/dist/implementation/ClozePattern";
import { htmlToMarkdown as obsidianHtmlToMarkdown } from "obsidian";

import { AnkiUnreachableError } from "src/anki-sync/anki-connect";
import { ApplyResult, errorText, failure, vaultFileName } from "src/anki-sync/apply-anki";
import { cardHash } from "src/anki-sync/card-text";
import { kindOfNote } from "src/anki-sync/note-types";
import { AnkiNoteView, shapeOf, SyncAction } from "src/anki-sync/plan-sync";
import type { ScheduleUpdate } from "src/anki-sync/review-sync";
import { prepareCodeClozes, withFenceInfo } from "src/cards/code-cloze";
import { parse, parserOptionsFromSettings, settingsFor } from "src/cards/parse";
import { keepsCodeCards } from "src/cards/rewrite-check";
import { formatMetaTokens, parseSegmentMeta, segmentSchedule } from "src/data/card-meta";
import { QuestionText } from "src/data/data-structures/card/question";
import { codeCardsIn } from "src/data/segment-binding";
import { StudioSettings } from "src/data/settings-model";
import {
    asMathCloze,
    ClozeSpan,
    convertAnkiClozes,
    overlappingLabel,
    splitClozes,
} from "src/import-export/anki-cloze";
import {
    ImportHost,
    MEDIA_FOLDER,
    sanitizeMediaName,
    stampedText,
    writeMediaFile,
} from "src/import-export/anki-importer";
import {
    BasicStyle,
    BLANK_LINE_IN_CARD,
    buildCard,
    cardFrame,
    CardMarkers,
    CardSeparators,
    protectLeadingTag,
    protectSeparators,
} from "src/import-export/card-builder";
import { DeckMap } from "src/import-export/deck-map";
import { deckKey } from "src/import-export/deck-map-paths";
import {
    appendToDeckNote,
    formatDeckNote,
    ImportedCard,
    joinPath,
    tagLine,
} from "src/import-export/deck-note";
import { restoreMathSpacing } from "src/import-export/export-cloze";
import {
    clozeNumbersOf,
    ExportKind,
    hasEmptySlot,
    LinkedCard,
    linkedSegmentsOf,
    questionSides,
} from "src/import-export/export-collector";
import {
    fieldToMarkdown,
    findMediaReferences,
    isExternalReference,
} from "src/import-export/field-to-markdown";
import { decodeGuid, formatGuidComment } from "src/import-export/guid-comment";
import { clozeTypeReader } from "src/math/math-cloze";
import {
    FSRS_COMMENT_PREFIX,
    FSRS_EMPTY_SCHEDULE_COMMENT,
    FSRS7_TOKEN_PREFIX,
} from "src/scheduling/schedule/fsrs-state";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import { Sm2State } from "src/scheduling/schedule/sm2-state";
import { CommentParser } from "src/utils/schedule-comment";
import { splitNoteIntoFrontmatterAndContent, TextDirection } from "src/utils/text";

export interface NotesApplyOptions {
    /** The settings the cards were collected with: the parser, separators and cloze patterns come from them. */
    settings: StudioSettings;
    /** The folder new deck notes go to (as the deck map places them); pulled media go into its `attachments`. */
    targetFolder: string;
    /** The tag that makes a note flashcards (`#flashcards`), for the tag line of a new deck note. */
    flashcardTag: string;
    /**
     * Which note each deck's new cards go to, and the deck lines to write (see `resolveDeckMap`): a `pull-add` goes
     * only into a deck's owned note or a new note of a deck that is not held. Without it every `pull-add` fails.
     */
    deckMap?: DeckMap;
    /** How new basic cards are written; the importer's default, several lines, when not given. */
    basicStyle?: BasicStyle;
    /** Obsidian's `htmlToMarkdown` (the default); tests pass a stand-in. */
    htmlToMarkdown?: (html: string) => string;
    /** A media file from Anki's media folder (see `ankiMediaFetcher`), or null when Anki has none of that name. */
    retrieveMedia?: (name: string) => Promise<Uint8Array | null>;
    /** The vault file an Anki media name stands for (`ankiMediaLookup`): a file the sync pushed, kept as it is. */
    ankiMediaToVault?: (ankiName: string) => string | null;
    /** The time a pulled card is linked (`LinkRecord.linkedAt`), epoch ms; now when not given. */
    now?: number;
}

/** The card was edited (or moved) between planning and writing. */
export const CHANGED_SINCE_PLANNING = "changed since planning";
/** A card from Anki that would not read as one card of its kind in a note: it is not written. */
export const NOT_READ_BACK = "the note cannot be read as one card in Obsidian";
/** The card is what was planned, but its lines cannot take the new text and still read back as the same card. */
export const FORMAT_NOT_SUPPORTED = "card format not supported for sync";

type Sides = { front: string; back: string };

const separatorsOf = (settings: StudioSettings): CardSeparators => ({
    singleLine: settings.singleLineCardSeparator,
    singleLineReversed: settings.singleLineReversedCardSeparator,
    multiLine: settings.multilineCardSeparator,
    multiLineReversed: settings.multilineReversedCardSeparator,
});

const markersOf = (settings: StudioSettings): CardMarkers => ({
    start: settings.multilineCardStartMarker ?? "",
    end: settings.multilineCardEndMarker,
});

interface ReadCard extends Sides {
    kind: ExportKind;
    lastLine: number;
    /** The question's text without its tag and schedule comment, as the collector reads it. */
    actual: string;
    /** The settings its text is read with. */
    settings: StudioSettings;
    /** The question's lines, schedule comment included. */
    original: string;
}

/**
 * The card that starts at a line of a note's text, read exactly as the collector reads it (same parser, same sides),
 * or null when no single card that Anki can show starts there.
 */
function readCardAt(text: string, line: number, settings: StudioSettings): ReadCard | null {
    const [, content] = splitNoteIntoFrontmatterAndContent(text);
    const info = parse(content, parserOptionsFromSettings(settings)).find(
        (question) => question.firstLineNum === line,
    );
    if (info === undefined) return null;
    const actual = QuestionText.create(info.text, TextDirection.Ltr, settings).actualQuestion;
    const sides = questionSides(info.cardType, actual, settingsFor(info, settings), "skip");
    if (sides === null || sides.length !== 1) return null;
    return {
        ...sides[0],
        lastLine: info.lastLineNum,
        actual,
        settings: settingsFor(info, settings),
        original: info.text,
    };
}

/**
 * Whether the schedule comment of a question with clozes in code still has the slots the updates were planned for.
 * Its cards are at the places of their numbers, so a slot that was emptied, taken out or moved since would send a
 * schedule to the card next to it. The slots that change have to be exactly as they were collected; of the others it is
 * enough that they are the same cards, which without an id only their schedule tells. True for any other question.
 */
function hasPlannedSlots(current: ReadCard, updates: ScheduleUpdate[]): boolean {
    if (current.kind !== "cloze") return true;
    const code = codeCardsIn(current.actual, current.settings);
    if (code === null) return true;
    if (hasEmptySlot(current.original, code)) return false;
    return updates.every(({ card, segment }) => {
        const now = linkedSegmentsOf(current.original, card.srSegments);
        return (
            now.length === card.segments.length &&
            now.every((slot, at) => {
                const planned = card.segments[at];
                if (slot.cardId !== planned.cardId) return false;
                if (at !== segment && slot.cardId !== null) return true;
                return (
                    slot.schedule === planned.schedule &&
                    formatMetaTokens(slot.meta) === formatMetaTokens(planned.meta)
                );
            })
        );
    });
}

/** What `applyToNotes` did: as the other executors, and the notes the deck map's lines were written into. */
export interface NotesApplyResult extends ApplyResult {
    /** The notes a deck line was written into (with pulled cards or alone). */
    stamped: string[];
    /** The notes whose deck line could not be written. */
    stampFailed: { path: string; error: string }[];
}

const GUID_COMMENT = /^\s*<!--anki:(.*?)-->\s*$/;

/** A card of a note with a guid comment, as the collector reads it. */
export interface GuidCard extends Sides {
    guid: string;
    kind: ExportKind;
}

/** The line of a card's guid comment in a note's text, or -1 when the note does not have it. */
export function guidLineOf(text: string, guid: string): number {
    return text.split("\n").findIndex((line) => {
        const found = GUID_COMMENT.exec(line);
        return found !== null && decodeGuid(found[1]) === guid;
    });
}

/**
 * The cards of a note's text that have a guid comment (on a card's lines or the line after them), with their front and
 * back read exactly as the collector reads them (see `readCardAt`): what an Anki note's text is compared with.
 */
export function guidCardsOf(text: string, settings: StudioSettings): GuidCard[] {
    const [, content] = splitNoteIntoFrontmatterAndContent(text);
    const lines = content.split("\n");
    const cards: GuidCard[] = [];
    for (const info of parse(content, parserOptionsFromSettings(settings))) {
        const actual = QuestionText.create(info.text, TextDirection.Ltr, settings).actualQuestion;
        const sides = questionSides(info.cardType, actual, settingsFor(info, settings), "skip");
        if (sides === null || sides.length !== 1) continue;
        for (
            let line = info.firstLineNum;
            line <= info.lastLineNum + 1 && line < lines.length;
            line++
        ) {
            const found = GUID_COMMENT.exec(lines[line]);
            if (found === null) continue;
            const { kind, front, back } = sides[0];
            cards.push({ guid: decodeGuid(found[1]), kind, front, back });
            break;
        }
    }
    return cards;
}

/** The text of each card of a note, as the parser cuts them. */
function cardTextsOf(text: string, settings: StudioSettings): string[] {
    const [, content] = splitNoteIntoFrontmatterAndContent(text);
    return parse(content, parserOptionsFromSettings(settings)).map((card) => card.text);
}

/**
 * A card written into a note as it reads there, or null when it does not read as one card of its kind or does not leave
 * the card after it whole (a code fence that is never closed takes in all that follows).
 */
function readAsOneCard(
    card: ImportedCard,
    kind: ExportKind,
    settings: StudioSettings,
): GuidCard | null {
    const markdown = `a\n${settings.multilineCardSeparator}\nb`;
    const frame = cardFrame({ markdown, clozeNeedsCurlyPattern: false }, markersOf(settings));
    const next = { markdown, guid: "next", frame: frame ?? undefined };
    const read = guidCardsOf(formatDeckNote("#tag", [card, next]), settings);
    const whole =
        read.length === 2 &&
        read[0].guid === card.guid &&
        read[0].kind === kind &&
        read[1].front === "a" &&
        read[1].back === "b";
    return whole ? read[0] : null;
}

const normalise = (text: string): string => text.replace(/\s+/g, " ").trim();

const sameNumbers = (a: number[], b: number[]): boolean =>
    a.length === b.length && a.every((n, at) => n === b[at]);

// clozecraft's own rules for the number and hint parts of a cloze pattern (they are not exported)
const NUMBER_PART = /\[(?:(?:\\\])?[^\]]?)+?\d+(?:(?:\\\])?[^\]]?)+?\]/;
const HINT_PART = /\[(?:(?:\\\])?[^\]]?)+?hint(?:(?:\\\])?[^\]]?)+?\]/;
const partText = (part: string): string =>
    part.slice(1, -1).replace(/\\\[/g, "[").replace(/\\]/g, "]");

/** One cloze written in a pattern such as `==[123;;]answer[;;hint]==`; `number` null leaves the number part out. */
function renderCloze(raw: string, answer: string, number: string | null, hint: string): string {
    const numberPart = NUMBER_PART.exec(raw);
    const hintPart = HINT_PART.exec(raw);
    if (numberPart === null || hintPart === null) return answer;
    const parts = [
        {
            at: numberPart.index,
            length: numberPart[0].length,
            text: number === null ? "" : partText(numberPart[0]).replace(/\d+/, number),
        },
        {
            at: hintPart.index,
            length: hintPart[0].length,
            text: hint === "" ? "" : partText(hintPart[0]).replace("hint", hint),
        },
    ].sort((a, b) => b.at - a.at);
    let out = raw;
    for (const part of parts)
        out = out.slice(0, part.at) + "\u0000" + out.slice(part.at + part.length);
    // The answer keyword is outside the two parts; the parts go back in after it is replaced
    out = out.replace("answer", () => answer);
    for (const part of [...parts].reverse()) out = out.replace("\u0000", () => part.text);
    return out;
}

/**
 * Anki's cloze text in the cloze syntax the card already uses: the first cloze pattern of the settings that reads the
 * card's current text, with its kind of numbering (none, numbers, or overlapping letters). When the card's syntax
 * cannot hold Anki's clozes (or none is found), the importer's conversion is used.
 */
function clozeInCardSyntax(
    ankiText: string,
    currentText: string,
    settings: StudioSettings,
): string | null {
    const pieces = splitClozes(ankiText, settings.latexClozes, "sync");
    if (pieces !== null) {
        const spans = pieces.filter((piece): piece is ClozeSpan => typeof piece !== "string");
        const { clozePatterns, latexClozes } = settings;
        const code = prepareCodeClozes(currentText, clozePatterns, clozeTypeReader(latexClozes));
        for (const raw of code?.patterns ?? clozePatterns) {
            let type: ClozeTypeEnum | null;
            try {
                type = new ClozePattern(raw).getMainClozeType(currentText);
            } catch {
                continue;
            }
            if (type === null) continue;
            const single = spans.every((span) => span.ids.length === 1);
            let numberOf: ((span: ClozeSpan, at: number) => string | null) | null = null;
            if (type === ClozeTypeEnum.CLASSIC && single) numberOf = (span) => String(span.ids[0]);
            else if (type === ClozeTypeEnum.OVERLAPPING)
                numberOf = (span) => overlappingLabel(span.ids);
            // Simple prose and math blanks are numbered by pattern, not by position in the
            // sentence. Preserve those ordinals explicitly even when the formula comes first.
            else if (
                type === ClozeTypeEnum.SIMPLE &&
                single &&
                spans.some((span) => span.inMath) &&
                spans.some((span) => !span.inMath) &&
                spans.every((span) => span.ids[0] > 0 && span.ids[0] <= spans.length)
            )
                numberOf = (span) => String(span.ids[0]);
            else if (
                type === ClozeTypeEnum.SIMPLE &&
                single &&
                spans.every((span, at) => span.ids[0] === at + 1)
            )
                numberOf = () => null;
            if (numberOf === null) break;
            let at = 0;
            return pieces
                .map((piece) => {
                    if (typeof piece === "string") return piece;
                    const label = numberOf(piece, at++);
                    if (piece.inMath) return asMathCloze(piece, label);
                    return renderCloze(raw, piece.text, label, piece.hint);
                })
                .join("");
        }
    }
    return convertAnkiClozes(ankiText, settings.latexClozes, "sync");
}

/** The lines of one file, with the edits the actions make to them (see `applyToNotes`). */
interface LineEdits {
    text: string;
    done: SyncAction[];
    failed: ApplyResult["failed"];
    records: ApplyResult["records"];
}

type LineAction = SyncAction & { kind: "pull-update" | "push-add" | "relink" | "match-imported" };

/**
 * Applies the line edits of one file to its text, from the bottom of the file up so the line numbers of the ones above
 * stay right. Each card is first read again as the collector reads it: if it is not the card the planner saw, the edit
 * fails as "changed since planning". A rewritten card must read back as the same kind of card with the new text (a
 * cloze: with the same cloze numbers and text), or the edit fails as "card format not supported for sync".
 */
function editLines(
    text: string,
    actions: LineAction[],
    pulled: Map<SyncAction, Sides>,
    settings: StudioSettings,
): LineEdits {
    const separators = separatorsOf(settings);
    const lines = text.split("\n");
    const out: LineEdits = { text, done: [], failed: [], records: [] };
    const sorted = [...actions].sort((a, b) => b.card.firstLine - a.card.firstLine);

    for (const action of sorted) {
        const { card } = action;
        const fail = (error: string) => out.failed.push({ action, error });
        if (action.kind !== "pull-update" && card.guid === null) {
            fail("card has no guid: call assignGuids first");
            continue;
        }
        // A retried push-add whose comment is there already: nothing to write
        if (action.kind === "push-add" && card.guidLine !== null) {
            out.done.push(action);
            continue;
        }
        const current = readCardAt(lines.join("\n"), card.firstLine, settings);
        if (
            current === null ||
            current.lastLine !== card.lastLine ||
            current.kind !== card.kind ||
            cardHash(current.front, current.back) !== cardHash(card.front, card.back)
        ) {
            fail(CHANGED_SINCE_PLANNING);
            continue;
        }

        if (action.kind !== "pull-update") {
            lines.splice(card.lastLine + 1, 0, formatGuidComment(card.guid));
            out.done.push(action);
            continue;
        }

        const { note } = action;
        const markdown = pulled.get(action) ?? note.fieldsMarkdown;
        const region = lines.slice(card.firstLine, card.lastLine + 1).join("\n");
        let updated: string | null = null;
        let written: Sides | null = null;
        if (card.kind === "cloze") {
            const converted = clozeInCardSyntax(markdown.front, current.actual, current.settings);
            // The card's text without the comments the parser left in it
            const core = current.actual.replace(/(\s*<!--[\s\S]*?-->)+\s*$/, "").trim();
            const at = core === "" ? -1 : region.indexOf(core);
            if (converted !== null && at >= 0) {
                const cloze = withFenceInfo(
                    core,
                    settings.latexClozes ? restoreMathSpacing(core, converted) : converted,
                );
                const newText = [protectSeparators(cloze, separators), markdown.back.trim()]
                    .filter((part) => part !== "")
                    .join(`\n${BLANK_LINE_IN_CARD}\n`);
                updated = region.slice(0, at) + newText + region.slice(at + core.length);
            }
        } else {
            const frontAt = card.front === "" ? -1 : region.indexOf(card.front);
            const frontEnd = frontAt + card.front.length;
            const backAt =
                frontAt < 0 || card.back === "" ? -1 : region.indexOf(card.back, frontEnd);
            if (backAt >= 0) {
                const sameText = (a: string, b: string): boolean =>
                    cardHash(a, "") === cardHash(b, "");
                const front = sameText(card.front, markdown.front)
                    ? card.front
                    : protectLeadingTag(protectSeparators(markdown.front, separators));
                const back = sameText(card.back, markdown.back)
                    ? card.back
                    : protectSeparators(markdown.back, separators);
                written = { front, back };
                updated =
                    region.slice(0, frontAt) +
                    front +
                    region.slice(frontEnd, backAt) +
                    back +
                    region.slice(backAt + card.back.length);
            }
        }
        if (updated === null) {
            fail(FORMAT_NOT_SUPPORTED);
            continue;
        }

        const newLines = updated.split("\n");
        const candidate = [...lines];
        candidate.splice(card.firstLine, card.lastLine - card.firstLine + 1, ...newLines);
        const readBack = readCardAt(candidate.join("\n"), card.firstLine, settings);
        const readsBack =
            readBack !== null &&
            readBack.lastLine === card.firstLine + newLines.length - 1 &&
            readBack.kind === card.kind &&
            (card.kind === "cloze"
                ? sameNumbers(clozeNumbersOf(readBack.front), clozeNumbersOf(markdown.front)) &&
                  normalise(readBack.front) ===
                      normalise(withFenceInfo(readBack.front, markdown.front))
                : written !== null &&
                  cardHash(readBack.front, readBack.back) ===
                      cardHash(written.front, written.back));
        if (!readsBack) {
            fail(FORMAT_NOT_SUPPORTED);
            continue;
        }
        lines.splice(0, lines.length, ...candidate);
        out.done.push(action);
        out.records.push({
            guid: card.guid ?? "",
            noteId: note.noteId,
            ankiMod: note.mod,
            obsidianHash: cardHash(readBack.front, readBack.back),
            ankiMarkdownHash: cardHash(note.fieldsMarkdown.front, note.fieldsMarkdown.back),
            path: card.sourcePath,
            recheck: true,
        });
    }
    out.text = lines.join("\n");
    return out;
}

/**
 * A pulled note's front and back as Markdown, with the media its fields name saved into the vault first. A file the
 * sync pushed (known by its Anki name, see `ankiMediaLookup`) is the vault's own file: the card keeps embedding it,
 * and nothing is downloaded. Any other file is downloaded and saved the way the importer saves imported media: into
 * the `attachments` folder of the target folder, reusing a file of the same name and bytes, and under a numbered name
 * when another file has that name. A file Anki does not have stays a reference, as in an import; a download that
 * fails fails the action.
 */
async function pullMarkdown(
    vault: ImportHost,
    note: AnkiNoteView,
    options: NotesApplyOptions,
): Promise<Sides> {
    if (note.fieldsHtml === undefined) return note.fieldsMarkdown;
    const attachments = joinPath(options.targetFolder, MEDIA_FOLDER);
    const names = new Map<string, string>();
    const references = [
        ...findMediaReferences(note.fieldsHtml.front),
        ...findMediaReferences(note.fieldsHtml.back),
    ];
    for (const reference of references) {
        if (isExternalReference(reference) || names.has(reference)) continue;
        // A file the sync pushed: the card keeps embedding the vault's own file
        const pushed = options.ankiMediaToVault?.(reference) ?? null;
        let name = pushed === null ? sanitizeMediaName(reference) : vaultFileName(pushed);
        if (pushed === null && options.retrieveMedia !== undefined) {
            const data = await options.retrieveMedia(reference).catch((error: unknown) => {
                if (error instanceof AnkiUnreachableError) throw error;
                throw new Error(`could not download ${reference} from Anki: ${errorText(error)}`);
            });
            if (data !== null) {
                // As the importer: the same name and bytes is the same file; other bytes get a free name
                await vault.ensureFolder(attachments);
                name = (await writeMediaFile(vault, attachments, name, data)).name;
            }
        }
        names.set(reference, name);
    }
    const conversion = {
        htmlToMarkdown: options.htmlToMarkdown ?? obsidianHtmlToMarkdown,
        resolveMedia: (reference: string) =>
            isExternalReference(reference)
                ? null
                : (names.get(reference) ?? sanitizeMediaName(reference)),
    };
    return {
        front: fieldToMarkdown(note.fieldsHtml.front, conversion),
        back: fieldToMarkdown(note.fieldsHtml.back, conversion),
    };
}

/**
 * Carries out the note side of a plan, never writing outside a card's own lines and its comments:
 *
 * - `pull-update`: media first (see `pullMarkdown`), then the file is read again. The card must still be the card the
 *   planner saw, read with the collector's parser, or the action fails with "changed since planning" and the file is
 *   left as it is. Basic and reversed cards get only the changed side's text replaced in their lines (separators,
 *   layout, SR and anki comments and every other byte stay); a cloze card's text is replaced by Anki's, written in the
 *   cloze syntax the card already uses. The result must read back as the same kind of card with the new text, or the
 *   action fails with "card format not supported for sync" and nothing is written.
 * - `push-add`: the guid comment goes on the line after the card's last line, after the same check. The card must
 *   have a guid already (see `assignGuids`). A card that has its comment already (a retried add) needs nothing.
 * - `relink` of a card with no guid comment (a card matched again to its pending add), and `match-imported` of a card
 *   with no guid comment (a card of a deck sent earlier with the .apkg export): the comment is written, as for a
 *   push-add. With a comment, both are the Anki side's alone.
 * - `pull-add`: the note becomes a card at the end of the note the deck map gives its deck, as the importer adds
 *   cards: the deck's owned note (its tag line and deck line kept), or a new note with the deck's tag and deck line.
 *   A deck the map holds, or one with no entry, gets nothing (the action fails); so does a new note's path where a
 *   file is already. A card that would not read back as one card of its kind is left out and fails; the record of each
 *   other one holds the card as it reads in the note, so only an edit is sent to Anki. The card's comment holds the action's guid (see `assignGuids`), which the Anki side writes into
 *   the note's FS id.
 * - The deck map's stamps: the deck line goes into the same write as the cards pulled into that note, or into a
 *   write of its own (only when it changes the note; never in a note whose first line is not a tag line).
 *
 * All edits to one file are made in one read-modify-write, bottom-up. Not carried out here, and returned neither
 * done nor failed: the Anki-side kinds (`push-update`, `move-back`, a match-imported or relink of a card with a
 * comment), and `conflict`, `gone-*` and every `unlinked` reason, which go to the panel. Nothing is ever deleted.
 */
export async function applyToNotes(
    vault: ImportHost,
    actions: SyncAction[],
    options: NotesApplyOptions,
): Promise<NotesApplyResult> {
    const result: NotesApplyResult = {
        done: [],
        failed: [],
        records: [],
        stamped: [],
        stampFailed: [],
    };

    // Pulled text, with its media in the vault first
    const pulled = new Map<SyncAction, Sides>();
    const ready: SyncAction[] = [];
    for (const action of actions) {
        if (action.kind === "pull-add" && action.guid === undefined) {
            result.failed.push({
                action,
                error: "no guid for the new card: call assignGuids first",
            });
            continue;
        }
        if (action.kind === "pull-update" || action.kind === "pull-add") {
            try {
                pulled.set(action, await pullMarkdown(vault, action.note, options));
            } catch (error) {
                result.failed.push(failure(action, error));
                continue;
            }
        }
        ready.push(action);
    }

    // Line edits, by file
    const byFile = new Map<string, LineAction[]>();
    for (const action of ready) {
        const isLineEdit =
            action.kind === "pull-update" ||
            action.kind === "push-add" ||
            ((action.kind === "relink" || action.kind === "match-imported") &&
                action.card.guidLine === null);
        if (!isLineEdit) continue;
        const list = byFile.get(action.card.sourcePath) ?? [];
        list.push(action);
        byFile.set(action.card.sourcePath, list);
    }
    for (const [path, edits] of byFile) {
        try {
            const before = await vault.readText(path);
            let outcome = editLines(before, edits, pulled, options.settings);
            // A file none of whose edits changes it is not written at all
            if (outcome.text !== before) {
                await vault.processText(path, (text) => {
                    outcome = editLines(text, edits, pulled, options.settings);
                    return outcome.text;
                });
            }
            result.done.push(...outcome.done);
            result.failed.push(...outcome.failed);
            result.records.push(...outcome.records);
        } catch (error) {
            for (const action of edits) result.failed.push({ action, error: errorText(error) });
        }
    }

    // New notes from Anki, by deck, into the note the deck map gives each deck
    const entries = new Map(
        Array.from(options.deckMap?.decks.values() ?? [], (entry) => [deckKey(entry.deck), entry]),
    );
    const stampOf = new Map((options.deckMap?.stamps ?? []).map(({ path, line }) => [path, line]));
    const byDeck = new Map<
        string,
        { action: SyncAction; note: AnkiNoteView; card: ImportedCard; read: GuidCard }[]
    >();
    for (const action of ready) {
        if (action.kind !== "pull-add" || action.guid === undefined) continue;
        const { note } = action;
        const sides = pulled.get(action) ?? note.fieldsMarkdown;
        const built = buildCard(
            kindOfNote(shapeOf(note)),
            [sides.front, sides.back],
            options.basicStyle ?? "multi",
            separatorsOf(options.settings),
            options.settings.latexClozes,
        );
        if ("skipped" in built) {
            result.failed.push({ action, error: `the note cannot be a card (${built.skipped})` });
            continue;
        }
        const frame = cardFrame(built, markersOf(options.settings)) ?? undefined;
        const card = { markdown: built.markdown, guid: action.guid, frame };
        const read = readAsOneCard(card, kindOfNote(shapeOf(note)), options.settings);
        if (read === null) {
            result.failed.push({ action, error: NOT_READ_BACK });
            continue;
        }
        const list = byDeck.get(deckKey(note.deck)) ?? [];
        list.push({ action, note, card, read });
        byDeck.set(deckKey(note.deck), list);
    }
    for (const [key, list] of byDeck) {
        const entry = entries.get(key);
        const fail = (error: string) => {
            for (const { action } of list) result.failed.push({ action, error });
        };
        if (options.deckMap === undefined) {
            fail("no deck map: new cards from Anki go only where the deck map puts them");
            continue;
        }
        if (entry === undefined || entry.status === "held" || entry.path === null) {
            fail(`the note of deck ${list[0].note.deck} waits to be settled by hand`);
            continue;
        }
        const path = entry.path;
        const stamp = stampOf.get(path);
        // A card that does not read in the note as it does alone is left out of the write, and so is every card when the
        // note's own cards would read differently
        let kept = list;
        // As the importer: after a closing marker when the card the note ends with is still open
        const closings = [...new Set(["", markersOf(options.settings).end])];
        const withCards = (
            write: (cards: ImportedCard[], closing: string) => string,
            unchanged: string,
        ): string => {
            kept = list;
            // Adding cards trims the end of the note
            const own = cardTextsOf(unchanged.trimEnd(), options.settings);
            while (kept.length > 0) {
                let best: typeof list = [];
                for (const closing of closings) {
                    const text = write(
                        kept.map(({ card }) => card),
                        closing,
                    );
                    const now = cardTextsOf(text, options.settings);
                    if (own.some((one, at) => now[at] !== one)) continue;
                    const written = new Map(
                        guidCardsOf(text, options.settings).map((card) => [card.guid, card]),
                    );
                    const readable = kept.filter(({ read }) => {
                        const found = written.get(read.guid);
                        return (
                            found?.kind === read.kind &&
                            found.front === read.front &&
                            found.back === read.back
                        );
                    });
                    if (readable.length === kept.length) return text;
                    if (readable.length > best.length) best = readable;
                }
                kept = best;
            }
            return unchanged;
        };
        try {
            if (entry.status === "owned") {
                // No tags: the tag line of an existing note is never rewritten, and its deck line is kept
                await vault.processText(path, (text) => {
                    const added = withCards(
                        (cards, closing) => appendToDeckNote(text, cards, [], closing),
                        text,
                    );
                    return stamp === undefined ? added : stampedText(added, stamp);
                });
                if (stamp !== undefined) result.stamped.push(path);
            } else {
                // A file where the new note would go is not the deck's: nothing is written into it
                if (await vault.exists(path)) {
                    fail(`a file is where the note of deck ${entry.deck} would go: ${path}`);
                    continue;
                }
                const tags = tagLine(entry.tag ?? options.flashcardTag, []);
                const text = withCards((cards) => formatDeckNote(tags, cards, entry.deck), "");
                if (text !== "") {
                    await vault.ensureFolder(path.slice(0, path.lastIndexOf("/")));
                    await vault.createText(path, text);
                }
            }
        } catch (error) {
            fail(errorText(error));
            continue;
        }
        for (const entryOfList of list)
            if (!kept.includes(entryOfList))
                result.failed.push({ action: entryOfList.action, error: NOT_READ_BACK });
        for (const { action, note, card, read } of kept) {
            result.done.push(action);
            result.records.push({
                guid: card.guid,
                noteId: note.noteId,
                ankiMod: note.mod,
                obsidianHash: cardHash(read.front, read.back),
                ankiMarkdownHash: cardHash(note.fieldsMarkdown.front, note.fieldsMarkdown.back),
                path,
                linkedAt: options.now ?? Date.now(),
                recheck: true,
            });
        }
    }

    // The deck lines of notes that got no card now
    for (const [path, line] of stampOf) {
        if (result.stamped.includes(path)) continue;
        try {
            const before = await vault.readText(path);
            if (stampedText(before, line) === before) continue;
            await vault.processText(path, (text) => stampedText(text, line));
            result.stamped.push(path);
        } catch (error) {
            result.stampFailed.push({ path, error: errorText(error) });
        }
    }
    return result;
}

/**
 * The text without a card: its lines and its `<!--anki:...-->` comment (its schedule comment is in its lines), or null
 * when the card is not the one the planner saw (read as the collector reads it) or its comment no longer holds its
 * guid. No other line is touched, blank lines around the card included.
 */
function withoutCard(text: string, card: LinkedCard, settings: StudioSettings): string | null {
    const lines = text.split("\n");
    const current = readCardAt(text, card.firstLine, settings);
    if (
        current === null ||
        current.lastLine !== card.lastLine ||
        current.kind !== card.kind ||
        cardHash(current.front, current.back) !== cardHash(card.front, card.back)
    )
        return null;
    let last = card.lastLine;
    if (card.guidLine !== null) {
        const found = GUID_COMMENT.exec(lines[card.guidLine] ?? "");
        if (found === null || decodeGuid(found[1]) !== card.guid) return null;
        last = Math.max(last, card.guidLine);
    }
    lines.splice(card.firstLine, last - card.firstLine + 1);
    return lines.join("\n");
}

/**
 * Deletes a card from its note, for the panel's "Delete in Obsidian" after the user confirmed it: the card's lines and
 * its comments go, nothing else. Rejects with "changed since planning", leaving the note as it is, when the card is
 * not the one the sync listed.
 */
export async function deleteCardLines(
    vault: ImportHost,
    card: LinkedCard,
    settings: StudioSettings,
): Promise<void> {
    if (withoutCard(await vault.readText(card.sourcePath), card, settings) === null)
        throw new Error(CHANGED_SINCE_PLANNING);
    await vault.processText(card.sourcePath, (text) => {
        const updated = withoutCard(text, card, settings);
        if (updated === null) throw new Error(CHANGED_SINCE_PLANNING);
        return updated;
    });
}

export interface ScheduleApplyResult {
    done: ScheduleUpdate[];
    failed: { update: ScheduleUpdate; error: string }[];
    /** The schedule (fixed fields, see `segmentSchedule`) each done update's segment has in the note after it. */
    written: Map<ScheduleUpdate, string>;
}

const SR_COMMENT = /<!--SR:(.*?)-->/;

/** Whether a segment's fields are FSRS's (ten fixed fields) rather than SM-2's (three). */
const isFsrs = (fields: string[]): boolean => fields[0].trim() === FSRS_COMMENT_PREFIX;

/** A segment written for a card never reviewed, which holds no values to keep. */
const isPlaceholder = (fields: string[]): boolean =>
    isFsrs(fields)
        ? fields[1]?.trim() === "-"
        : fields[0].trim().startsWith(Sm2State.dummyDueDateForNewCard);

/**
 * One segment (the text between two `!`) with an update made to it: the new schedule (with `keepFields` from the old
 * one when both are in the same format), then the old metadata tokens with the update's suspended and flag. A
 * state-only update keeps the schedule's fields and FSRS-7's token as they were.
 */
function updatedSegment(old: string | null, update: ScheduleUpdate, placeholder: string): string {
    const base = (old ?? placeholder).trim();
    const fields = base.split(",");
    const fixedCount = isFsrs(fields) ? 10 : 3;
    const fixed = fields.slice(0, fixedCount);
    const meta = parseSegmentMeta(base);
    if (update.meta?.suspended !== undefined) meta.suspended = update.meta.suspended;
    if (update.meta?.flag !== undefined) meta.flag = update.meta.flag;

    let schedule: string[];
    if (update.toNew === true) {
        // As a never-reviewed card's segment is written
        schedule = placeholder.split(",");
    } else if (update.srSegment === null) {
        const fsrs7 = fields
            .slice(fixedCount)
            .filter((token) => token.trim().startsWith(FSRS7_TOKEN_PREFIX));
        schedule = [...fixed, ...fsrs7];
    } else {
        schedule = update.srSegment.replace(/^!/, "").split(",");
        const keep = old !== null && isFsrs(schedule) === isFsrs(fields) && !isPlaceholder(fields);
        for (const at of keep ? (update.keepFields ?? []) : []) {
            if (at < schedule.length && fixed[at] !== undefined) schedule[at] = fixed[at].trim();
        }
    }
    return schedule.join(",") + formatMetaTokens(meta);
}

/**
 * The text of an SR comment (between `<!--SR:` and `-->`) with one segment changed, counting segments as the reader
 * does (the non-empty pieces between `!`). A comment with fewer segments gets placeholders up to it.
 */
function editComment(comment: string, update: ScheduleUpdate, placeholder: string): string {
    const pieces = comment.split("!");
    let seen = -1;
    for (let at = 0; at < pieces.length; at++) {
        if (pieces[at].trim() === "") continue;
        seen++;
        if (seen === update.segment) {
            pieces[at] = updatedSegment(pieces[at], update, placeholder);
            return pieces.join("!");
        }
    }
    let out = comment;
    for (; seen < update.segment - 1; seen++) out += "!" + placeholder;
    return out + "!" + updatedSegment(null, update, placeholder);
}

/**
 * Applies the schedule updates of one file to its text, card by card from the bottom up. Each card is first read
 * again as the collector reads it; a card that is not the one collected, or whose clozes in code have other slots in the
 * comment by now (see `hasPlannedSlots`), fails as "changed since planning". Only its
 * SR comment changes: the first one in its lines, or a new one on the line after the card when it has none. The card
 * must read back as the same card.
 */
function editSchedules(
    text: string,
    updates: ScheduleUpdate[],
    settings: StudioSettings,
): {
    text: string;
    done: ScheduleUpdate[];
    failed: ScheduleApplyResult["failed"];
    written: ScheduleApplyResult["written"];
} {
    const out = {
        text,
        done: [] as ScheduleUpdate[],
        failed: [] as ScheduleApplyResult["failed"],
        written: new Map<ScheduleUpdate, string>(),
    };
    const lines = text.split("\n");
    const byCard = new Map<number, ScheduleUpdate[]>();
    for (const update of updates) {
        const list = byCard.get(update.card.firstLine) ?? [];
        list.push(update);
        byCard.set(update.card.firstLine, list);
    }
    const placeholder =
        settings.algorithm === SchedulerKind.FSRS
            ? FSRS_EMPTY_SCHEDULE_COMMENT.slice(1)
            : `${Sm2State.dummyDueDateForNewCard},${Sm2State.initialInterval},${settings.baseEase}`;

    for (const firstLine of [...byCard.keys()].sort((a, b) => b - a)) {
        const group = byCard.get(firstLine);
        const { card } = group[0];
        const fail = (error: string) => {
            for (const update of group) out.failed.push({ update, error });
        };
        const current = readCardAt(lines.join("\n"), card.firstLine, settings);
        if (
            current === null ||
            current.lastLine !== card.lastLine ||
            current.kind !== card.kind ||
            cardHash(current.front, current.back) !== cardHash(card.front, card.back) ||
            group.some((update) => update.card.lastLine !== card.lastLine) ||
            !hasPlannedSlots(current, group)
        ) {
            fail(CHANGED_SINCE_PLANNING);
            continue;
        }

        const candidate = [...lines];
        let at = -1;
        for (let line = card.firstLine; line <= card.lastLine && at < 0; line++)
            if (SR_COMMENT.test(lines[line])) at = line;
        let lastLine = card.lastLine;
        if (at >= 0) {
            candidate[at] = lines[at].replace(SR_COMMENT, (_match, comment: string) => {
                let edited = comment;
                for (const update of group) edited = editComment(edited, update, placeholder);
                return `<!--SR:${edited}-->`;
            });
        } else {
            let comment = "";
            for (const update of group) comment = editComment(comment, update, placeholder);
            candidate.splice(card.lastLine + 1, 0, `<!--SR:${comment}-->`);
            lastLine++;
        }

        const readBack = readCardAt(candidate.join("\n"), card.firstLine, settings);
        if (
            readBack === null ||
            readBack.lastLine !== lastLine ||
            readBack.kind !== card.kind ||
            cardHash(readBack.front, readBack.back) !== cardHash(card.front, card.back) ||
            !keepsCodeCards(
                lines.join("\n"),
                candidate.join("\n"),
                { before: card.lastLine, after: lastLine },
                settings,
            )
        ) {
            fail(FORMAT_NOT_SUPPORTED);
            continue;
        }
        lines.splice(0, lines.length, ...candidate);
        out.done.push(...group);
        const comment = SR_COMMENT.exec(candidate[at >= 0 ? at : card.lastLine + 1])?.[1] ?? "";
        const pieces = CommentParser.splitSegments(comment);
        for (const update of group)
            if (pieces[update.segment] !== undefined)
                out.written.set(update, segmentSchedule(pieces[update.segment]));
    }
    out.text = lines.join("\n");
    return out;
}

/**
 * Writes Anki's schedules and card states (from `pullSchedules` and `syncStates`) into the cards' SR comments, never
 * writing anything else: only the segments named change, and in them only the schedule fields and the `susp` and
 * `flag=` tokens; `id=`, other tokens and every other byte of the note stay. A card with no SR comment gets one on the
 * line after its last line, with placeholders for the segments before the one written.
 *
 * Each file is read, edited and written in one read-modify-write, the same guarded way as `applyToNotes`: a card whose
 * text changed since it was collected is skipped and reported ("changed since planning"), and a card that would not
 * read back as the same card is left as it was ("card format not supported for sync").
 */
export async function applyScheduleUpdates(
    vault: ImportHost,
    updates: ScheduleUpdate[],
    options: { settings: StudioSettings },
): Promise<ScheduleApplyResult> {
    const result: ScheduleApplyResult = { done: [], failed: [], written: new Map() };
    const byFile = new Map<string, ScheduleUpdate[]>();
    for (const update of updates) {
        const list = byFile.get(update.card.sourcePath) ?? [];
        list.push(update);
        byFile.set(update.card.sourcePath, list);
    }
    for (const [path, edits] of byFile) {
        try {
            const before = await vault.readText(path);
            let outcome = editSchedules(before, edits, options.settings);
            if (outcome.text !== before) {
                await vault.processText(path, (text) => {
                    outcome = editSchedules(text, edits, options.settings);
                    return outcome.text;
                });
            }
            result.done.push(...outcome.done);
            result.failed.push(...outcome.failed);
            for (const [update, schedule] of outcome.written) result.written.set(update, schedule);
        } catch (error) {
            for (const update of edits) result.failed.push({ update, error: errorText(error) });
        }
    }
    return result;
}
