import { Platform } from "obsidian";

import { AnkiConnect, checkConnection, ConnectionStatus } from "src/anki-sync/anki-connect";
import {
    ankiMediaFetcher,
    ankiMediaLookup,
    applyToAnki,
    assignGuids,
    errorText,
    readAnkiNotes,
} from "src/anki-sync/apply-anki";
import { applyScheduleUpdates, applyToNotes } from "src/anki-sync/apply-notes";
import { ensureNoteTypes } from "src/anki-sync/note-types";
import { planSync, SyncAction } from "src/anki-sync/plan-sync";
import {
    cardOrd,
    cardStateKey,
    linkSegments,
    pullSchedules,
    sendReviews,
    syncStates,
} from "src/anki-sync/review-sync";
import {
    recordPendingAdds,
    settlePendingAdds,
    storeRecords,
    SyncStateStore,
} from "src/anki-sync/sync-state";
import { Deck } from "src/data/decks/deck";
import { ReviewLogStore } from "src/data/review-log/review-log-store";
import { StudioSettings } from "src/data/settings-model";
import { ExportMediaHost } from "src/import-export/anki-exporter";
import { ImportHost } from "src/import-export/anki-importer";
import {
    collectLinkedCards,
    linkedAnkiDeckNames,
    LinkedCard,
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
 * - `not-running`, `not-ankiconnect`, `too-old`: the connection check's answer.
 */
export type RunnerStatus =
    | "syncing"
    | "synced"
    | "error"
    | "paused-profile"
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
    /** Cards that cannot be synced (image occlusion, image cloze). */
    notSynced: number;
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
        notSynced: 0,
        errors: [],
    };
}

function connectionStatus(status: ConnectionStatus): RunnerStatus {
    return typeof status === "object" ? "error" : (status as RunnerStatus);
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
    private readonly listeners: ((status: RunnerStatus) => void)[] = [];
    private running: Promise<SyncReport> | null = null;
    private queued: Promise<SyncReport> | null = null;
    private started = false;
    private interval: number | null = null;
    private debounce: number | null = null;
    /** The notes that held linked cards at the last pass: a change to one of them starts a sync. */
    private linkedPaths = new Set<string>();
    /** Whether the note types were made since Anki was last reached. */
    private noteTypesReady = false;

    /** The report of the last pass that ended. */
    lastReport: SyncReport | null = null;
    status: RunnerStatus | null = null;

    constructor(private readonly host: SyncRunnerHost) {}

    onStatus(listener: (status: RunnerStatus) => void): void {
        this.listeners.push(listener);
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
        await Promise.all([this.running, this.queued]);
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
            this.running = this.runPass().finally(() => {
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
            report.errors.push(errorText(error));
            status = "error";
        }
        this.lastReport = report;
        this.setStatus(status === "synced" && report.errors.length > 0 ? "error" : status);
        return report;
    }

    private async pass(report: SyncReport): Promise<RunnerStatus> {
        const { client, store, vault } = this.host;
        const settings = this.host.settings();

        const connection = await checkConnection(client);
        if (connection.status !== "connected") {
            this.noteTypesReady = false;
            if (typeof connection.status === "object") report.errors.push(connection.status.error);
            return connectionStatus(connection.status);
        }
        const profile = connection.profile;
        if (profile === undefined || profile === null || profile === "") {
            // Nothing to link to: a profile recorded now would pause every later sync
            report.errors.push("Anki has no open profile");
            return "error";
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
        const collect = async (): Promise<LinkedCard[]> => {
            const collected = await collectLinkedCards(
                await this.host.deckRoot(),
                settings,
                settings.ankiLinkedDecks,
            );
            report.notSynced = collected.notSynced.length;
            this.linkedPaths = new Set(collected.cards.map((card) => card.sourcePath));
            return collected.cards;
        };

        // Compare
        let cards = await collect();
        const vaultPaths = this.host.vaultPaths();
        const media = ankiMediaLookup(vaultPaths);
        const conversion = { htmlToMarkdown: this.host.htmlToMarkdown, ankiMediaToVault: media };
        const notes = await readAnkiNotes(
            client,
            linkedAnkiDeckNames(settings.ankiLinkedDecks, settings.flashcardTags),
            {
                ...conversion,
                noteIds: Object.values(state.links).map((link) => link.noteId),
            },
        );
        const actions = assignGuids(
            planSync({
                cards,
                notes,
                state,
                indexReady: this.host.indexReady(),
                knownPaths: new Set(this.host.linkedNotePaths()),
            }),
        );
        report.conflicts = actions.filter((action) => action.kind === "conflict");
        report.deletions = actions.filter(
            (action) => action.kind === "gone-in-anki" || action.kind === "gone-in-obsidian",
        );
        report.unlinked = actions.filter((action) => action.kind === "unlinked");
        recordPendingAdds(state, actions);
        await save();

        // The notes first: a new card has its guid before Anki has its note
        const onNotes = await applyToNotes(vault, actions, {
            settings,
            targetFolder: PULL_TARGET_FOLDER,
            flashcardTag: settings.flashcardTags[0] ?? "#flashcards",
            htmlToMarkdown: this.host.htmlToMarkdown,
            retrieveMedia: ankiMediaFetcher(client),
            ankiMediaToVault: media,
        });
        storeRecords(state, onNotes.records);
        settlePendingAdds(state, onNotes.records);
        await save();
        for (const { action, error } of onNotes.failed)
            report.errors.push(`${subjectOf(action)}: ${error}`);
        report.pulled = onNotes.done.filter(
            (action) => action.kind === "pull-update" || action.kind === "pull-add",
        ).length;

        // Then Anki, with only the adds and comment-writing relinks the notes side finished
        const notesDone = new Set(onNotes.done);
        const forAnki = actions.filter((action) =>
            action.kind === "push-add" ||
            action.kind === "pull-add" ||
            (action.kind === "relink" && action.card.guidLine === null)
                ? notesDone.has(action)
                : true,
        );
        const onAnki = await applyToAnki(client, forAnki, vault, conversion);
        storeRecords(state, onAnki.records);
        settlePendingAdds(state, onAnki.records);
        await save();
        for (const { action, error } of onAnki.failed)
            report.errors.push(`${subjectOf(action)}: ${error}`);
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
        const { linked } = await linkSegments(client, cards, state.links);
        const sent = await sendReviews(
            client,
            await this.host.reviewLog().readAllWithDevice(),
            linked,
            {
                lastSentReviewT: state.lastSentReviewT,
                onSent: async (device, t) => {
                    state.lastSentReviewT[device] = t;
                    await save();
                },
            },
        );
        report.reviewsSent = sent.sent;
        for (const { error } of sent.refused) report.errors.push(`answer not taken: ${error}`);

        const schedules = await pullSchedules(client, linked, { scheduler: settings.algorithm });
        const states = await syncStates(client, linked, { cardStates: state.cardStates });
        for (const { cardId, error } of states.failed)
            report.errors.push(`Anki card ${cardId}: ${error}`);
        const onSchedules = await applyScheduleUpdates(vault, [...schedules, ...states.updates], {
            settings,
        });
        // A card whose note could not be written keeps its old base, so it is compared again next time
        const notWritten = new Set<string>();
        for (const { update, error } of onSchedules.failed) {
            report.errors.push(`${placeOf(update.card)}: ${error}`);
            const ord = cardOrd(update.card, update.segment);
            if (update.card.guid !== null && ord !== null)
                notWritten.add(cardStateKey(update.card.guid, ord));
        }
        for (const [key, value] of Object.entries(states.cardStates))
            if (!notWritten.has(key)) state.cardStates[key] = value;

        state.lastSyncAt = Date.now();
        await save();
        return "synced";
    }
}
