import { htmlToMarkdown as obsidianHtmlToMarkdown } from "obsidian";

import { AnkiConnect } from "src/anki-sync/anki-connect";
import { cardHash, newGuid } from "src/anki-sync/card-text";
import { ensureNoteTypes, fieldsFor, modelFor } from "src/anki-sync/note-types";
import { AnkiNoteView, SyncAction } from "src/anki-sync/plan-sync";
import { LinkRecord } from "src/anki-sync/sync-state";
import { ExportMediaHost, NoteRenderer } from "src/import-export/anki-exporter";
import { sanitizeMediaName } from "src/import-export/anki-importer";
import { ExportKind, LinkedCard } from "src/import-export/export-collector";
import {
    FieldConversionContext,
    fieldToMarkdown,
    isExternalReference,
} from "src/import-export/field-to-markdown";

/** What an executor did: the actions it carried out, the ones that failed, and the LinkRecords to save for them. */
export interface ApplyResult {
    done: SyncAction[];
    failed: { action: SyncAction; error: string }[];
    /** One record per successful push-add, push-update, pull-update, pull-add, relink and match-imported. */
    records: LinkRecord[];
}

export interface AnkiApplyOptions {
    /** Obsidian's `htmlToMarkdown` (the default); tests pass a stand-in. */
    htmlToMarkdown?: (html: string) => string;
}

const FS_ID = "FS id";
const OWN_TYPES = new Set((["basic", "reversed", "cloze"] as ExportKind[]).map(modelFor));

/** What AnkiConnect's `notesInfo` gives for one note (an empty object for a note that does not exist). */
interface NoteInfo {
    noteId: number;
    modelName: string;
    tags: string[];
    fields: Record<string, { value: string; order: number }>;
    mod: number;
    cards: number[];
}

/** An error's message, for a failed action. */
export const errorText = (error: unknown): string =>
    error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : JSON.stringify(error);

/**
 * Gives every `push-add` whose card has no guid a new one, so both executors write the same guid: the Anki side in
 * the note's FS id, the note side in the `<!--anki:...-->` comment. Call once, before either executor. The input is
 * not changed; actions that need nothing are returned as they are.
 */
export function assignGuids(actions: SyncAction[]): SyncAction[] {
    return actions.map((action) =>
        action.kind === "push-add" && action.card.guid === null
            ? { ...action, card: { ...action.card, guid: newGuid() } }
            : action,
    );
}

function conversionContext(options: AnkiApplyOptions): FieldConversionContext {
    return {
        htmlToMarkdown: options.htmlToMarkdown ?? obsidianHtmlToMarkdown,
        // As the importer names a media file it has no copy of: the file name, made safe for the vault
        resolveMedia: (reference) =>
            isExternalReference(reference) ? null : sanitizeMediaName(reference),
    };
}

/** The front and back of a note as Markdown: by name for the plugin's own types, else its first two fields. */
function sidesOf(
    info: NoteInfo,
    conversion: FieldConversionContext,
): { front: string; back: string } {
    const fields = info.fields;
    let html: [string, string];
    if (OWN_TYPES.has(info.modelName) && ("Front" in fields || "Text" in fields)) {
        html = [
            (fields.Front ?? fields.Text)?.value ?? "",
            (fields.Back ?? fields["Back Extra"])?.value ?? "",
        ];
    } else {
        const ordered = Object.values(fields).sort((a, b) => a.order - b.order);
        html = [ordered[0]?.value ?? "", ordered[1]?.value ?? ""];
    }
    return {
        front: fieldToMarkdown(html[0], conversion),
        back: fieldToMarkdown(html[1], conversion),
    };
}

function toView(info: NoteInfo, deck: string, conversion: FieldConversionContext): AnkiNoteView {
    const fsId = info.fields[FS_ID]?.value.trim() ?? "";
    return {
        noteId: info.noteId,
        fsId: fsId === "" ? null : fsId,
        deck,
        modelName: info.modelName,
        fieldsMarkdown: sidesOf(info, conversion),
        tags: info.tags,
        mod: info.mod,
    };
}

/** A deck name as an Anki search term: quoted, with quotes, backslashes and wildcards escaped. */
function deckQuery(deck: string): string {
    return `deck:"${deck.replace(/[\\"*_]/g, "\\$&")}"`;
}

async function notesInfo(client: AnkiConnect, ids: number[]): Promise<Map<number, NoteInfo>> {
    if (ids.length === 0) return new Map();
    const infos = await client.call<(NoteInfo | Record<string, never>)[]>("notesInfo", {
        notes: ids,
    });
    const found = new Map<number, NoteInfo>();
    for (const info of infos) if ("noteId" in info) found.set(info.noteId, info as NoteInfo);
    return found;
}

/**
 * Reads the notes of Anki decks (each with its subdecks) as the planner sees them: fields as Markdown, the FS id
 * (null when the note has none, or it is empty) and the deck of the note's first card. Three requests in all.
 */
export async function readAnkiNotes(
    client: AnkiConnect,
    ankiDecks: string[],
    options: AnkiApplyOptions = {},
): Promise<AnkiNoteView[]> {
    if (ankiDecks.length === 0) return [];
    const found = (await client.multi(
        ankiDecks.map((deck) => ({ action: "findNotes", params: { query: deckQuery(deck) } })),
    )) as number[][];
    const ids = [...new Set(found.flat())];
    const infos = [...(await notesInfo(client, ids)).values()];
    const firstCards = infos.map((info) => info.cards[0]).filter((id) => id !== undefined);
    const cards =
        firstCards.length === 0
            ? []
            : await client.call<{ cardId?: number; deckName?: string }[]>("cardsInfo", {
                  cards: firstCards,
              });
    const deckOfCard = new Map(cards.map((card) => [card.cardId, card.deckName ?? ""]));
    const conversion = conversionContext(options);
    return infos.map((info) => toView(info, deckOfCard.get(info.cards[0]) ?? "", conversion));
}

/** Base64 text of bytes, for `storeMediaFile`. */
function toBase64(data: Uint8Array): string {
    let binary = "";
    for (let at = 0; at < data.length; at += 0x8000) {
        binary += String.fromCharCode(...data.subarray(at, at + 0x8000));
    }
    return btoa(binary);
}

/** The fields to write for a card into an existing note: the plugin's own fields, or the note's first two. */
function updateFields(
    card: LinkedCard & { guid: string },
    html: { front: string; back: string },
    info: NoteInfo,
): Record<string, string> {
    if (OWN_TYPES.has(info.modelName)) {
        const own = fieldsFor(card, html);
        // Only fields the note has: a note's type may have been changed in Anki
        return Object.fromEntries(Object.entries(own).filter(([name]) => name in info.fields));
    }
    const ordered = Object.entries(info.fields).sort(([, a], [, b]) => a.order - b.order);
    const fields: Record<string, string> = {};
    if (ordered[0] !== undefined) fields[ordered[0][0]] = html.front;
    if (ordered[1] !== undefined) fields[ordered[1][0]] = html.back;
    return fields;
}

/**
 * Carries out the Anki side of a plan: `push-add` (a note with the card's guid as FS id; the card must already have a
 * guid, see {@link assignGuids}), `push-update` (the card's front and back into the note; other fields are left
 * alone, and the card's tags are added, never removed), `move-back` (`changeDeck` on the note's cards),
 * `match-imported` (the guid into FS id, when the note's type has that field) and `relink` (a record only).
 *
 * Files embedded by pushed cards are uploaded with `storeMediaFile`, each once.
 *
 * Not carried out here, and returned neither done nor failed: the note-side kinds (`pull-update`, `pull-add`), and
 * `conflict`, `gone-*` and every `unlinked` reason, which go to the panel for the user. Nothing is ever deleted.
 *
 * One action failing does not stop the others. The records' `ankiMod` and `ankiMarkdownHash` are read back from Anki
 * after the writes, with the same conversion as {@link readAnkiNotes}, so the next plan sees no change.
 */
export async function applyToAnki(
    client: AnkiConnect,
    actions: SyncAction[],
    vaultMedia: ExportMediaHost,
    options: AnkiApplyOptions = {},
): Promise<ApplyResult> {
    const result: ApplyResult = { done: [], failed: [], records: [] };
    const fail = (action: SyncAction, error: unknown) =>
        result.failed.push({ action, error: errorText(error) });
    // Actions whose records need the note as Anki has it after the writes, read back at the end
    const pending: { action: SyncAction; card: LinkedCard; noteId: number }[] = [];

    // The notes the actions change, read once
    const touched = actions.flatMap((action) =>
        action.kind === "push-update" ||
        action.kind === "move-back" ||
        action.kind === "match-imported"
            ? [action.noteId]
            : [],
    );
    let todo = actions;
    let infos = new Map<number, NoteInfo>();
    if (touched.length > 0) {
        try {
            infos = await notesInfo(client, [...new Set(touched)]);
        } catch (error) {
            for (const action of actions) {
                if (
                    action.kind === "push-update" ||
                    action.kind === "move-back" ||
                    action.kind === "match-imported"
                )
                    fail(action, error);
            }
            todo = todo.filter(
                (action) =>
                    action.kind !== "push-update" &&
                    action.kind !== "move-back" &&
                    action.kind !== "match-imported",
            );
        }
    }

    const adds = todo.filter((action) => action.kind === "push-add");
    if (adds.length > 0) {
        try {
            await ensureNoteTypes(client);
            for (const deck of new Set(adds.map((action) => action.card.deck)))
                await client.call("createDeck", { deck });
        } catch (error) {
            for (const action of adds) fail(action, error);
            todo = todo.filter((action) => action.kind !== "push-add");
        }
    }

    // Media: the files each card embeds, uploaded the first time a card needs them
    let used = new Set<string>();
    const renderer = new NoteRenderer({
        resolve: (target, fromPath) => {
            const path = vaultMedia.resolve(target, fromPath);
            if (path !== null) used.add(path);
            return path;
        },
        read: (path) => vaultMedia.read(path),
    });
    const uploaded = new Map<string, string | null>();
    const render = async (card: LinkedCard): Promise<{ front: string; back: string }> => {
        used = new Set();
        const html = {
            front: renderer.render(card.front, card.sourcePath),
            back: renderer.render(card.back, card.sourcePath),
        };
        for (const path of used) {
            if (!uploaded.has(path)) {
                const filename = renderer.media.get(path);
                try {
                    const data = toBase64(await vaultMedia.read(path));
                    await client.call("storeMediaFile", { filename, data });
                    uploaded.set(path, null);
                } catch (error) {
                    uploaded.set(path, `could not upload ${path}: ${errorText(error)}`);
                }
            }
            const error = uploaded.get(path);
            if (error !== null && error !== undefined) throw new Error(error);
        }
        return html;
    };

    for (const action of todo) {
        try {
            switch (action.kind) {
                case "push-add": {
                    const card = action.card;
                    if (card.guid === null)
                        throw new Error("card has no guid: call assignGuids first");
                    const html = await render(card);
                    const noteId = await client.call<number>("addNote", {
                        note: {
                            deckName: card.deck,
                            modelName: modelFor(card.kind),
                            fields: fieldsFor(card, html),
                            tags: card.tags,
                            // Two cards may share a front; the FS id tells their notes apart
                            options: { allowDuplicate: true },
                        },
                    });
                    pending.push({ action, card, noteId });
                    break;
                }
                case "push-update": {
                    const { card, noteId } = action;
                    if (card.guid === null) throw new Error("card has no guid");
                    const info = infos.get(noteId);
                    if (info === undefined) throw new Error(`note ${noteId} not found in Anki`);
                    const html = await render(card);
                    await client.call("updateNoteFields", {
                        note: {
                            id: noteId,
                            fields: updateFields({ ...card, guid: card.guid }, html, info),
                        },
                    });
                    if (card.tags.length > 0)
                        await client.call("addTags", {
                            notes: [noteId],
                            tags: card.tags.join(" "),
                        });
                    pending.push({ action, card, noteId });
                    break;
                }
                case "move-back": {
                    const info = infos.get(action.noteId);
                    if (info === undefined)
                        throw new Error(`note ${action.noteId} not found in Anki`);
                    await client.call("changeDeck", { cards: info.cards, deck: action.deck });
                    result.done.push(action);
                    break;
                }
                case "match-imported": {
                    const { card, noteId } = action;
                    if (card.guid === null) throw new Error("card has no guid");
                    const info = infos.get(noteId);
                    if (info === undefined) throw new Error(`note ${noteId} not found in Anki`);
                    if (FS_ID in info.fields)
                        await client.call("updateNoteFields", {
                            note: { id: noteId, fields: { [FS_ID]: card.guid } },
                        });
                    pending.push({ action, card, noteId });
                    break;
                }
                case "relink": {
                    const { card, note } = action;
                    if (card.guid === null) throw new Error("card has no guid");
                    result.done.push(action);
                    result.records.push({
                        guid: card.guid,
                        noteId: note.noteId,
                        ankiMod: note.mod,
                        obsidianHash: cardHash(card.front, card.back),
                        ankiMarkdownHash: cardHash(
                            note.fieldsMarkdown.front,
                            note.fieldsMarkdown.back,
                        ),
                        path: card.sourcePath,
                    });
                    break;
                }
                default:
                    // Note-side actions, conflicts and lists: not this executor's
                    break;
            }
        } catch (error) {
            fail(action, error);
        }
    }

    // The written notes as Anki now has them, for the records. If this read fails the actions are still done; the
    // next sync re-links them by FS id.
    let after = new Map<number, NoteInfo>();
    try {
        after = await notesInfo(client, [...new Set(pending.map((entry) => entry.noteId))]);
    } catch {
        // Records are left out; see above
    }
    const conversion = conversionContext(options);
    for (const { action, card, noteId } of pending) {
        result.done.push(action);
        const info = after.get(noteId);
        if (info === undefined || card.guid === null) continue;
        const sides = sidesOf(info, conversion);
        result.records.push({
            guid: card.guid,
            noteId,
            ankiMod: info.mod,
            obsidianHash: cardHash(card.front, card.back),
            ankiMarkdownHash: cardHash(sides.front, sides.back),
            path: card.sourcePath,
        });
    }
    // Done in the order the actions came
    result.done.sort((a, b) => actions.indexOf(a) - actions.indexOf(b));
    return result;
}
