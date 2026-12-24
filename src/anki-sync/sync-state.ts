import type { DataAdapter } from "obsidian";

import { type AnkiHistoryState, isAnkiHistoryState } from "src/anki-sync/anki-history";
import { CloudJournal, parseCloudJournal } from "src/anki-sync/cloud-sync";
import type { SyncAction } from "src/anki-sync/plan-sync";
import type { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import { sanitizeFileName } from "src/import-export/deck-note";
import type { ExportKind } from "src/import-export/export-collector";
import { cyrb53 } from "src/utils/hash";

/** What is known about one card that is linked to an Anki note. */
export interface LinkRecord {
    guid: string;
    noteId: number;
    ankiMod: number;
    obsidianHash: string;
    ankiMarkdownHash: string;
    /** The file the card was in at the last sync, to tell a deleted card from one whose file was renamed. */
    path: string;
    /**
     * When the card was first linked, epoch ms. Answers given before it are never sent to Anki (the note there starts
     * from its own state). Set by the executors on the records that link a card (push-add, pull-add, relink,
     * match-imported); left out of update records, and `storeRecords` keeps the stored one.
     */
    linkedAt?: number;
    /**
     * Set on a record a sync write made: Anki stamps `mod` in whole seconds, so an edit in the same second as that
     * write keeps `ankiMod`. The next pass compares the note by hash whatever its `mod`, then clears this (see `planSync`).
     */
    recheck?: true;
    /**
     * An Anki deck outside its note's owner deck tree that the user chose to leave the card in ("leave these cards
     * where they are"): while the card's Anki deck is this one, it counts as in place and is never moved. Cleared when
     * the card is back in the owner's tree or moved in Anki to another deck (see `clearAcceptedDecks`); `storeRecords`
     * keeps the stored one.
     */
    acceptedDeck?: string;
    /** The card's kind when it last fitted its Anki note's type (see `kindFits`). Records from before have none. */
    kind?: ExportKind;
}

/**
 * An answer waiting to be sent to Anki (see `sendReviews`): refused by Anki, or held because its card is not on a
 * linked segment this pass. `missingSince`: when it was first seen with no card of its own (epoch ms), from which
 * the 30 days it may wait are counted. `ambiguous`: it was given while two cards had the same `id=` token, so which
 * card it was for is unknown.
 */
export interface WaitingReview {
    device: string;
    entry: ReviewLogEntry;
    missingSince?: number;
    ambiguous?: true;
}

/** A card's suspend and flag as last synced. */
export interface CardState {
    susp: boolean;
    flag: number;
}

/** The sync memory for one device and one Anki profile. Lives beside the plugin, not in data.json. */
export interface SyncState {
    profile: string;
    links: Record<string, LinkRecord>;
    /**
     * Adds that were started but have no record yet, by guid: written down before the executors run, so an add that
     * stops halfway (the guid on the card but no note, or the note but no guid on the card) is finished on the next
     * sync instead of being added twice. See `recordPendingAdds` and `settlePendingAdds`.
     */
    pendingAdds: Record<string, { path: string; deck: string }>;
    /**
     * Suspend and flag of each linked Anki card as both sides had them after the last sync, by `${guid}:${ord}`: the
     * base `syncStates` tells which side changed from.
     */
    cardStates: Record<string, CardState>;
    /**
     * The time of the newest review-log entry dealt with by `sendReviews`, per device of the review log: each device's
     * log arrives through vault sync on its own schedule, so a phone's answer that arrives late is still sent.
     */
    lastSentReviewT: Record<string, number>;
    lastSyncAt: number;
    /**
     * Answers Anki refused (a card suspended, buried or missing there) that are waiting to be sent again, oldest
     * first. The watermark has moved past them, so they are kept here and retried on each sync (see `sendReviews`).
     * Files from before have none.
     */
    refusedReviews?: WaitingReview[];
    /**
     * The `id=` token of each linked card's segments (the review log's `c`) to the card's guid, as of the last pass
     * that collected the card. An answer is judged against the card's link record through it, whichever decks are
     * ticked now. An entry goes when its guid's link record does. Files from before have none.
     */
    cardIds?: Record<string, string>;
    /**
     * What the user unlinked or ignored in the panel, so it is not listed again: cards by guid (left out of the sync)
     * and Anki notes by id (not listed as notes only in Anki). Files from before the panel have none.
     */
    ignored?: { guids: string[]; noteIds: number[] };
    /**
     * Anki reviews brought into the statistics, while "Anki reviews in statistics" is on (see `AnkiHistoryState`).
     * Files from before have none, and the option starts from the time it is first on.
     */
    ankiHistory?: AnkiHistoryState;
    /**
     * Each linked Anki card's `mod` when its schedule was last written into the note, by card id, for the scheduler
     * named, and the schedule its segment had in the note then (`schedules`, see `segmentSchedule`): a card Anki has not
     * changed since, whose segment still has that schedule, is not pulled again (see `pullSchedules`). Files from
     * before have none.
     */
    pulledCardMods?: {
        scheduler: string;
        /**
         * {@link PULL_VERSION} when the schedules were pulled by this way of reading them. Files from before (up to
         * 0.27.1) have none: a card in a filtered deck gave wrong dates then, so every schedule is pulled again once.
         */
        version?: number;
        mods: Record<string, number>;
        schedules?: Record<string, string>;
        /**
         * The Anki cards (by card id) whose schedule was pulled from Anki while it was not new: proof that a card
         * that is new in Anki now was reset there, and not just linked (see `pullSchedules`). Files from before have none.
         */
        fromAnki?: Record<string, true>;
    };
}

/** See `SyncState.pulledCardMods.version`. */
export const PULL_VERSION = 2;

function emptyState(profile: string): SyncState {
    return {
        profile,
        links: {},
        pendingAdds: {},
        cardStates: {},
        lastSentReviewT: {},
        lastSyncAt: 0,
        refusedReviews: [],
        cardIds: {},
    };
}

export class SyncStateStore {
    constructor(
        private adapter: DataAdapter,
        private pluginDir: string,
        private deviceId: string,
    ) {}

    private path(profile: string): string {
        return `${this.pluginDir}/anki-sync-${sanitizeFileName(this.deviceId)}-${sanitizeFileName(profile)}-${cyrb53(profile)}.json`;
    }

    async load(profile: string): Promise<SyncState> {
        const path = this.path(profile);
        // `save` removes the file before it renames the new one into place: a stop in between leaves only the .tmp
        let source = path;
        if (!(await this.adapter.exists(path))) {
            source = `${path}.tmp`;
            if (!(await this.adapter.exists(source))) return emptyState(profile);
        }
        const text = await this.adapter.read(source);
        try {
            const data = JSON.parse(text) as Partial<SyncState> | null;
            if (
                data !== null &&
                typeof data === "object" &&
                typeof data.profile === "string" &&
                data.profile !== profile
            ) {
                return emptyState(profile); // another profile's file: not ours to read or back up
            }
            if (
                data === null ||
                typeof data !== "object" ||
                data.profile !== profile ||
                typeof data.links !== "object" ||
                data.links === null
            ) {
                throw new Error("not a sync state");
            }
            const lastSyncAt = Number(data.lastSyncAt) || 0;
            // A file from before per-device watermarks holds one number: entries up to it were dealt with
            const raw: unknown = data.lastSentReviewT;
            const oldWatermark: number | null = typeof raw === "number" ? raw : null;
            const links: Record<string, LinkRecord> = {};
            for (const [guid, link] of Object.entries(data.links)) {
                // A link from before linkedAt: its history up to the old watermark (or the last sync) is not replayed
                links[guid] =
                    typeof link.linkedAt === "number"
                        ? link
                        : { ...link, linkedAt: oldWatermark ?? lastSyncAt };
            }
            const watermarks =
                typeof raw === "object" && raw !== null ? (raw as Record<string, number>) : {};
            return {
                profile,
                links,
                // Files from before pending adds have none
                pendingAdds:
                    typeof data.pendingAdds === "object" && data.pendingAdds !== null
                        ? data.pendingAdds
                        : {},
                // Files from before card states have none
                cardStates:
                    typeof data.cardStates === "object" && data.cardStates !== null
                        ? data.cardStates
                        : {},
                lastSentReviewT: watermarks,
                lastSyncAt,
                // Files from before refused reviews have none
                refusedReviews: Array.isArray(data.refusedReviews) ? data.refusedReviews : [],
                // Files from before card ids have none
                cardIds:
                    typeof data.cardIds === "object" && data.cardIds !== null ? data.cardIds : {},
                ...(typeof data.ignored === "object" &&
                data.ignored !== null &&
                Array.isArray(data.ignored.guids) &&
                Array.isArray(data.ignored.noteIds)
                    ? { ignored: data.ignored }
                    : {}),
                ...(isAnkiHistoryState(data.ankiHistory) ? { ankiHistory: data.ankiHistory } : {}),
                ...(typeof data.pulledCardMods === "object" &&
                data.pulledCardMods !== null &&
                typeof data.pulledCardMods.scheduler === "string" &&
                typeof data.pulledCardMods.mods === "object" &&
                data.pulledCardMods.mods !== null
                    ? { pulledCardMods: data.pulledCardMods }
                    : {}),
            };
        } catch {
            await this.adapter.write(`${path}.bak`, text);
            return emptyState(profile);
        }
    }

    /** The cloud intent is separate from the disposable local link cache. Read the original
     * first, or the temporary file after an interrupted rename. Invalid data fails closed. */
    async loadCloud(profile: string): Promise<CloudJournal | null> {
        const path = `${this.path(profile)}.cloud`;
        if (await this.adapter.exists(path))
            return parseCloudJournal(await this.adapter.read(path));
        const temp = `${path}.tmp`;
        if (!(await this.adapter.exists(temp))) return null;
        try {
            return parseCloudJournal(await this.adapter.read(temp));
        } catch {
            // `saveCloud` removes the journal only after the temporary file is complete. A damaged
            // temporary file without a journal is an interrupted first save, made before any
            // request reached Anki: there is nothing to recover.
            await this.adapter.remove(temp);
            return null;
        }
    }

    async saveCloud(profile: string, journal: CloudJournal): Promise<void> {
        const path = `${this.path(profile)}.cloud`;
        const temp = `${path}.tmp`;
        await this.adapter.write(temp, JSON.stringify(journal));
        if (await this.adapter.exists(path)) await this.adapter.remove(path);
        await this.adapter.rename(temp, path);
    }

    private profilePath(): string {
        return `${this.pluginDir}/anki-sync-${sanitizeFileName(this.deviceId)}-profile.json`;
    }

    /**
     * The Anki profile this device syncs with, or null before the first sync. While another profile is open in Anki,
     * the sync pauses instead of starting a fresh state there (which would add every card to that profile).
     */
    async linkedProfile(): Promise<string | null> {
        const path = this.profilePath();
        if (!(await this.adapter.exists(path))) return null;
        try {
            const data = JSON.parse(await this.adapter.read(path)) as { profile?: unknown } | null;
            return typeof data?.profile === "string" ? data.profile : null;
        } catch {
            return null;
        }
    }

    async setLinkedProfile(profile: string): Promise<void> {
        await this.adapter.write(this.profilePath(), JSON.stringify({ profile }));
    }

    /** Writes the state, unless the file already holds it (a pass that changed nothing writes nothing). */
    async save(state: SyncState): Promise<void> {
        const path = this.path(state.profile);
        const temp = `${path}.tmp`;
        const text = JSON.stringify(state);
        if ((await this.adapter.exists(path)) && (await this.adapter.read(path)) === text) return;
        await this.adapter.write(temp, text);
        if (await this.adapter.exists(path)) await this.adapter.remove(path);
        await this.adapter.rename(temp, path);
    }
}

/** Writes down every push-add that has its guid (call after `assignGuids`, before the executors, and save). */
export function recordPendingAdds(state: SyncState, actions: SyncAction[]): void {
    for (const action of actions) {
        if (action.kind === "push-add" && action.card.guid !== null) {
            state.pendingAdds[action.card.guid] = {
                path: action.card.sourcePath,
                deck: action.card.deck,
            };
        }
    }
}

/**
 * Stores the executors' records in the state, by guid. A card already linked keeps its stored `linkedAt` (an update
 * record has none, a relink of a known card must not move it); a new link takes the record's. The stored
 * `acceptedDeck` is kept too (the executors never set it; `clearAcceptedDecks` clears it).
 */
export function storeRecords(state: SyncState, records: LinkRecord[]): void {
    for (const record of records) {
        const old = state.links[record.guid];
        const stored = old?.linkedAt;
        const kept = stored === undefined ? record : { ...record, linkedAt: stored };
        state.links[record.guid] = {
            ...kept,
            ...(old?.acceptedDeck === undefined ? {} : { acceptedDeck: old.acceptedDeck }),
            ...(record.kind !== undefined || old?.kind === undefined ? {} : { kind: old.kind }),
        };
    }
}

/** Forgets the pending adds that now have a record. */
export function settlePendingAdds(state: SyncState, records: LinkRecord[]): void {
    for (const record of records) delete state.pendingAdds[record.guid];
}

/**
 * Clears the recheck flag of the records no action stands for (a conflict waits for the user, a failed pull is tried
 * again) and whose note was written in an earlier whole second than `nowMs`: a read in the same second as the write
 * could still miss an Anki edit made later in that second, so the flag stays for the next pass.
 */
export function clearRechecks(state: SyncState, standing: Set<string>, nowMs: number): void {
    const nowSeconds = Math.floor(nowMs / 1000);
    for (const link of Object.values(state.links))
        if (link.recheck === true && !standing.has(link.guid) && nowSeconds > link.ankiMod)
            delete link.recheck;
}
