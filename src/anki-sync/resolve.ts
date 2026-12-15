import { AnkiConnect } from "src/anki-sync/anki-connect";
import { AnkiApplyOptions, ApplyResult, applyToAnki, errorText } from "src/anki-sync/apply-anki";
import {
    applyToNotes,
    CHANGED_SINCE_PLANNING,
    deleteCardLines,
    NotesApplyOptions,
} from "src/anki-sync/apply-notes";
import { SyncAction } from "src/anki-sync/plan-sync";
import {
    recordPendingAdds,
    settlePendingAdds,
    storeRecords,
    SyncState,
} from "src/anki-sync/sync-state";
import { ExportMediaHost } from "src/import-export/anki-exporter";
import { ImportHost } from "src/import-export/anki-importer";

/**
 * What the user can choose for one entry of the sync panel:
 * - a conflict: `keep-obsidian` (the card's text goes to Anki) or `keep-anki` (Anki's text goes into the card's lines);
 * - deleted in Obsidian: `delete-in-anki` or `unlink`;
 * - deleted in Anki: `delete-in-obsidian`, `unlink` or `send-to-anki` (added again);
 * - a card with a guid that fits no note: `send-to-anki` or `unlink`; a file no longer in a linked deck: `unlink`;
 * - a note only in Anki: `bring-into-obsidian` or `ignore`.
 */
export type Resolution =
    | "keep-obsidian"
    | "keep-anki"
    | "delete-in-anki"
    | "delete-in-obsidian"
    | "unlink"
    | "send-to-anki"
    | "bring-into-obsidian"
    | "ignore";

/** The choices an entry offers, in the panel's order; none for the entries only the user can fix by hand. */
export function choicesFor(action: SyncAction): Resolution[] {
    switch (action.kind) {
        case "conflict":
            return ["keep-obsidian", "keep-anki"];
        case "gone-in-obsidian":
            return ["delete-in-anki", "unlink"];
        case "gone-in-anki":
            return ["delete-in-obsidian", "unlink", "send-to-anki"];
        case "unlinked":
            switch (action.reason) {
                case "needs-linking":
                    return ["send-to-anki", "unlink"];
                case "file-missing":
                    return ["unlink"];
                case "orphan-note":
                    return ["bring-into-obsidian", "ignore"];
                default:
                    return [];
            }
        default:
            return [];
    }
}

/** The choices that delete or overwrite something: the panel asks before each. */
export const ASKS_FIRST: ReadonlySet<Resolution> = new Set<Resolution>([
    "keep-obsidian",
    "keep-anki",
    "delete-in-anki",
    "delete-in-obsidian",
]);

export interface ResolveContext {
    client: AnkiConnect;
    vault: ImportHost & ExportMediaHost;
    /** The sync state of the linked profile; changed here, saved by the caller. */
    state: SyncState;
    /** As the pass gives `applyToAnki`. */
    ankiOptions: AnkiApplyOptions;
    /** As the pass gives `applyToNotes`. */
    notesOptions: NotesApplyOptions;
    now?: number;
}

/** An executor's error, in words the panel can show. */
const inWords = (error: string): Error =>
    new Error(
        error === CHANGED_SINCE_PLANNING
            ? "The card changed since the last sync. Sync again, then choose."
            : error,
    );

/** Rejects with the error of the first failed action. */
function throwIfFailed(result: ApplyResult): void {
    const failed = result.failed[0];
    if (failed !== undefined) throw inWords(failed.error);
}

/** Forgets everything the state holds for a card: its link, a pending add and its suspend and flag base. */
function forget(state: SyncState, guid: string): void {
    delete state.links[guid];
    delete state.pendingAdds[guid];
    for (const key of Object.keys(state.cardStates))
        if (key.startsWith(`${guid}:`)) delete state.cardStates[key];
}

function ignored(state: SyncState): { guids: string[]; noteIds: number[] } {
    state.ignored ??= { guids: [], noteIds: [] };
    return state.ignored;
}

function ignoreGuid(state: SyncState, guid: string): void {
    const list = ignored(state).guids;
    if (!list.includes(guid)) list.push(guid);
}

function ignoreNote(state: SyncState, noteId: number): void {
    const list = ignored(state).noteIds;
    if (!list.includes(noteId)) list.push(noteId);
}

/** Stores the records, and gives a card linked here for the first time the time of linking. */
function store(state: SyncState, result: ApplyResult, now: number): void {
    storeRecords(state, result.records);
    settlePendingAdds(state, result.records);
    for (const record of result.records) state.links[record.guid].linkedAt ??= now;
}

const refuse = (action: SyncAction, choice: Resolution): never => {
    throw new Error(`"${choice}" is not a choice for this entry (${action.kind})`);
};

/**
 * Carries out the user's choice for one entry of the panel, with the executors the sync uses (so every note write is
 * the guarded one) and updates the state. Rejects, changing nothing, when the choice does not fit the entry or a side
 * changed since the entry was listed.
 */
export async function resolveAction(
    ctx: ResolveContext,
    action: SyncAction,
    choice: Resolution,
): Promise<void> {
    if (!choicesFor(action).includes(choice)) refuse(action, choice);
    const { client, vault, state } = ctx;
    const now = ctx.now ?? Date.now();

    switch (action.kind) {
        case "conflict": {
            const { card, note } = action;
            if (choice === "keep-obsidian") {
                // Anki's note must still be the one the user saw, or a newer edit there would be lost unseen
                await expectUnchanged(client, note.noteId, note.mod);
                const result = await applyToAnki(
                    client,
                    [
                        {
                            kind: "push-update",
                            card,
                            noteId: note.noteId,
                            noteMod: note.mod,
                            ...(note.fieldsHtml === undefined ? {} : { noteHtml: note.fieldsHtml }),
                        },
                    ],
                    vault,
                    ctx.ankiOptions,
                );
                throwIfFailed(result);
                store(state, result, now);
            } else {
                const result = await applyToNotes(
                    vault,
                    [{ kind: "pull-update", card, note }],
                    ctx.notesOptions,
                );
                throwIfFailed(result);
                store(state, result, now);
            }
            return;
        }
        case "gone-in-obsidian": {
            const { record } = action;
            if (choice === "delete-in-anki") {
                // Only the note as it was listed: an Anki edit made since is never deleted unseen. The next pass
                // lists it again with the new mod, so "Sync again, then choose" works.
                await expectUnchanged(client, record.noteId, action.noteMod);
                await client.call("deleteNotes", { notes: [record.noteId] });
            }
            // Unlinked: the note stays in Anki and is not listed as a note only in Anki
            else ignoreNote(state, record.noteId);
            forget(state, record.guid);
            return;
        }
        case "gone-in-anki": {
            const { card } = action;
            if (card.guid === null) throw new Error("card has no guid");
            if (choice === "delete-in-obsidian") {
                await deleteCardLines(vault, card, ctx.notesOptions.settings).catch(
                    (error: unknown) => {
                        throw inWords(errorText(error));
                    },
                );
                forget(state, card.guid);
            } else if (choice === "unlink") {
                forget(state, card.guid);
                ignoreGuid(state, card.guid);
            } else {
                // The old link is forgotten by sendToAnki once the new note is in Anki, not before
                await sendToAnki(ctx, card, now);
            }
            return;
        }
        case "unlinked": {
            if (action.reason === "needs-linking") {
                if (action.card.guid === null) throw new Error("card has no guid");
                if (choice === "unlink") ignoreGuid(state, action.card.guid);
                else await sendToAnki(ctx, action.card, now);
            } else if (action.reason === "file-missing") {
                ignoreNote(state, action.record.noteId);
                forget(state, action.record.guid);
            } else if (action.reason === "orphan-note") {
                const { note } = action;
                if (choice === "ignore") {
                    ignoreNote(state, note.noteId);
                } else {
                    // The card keeps the note's own FS id, so the two stay one pair
                    const result = await applyToNotes(
                        vault,
                        [{ kind: "pull-add", note, guid: note.fsId ?? undefined }],
                        ctx.notesOptions,
                    );
                    throwIfFailed(result);
                    store(state, result, now);
                }
            }
            return;
        }
        default:
            refuse(action, choice);
    }
}

/** Adds a card that has a guid to Anki as a new note, as the pass adds one (pending first, then both executors). */
async function sendToAnki(
    ctx: ResolveContext,
    card: Extract<SyncAction, { kind: "push-add" }>["card"],
    now: number,
): Promise<void> {
    const { state } = ctx;
    const guid = card.guid;
    if (guid === null) throw new Error("card has no guid");
    const add: SyncAction = { kind: "push-add", card };
    recordPendingAdds(state, [add]);
    let onAnki: ApplyResult;
    try {
        // The card has its comment already, so the note side has nothing to write; it checks that, as in a pass
        throwIfFailed(await applyToNotes(ctx.vault, [add], ctx.notesOptions));
        onAnki = await applyToAnki(ctx.client, [add], ctx.vault, ctx.ankiOptions);
        throwIfFailed(onAnki);
    } catch (error) {
        // Nothing was added: the state stays as it was, so the next sync does not add the card on its own
        delete state.pendingAdds[guid];
        throw error;
    }
    // Added: the old link and its card states go, then the new link is stored (with a pending add kept until then)
    const pending = state.pendingAdds[guid];
    forget(state, guid);
    if (pending !== undefined) state.pendingAdds[guid] = pending;
    if (state.ignored !== undefined)
        state.ignored.guids = state.ignored.guids.filter((ignored) => ignored !== guid);
    store(state, onAnki, now);
}

/** Rejects, in words for the panel, when Anki's note is gone or its `mod` is not `mod` any more. */
async function expectUnchanged(client: AnkiConnect, noteId: number, mod: number): Promise<void> {
    const [info] = await client.call<{ mod?: number }[]>("notesInfo", { notes: [noteId] });
    if (info?.mod === undefined) throw new Error("The note is no longer in Anki.");
    if (info.mod !== mod)
        throw new Error("The note changed in Anki since the last sync. Sync again, then choose.");
}
