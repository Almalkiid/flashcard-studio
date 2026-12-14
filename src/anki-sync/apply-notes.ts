import { ClozeTypeEnum } from "clozecraft";
import { ClozePattern } from "clozecraft/dist/implementation/ClozePattern";
import { htmlToMarkdown as obsidianHtmlToMarkdown } from "obsidian";

import { ApplyResult, errorText, vaultFileName } from "src/anki-sync/apply-anki";
import { cardHash } from "src/anki-sync/card-text";
import { modelFor } from "src/anki-sync/note-types";
import { AnkiNoteView, SyncAction } from "src/anki-sync/plan-sync";
import { parse, parserOptionsFromSettings } from "src/cards/parse";
import { QuestionText } from "src/data/data-structures/card/question";
import { StudioSettings } from "src/data/settings-model";
import {
    ClozeSpan,
    convertAnkiClozes,
    overlappingLabel,
    splitClozes,
} from "src/import-export/anki-cloze";
import {
    ImportHost,
    MEDIA_FOLDER,
    sanitizeMediaName,
    writeMediaFile,
} from "src/import-export/anki-importer";
import { NoteKind } from "src/import-export/anki-types";
import {
    BasicStyle,
    BLANK_LINE_IN_CARD,
    buildCard,
    CardSeparators,
    protectLeadingTag,
    protectSeparators,
} from "src/import-export/card-builder";
import {
    appendToDeckNote,
    deckNotePath,
    deckTagOfNote,
    deckTags,
    formatDeckNote,
    ImportedCard,
    joinPath,
    tagLine,
} from "src/import-export/deck-note";
import { clozeNumbersOf, ExportKind, questionSides } from "src/import-export/export-collector";
import {
    fieldToMarkdown,
    findMediaReferences,
    isExternalReference,
} from "src/import-export/field-to-markdown";
import { formatGuidComment } from "src/import-export/guid-comment";
import { splitNoteIntoFrontmatterAndContent, TextDirection } from "src/utils/text";

export interface NotesApplyOptions {
    /** The settings the cards were collected with: the parser, separators and cloze patterns come from them. */
    settings: StudioSettings;
    /** Where new deck notes go, as the importer's target folder (deck folders and a note per deck in it). */
    targetFolder: string;
    /** The tag that makes a note flashcards (`#flashcards`), for the tag line of a new deck note. */
    flashcardTag: string;
    /** How new basic cards are written; the importer's default, several lines, when not given. */
    basicStyle?: BasicStyle;
    /** Obsidian's `htmlToMarkdown` (the default); tests pass a stand-in. */
    htmlToMarkdown?: (html: string) => string;
    /** A media file from Anki's media folder (see `ankiMediaFetcher`), or null when Anki has none of that name. */
    retrieveMedia?: (name: string) => Promise<Uint8Array | null>;
    /** The vault file an Anki media name stands for (`ankiMediaLookup`): a file the sync pushed, kept as it is. */
    ankiMediaToVault?: (ankiName: string) => string | null;
}

/** The card was edited (or moved) between planning and writing. */
export const CHANGED_SINCE_PLANNING = "changed since planning";
/** The card is what was planned, but its lines cannot take the new text and still read back as the same card. */
export const FORMAT_NOT_SUPPORTED = "card format not supported for sync";

type Sides = { front: string; back: string };

const separatorsOf = (settings: StudioSettings): CardSeparators => ({
    singleLine: settings.singleLineCardSeparator,
    singleLineReversed: settings.singleLineReversedCardSeparator,
    multiLine: settings.multilineCardSeparator,
    multiLineReversed: settings.multilineReversedCardSeparator,
});

interface ReadCard extends Sides {
    kind: ExportKind;
    lastLine: number;
    /** The question's text without its tag and schedule comment, as the collector reads it. */
    actual: string;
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
    const sides = questionSides(info.cardType, actual, settings, "skip");
    if (sides === null || sides.length !== 1) return null;
    return { ...sides[0], lastLine: info.lastLineNum, actual };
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
    const pieces = splitClozes(ankiText);
    if (pieces !== null) {
        const spans = pieces.filter((piece): piece is ClozeSpan => typeof piece !== "string");
        for (const raw of settings.clozePatterns) {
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
            else if (
                type === ClozeTypeEnum.SIMPLE &&
                single &&
                spans.every((span, at) => span.ids[0] === at + 1)
            )
                numberOf = () => null;
            if (numberOf === null) break;
            let at = 0;
            return pieces
                .map((piece) =>
                    typeof piece === "string"
                        ? piece
                        : renderCloze(raw, piece.text, numberOf(piece, at++), piece.hint),
                )
                .join("");
        }
    }
    return convertAnkiClozes(ankiText);
}

/** The lines of one file, with the edits the actions make to them (see `applyToNotes`). */
interface LineEdits {
    text: string;
    done: SyncAction[];
    failed: ApplyResult["failed"];
    records: ApplyResult["records"];
}

type LineAction = SyncAction & { kind: "pull-update" | "push-add" | "relink" };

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
            const converted = clozeInCardSyntax(markdown.front, current.actual, settings);
            // The card's text without the comments the parser left in it
            const core = current.actual.replace(/(\s*<!--[\s\S]*?-->)+\s*$/, "").trim();
            const at = core === "" ? -1 : region.indexOf(core);
            if (converted !== null && at >= 0) {
                const newText = [protectSeparators(converted, separators), markdown.back.trim()]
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
                  normalise(readBack.front) === normalise(markdown.front)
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
        });
    }
    out.text = lines.join("\n");
    return out;
}

/** The kind of card a pulled note makes: by the plugin's own type, else by the name of the note's type. */
function kindOf(note: AnkiNoteView): NoteKind {
    if (note.modelName === modelFor("cloze") || /cloze/i.test(note.modelName)) return "cloze";
    if (note.modelName === modelFor("reversed") || /revers/i.test(note.modelName))
        return "reversed";
    return "basic";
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
 * - `relink` of a card with no guid comment (a card matched again to its pending add): the comment is written, as for
 *   a push-add. A relink of a card with a comment is the Anki side's alone.
 * - `pull-add`: the note becomes a card at the end of its deck's note in the target folder, as the importer adds
 *   cards (a new deck note with the deck's tag when there is none). The tag line of an existing note is not changed.
 *   The card's comment holds the action's guid (see `assignGuids`), which the Anki side writes into the note's FS id.
 *
 * All edits to one file are made in one read-modify-write, bottom-up. Not carried out here, and returned neither
 * done nor failed: the Anki-side kinds (`push-update`, `move-back`, `match-imported`, a relink of a card with a
 * comment), and `conflict`, `gone-*` and every `unlinked` reason, which go to the panel. Nothing is ever deleted.
 */
export async function applyToNotes(
    vault: ImportHost,
    actions: SyncAction[],
    options: NotesApplyOptions,
): Promise<ApplyResult> {
    const result: ApplyResult = { done: [], failed: [], records: [] };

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
                result.failed.push({ action, error: errorText(error) });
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
            (action.kind === "relink" && action.card.guidLine === null);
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

    // New notes from Anki, by deck
    const byDeck = new Map<
        string,
        { action: SyncAction; note: AnkiNoteView; sides: Sides; card: ImportedCard }[]
    >();
    for (const action of ready) {
        if (action.kind !== "pull-add" || action.guid === undefined) continue;
        const { note } = action;
        const sides = pulled.get(action) ?? note.fieldsMarkdown;
        const built = buildCard(
            kindOf(note),
            [sides.front, sides.back],
            options.basicStyle ?? "multi",
            separatorsOf(options.settings),
        );
        if ("skipped" in built) {
            result.failed.push({ action, error: `the note cannot be a card (${built.skipped})` });
            continue;
        }
        const list = byDeck.get(note.deck) ?? [];
        list.push({ action, note, sides, card: { markdown: built.markdown, guid: action.guid } });
        byDeck.set(note.deck, list);
    }
    let tagOfDeck: Map<string, string> | null = null;
    for (const [deck, entries] of byDeck) {
        const path = deckNotePath(options.targetFolder, deck);
        const cards = entries.map((entry) => entry.card);
        try {
            if (await vault.exists(path)) {
                // No tags: the tag line of an existing note is never rewritten
                await vault.processText(path, (text) => appendToDeckNote(text, cards, []));
            } else {
                if (tagOfDeck === null) {
                    // As the importer: a deck note made again keeps the tag the folder's notes have
                    const existing = new Map<string, string>();
                    const decks = [...byDeck.keys()];
                    const paths = new Map(
                        decks.map((name) => [deckNotePath(options.targetFolder, name), name]),
                    );
                    for (const notePath of await vault.listNotes(options.targetFolder)) {
                        const name = paths.get(notePath);
                        if (name === undefined) continue;
                        const tag = deckTagOfNote(
                            await vault.readText(notePath),
                            options.flashcardTag,
                        );
                        if (tag !== null) existing.set(name, tag);
                    }
                    tagOfDeck = deckTags(options.flashcardTag, decks, existing);
                }
                await vault.ensureFolder(path.slice(0, path.lastIndexOf("/")));
                await vault.createText(
                    path,
                    formatDeckNote(tagLine(tagOfDeck.get(deck), []), cards),
                );
            }
        } catch (error) {
            for (const { action } of entries)
                result.failed.push({ action, error: errorText(error) });
            continue;
        }
        for (const { action, note, sides, card } of entries) {
            result.done.push(action);
            result.records.push({
                guid: card.guid,
                noteId: note.noteId,
                ankiMod: note.mod,
                obsidianHash: cardHash(sides.front, sides.back),
                ankiMarkdownHash: cardHash(note.fieldsMarkdown.front, note.fieldsMarkdown.back),
                path,
            });
        }
    }
    return result;
}
