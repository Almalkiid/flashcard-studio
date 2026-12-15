import { Platform } from "obsidian";

import {
    AnkiConnect,
    AnkiUnreachableError,
    checkConnection,
    ConnectionStatus,
} from "src/anki-sync/anki-connect";
import {
    AnkiApplyOptions,
    ankiMediaFetcher,
    ankiMediaLookup,
    applyToAnki,
    assignGuids,
    errorText,
    guidDecksOf,
    MarkdownCache,
    readAnkiNotes,
} from "src/anki-sync/apply-anki";
import {
    applyScheduleUpdates,
    applyToNotes,
    deckNoteLayout,
    NotesApplyOptions,
} from "src/anki-sync/apply-notes";
import { ensureNoteTypes } from "src/anki-sync/note-types";
import { planSync, SyncAction } from "src/anki-sync/plan-sync";
import { Resolution, resolveAction } from "src/anki-sync/resolve";
import {
    AnkiReadCache,
    cardOrd,
    cardStateKey,
    describeHeld,
    linkSegments,
    pullSchedules,
    sendReviews,
    syncStates,
    withoutSharedIds,
} from "src/anki-sync/review-sync";
import {
    clearRechecks,
    recordPendingAdds,
    settlePendingAdds,
    storeRecords,
    SyncState,
    SyncStateStore,
} from "src/anki-sync/sync-state";
import { Deck } from "src/data/decks/deck";
import { ReviewLogStore } from "src/data/review-log/review-log-store";
import { StudioSettings } from "src/data/settings-model";
import { ExportMediaHost } from "src/import-export/anki-exporter";
import { ImportHost, vaultFlashcardTags } from "src/import-export/anki-importer";
import { deckTags, olderNoteGuids, readDeckNotes } from "src/import-export/deck-note";
import {
    ankiDeckName,
    collectLinkedCards,
    linkedAnkiDeckNames,
    LinkedCard,
    NotSynced,
} from "src/import-export/export-collector";

/** How long after the last change to a linked note the sync runs. */
export const NOTE_CHANGE_DELAY_MS = 5_000;
/** How often the sync runs while it is on. */
export const SYNC_INTERVAL_MS = 60_000;
/**
 * Where cards new in Anki are written: the folder the Anki import offers by default (`DEFAULT_TARGET_FOLDER` in the
 * import dialog), so pulled decks land where imported ones do. There is no setting for it.
 */
export const PULL_TARGET_FOLDER = "Flashcards/Imported";

/**
 * What the sync is doing, for the status bar.
 * - `synced` / `error`: the last pass ended, without or with failures (see the report's `errors`).
 * - `paused-profile`: Anki has another profile open than the one this device syncs with; nothing is changed.
 * - `no-profile`: Anki is open with no profile (its profile chooser); nothing is changed.
 * - `not-running`, `not-ankiconnect`, `too-old`: the connection check's answer.
 */
export type RunnerStatus =
    | "syncing"
    | "synced"
    | "error"
    | "paused-profile"
    | "no-profile"
    | "not-running"
    | "not-ankiconnect"
    | "too-old";

/** What one pass did, for the panel. */
export interface SyncReport {
    /** Cards added or updated in Anki. */
    pushed: number;
    /** Cards written into notes from Anki (new or updated). */
    pulled: number;
    reviewsSent: number;
    conflicts: SyncAction[];
    /** Cards or notes deleted on one side (`gone-in-obsidian`, `gone-in-anki`): listed until the user confirms. */
    deletions: SyncAction[];
    /** Cards and notes that need the user to link them (every `unlinked` reason). */
    unlinked: SyncAction[];
    /** Notes moved to another deck in Anki that this pass moved back to their card's deck: noted, nothing to do. */
    movedBack: { deck: string; front: string }[];
    /** Cards that cannot be synced (image occlusion, image cloze, a cloze that cannot be read). */
    notSynced: number;
    /** Where those cards are. */
    notSyncedCards: NotSynced[];
    /** Cards the user unlinked in the panel: left out of the sync until "Sync again" (`syncAgain`). */
    ignoredCards: LinkedCard[];
    errors: string[];
}

/** What the runner needs from the plugin; tests pass in-memory ones. */
export interface SyncRunnerHost {
    client: AnkiConnect;
    settings(): StudioSettings;
    store: Pick<SyncStateStore, "load" | "save" | "linkedProfile" | "setLinkedProfile">;
    vault: ImportHost & ExportMediaHost;
    /** The deck tree, up to date with the notes in the vault. */
    deckRoot(): Promise<Deck>;
    /** False until the deck index is built: then nothing is reported as gone. */
    indexReady(): boolean;
    /** The path of every file in the vault. */
    vaultPaths(): string[];
    /**
     * The notes that are still in a linked deck (by their tag or folder, see `noteInLinkedDecks`): a link whose note is
     * not among them was unlinked (deck tag removed, deck unlinked, file renamed), not deleted.
     */
    linkedNotePaths(): string[];
    reviewLog(): Pick<ReviewLogStore, "readAllWithDevice">;
    /** Told the notes a pass wrote, before they are collected again (the plugin waits for Obsidian to index them). */
    notesWritten?(paths: string[]): Promise<void>;
    /** Obsidian's `registerInterval`, so the timer is also cleared when the plugin unloads. */
    registerInterval?(id: number): number;
    /** Obsidian's `htmlToMarkdown` (the default); tests pass a stand-in. */
    htmlToMarkdown?: (html: string) => string;
}

function emptyReport(): SyncReport {
    return {
        pushed: 0,
        pulled: 0,
        reviewsSent: 0,
        conflicts: [],
        deletions: [],
        unlinked: [],
        movedBack: [],
        notSynced: 0,
        notSyncedCards: [],
        ignoredCards: [],
        errors: [],
    };
}

function connectionStatus(status: ConnectionStatus): RunnerStatus {
    return typeof status === "object" ? "error" : (status as RunnerStatus);
}

/**
 * The Anki deck each deck name read from Obsidian stands for. A card's deck name comes from its tag
 * (`#flashcards/Spanish/Irregular-Verbs` is "Spanish::Irregular-Verbs"), and a tag cannot hold every character a deck
 * name can: an Anki deck whose tag, as the importer makes it ({@link deckTags}), gives that name is the deck meant
 * ("Spanish::Irregular Verbs"). A name Anki has as it is stays; one no deck gives stays too (a deck to create).
 *
 * @param existing - The tags on the deck notes earlier imports and pulls made (see `existingDeckTags`), so two Anki
 *        decks of one tag are numbered as the import numbered them.
 */
export function ankiDeckResolver(
    ankiDecks: string[],
    flashcardTags: string[],
    existing: ReadonlyMap<string, string> = new Map(),
    reserved: string[] = [],
): (deck: string) => string {
    const exact = new Set(ankiDecks);
    const byName = new Map<string, string>();
    const tags = deckTags(flashcardTags[0] ?? "#flashcards", ankiDecks, existing, reserved);
    for (const deck of [...ankiDecks].sort()) {
        const tag = tags.get(deck);
        if (tag === undefined) continue;
        const name = ankiDeckName(tag.replace(/^#/, "").split("/"), flashcardTags);
        if (!byName.has(name)) byName.set(name, deck);
    }
    return (deck) => (exact.has(deck) ? deck : (byName.get(deck) ?? deck));
}

/** The one line for every failure whose cause is that Anki could not be reached (Anki closed mid-pass). */
export const ANKI_UNREACHABLE = "Anki can't be reached";

/** Adds an error line to a report; the line that Anki can't be reached only once. */
function addError(report: SyncReport, line: string): void {
    if (line !== ANKI_UNREACHABLE || !report.errors.includes(line)) report.errors.push(line);
}

/** Where a card is, for an error: its note and line. */
const placeOf = (card: LinkedCard): string => `${card.sourcePath}:${card.firstLine + 1}`;

/** What an action is about, for an error. */
const subjectOf = (action: SyncAction): string =>
    "card" in action
        ? placeOf(action.card)
        : "note" in action
          ? `Anki note ${action.note.noteId}`
          : "noteId" in action
            ? `Anki note ${action.noteId}`
            : action.record.path;

/**
 * Runs the two-way sync with Anki: one pass at a time, on connecting (`start`), 5 s after a linked note changes, every
 * 60 s, and when asked (`syncNow`). A sync asked for while one runs makes exactly one more pass after it.
 *
 * A pass: connection and profile check, the note types (once per connection), cards and notes compared
 * (`planSync`), the notes written first and then Anki (only the adds the notes side finished), answers sent, and
 * Anki's schedules, suspends and flags written into the notes. The sync state is saved after each step, so a pass that
 * stops halfway keeps what it finished and the next pass does the rest.
 */
export class SyncRunner {
    private readonly listeners = new Set<(status: RunnerStatus) => void>();
    private readonly reportListeners = new Set<(report: SyncReport) => void>();
    /** Passes and the panel's choices, one at a time: each waits for the one before. */
    private lock: Promise<void> = Promise.resolve();
    private running: Promise<SyncReport> | null = null;
    private queued: Promise<SyncReport> | null = null;
    private started = false;
    private interval: number | null = null;
    private debounce: number | null = null;
    /** The notes that held linked cards at the last pass: a change to one of them starts a sync. */
    private linkedPaths = new Set<string>();
    /** Whether the note types were made since Anki was last reached. */
    private noteTypesReady = false;
    /** Anki notes as Markdown from earlier passes, by note id and `mod` (see `readAnkiNotes`). */
    private readonly converted: MarkdownCache = new Map();

    /** The report of the last pass that ended, less the entries the user dealt with in the panel since. */
    lastReport: SyncReport | null = null;
    /** When the last pass ended, epoch ms (0 before the first). */
    lastReportAt = 0;
    status: RunnerStatus | null = null;

    constructor(private readonly host: SyncRunnerHost) {}

    /** Calls `listener` on every status change; returns the function that stops it. */
    onStatus(listener: (status: RunnerStatus) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** Calls `listener` with the report when a pass ends or an entry is dealt with; returns the function that stops it. */
    onReport(listener: (report: SyncReport) => void): () => void {
        this.reportListeners.add(listener);
        return () => this.reportListeners.delete(listener);
    }

    /** Starts the timers and a first pass, on the desktop app with sync turned on; otherwise does nothing. */
    start(): void {
        if (this.started || !Platform.isDesktopApp || !this.host.settings().ankiSyncEnabled) return;
        this.started = true;
        const id = window.setInterval((): void => void this.syncNow(), SYNC_INTERVAL_MS);
        this.interval = this.host.registerInterval?.(id) ?? id;
        void this.syncNow();
    }

    /** Stops the timers. A pass already running ends normally. */
    stop(): void {
        this.started = false;
        if (this.interval !== null) window.clearInterval(this.interval);
        if (this.debounce !== null) window.clearTimeout(this.debounce);
        this.interval = null;
        this.debounce = null;
    }

    /** Settles when no pass is running or waiting to run (a replaced runner's passes end before the new one starts). */
    async idle(): Promise<void> {
        await Promise.all([this.running, this.queued, this.lock]);
    }

    /** A note was changed: if it holds linked cards, a pass runs 5 s after its last change. */
    noteModified(path: string): void {
        if (!this.started || !this.linkedPaths.has(path)) return;
        if (this.debounce !== null) window.clearTimeout(this.debounce);
        this.debounce = window.setTimeout((): void => {
            this.debounce = null;
            void this.syncNow();
        }, NOTE_CHANGE_DELAY_MS);
    }

    /** Runs a pass now, or once more after the one running (every call meanwhile shares that one). */
    syncNow(): Promise<SyncReport> {
        if (this.running === null) {
            this.running = this.exclusive(() => this.runPass()).finally(() => {
                this.running = null;
            });
            return this.running;
        }
        if (this.queued === null) {
            this.queued = this.running.then(() => {
                this.queued = null;
                return this.syncNow();
            });
        }
        return this.queued;
    }

    /**
     * Carries out the user's choice for one entry of the last report (see `resolveAction`), after any pass running,
     * and takes the entry off the report. Rejects with words for the user, changing nothing, when Anki cannot be
     * reached, has another profile open, or a side changed since the entry was listed.
     */
    resolve(action: SyncAction, choice: Resolution): Promise<void> {
        return this.exclusive(() => this.resolveNow(action, choice));
    }

    private exclusive<T>(job: () => Promise<T>): Promise<T> {
        const result = this.lock.then(job);
        const settle = (): void => undefined;
        this.lock = result.then(settle, settle);
        return result;
    }

    /**
     * Puts a card the user unlinked back into the sync (takes its guid off the ignore list); the next pass deals with
     * it as with any card. Rejects as `resolve` does.
     */
    syncAgain(guid: string): Promise<void> {
        return this.exclusive(async () => {
            await this.withLinkedState(async (state) => {
                if (state.ignored !== undefined)
                    state.ignored.guids = state.ignored.guids.filter((ignored) => ignored !== guid);
            });
            const last = this.lastReport;
            if (last !== null) {
                this.lastReport = {
                    ...last,
                    ignoredCards: last.ignoredCards.filter((card) => card.guid !== guid),
                };
                this.tellReport(this.lastReport);
            }
        });
    }

    /** Loads the state of the linked profile open in Anki, lets `change` change it, and saves it whatever happens. */
    private async withLinkedState(change: (state: SyncState) => Promise<void>): Promise<void> {
        const { client, store } = this.host;
        const connection = await checkConnection(client);
        if (connection.status !== "connected")
            throw new Error(
                typeof connection.status === "object"
                    ? connection.status.error
                    : `Anki can't be reached (${connection.status})`,
            );
        const profile = connection.profile;
        if (profile === undefined || profile === null || profile === "")
            throw new Error("Anki has no open profile");
        const linkedProfile = await store.linkedProfile();
        if (linkedProfile !== profile)
            throw new Error(
                `Anki has the profile "${profile}" open; this vault syncs with "${linkedProfile ?? ""}"`,
            );
        const state = await store.load(profile);
        try {
            await change(state);
        } finally {
            await store.save(state);
        }
    }

    private async resolveNow(action: SyncAction, choice: Resolution): Promise<void> {
        const { client, vault } = this.host;
        const settings = this.host.settings();
        await this.withLinkedState((state) =>
            resolveAction({ client, vault, state, ...this.options(settings) }, action, choice),
        );
        const last = this.lastReport;
        if (last !== null) {
            const drop = (list: SyncAction[]) => list.filter((entry) => entry !== action);
            this.lastReport = {
                ...last,
                conflicts: drop(last.conflicts),
                deletions: drop(last.deletions),
                unlinked: drop(last.unlinked),
            };
            this.tellReport(this.lastReport);
        }
    }

    /** The executors' options, as a pass and the panel's choices give them. */
    private options(settings: StudioSettings): {
        ankiOptions: AnkiApplyOptions;
        notesOptions: NotesApplyOptions;
    } {
        const media = ankiMediaLookup(this.host.vaultPaths());
        const ankiOptions = { htmlToMarkdown: this.host.htmlToMarkdown, ankiMediaToVault: media };
        const notesOptions = {
            settings,
            targetFolder: PULL_TARGET_FOLDER,
            flashcardTag: settings.flashcardTags[0] ?? "#flashcards",
            htmlToMarkdown: this.host.htmlToMarkdown,
            retrieveMedia: ankiMediaFetcher(this.host.client),
            ankiMediaToVault: media,
        };
        return { ankiOptions, notesOptions };
    }

    private tellReport(report: SyncReport): void {
        for (const listener of this.reportListeners) listener(report);
    }

    private setStatus(status: RunnerStatus): void {
        this.status = status;
        for (const listener of this.listeners) listener(status);
    }

    private async runPass(): Promise<SyncReport> {
        const report = emptyReport();
        this.setStatus("syncing");
        let status: RunnerStatus;
        try {
            status = await this.pass(report);
        } catch (error) {
            addError(
                report,
                error instanceof AnkiUnreachableError ? ANKI_UNREACHABLE : errorText(error),
            );
            status = "error";
        }
        this.lastReport = report;
        this.lastReportAt = Date.now();
        this.setStatus(status === "synced" && report.errors.length > 0 ? "error" : status);
        this.tellReport(report);
        return report;
    }

    private async pass(report: SyncReport): Promise<RunnerStatus> {
        const { client, store, vault } = this.host;
        const settings = this.host.settings();

        const connection = await checkConnection(client);
        if (connection.status !== "connected") {
            this.noteTypesReady = false;
            this.converted.clear();
            if (typeof connection.status === "object") report.errors.push(connection.status.error);
            return connectionStatus(connection.status);
        }
        const profile = connection.profile;
        if (profile === undefined || profile === null || profile === "") {
            // Nothing to link to: a profile recorded now would pause every later sync
            report.errors.push("Anki has no open profile");
            return "no-profile";
        }
        const linkedProfile = await store.linkedProfile();
        if (linkedProfile === null) await store.setLinkedProfile(profile);
        else if (linkedProfile !== profile) return "paused-profile";
        if (!this.noteTypesReady) {
            await ensureNoteTypes(client);
            this.noteTypesReady = true;
        }

        const state = await store.load(profile);
        const save = () => store.save(state);
        const ignoredGuids = new Set(state.ignored?.guids ?? []);
        const ignoredNotes = new Set(state.ignored?.noteIds ?? []);
        // Decks as Anki names them, so a deck name with spaces or punctuation is found, not made again
        const ankiDecks = await client.call<string[]>("deckNames");
        // Which deck an older deck note is the note of is told by the Anki decks of its guids (link records first,
        // then FS ids): read only for the notes of the guids of older notes at a plain path a deck could take
        const flashcardTag = settings.flashcardTags[0] ?? "#flashcards";
        const guidDecks = await guidDecksOf(
            client,
            olderNoteGuids(
                PULL_TARGET_FOLDER,
                ankiDecks,
                await readDeckNotes(vault, PULL_TARGET_FOLDER, flashcardTag),
            ).flat(),
            state.links,
        );
        // Task 7 rewires the layout to the guid-to-decks shape; until then, the deck-to-guids shape it takes
        const ankiGuids = new Map<string, Set<string>>();
        for (const [guid, decks] of guidDecks)
            for (const deck of decks)
                ankiGuids.set(deck, (ankiGuids.get(deck) ?? new Set()).add(guid));
        const vaultTags = await vaultFlashcardTags(vault, PULL_TARGET_FOLDER, flashcardTag);
        const deckNotes = await deckNoteLayout(
            vault,
            PULL_TARGET_FOLDER,
            ankiDecks,
            flashcardTag,
            ankiGuids,
            vaultTags,
        );
        const ankiDeck = ankiDeckResolver(
            ankiDecks,
            settings.flashcardTags,
            deckNotes.tags,
            deckNotes.reserved,
        );
        const collect = async (): Promise<LinkedCard[]> => {
            const collected = await collectLinkedCards(
                await this.host.deckRoot(),
                settings,
                settings.ankiLinkedDecks,
            );
            report.notSynced = collected.notSynced.length;
            report.notSyncedCards = collected.notSynced;
            this.linkedPaths = new Set(collected.cards.map((card) => card.sourcePath));
            // Cards the user unlinked in the panel are left out of the sync, and listed so they can be put back
            const ignored = (card: LinkedCard) => card.guid !== null && ignoredGuids.has(card.guid);
            report.ignoredCards = collected.cards.filter(ignored);
            return collected.cards
                .filter((card) => !ignored(card))
                .map((card) => ({ ...card, deck: ankiDeck(card.deck) }));
        };

        // Compare
        let cards = await collect();
        const { ankiOptions: conversion, notesOptions } = this.options(settings);
        // What this pass reads of Anki, shared by its steps so each card is read once
        const cache: AnkiReadCache = { cards: new Map(), noteCards: new Map() };
        const notes = await readAnkiNotes(
            client,
            linkedAnkiDeckNames(settings.ankiLinkedDecks, settings.flashcardTags).map(ankiDeck),
            {
                ...conversion,
                noteIds: Object.values(state.links).map((link) => link.noteId),
                cache,
                converted: this.converted,
                // Records a sync write made: their notes are read again whatever their `mod`
                fresh: new Set(
                    Object.values(state.links)
                        .filter((link) => link.recheck === true)
                        .map((link) => link.noteId),
                ),
            },
        );
        const actions = assignGuids(
            planSync({
                cards,
                notes,
                state,
                indexReady: this.host.indexReady(),
                knownPaths: new Set(this.host.linkedNotePaths()),
                notSyncedGuids: new Set(
                    report.notSyncedCards.flatMap((card) =>
                        card.guid === undefined ? [] : [card.guid],
                    ),
                ),
            }),
        );
        report.conflicts = actions.filter((action) => action.kind === "conflict");
        report.deletions = actions.filter(
            (action) => action.kind === "gone-in-anki" || action.kind === "gone-in-obsidian",
        );
        // Notes the user chose to ignore in the panel are not listed again
        report.unlinked = actions.filter(
            (action) =>
                action.kind === "unlinked" &&
                !(action.reason === "orphan-note" && ignoredNotes.has(action.note.noteId)),
        );
        // A record is rechecked once: unless an action still stands for its card (a conflict waits for the user, a
        // failed pull is tried again), the flag is cleared now that the pass has compared the note
        const standing = new Set(
            actions.flatMap((action) => {
                if ("card" in action && action.card.guid !== null) return [action.card.guid];
                if ("record" in action) return [action.record.guid];
                return [];
            }),
        );
        clearRechecks(state, standing, Date.now());
        recordPendingAdds(state, actions);
        await save();

        // The notes first. Which deck a guid is in comes from Anki only: a vault card's deck is read from the note it
        // is in, so it cannot tell whose that note is
        const deckGuids = new Map<string, Set<string>>();
        for (const [deck, set] of ankiGuids) deckGuids.set(deck, new Set(set));
        const onNotes = await applyToNotes(vault, actions, {
            ...notesOptions,
            decks: ankiDecks,
            deckGuids,
            vaultTags,
        });
        storeRecords(state, onNotes.records);
        settlePendingAdds(state, onNotes.records);
        await save();
        for (const { action, error, unreachable } of onNotes.failed)
            addError(report, unreachable ? ANKI_UNREACHABLE : `${subjectOf(action)}: ${error}`);
        report.pulled = onNotes.done.filter(
            (action) => action.kind === "pull-update" || action.kind === "pull-add",
        ).length;

        // Then Anki, with only the adds and comment-writing relinks and matches the notes side finished
        const notesDone = new Set(onNotes.done);
        const forAnki = actions.filter((action) =>
            action.kind === "push-add" ||
            action.kind === "pull-add" ||
            ((action.kind === "relink" || action.kind === "match-imported") &&
                action.card.guidLine === null)
                ? notesDone.has(action)
                : true,
        );
        const onAnki = await applyToAnki(client, forAnki, vault, conversion);
        // A note written here may have new cards (a cloze number added): its cards are read again
        for (const record of onAnki.records) cache.noteCards.delete(record.noteId);
        storeRecords(state, onAnki.records);
        settlePendingAdds(state, onAnki.records);
        await save();
        for (const { action, error, unreachable } of onAnki.failed)
            addError(report, unreachable ? ANKI_UNREACHABLE : `${subjectOf(action)}: ${error}`);
        const noteOf = new Map(notes.map((note) => [note.noteId, note]));
        for (const action of onAnki.done)
            if (action.kind === "move-back")
                report.movedBack.push({
                    deck: action.deck,
                    front: noteOf.get(action.noteId)?.fieldsMarkdown.front ?? "",
                });
        report.pushed = onAnki.done.filter(
            (action) => action.kind === "push-add" || action.kind === "push-update",
        ).length;

        // The notes written are read again, so the schedules go to the cards' lines as they are now
        const written = new Set<string>();
        for (const action of onNotes.done)
            if ("card" in action) written.add(action.card.sourcePath);
        for (const record of onNotes.records) written.add(record.path);
        if (written.size > 0) {
            await this.host.notesWritten?.([...written]);
            cards = await collect();
        }

        // Answers to Anki, then Anki's schedules, suspends and flags into the notes
        const { linked: allLinked } = await linkSegments(client, cards, state.links, cache);
        // Which card each answer's `id=` token belongs to, kept whichever decks are ticked; an entry goes with its record
        // (an id whose link record is gone stays until after `sendReviews`, which drops its waiting answers)
        const cardIds = (state.cardIds ??= {});
        const guidCount = new Map<string, number>();
        for (const card of cards)
            if (card.guid !== null) guidCount.set(card.guid, (guidCount.get(card.guid) ?? 0) + 1);
        const refreshed = new Set(
            cards.flatMap((card) =>
                card.guid !== null && state.links[card.guid] && guidCount.get(card.guid) === 1
                    ? [card.guid]
                    : [],
            ),
        );
        for (const [id, guid] of Object.entries(cardIds))
            if (refreshed.has(guid)) delete cardIds[id];
        for (const card of cards)
            if (card.guid !== null && refreshed.has(card.guid))
                for (const { cardId } of card.segments) if (cardId) cardIds[cardId] = card.guid;
        // Anki's schedule, suspend and flag are pulled for the cards whose `id=` token is their own
        const linked = withoutSharedIds(allLinked);
        const sent = await sendReviews(
            client,
            await this.host.reviewLog().readAllWithDevice(),
            allLinked,
            {
                lastSentReviewT: state.lastSentReviewT,
                refusedReviews: (state.refusedReviews ??= []),
                cardIds,
                skipIds: new Set([
                    ...report.notSyncedCards.flatMap((card) => card.cardIds ?? []),
                    ...report.ignoredCards.flatMap((card) =>
                        card.segments.flatMap(({ cardId }) => (cardId ? [cardId] : [])),
                    ),
                ]),
                cards,
                links: state.links,
                indexReady: this.host.indexReady(),
                onSent: async (device, t) => {
                    state.lastSentReviewT[device] = t;
                    await save();
                },
            },
        );
        for (const [id, guid] of Object.entries(cardIds))
            if (!state.links[guid]) delete cardIds[id];
        await save(); // the retried entries given up (card no longer linked) leave the list
        report.reviewsSent = sent.sent;
        for (const { error } of sent.refused) report.errors.push(`answer not taken: ${error}`);
        if (sent.expired > 0)
            report.errors.push(
                `${sent.expired} answer${sent.expired === 1 ? "" : "s"} dropped: their cards were not found for 30 days`,
            );
        if (sent.unlinked > 0)
            report.errors.push(
                `${sent.unlinked} answer${sent.unlinked === 1 ? "" : "s"} dropped: ${sent.unlinked === 1 ? "its card is" : "their cards are"} no longer linked`,
            );
        if (sent.ambiguous > 0)
            report.errors.push(
                `${sent.ambiguous} answer${sent.ambiguous === 1 ? "" : "s"} given while two cards had the same card id ${sent.ambiguous === 1 ? "was" : "were"} not sent to Anki: it isn't known which card they were for`,
            );
        for (const line of describeHeld(sent.held, cards)) report.errors.push(line);

        // Cards answered here changed in Anki; a card whose answer was dropped has Anki's schedule to take back
        for (const id of sent.cardIds) cache.cards.delete(id);
        const seen: {
            mods: Record<string, number>;
            schedules?: Record<string, string>;
            fromAnki?: Record<string, true>;
        } =
            state.pulledCardMods?.scheduler === (settings.algorithm as string)
                ? state.pulledCardMods
                : { mods: {}, schedules: {} };
        // A schedule changed only in Obsidian (a reschedule, a hand edit) is pulled too: Anki keeps the schedule
        const seenSchedules = seen.schedules ?? {};
        const scheduleOf = ({ card, segment }: (typeof linked)[number]) =>
            card.segments[segment]?.schedule;
        const force = new Set(sent.cardIds);
        for (const segment of linked)
            if (scheduleOf(segment) !== seenSchedules[String(segment.ankiCardId)])
                force.add(segment.ankiCardId);
        const schedules = await pullSchedules(client, linked, {
            scheduler: settings.algorithm,
            cardInfos: cache.cards,
            seenMods: seen.mods,
            force,
            previouslyPulled: new Set(
                Object.keys(state.pulledCardMods?.fromAnki ?? {}).map(Number),
            ),
        });
        const states = await syncStates(client, linked, {
            cardStates: state.cardStates,
            cardInfos: cache.cards,
        });
        for (const { cardId, error } of states.failed)
            report.errors.push(`Anki card ${cardId}: ${error}`);
        const onSchedules = await applyScheduleUpdates(vault, [...schedules, ...states.updates], {
            settings,
        });
        // A card whose note could not be written keeps its old base, so it is compared again next time
        const notWritten = new Set<string>();
        const notPulled = new Set<number>();
        for (const { update, error } of onSchedules.failed) {
            report.errors.push(`${placeOf(update.card)}: ${error}`);
            for (const segment of linked)
                if (segment.card === update.card && segment.segment === update.segment)
                    notPulled.add(segment.ankiCardId);
            const ord = cardOrd(update.card, update.segment);
            if (update.card.guid !== null && ord !== null)
                notWritten.add(cardStateKey(update.card.guid, ord));
        }
        for (const [key, value] of Object.entries(states.cardStates))
            if (!notWritten.has(key)) state.cardStates[key] = value;
        // The `mod` each card's schedule was written at, and the schedule its segment has now (as written, or as it
        // was when nothing was written); a card not written is pulled again next time
        const writtenSchedule = new Map<string, string>();
        for (const [update, schedule] of onSchedules.written)
            writtenSchedule.set(
                `${update.card.sourcePath}:${update.card.firstLine}:${update.segment}`,
                schedule,
            );
        const mods: Record<string, number> = {};
        const pulledSchedules: Record<string, string> = {};
        for (const segment of linked) {
            const id = segment.ankiCardId;
            const mod = cache.cards.get(id)?.mod;
            if (mod === undefined || notPulled.has(id)) continue;
            mods[String(id)] = mod;
            const schedule =
                writtenSchedule.get(
                    `${segment.card.sourcePath}:${segment.card.firstLine}:${segment.segment}`,
                ) ?? scheduleOf(segment);
            if (schedule !== undefined) pulledSchedules[String(id)] = schedule;
        }
        // The cards whose schedule is pulled from Anki while it is not new: if one is new in Anki later, it was reset
        // there. A card now new in Anki is forgotten once its note is cleared (or kept, when that failed).
        const fromAnki: Record<string, true> = {};
        // Whichever scheduler, and whichever decks are ticked now: a card is forgotten only when its link record is gone
        const liveCards = new Set(
            Object.values(state.links).flatMap((link) => cache.noteCards.get(link.noteId) ?? []),
        );
        for (const key of Object.keys(state.pulledCardMods?.fromAnki ?? {}))
            if (liveCards.has(Number(key))) fromAnki[key] = true;
        for (const segment of linked) {
            const key = String(segment.ankiCardId);
            const type = cache.cards.get(segment.ankiCardId)?.type;
            const failed = notPulled.has(segment.ankiCardId);
            if (
                (typeof type === "number" && type !== 0 && !failed) ||
                ((typeof type !== "number" || failed) &&
                    state.pulledCardMods?.fromAnki?.[key] === true)
            )
                fromAnki[key] = true;
            else if (typeof type === "number" && type === 0 && !failed) delete fromAnki[key];
        }
        state.pulledCardMods = {
            scheduler: settings.algorithm,
            mods,
            schedules: pulledSchedules,
            fromAnki,
        };

        state.lastSyncAt = Date.now();
        await save();
        return "synced";
    }
}
