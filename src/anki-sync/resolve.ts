import { AnkiConnect } from "src/anki-sync/anki-connect";
import {
    AnkiApplyOptions,
    ApplyResult,
    applyToAnki,
    assignGuids,
    errorText,
    fsIdQuery,
} from "src/anki-sync/apply-anki";
import {
    applyToNotes,
    CHANGED_SINCE_PLANNING,
    deleteCardLines,
    guidCardsOf,
    NotesApplyOptions,
} from "src/anki-sync/apply-notes";
import { cardHash } from "src/anki-sync/card-text";
import { SyncAction } from "src/anki-sync/plan-sync";
import {
    recordPendingAdds,
    settlePendingAdds,
    storeRecords,
    SyncState,
} from "src/anki-sync/sync-state";
import { ExportMediaHost } from "src/import-export/anki-exporter";
import { ImportHost, startsWithTagLine } from "src/import-export/anki-importer";
import { isUnder } from "src/import-export/deck-map";
import { deckKey } from "src/import-export/deck-map-paths";
import { DeckLine, findDeckLine, setDeckLine } from "src/import-export/guid-comment";

/**
 * What the user can choose for one entry of the sync panel:
 * - a conflict: `keep-obsidian` (the card's text goes to Anki) or `keep-anki` (Anki's text goes into the card's lines);
 * - deleted in Obsidian: `delete-in-anki` or `unlink`;
 * - deleted in Anki: `delete-in-obsidian`, `unlink` or `send-to-anki` (added again);
 * - a card with a guid that fits no note: `send-to-anki` or `unlink`; a file no longer in a linked deck: `unlink`;
 * - a note only in Anki: `bring-into-obsidian` or `ignore`;
 * - a card whose kind is no longer its note's: `change-type` (the note gets the card's type and text);
 * - a deck note the deck map does not settle (see {@link DeckNoteChoice});
 * - a whole-note move: `move-to-owner`, `make-note-deck:<deck>` or `leave-cards`;
 * - a pull preview: `add-preview`; a note new in Anki that is already in the vault: `link-existing`.
 */
export type Resolution =
    | "keep-obsidian"
    | "keep-anki"
    | "delete-in-anki"
    | "delete-in-obsidian"
    | "unlink"
    | "send-to-anki"
    | "bring-into-obsidian"
    | "ignore"
    | "change-type"
    | DeckNoteChoice
    | "move-to-owner"
    | `make-note-deck:${string}`
    | "leave-cards"
    | "add-preview"
    | "link-existing";

/**
 * The choices for a deck note, each written on its line 2: `this-deck:<deck>` (the owner line), `extra:<deck>` (an
 * extra note of a deck that has a note), `mixed`, `none`; for a conflict, `open-both` (writes nothing) and `make-extra`
 * (the extra line of the deck it claims); for a note of the bulk entry, `confirm-all` (the owner line of its one
 * candidate).
 */
export type DeckNoteChoice =
    | `this-deck:${string}`
    | `extra:${string}`
    | "mixed"
    | "none"
    | "open-both"
    | "make-extra"
    | "confirm-all";

export type DeckNoteEntry = Extract<SyncAction, { kind: "deck-note" }>;

/** The choices that write a deck line: none of them is possible in a note whose line 1 is not a tag line. */
export function writesDeckLine(choice: Resolution): boolean {
    return (
        choice.startsWith("this-deck:") ||
        choice.startsWith("extra:") ||
        choice.startsWith("make-note-deck:") ||
        choice === "mixed" ||
        choice === "none" ||
        choice === "make-extra" ||
        choice === "confirm-all"
    );
}

/** The decks a card would move from if its note were `deck`'s: outside `deck`'s tree, and not where the user left it. */
const movedFrom = (card: DeckNoteEntry["cards"][number], deck: string): string[] =>
    card.decks.filter(
        (from) =>
            !isUnder(from, deck) &&
            (card.acceptedDeck === undefined || deckKey(card.acceptedDeck) !== deckKey(from)),
    );

/** How many of a note's cards would move in Anki if it were `deck`'s (a card in two outside decks counts once). */
export function movedCards(entry: DeckNoteEntry, deck: string): number {
    return entry.cards.filter((card) => movedFrom(card, deck).length > 0).length;
}

/**
 * The cards that would move in Anki if the note were `deck`'s: per Anki deck outside `deck`'s tree, its cards (a card
 * whose Anki note is in two such decks is in each; see {@link movedCards} for the total).
 */
export function movesTo(entry: DeckNoteEntry, deck: string): { deck: string; cards: number }[] {
    const moves = new Map<string, { deck: string; cards: number }>();
    for (const card of entry.cards)
        for (const from of movedFrom(card, deck)) {
            const move = moves.get(deckKey(from)) ?? { deck: from, cards: 0 };
            move.cards++;
            moves.set(deckKey(from), move);
        }
    return [...moves.values()].sort((a, b) => b.cards - a.cards || (a.deck < b.deck ? -1 : 1));
}

/** The choices an entry offers, in the panel's order; none for the entries only the user can fix by hand. */
export function choicesFor(action: SyncAction): Resolution[] {
    switch (action.kind) {
        case "deck-note":
            if (action.outcome === "conflict") return ["open-both", "make-extra"];
            return [
                ...(action.bulk === true ? ["confirm-all" as const] : []),
                ...action.decks.map(({ deck, owned }) =>
                    owned ? (`extra:${deck}` as const) : (`this-deck:${deck}` as const),
                ),
                "mixed",
                "none",
            ];
        case "pull-preview":
            return ["add-preview"];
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
                case "whole-note-move": {
                    const decks = new Map<string, string>();
                    for (const { deck } of action.cards)
                        if (!decks.has(deckKey(deck))) decks.set(deckKey(deck), deck);
                    // A deck another note owns can only take this note as an extra: making it the owner is shown, disabled
                    const owned = new Set((action.owned ?? []).map(deckKey));
                    return [
                        "move-to-owner",
                        ...[...decks.values()]
                            .sort()
                            .flatMap((deck) =>
                                owned.has(deckKey(deck))
                                    ? [`make-note-deck:${deck}` as const, `extra:${deck}` as const]
                                    : [`make-note-deck:${deck}` as const],
                            ),
                        "leave-cards",
                    ];
                }
                case "already-in-vault":
                    return ["link-existing"];
                case "type-changed":
                    return action.byHand === true ? [] : ["change-type"];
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
    "change-type",
]);

/**
 * Whether the panel asks before a choice: one that deletes or overwrites, one that may move cards in Anki
 * (`this-deck`, `confirm-all`, `move-to-owner`, `make-note-deck`), one that releases decks (`mixed`, `none`), and
 * `add-preview`, which brings cards in.
 */
export function asksFirst(choice: Resolution): boolean {
    return (
        ASKS_FIRST.has(choice) ||
        choice.startsWith("this-deck:") ||
        choice.startsWith("make-note-deck:") ||
        choice === "confirm-all" ||
        choice === "mixed" ||
        choice === "none" ||
        choice === "move-to-owner" ||
        choice === "add-preview"
    );
}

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
    /**
     * Saves the state; called when cards are sent to Anki, once their adds are recorded as pending and before Anki is
     * written, as a pass does (if the plugin stops mid-send, the next pass links the notes that reached Anki).
     */
    savePending?: () => Promise<void>;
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
            } else if (action.reason === "whole-note-move") {
                await settleWholeNote(ctx, action, choice);
            } else if (action.reason === "type-changed") {
                const { card, note } = action;
                // The card as it was listed: an edit undone since must not change the type
                const read = guidCardsOf(
                    await vault.readText(card.sourcePath),
                    ctx.notesOptions.settings,
                ).filter((one) => one.guid === card.guid);
                if (
                    read.length !== 1 ||
                    read[0].kind !== card.kind ||
                    cardHash(read[0].front, read[0].back) !== cardHash(card.front, card.back)
                )
                    throw inWords(CHANGED_SINCE_PLANNING);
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
                            changeType: true,
                        },
                    ],
                    vault,
                    ctx.ankiOptions,
                );
                if (/unsupported action/i.test(result.failed[0]?.error ?? ""))
                    throw new Error(
                        "This AnkiConnect can't change a note's type. Update AnkiConnect, or change the type in Anki, then sync.",
                    );
                throwIfFailed(result);
                store(state, result, now);
            } else if (action.reason === "already-in-vault") {
                // Linked as a pass links an imported card to its note: the guid into the note's FS id, and a record
                const { card, note } = action;
                if (card === undefined)
                    throw new Error(
                        "The card's note is not in a linked deck. Link its deck, then sync.",
                    );
                const result = await applyToAnki(
                    client,
                    [{ kind: "match-imported", card, noteId: note.noteId }],
                    vault,
                    ctx.ankiOptions,
                );
                throwIfFailed(result);
                store(state, result, now);
            }
            return;
        }
        case "deck-note": {
            if (choice === "open-both") return;
            const line = deckLineOf(action, choice);
            // The note is the deck's: the cards the confirmation listed are moved to it now, not asked for again. Their
            // Anki notes are found first, so a card that can't be moved leaves the note unwritten
            const moves = line.kind === "owner" ? await movesFor(ctx, action, line.deck) : [];
            // Tried again after the moves failed: the line is there already, only the moves are left to make
            await writeDeckLine(
                vault,
                action.path,
                (now) => sameLine(now, action.line) || sameLine(now, line),
                line,
            );
            if (moves.length > 0)
                throwIfFailed(await applyToAnki(client, moves, vault, ctx.ankiOptions));
            return;
        }
        case "pull-preview": {
            await addPreviewed(ctx, action.notes, now);
            return;
        }
        default:
            refuse(action, choice);
    }
}

/** The line a deck-note choice writes. */
function deckLineOf(entry: DeckNoteEntry, choice: Resolution): DeckLine {
    if (choice === "mixed") return { kind: "mixed" };
    if (choice === "none") return { kind: "none" };
    if (choice.startsWith("this-deck:"))
        return { kind: "owner", deck: choice.slice("this-deck:".length) };
    if (choice.startsWith("extra:")) return { kind: "extra", deck: choice.slice("extra:".length) };
    // `make-extra`: the deck the conflicting note claims; `confirm-all`: the one candidate of a bulk note
    const deck = choice === "make-extra" ? namedDeck(entry.line) : entry.decks[0]?.deck;
    if (deck === undefined) throw new Error("This note names no deck. Sync again, then choose.");
    return choice === "make-extra" ? { kind: "extra", deck } : { kind: "owner", deck };
}

const namedDeck = (line: DeckLine | null): string | undefined =>
    line !== null && (line.kind === "owner" || line.kind === "extra") ? line.deck : undefined;

const sameLine = (a: DeckLine | null, b: DeckLine | null): boolean =>
    a === null || b === null
        ? a === b
        : a.kind === b.kind && deckKey(namedDeck(a) ?? "") === deckKey(namedDeck(b) ?? "");

/**
 * Puts `line` on line 2 of the note (see `setDeckLine`); every other byte stays. Rejects, writing nothing, when line 1
 * is not a tag line, or when line 2 is not `expected` (the note changed since it was listed); `expected` is a test,
 * given as a function for a whole-note move, whose line is not known exactly.
 */
export async function writeDeckLine(
    vault: ImportHost,
    path: string,
    expected: DeckLine | null | ((line: DeckLine | null) => boolean),
    line: DeckLine,
): Promise<void> {
    const check = (text: string): void => {
        if (!startsWithTagLine(text))
            throw new Error(
                "Line 1 of this note is not a tag line, so no deck line can be written there.",
            );
        const now = findDeckLine(text);
        const same = typeof expected === "function" ? expected(now) : sameLine(now, expected);
        if (!same) throw inWords(CHANGED_SINCE_PLANNING);
    };
    // Read once, in the write: a check that fails rejects before anything is written
    await vault.processText(path, (text) => {
        check(text);
        return setDeckLine(text, line);
    });
}

/** Adds the previewed notes from Anki as a pass adds new notes: the cards into the deck's note, then the FS ids. */
async function addPreviewed(
    ctx: ResolveContext,
    notes: Extract<SyncAction, { kind: "pull-preview" }>["notes"],
    now: number,
): Promise<void> {
    const adds = assignGuids(notes.map((note): SyncAction => ({ kind: "pull-add", note })));
    const onNotes = await applyToNotes(ctx.vault, adds, ctx.notesOptions);
    store(ctx.state, onNotes, now);
    throwIfFailed(onNotes);
    const onAnki = await applyToAnki(ctx.client, onNotes.done, ctx.vault, ctx.ankiOptions);
    store(ctx.state, onAnki, now);
    throwIfFailed(onAnki);
}

/**
 * A note whose cards are out of its owner's deck tree: `move-to-owner` moves the listed cards back (as `move-back` does
 * in a pass), `make-note-deck:<deck>` makes the note that deck's (line 2; nothing moves now), `leave-cards` keeps each
 * listed card where it is (its accepted deck on its link record; nothing moves, now or later).
 */
async function settleWholeNote(
    ctx: ResolveContext,
    action: Extract<SyncAction, { kind: "unlinked"; reason: "whole-note-move" }>,
    choice: Resolution,
): Promise<void> {
    const { state } = ctx;
    if (choice === "leave-cards") {
        for (const { guid, deck } of action.cards) {
            const record = state.links[guid];
            if (record !== undefined) record.acceptedDeck = deck;
        }
        return;
    }
    // The note is still the owner's (or an extra of it), as when it was listed
    const stillOwner = (line: DeckLine | null): boolean =>
        line !== null &&
        (line.kind === "owner" || line.kind === "extra") &&
        deckKey(line.deck) === deckKey(action.ownerDeck);
    if (choice === "move-to-owner") {
        if (!stillOwner(findDeckLine(await ctx.vault.readText(action.path))))
            throw inWords(CHANGED_SINCE_PLANNING);
        const moves = action.cards.map(({ guid }): SyncAction => {
            const record = state.links[guid];
            if (record === undefined) throw inWords(CHANGED_SINCE_PLANNING);
            return { kind: "move-back", noteId: record.noteId, deck: action.ownerDeck };
        });
        throwIfFailed(await applyToAnki(ctx.client, moves, ctx.vault, ctx.ankiOptions));
        return;
    }
    // A deck another note owns takes the note only as an extra: two owners would be a conflict
    const extra = choice.startsWith("extra:");
    const deck = choice.slice(extra ? "extra:".length : "make-note-deck:".length);
    if (!extra && (action.owned ?? []).some((owned) => deckKey(owned) === deckKey(deck)))
        throw new Error(`${deck} has a note already. Make this one an extra note of it.`);
    await writeDeckLine(ctx.vault, action.path, stillOwner, {
        kind: extra ? "extra" : "owner",
        deck,
    });
}

/**
 * The `move-back`s that bring a deck note's cards that are outside `deck`'s tree (and not where the user left them) to
 * `deck`: the moves the confirmation listed. A card's Anki note is its link's, else the one note with its guid as FS
 * id; several such notes are not guessed between.
 */
async function movesFor(
    ctx: ResolveContext,
    entry: DeckNoteEntry,
    deck: string,
): Promise<SyncAction[]> {
    const moves: SyncAction[] = [];
    for (const card of entry.cards) {
        if (movedFrom(card, deck).length === 0) continue;
        let noteId = ctx.state.links[card.guid]?.noteId;
        if (noteId === undefined) {
            const found = await ctx.client.call<number[]>("findNotes", {
                query: fsIdQuery(card.guid),
            });
            if (found.length > 1)
                throw new Error(
                    "Several Anki notes have the id of a card in this note. Delete the copies in Anki, then sync.",
                );
            noteId = found[0];
        }
        if (noteId === undefined) throw inWords(CHANGED_SINCE_PLANNING);
        moves.push({ kind: "move-back", noteId, deck });
    }
    return moves;
}

/** Adds a card that has a guid to Anki as a new note, as the pass adds one (pending first, then both executors). */
async function sendToAnki(
    ctx: ResolveContext,
    card: Extract<SyncAction, { kind: "push-add" }>["card"],
    now: number,
): Promise<void> {
    const [error] = await sendAllToAnki(ctx, [card], now);
    if (error !== null) throw error;
}

/**
 * Adds cards that have guids to Anki as new notes, each as {@link sendToAnki} adds one, with the executors called once
 * for all of them (so the notes go to Anki in batches). Returns, per card in order, null when it was added, else why
 * not; a card not added leaves the state as it was.
 */
async function sendAllToAnki(
    ctx: ResolveContext,
    cards: Extract<SyncAction, { kind: "push-add" }>["card"][],
    now: number,
): Promise<(Error | null)[]> {
    const { state } = ctx;
    const errors: (Error | null)[] = cards.map((card) =>
        card.guid === null ? new Error("card has no guid") : null,
    );
    const adds = new Map<SyncAction, number>();
    cards.forEach((card, at) => {
        if (errors[at] === null) adds.set({ kind: "push-add", card }, at);
    });
    const failAll = (actions: Iterable<SyncAction>, error: unknown): void => {
        for (const action of actions) {
            const at = adds.get(action);
            if (at === undefined) continue;
            errors[at] = error instanceof Error ? error : new Error(errorText(error));
            adds.delete(action);
        }
    };
    recordPendingAdds(state, [...adds.keys()]);
    // Cards whose add Anki may have made although the reply never came (Anki could not be reached)
    const maybeAdded = new Set<number>();
    let onAnki: ApplyResult | null = null;
    try {
        await ctx.savePending?.();
        // The cards have their comment already, so the note side has nothing to write; it checks that, as in a pass
        const onNotes = await applyToNotes(ctx.vault, [...adds.keys()], ctx.notesOptions);
        for (const { action, error } of onNotes.failed) failAll([action], inWords(error));
        if (adds.size > 0) {
            onAnki = await applyToAnki(ctx.client, [...adds.keys()], ctx.vault, ctx.ankiOptions);
            for (const { action, error, unreachable } of onAnki.failed) {
                const at = adds.get(action);
                if (unreachable === true && at !== undefined) maybeAdded.add(at);
                failAll([action], inWords(error));
            }
        }
    } catch (error) {
        failAll([...adds.keys()], error);
    }
    for (const [at, error] of errors.entries()) {
        const guid = cards[at].guid;
        // Not added: the state stays as it was, so the next sync does not add the card on its own. When Anki could
        // not be reached the note may be there all the same: the pending add stays, so the next pass links that note
        // quietly (or, when Anki has none, adds the card the user chose to send)
        if (error !== null) {
            if (guid !== null && !maybeAdded.has(at)) delete state.pendingAdds[guid];
            continue;
        }
        if (guid === null) continue;
        // Added: the old link and its card states go, then the new link is stored (with a pending add kept until then)
        const pending = state.pendingAdds[guid];
        forget(state, guid);
        if (pending !== undefined) state.pendingAdds[guid] = pending;
        if (state.ignored !== undefined)
            state.ignored.guids = state.ignored.guids.filter((ignored) => ignored !== guid);
    }
    if (onAnki !== null) store(state, onAnki, now);
    return errors;
}

/**
 * Carries out `send-to-anki` for several entries (cards with a guid that fit no note, cards deleted in Anki), each as
 * {@link resolveAction} does, with the cards sent to Anki together. Returns, per entry in order, null when it was done,
 * else why not.
 */
export async function resolveSendAll(
    ctx: ResolveContext,
    actions: SyncAction[],
): Promise<(Error | null)[]> {
    const now = ctx.now ?? Date.now();
    const errors: (Error | null)[] = [];
    const cards: Extract<SyncAction, { kind: "push-add" }>["card"][] = [];
    const sent: number[] = [];
    for (const [at, action] of actions.entries()) {
        try {
            const card =
                action.kind === "gone-in-anki" ||
                (action.kind === "unlinked" && action.reason === "needs-linking")
                    ? action.card
                    : null;
            if (card === null || !choicesFor(action).includes("send-to-anki"))
                refuse(action, "send-to-anki");
            if (card === null || card.guid === null) throw new Error("card has no guid");
            cards.push(card);
            sent.push(at);
            errors.push(null);
        } catch (error) {
            errors.push(error instanceof Error ? error : new Error(errorText(error)));
        }
    }
    const results = await sendAllToAnki(ctx, cards, now);
    results.forEach((error, at) => {
        errors[sent[at]] = error;
    });
    return errors;
}

/** Rejects, in words for the panel, when Anki's note is gone or its `mod` is not `mod` any more. */
async function expectUnchanged(client: AnkiConnect, noteId: number, mod: number): Promise<void> {
    const [info] = await client.call<{ mod?: number }[]>("notesInfo", { notes: [noteId] });
    if (info?.mod === undefined) throw new Error("The note is no longer in Anki.");
    if (info.mod !== mod)
        throw new Error("The note changed in Anki since the last sync. Sync again, then choose.");
}
