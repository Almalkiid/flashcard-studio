import { ApplyResult, errorText } from "src/anki-sync/apply-anki";
import { cardHash, newGuid } from "src/anki-sync/card-text";
import { modelFor } from "src/anki-sync/note-types";
import { AnkiNoteView, SyncAction } from "src/anki-sync/plan-sync";
import { ImportHost } from "src/import-export/anki-importer";
import { NoteKind } from "src/import-export/anki-types";
import {
    BasicStyle,
    BLANK_LINE_IN_CARD,
    buildCard,
    CardSeparators,
    DEFAULT_SEPARATORS,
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
    tagLine,
} from "src/import-export/deck-note";
import { convertClozesToAnki } from "src/import-export/export-cloze";
import { LinkedCard } from "src/import-export/export-collector";
import { formatGuidComment } from "src/import-export/guid-comment";

export interface NotesApplyOptions {
    /** Where new deck notes go, as the importer's target folder (deck folders and a note per deck in it). */
    targetFolder: string;
    /** The tag that makes a note flashcards (`#flashcards`), for the tag line of a new deck note. */
    flashcardTag: string;
    /** The cloze patterns of the settings, to check that a cloze card is still what was planned. */
    clozePatterns: string[];
    /** How new basic cards are written; the importer's default, several lines, when not given. */
    basicStyle?: BasicStyle;
    separators?: CardSeparators;
}

export const CHANGED_SINCE_PLANNING = "changed since planning";

const COMMENT = /<!--[\s\S]*?-->/g;
const normalise = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * Where a card's front and back are in the text of its lines, or null when those lines are no longer the card the
 * planner saw. The check is exact for basic and reversed cards: the front and then the back must be there word for
 * word, and around them only one card separator, spaces and comments. A cloze card's lines must convert to the
 * same Anki text and extra (whitespace normalised), as the collector converts them.
 */
function locate(
    region: string,
    card: LinkedCard,
    clozePatterns: string[],
    separators: CardSeparators,
): { frontAt: number; frontEnd: number; backAt: number; backEnd: number } | null {
    if (card.kind === "cloze") {
        const converted = convertClozesToAnki(region.replace(COMMENT, "").trim(), clozePatterns);
        const expected =
            card.back === "" ? card.front : `${card.front}\n${BLANK_LINE_IN_CARD}\n${card.back}`;
        return converted !== null && normalise(converted) === normalise(expected)
            ? { frontAt: -1, frontEnd: -1, backAt: -1, backEnd: -1 }
            : null;
    }
    if (card.front === "" || card.back === "") return null;
    const frontAt = region.indexOf(card.front);
    if (frontAt < 0) return null;
    const frontEnd = frontAt + card.front.length;
    const backAt = region.indexOf(card.back, frontEnd);
    if (backAt < 0) return null;
    const backEnd = backAt + card.back.length;
    const rest = (region.slice(0, frontAt) + region.slice(frontEnd, backAt) + region.slice(backEnd))
        .replace(COMMENT, "")
        .replace(/\s+/g, "");
    return Object.values(separators).includes(rest) ? { frontAt, frontEnd, backAt, backEnd } : null;
}

interface LineEdits {
    text: string;
    done: SyncAction[];
    failed: ApplyResult["failed"];
    records: ApplyResult["records"];
}

/**
 * Applies the line edits of one file to its text: a pull-update replaces the card's front and back in its lines, a
 * push-add puts the guid comment on the line after the card's last line. Edits run from the bottom of the file up,
 * so the line numbers of the ones above stay right. An edit whose card is not where and what it was is left out.
 */
function editLines(
    text: string,
    actions: (SyncAction & { kind: "pull-update" | "push-add" })[],
    options: NotesApplyOptions,
): LineEdits {
    const separators = options.separators ?? DEFAULT_SEPARATORS;
    const lines = text.split("\n");
    const out: LineEdits = { text, done: [], failed: [], records: [] };
    const sorted = [...actions].sort((a, b) => b.card.firstLine - a.card.firstLine);

    for (const action of sorted) {
        const { card } = action;
        const fail = (error: string) => out.failed.push({ action, error });
        if (action.kind === "push-add" && card.guid === null) {
            fail("card has no guid: call assignGuids first");
            continue;
        }
        if (action.kind === "pull-update" && card.kind === "cloze") {
            fail("cloze cards are not written back from Anki yet");
            continue;
        }
        if (card.lastLine >= lines.length) {
            fail(CHANGED_SINCE_PLANNING);
            continue;
        }
        const region = lines.slice(card.firstLine, card.lastLine + 1).join("\n");
        const at = locate(region, card, options.clozePatterns, separators);
        if (at === null) {
            fail(CHANGED_SINCE_PLANNING);
            continue;
        }

        if (action.kind === "push-add") {
            lines.splice(card.lastLine + 1, 0, formatGuidComment(card.guid));
            out.done.push(action);
            continue;
        }

        const { note } = action;
        const sameText = (a: string, b: string): boolean => cardHash(a, "") === cardHash(b, "");
        const front = sameText(card.front, note.fieldsMarkdown.front)
            ? card.front
            : protectLeadingTag(protectSeparators(note.fieldsMarkdown.front, separators));
        const back = sameText(card.back, note.fieldsMarkdown.back)
            ? card.back
            : protectSeparators(note.fieldsMarkdown.back, separators);
        const oneLine = !region.slice(at.frontEnd, at.backAt).includes("\n");
        if (oneLine && (front.includes("\n") || back.includes("\n"))) {
            fail("multi-line text cannot go into a one-line card");
            continue;
        }
        const updated =
            region.slice(0, at.frontAt) +
            front +
            region.slice(at.frontEnd, at.backAt) +
            back +
            region.slice(at.backEnd);
        lines.splice(card.firstLine, card.lastLine - card.firstLine + 1, ...updated.split("\n"));
        out.done.push(action);
        out.records.push({
            guid: card.guid ?? "",
            noteId: note.noteId,
            ankiMod: note.mod,
            obsidianHash: cardHash(front, back),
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
 * Carries out the note side of a plan, never writing outside a card's own lines and its comments:
 *
 * - `pull-update`: the file is read again, and the card's lines must still be the card the planner saw (see
 *   `locate`); if not, the action fails with "changed since planning" and the file is left as it is. Otherwise only
 *   the changed side's text is replaced in the card's lines; separators, the layout, the SR and anki comments and
 *   every other byte stay. A cloze card's text is not written back yet (it fails), and multi-line text does not go
 *   into a one-line card (it fails).
 * - `push-add`: the guid comment goes on the line after the card's last line, with the same check first. The card
 *   must have a guid already (see `assignGuids`), the one the Anki side writes in the FS id.
 * - `pull-add`: the note becomes a card at the end of its deck's note in the target folder, as the importer adds
 *   cards (a new deck note with the deck's tag when there is none). The tag line of an existing note is not changed.
 *   The card gets a new guid in its comment; the record holds the note id, the key for a note with no FS id.
 *
 * All edits to one file are made in one read-modify-write, bottom-up. Not carried out here, and returned neither
 * done nor failed: the Anki-side kinds (`push-update`, `move-back`, `match-imported`, `relink`), and `conflict`,
 * `gone-*` and every `unlinked` reason, which go to the panel. Nothing is ever deleted.
 */
export async function applyToNotes(
    vault: ImportHost,
    actions: SyncAction[],
    options: NotesApplyOptions,
): Promise<ApplyResult> {
    const result: ApplyResult = { done: [], failed: [], records: [] };

    // Line edits, by file
    const byFile = new Map<string, (SyncAction & { kind: "pull-update" | "push-add" })[]>();
    for (const action of actions) {
        if (action.kind !== "pull-update" && action.kind !== "push-add") continue;
        const list = byFile.get(action.card.sourcePath) ?? [];
        list.push(action);
        byFile.set(action.card.sourcePath, list);
    }
    for (const [path, edits] of byFile) {
        try {
            let outcome = editLines(await vault.readText(path), edits, options);
            // A file none of whose edits applies is not written at all
            if (outcome.done.length > 0) {
                await vault.processText(path, (text) => {
                    outcome = editLines(text, edits, options);
                    return outcome.text;
                });
            }
            result.done.push(...outcome.done);
            result.failed.push(...outcome.failed);
            result.records.push(...outcome.records);
        } catch (error) {
            const message = errorText(error);
            for (const action of edits) result.failed.push({ action, error: message });
        }
    }

    // New notes from Anki, by deck
    const byDeck = new Map<
        string,
        { action: SyncAction; note: AnkiNoteView; card: ImportedCard }[]
    >();
    const separators = options.separators ?? DEFAULT_SEPARATORS;
    for (const action of actions) {
        if (action.kind !== "pull-add") continue;
        const { note } = action;
        const built = buildCard(
            kindOf(note),
            [note.fieldsMarkdown.front, note.fieldsMarkdown.back],
            options.basicStyle ?? "multi",
            separators,
        );
        if ("skipped" in built) {
            result.failed.push({ action, error: `the note cannot be a card (${built.skipped})` });
            continue;
        }
        const list = byDeck.get(note.deck) ?? [];
        list.push({ action, note, card: { markdown: built.markdown, guid: newGuid() } });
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
            const message = errorText(error);
            for (const { action } of entries) result.failed.push({ action, error: message });
            continue;
        }
        for (const { action, note, card } of entries) {
            const hash = cardHash(note.fieldsMarkdown.front, note.fieldsMarkdown.back);
            result.done.push(action);
            result.records.push({
                guid: card.guid,
                noteId: note.noteId,
                ankiMod: note.mod,
                obsidianHash: hash,
                ankiMarkdownHash: hash,
                path,
            });
        }
    }
    return result;
}
