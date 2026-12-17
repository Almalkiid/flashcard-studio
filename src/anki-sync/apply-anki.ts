import { htmlToMarkdown as obsidianHtmlToMarkdown } from "obsidian";

import { AnkiConnect, AnkiConnectError, AnkiUnreachableError } from "src/anki-sync/anki-connect";
import { cardHash, newGuid } from "src/anki-sync/card-text";
import {
    ensureNoteTypes,
    fieldsFor,
    isOwnModel,
    kindFits,
    modelFor,
} from "src/anki-sync/note-types";
import { AnkiNoteView, SyncAction } from "src/anki-sync/plan-sync";
import { AnkiReadCache, cardInfos, cardOrd } from "src/anki-sync/review-sync";
import { LinkRecord } from "src/anki-sync/sync-state";
import { ankiMediaName, ExportMediaHost } from "src/import-export/anki-exporter";
import { sanitizeMediaName } from "src/import-export/anki-importer";
import { ANKI_DECK_SEPARATOR } from "src/import-export/anki-types";
import { LinkedCard } from "src/import-export/export-collector";
import {
    FieldConversionContext,
    fieldToMarkdown,
    isExternalReference,
} from "src/import-export/field-to-markdown";
import { fileExtension, markdownToHtml } from "src/import-export/markdown-to-html";
import { decodeBase64 } from "src/import-export/sql-loader";
import { cyrb53 } from "src/utils/hash";

/** What an executor did: the actions it carried out, the ones that failed, and the LinkRecords to save for them. */
export interface ApplyResult {
    done: SyncAction[];
    /** `unreachable`: the action failed because Anki could not be reached (the panel says so once, not per action). */
    failed: { action: SyncAction; error: string; unreachable?: true }[];
    /** One record per successful push-add, push-update, pull-update, pull-add, relink and match-imported. */
    records: LinkRecord[];
}

export interface AnkiApplyOptions {
    /** The time a card is linked (`LinkRecord.linkedAt`), epoch ms; now when not given. */
    now?: number;
    /** Obsidian's `htmlToMarkdown` (the default); tests pass a stand-in. */
    htmlToMarkdown?: (html: string) => string;
    /** The vault file an Anki media name stands for (see {@link ankiMediaLookup}), so a pushed file reads back as its own embed. */
    ankiMediaToVault?: (ankiName: string) => string | null;
}

const FS_ID = "FS id";

/** What AnkiConnect's `notesInfo` gives for one note (an empty object for a note that does not exist). */
interface NoteInfo {
    noteId: number;
    modelName: string;
    tags: string[];
    fields: Record<string, { value: string; order: number }>;
    mod: number;
    cards: number[];
}

/** A failed action, marked when the cause is that Anki could not be reached. */
export const failure = (
    action: SyncAction,
    error: unknown,
): { action: SyncAction; error: string; unreachable?: true } => ({
    action,
    error: errorText(error),
    ...(error instanceof AnkiUnreachableError ? { unreachable: true } : {}),
});

/** An error's message, for a failed action. */
export const errorText = (error: unknown): string =>
    error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : JSON.stringify(error);

/**
 * Gives every `push-add` and `match-imported` whose card has no guid a new one, so both executors write the same guid: the Anki side in
 * the note's FS id, the note side in the `<!--anki:...-->` comment. Call once, before either executor. The input is
 * not changed; actions that need nothing are returned as they are.
 */
export function assignGuids(actions: SyncAction[]): SyncAction[] {
    return actions.map((action) => {
        if (
            (action.kind === "push-add" || action.kind === "match-imported") &&
            action.card.guid === null
        )
            return { ...action, card: { ...action.card, guid: newGuid() } };
        if (action.kind === "pull-add" && action.guid === undefined)
            return { ...action, guid: newGuid() };
        return action;
    });
}

/** Reads a file from Anki's media folder (`retrieveMediaFile`), or null when Anki has none of that name. */
export function ankiMediaFetcher(
    client: AnkiConnect,
): (name: string) => Promise<Uint8Array | null> {
    return async (name) => {
        const data = await client.call<string | false>("retrieveMediaFile", { filename: name });
        return typeof data === "string" ? decodeBase64(data) : null;
    };
}

/** A vault file's name, which an embed (`![[name]]`) finds it by. */
export const vaultFileName = (path: string): string => path.replace(/^.*\//, "");

/**
 * The vault file each Anki media name stands for, from the vault's files: the reverse of {@link ankiNameForVaultFile},
 * so a picture the sync pushed is known again when its note comes back.
 */
export function ankiMediaLookup(vaultPaths: string[]): (ankiName: string) => string | null {
    const byName = new Map(vaultPaths.map((path) => [ankiNameForVaultFile(path), path]));
    return (ankiName) => byName.get(ankiName) ?? null;
}

/**
 * The name a vault file has in Anki's media folder: its own name with a hash of its vault path, so the same file gets
 * the same name on every sync and two files of one name in different folders never overwrite each other.
 */
export function ankiNameForVaultFile(path: string): string {
    const base = path.replace(/^.*\//, "");
    const extension = fileExtension(base);
    const stem = extension === "" ? base : base.slice(0, base.length - extension.length - 1);
    const hash = parseInt(cyrb53(path), 16).toString(36);
    return ankiMediaName(
        `${stem}-${hash}${extension === "" ? "" : "." + extension}`,
        new Set(),
        () => true,
    );
}

function conversionContext(options: AnkiApplyOptions): FieldConversionContext {
    return {
        htmlToMarkdown: options.htmlToMarkdown ?? obsidianHtmlToMarkdown,
        // A file the sync pushed is the vault file it came from; any other is named as the importer names one
        resolveMedia: (reference) => {
            if (isExternalReference(reference)) return null;
            const path = options.ankiMediaToVault?.(reference) ?? null;
            return path === null ? sanitizeMediaName(reference) : vaultFileName(path);
        },
    };
}

/** The front and back of a note as Markdown: by name for the plugin's own types, else its first two fields. */
function sidesOf(
    info: NoteInfo,
    conversion: FieldConversionContext,
): { front: string; back: string } {
    const html = htmlOf(info);
    return {
        front: fieldToMarkdown(html.front, conversion),
        back: fieldToMarkdown(html.back, conversion),
    };
}

function htmlOf(info: NoteInfo): { front: string; back: string } {
    const fields = info.fields;
    if (isOwnModel(info.modelName) && ("Front" in fields || "Text" in fields)) {
        return {
            front: (fields.Front ?? fields.Text)?.value ?? "",
            back: (fields.Back ?? fields["Back Extra"])?.value ?? "",
        };
    }
    const ordered = Object.values(fields).sort((a, b) => a.order - b.order);
    return { front: ordered[0]?.value ?? "", back: ordered[1]?.value ?? "" };
}

/** Notes already converted to Markdown, by note id, with the `mod` they were converted at. */
export type MarkdownCache = Map<number, { mod: number; sides: { front: string; back: string } }>;

function toView(
    info: NoteInfo,
    deck: string,
    conversion: FieldConversionContext,
    converted?: MarkdownCache,
    reconvert = false,
): AnkiNoteView {
    const fsId = info.fields[FS_ID]?.value.trim() ?? "";
    // A note Anki has not changed since it was last converted is not converted again
    const cached = reconvert ? undefined : converted?.get(info.noteId);
    const sides = cached?.mod === info.mod ? cached.sides : sidesOf(info, conversion);
    converted?.set(info.noteId, { mod: info.mod, sides });
    return {
        noteId: info.noteId,
        fsId: fsId === "" ? null : fsId,
        deck,
        modelName: info.modelName,
        fieldsMarkdown: sides,
        fieldsHtml: htmlOf(info),
        tags: info.tags,
        mod: info.mod,
    };
}

/** A deck name as an Anki search term: quoted, with quotes, backslashes and wildcards escaped. */
function deckQuery(deck: string): string {
    return `deck:"${deck.replace(/[\\"*_]/g, "\\$&")}"`;
}

/**
 * What changes when a note of the decks is added, deleted, edited or moved, or a deck renamed, read without reading
 * the notes: the deck names, the notes' ids and the cards' ids per deck (`findNotes` and `findCards`, in one `multi`;
 * a card moved changes its card's mod, not its note's, and a view takes its deck from its first card), and each note's
 * `mod` (`notesModTime`, which AnkiConnect answers from `note.mod`). Returns the note ids too, so a full read needs no
 * second search.
 */
export async function ankiNotesStamp(
    client: AnkiConnect,
    ankiDecks: string[],
): Promise<{ ids: number[]; stamp: string }> {
    if (ankiDecks.length === 0) return { ids: [], stamp: "" };
    // A deck's search finds its subdecks' notes too: the notes are found from the decks no other deck holds, and the
    // cards of every deck (a card moved between a deck and its subdeck changes only that deck's cards)
    const names = new Set(ankiDecks);
    const roots = ankiDecks.filter((deck) => {
        const levels = deck.split(ANKI_DECK_SEPARATOR);
        for (let at = 1; at < levels.length; at++)
            if (names.has(levels.slice(0, at).join(ANKI_DECK_SEPARATOR))) return false;
        return true;
    });
    const found = (await client.multi([
        ...roots.map((deck) => ({ action: "findNotes", params: { query: deckQuery(deck) } })),
        ...ankiDecks.map((deck) => ({ action: "findCards", params: { query: deckQuery(deck) } })),
    ])) as number[][];
    const ids = [...new Set(found.slice(0, roots.length).flat())];
    let mods: { noteId?: number; mod?: number }[] = [];
    if (ids.length > 0) {
        try {
            mods = await client.call<{ noteId?: number; mod?: number }[]>("notesModTime", {
                notes: ids,
            });
        } catch (error) {
            // An older add-on has no `notesModTime`: a stamp with no edit times could miss an edit, so this one never
            // equals another and the pass reads in full. Any other Anki error stops the pass, as before.
            if (!(error instanceof AnkiConnectError) || !/unsupported action/i.test(error.message))
                throw error;
            return { ids, stamp: `unversioned ${++unversionedStamps}` };
        }
    }
    return { ids, stamp: JSON.stringify([ankiDecks, found, mods.map((note) => note.mod ?? null)]) };
}

/** Counts the stamps made without edit times, so no two are equal. */
let unversionedStamps = 0;

async function notesInfo(client: AnkiConnect, ids: number[]): Promise<Map<number, NoteInfo>> {
    if (ids.length === 0) return new Map();
    const infos = await client.call<(NoteInfo | Record<string, never>)[]>("notesInfo", {
        notes: ids,
    });
    const found = new Map<number, NoteInfo>();
    for (const info of infos) if ("noteId" in info) found.set(info.noteId, info as NoteInfo);
    return found;
}

/** A guid as an Anki field search term: the FS id field, with quotes, backslashes and wildcards escaped. */
export function fsIdQuery(guid: string): string {
    return `"${FS_ID}:${guid.replace(/[\\"*_:]/g, "\\$&")}"`;
}

/** The most guids looked up in one round-trip. */
const GUID_BATCH = 50;

/** The most new notes sent in one round-trip (`multi` of `addNote`). */
const ADD_BATCH = 50;

/**
 * The Anki decks of the notes of the given guids: for each guid, the sorted unique decks of ALL cards of its note (a
 * note with cards in two decks gives both). A guid with a link record is the linked note's; one without is looked
 * for by FS id (AnkiConnect cannot search by guid). A guid no note has gives nothing. A card in a filtered deck
 * contributes nothing (the filtered deck is not where the card lives). Every guid is looked up, in batches; a failed
 * call throws.
 *
 * @param gone - Filled with the guids that have a link record whose note Anki no longer has (deleted there).
 */
export async function guidDecksOf(
    client: AnkiConnect,
    guids: string[],
    links: Record<string, { noteId: number }>,
    gone?: Set<string>,
): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    const unique = [...new Set(guids)];
    for (let from = 0; from < unique.length; from += GUID_BATCH) {
        const batch = unique.slice(from, from + GUID_BATCH);
        const noteOf = new Map<string, number>();
        const search: string[] = [];
        for (const guid of batch) {
            if (links[guid] !== undefined) noteOf.set(guid, links[guid].noteId);
            else search.push(guid);
        }
        if (search.length > 0) {
            const found = (await client.multi(
                search.map((guid) => ({ action: "findNotes", params: { query: fsIdQuery(guid) } })),
            )) as number[][];
            search.forEach((guid, at) => {
                if (found[at].length > 0) noteOf.set(guid, found[at][0]);
            });
        }
        const infos = await notesInfo(client, [...new Set(noteOf.values())]);
        const cardIds = new Set<number>();
        for (const info of infos.values()) for (const id of info.cards) cardIds.add(id);
        const deckOf = new Map<number, string>();
        if (cardIds.size > 0) {
            const ids = [...cardIds];
            const read = await client.call<{ cardId?: number; deckName?: string }[]>("cardsInfo", {
                cards: ids,
            });
            // A card in a filtered deck reports that deck as its own; `cardsInfo` has no way to tell, so the cards
            // Anki's search puts in a filtered deck (`deck:filtered`, via `findCards`) are left out
            const filtered = new Set(
                await client.call<number[]>("findCards", {
                    query: `cid:${ids.join(",")} deck:filtered`,
                }),
            );
            for (const card of read)
                if (card.cardId !== undefined && card.deckName !== undefined)
                    if (!filtered.has(card.cardId)) deckOf.set(card.cardId, card.deckName);
        }
        for (const [guid, noteId] of noteOf) {
            const info = infos.get(noteId);
            if (info === undefined) {
                if (links[guid] !== undefined) gone?.add(guid);
                continue;
            }
            // A note found by FS id is the guid's only when the field says so
            if (links[guid] === undefined && info.fields[FS_ID]?.value.trim() !== guid) continue;
            const decks = new Set<string>();
            for (const id of info.cards) {
                const deck = deckOf.get(id);
                if (deck !== undefined) decks.add(deck);
            }
            if (decks.size > 0) result.set(guid, [...decks].sort());
        }
    }
    return result;
}

/**
 * Reads the notes of Anki decks (each with its subdecks) as the planner sees them: fields as Markdown, the FS id
 * (null when the note has none, or it is empty) and the deck of the note's first card. Three requests in all.
 *
 * @param options.noteIds - Notes to read as well, wherever they are now (the sync's linked notes, so a note moved to
 *        another deck in Anki is found and moved back instead of looking deleted). Ids Anki does not have are left out.
 * @param options.cache - Filled with every card of the notes read and the cards of each note, for the pass's later
 *        steps (see `AnkiReadCache`).
 * @param options.converted - Notes converted on an earlier pass: one whose `mod` is the same is not converted again.
 * @param options.fresh - Notes converted again whatever their `mod` (records flagged `recheck`).
 */
export async function readAnkiNotes(
    client: AnkiConnect,
    ankiDecks: string[],
    options: AnkiApplyOptions & {
        noteIds?: number[];
        cache?: AnkiReadCache;
        converted?: MarkdownCache;
        fresh?: Set<number>;
    } = {},
): Promise<AnkiNoteView[]> {
    const extra = options.noteIds ?? [];
    if (ankiDecks.length === 0 && extra.length === 0) return [];
    const found =
        ankiDecks.length === 0
            ? []
            : ((await client.multi(
                  ankiDecks.map((deck) => ({
                      action: "findNotes",
                      params: { query: deckQuery(deck) },
                  })),
              )) as number[][]);
    const ids = [...new Set([...found.flat(), ...extra])];
    const infos = [...(await notesInfo(client, ids)).values()];
    // Every card of the notes when a cache is given (the pass's later steps need them), else only the first
    for (const info of infos) options.cache?.noteCards.set(info.noteId, info.cards);
    const cards = await cardInfos(
        client,
        infos.flatMap((info) =>
            options.cache === undefined ? info.cards.slice(0, 1) : info.cards,
        ),
        options.cache?.cards,
    );
    const conversion = conversionContext(options);
    return infos.map((info) =>
        toView(
            info,
            cards.get(info.cards[0])?.deckName ?? "",
            conversion,
            options.converted,
            options.fresh?.has(info.noteId) === true,
        ),
    );
}

/** Base64 text of bytes, for `storeMediaFile`. */
function toBase64(data: Uint8Array): string {
    let binary = "";
    for (let at = 0; at < data.length; at += 0x8000) {
        binary += String.fromCharCode(...data.subarray(at, at + 0x8000));
    }
    return btoa(binary);
}

/**
 * Of cards whose Anki notes could be given the plugin's type for the card's kind, the notes that would lose something by
 * it. Anki keeps the cards whose place the new type has, with their history; one with no place (the second card of a
 * reversed note made basic) is left broken and deleted by Anki's "Check Database". A field other than the first two has
 * no place either.
 */
export async function typeChangesLosing(
    client: AnkiConnect,
    entries: { card: LinkedCard; noteId: number }[],
): Promise<Set<number>> {
    const losing = new Set<number>();
    if (entries.length === 0) return losing;
    const infos = await notesInfo(client, [...new Set(entries.map(({ noteId }) => noteId))]);
    const cards = await cardInfos(
        client,
        [...infos.values()].flatMap((info) => info.cards),
    );
    for (const { card, noteId } of entries) {
        const info = infos.get(noteId);
        if (info === undefined) continue;
        const otherText = Object.entries(info.fields)
            .sort(([, a], [, b]) => a.order - b.order)
            .slice(2)
            .some(([name, { value }]) => name !== FS_ID && value.trim() !== "");
        const places = new Set(
            Array.from({ length: card.srSegments }, (_segment, at) => cardOrd(card, at)),
        );
        const noPlace = info.cards.some((id) => {
            const ord = cards.get(id)?.ord;
            return ord !== undefined && !places.has(ord);
        });
        if (otherText || noPlace) losing.add(noteId);
    }
    return losing;
}

/** The fields to write for a card into an existing note: the plugin's own fields, or the note's first two. */
function updateFields(
    card: LinkedCard & { guid: string },
    html: { front: string; back: string },
    info: NoteInfo,
): Record<string, string> {
    if (isOwnModel(info.modelName)) {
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
 * `match-imported` and `pull-add` (the guid into FS id, when the note's type has that field; a pull-add's record comes
 * from the note side) and `relink` (a record only).
 *
 * Run `applyToNotes` first, and pass here only the push-adds, pull-adds and comment-writing relinks it finished: the
 * guid is then on the card before Anki holds it, and `pendingAdds` in the sync state covers a failure in between.
 *
 * Files embedded by pushed cards are uploaded with `storeMediaFile`, each once, under a name stable for its vault
 * path ({@link ankiNameForVaultFile}). A card that embeds a file the vault does not have fails.
 *
 * Not carried out here, and returned neither done nor failed: `pull-update`, and `conflict`, `gone-*` and every
 * `unlinked` reason, which go to the panel for the user. Nothing is ever deleted.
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
    const fail = (action: SyncAction, error: unknown) => result.failed.push(failure(action, error));
    // Actions whose records need the note as Anki has it after the writes, read back at the end
    const pending: { action: SyncAction; card: LinkedCard; noteId: number }[] = [];

    // The notes the actions change, read once
    const touched = actions.flatMap((action) =>
        action.kind === "push-update" ||
        action.kind === "move-back" ||
        action.kind === "match-imported"
            ? [action.noteId]
            : action.kind === "pull-add"
              ? [action.note.noteId]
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
                    action.kind === "match-imported" ||
                    action.kind === "pull-add"
                )
                    fail(action, error);
            }
            todo = todo.filter(
                (action) =>
                    action.kind !== "push-update" &&
                    action.kind !== "move-back" &&
                    action.kind !== "match-imported" &&
                    action.kind !== "pull-add",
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

    // Media: the files each card embeds, each uploaded the first time a card needs it, under a name stable for its
    // vault path. A card that embeds a file the vault does not have fails: written as text, the embed would replace
    // the picture the note shows in Anki.
    const uploaded = new Map<string, string | null>();
    const render = async (card: LinkedCard): Promise<{ front: string; back: string }> => {
        const used = new Map<string, string>();
        const missing: string[] = [];
        const context = {
            embed: (target: string): string | null => {
                const path = vaultMedia.resolve(target, card.sourcePath);
                if (path === null) {
                    missing.push(target);
                    return null;
                }
                const name = ankiNameForVaultFile(path);
                used.set(path, name);
                return name;
            },
        };
        const html = {
            front: markdownToHtml(card.front, context),
            back: markdownToHtml(card.back, context),
        };
        if (missing.length > 0)
            throw new Error(`embedded file not in vault: ${missing.join(", ")}`);
        for (const [path, filename] of used) {
            if (!uploaded.has(path)) {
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

    // New notes, rendered (their media uploaded) and waiting to be sent: ADD_BATCH at a time, in one request, each
    // note answered on its own (a note Anki refuses fails only its card, with Anki's words)
    type Waiting = {
        action: SyncAction;
        card: LinkedCard;
        note: { deckName: string } & Record<string, unknown>;
    };
    let waiting: Waiting[] = [];
    const sendWaiting = async (): Promise<void> => {
        const batch = waiting;
        waiting = [];
        if (batch.length === 0) return;
        // A deck deleted or renamed in Anki since it was made: made once more, and its cards sent once more (no loop)
        const retry = await send(batch, true);
        if (retry.length === 0) return;
        const failedDecks = new Map<string, unknown>();
        for (const deck of new Set(retry.map(({ note }) => note.deckName))) {
            try {
                await client.call("createDeck", { deck });
            } catch (error) {
                failedDecks.set(deck, error);
            }
        }
        for (const { action, note } of retry)
            if (failedDecks.has(note.deckName)) fail(action, failedDecks.get(note.deckName));
        await send(
            retry.filter(({ note }) => !failedDecks.has(note.deckName)),
            false,
        );
    };
    /** Sends notes in one request; returns those that failed only because their deck is gone, when `deckGone`. */
    const send = async (batch: Waiting[], deckGone: boolean): Promise<Waiting[]> => {
        if (batch.length === 0) return [];
        let replies: Awaited<ReturnType<AnkiConnect["multiEach"]>>;
        try {
            replies = await client.multiEach(
                batch.map(({ note }) => ({ action: "addNote", params: { note } })),
            );
        } catch (error) {
            for (const { action } of batch) fail(action, error);
            return [];
        }
        const gone: Waiting[] = [];
        batch.forEach((entry, at) => {
            const reply = replies[at];
            if (!("error" in reply))
                pending.push({
                    action: entry.action,
                    card: entry.card,
                    noteId: reply.result as number,
                });
            else if (
                deckGone &&
                reply.error.message === `deck was not found: ${entry.note.deckName}`
            )
                gone.push(entry);
            else fail(entry.action, reply.error);
        });
        return gone;
    };

    const linkedAt = options.now ?? Date.now();
    for (const action of todo) {
        try {
            switch (action.kind) {
                case "push-add": {
                    const card = action.card;
                    if (card.guid === null)
                        throw new Error("card has no guid: call assignGuids first");
                    const html = await render(card);
                    waiting.push({
                        action,
                        card,
                        note: {
                            deckName: card.deck,
                            modelName: modelFor(card.kind),
                            fields: fieldsFor(card, html),
                            tags: card.tags,
                            // Two cards may share a front; the FS id tells their notes apart
                            options: { allowDuplicate: true },
                        },
                    });
                    if (waiting.length >= ADD_BATCH) await sendWaiting();
                    break;
                }
                case "push-update": {
                    const { card, noteId } = action;
                    if (card.guid === null) throw new Error("card has no guid");
                    const info = infos.get(noteId);
                    if (info === undefined) throw new Error(`note ${noteId} not found in Anki`);
                    // Edited in Anki since the planner read it: write nothing; the next pass sees the edit
                    const sameHtml = (note: NoteInfo | undefined): boolean =>
                        action.noteHtml === undefined ||
                        (note !== undefined &&
                            htmlOf(note).front === action.noteHtml.front &&
                            htmlOf(note).back === action.noteHtml.back);
                    if (info.mod !== action.noteMod || !sameHtml(info))
                        throw new Error("changed in Anki during the sync; checked again next pass");
                    // Its fields are not the card's: what does not fit would be dropped without a word
                    if (
                        action.changeType !== true &&
                        isOwnModel(info.modelName) &&
                        !kindFits(card.kind, { modelName: info.modelName, front: "" })
                    )
                        throw new Error("the card's type is not its Anki note's; sync again");
                    const html = await render(card);
                    // The render reads and uploads media, which takes time: read the note once more right before the
                    // write, and leave it alone when its `mod` or any field is not what the plan was made from
                    const latest = (await notesInfo(client, [noteId])).get(noteId);
                    const fieldsOf = (note: NoteInfo | undefined): string =>
                        JSON.stringify(
                            Object.entries(note?.fields ?? {})
                                .map(([name, { value }]) => [name, value])
                                .sort(),
                        );
                    if (
                        latest === undefined ||
                        latest.mod !== action.noteMod ||
                        !sameHtml(latest) ||
                        fieldsOf(latest) !== fieldsOf(info)
                    )
                        throw new Error("changed in Anki during the sync; checked again next pass");
                    if (action.changeType === true) {
                        if ((await typeChangesLosing(client, [{ card, noteId }])).size > 0)
                            throw new Error(
                                "Changing the type would lose a card or a field in Anki. Change it in Anki, then sync.",
                            );
                        // Replaces every field and the tags, so all of them are given
                        await client.call("updateNoteModel", {
                            note: {
                                id: noteId,
                                modelName: modelFor(card.kind),
                                fields: fieldsFor(card, html),
                                tags: latest.tags,
                            },
                        });
                    } else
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
                    // A card in a filtered deck (a study session) is never moved: `changeDeck` would pull it out
                    const onLoan = new Set(
                        await client.call<number[]>("findCards", {
                            query: `cid:${info.cards.join(",")} deck:filtered`,
                        }),
                    );
                    const cards = info.cards.filter((id) => !onLoan.has(id));
                    if (cards.length > 0)
                        await client.call("changeDeck", { cards, deck: action.deck });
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
                case "pull-add": {
                    // The note side wrote the card (run it first) and returns the record; here the guid goes into
                    // the note's FS id, when its type has that field
                    if (action.guid === undefined)
                        throw new Error("no guid for the new card: call assignGuids first");
                    const info = infos.get(action.note.noteId);
                    if (info === undefined)
                        throw new Error(`note ${action.note.noteId} not found in Anki`);
                    if (FS_ID in info.fields)
                        await client.call("updateNoteFields", {
                            note: { id: action.note.noteId, fields: { [FS_ID]: action.guid } },
                        });
                    result.done.push(action);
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
                        linkedAt,
                        recheck: true,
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
    await sendWaiting();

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
            recheck: true,
            path: card.sourcePath,
            kind: card.kind,
            // A record that links the card; an update keeps the stored time (see storeRecords)
            ...(action.kind === "push-update" ? {} : { linkedAt }),
        });
    }
    // Done in the order the actions came
    result.done.sort((a, b) => actions.indexOf(a) - actions.indexOf(b));
    return result;
}
