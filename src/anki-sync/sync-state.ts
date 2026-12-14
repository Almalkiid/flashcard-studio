import type { DataAdapter } from "obsidian";

import type { SyncAction } from "src/anki-sync/plan-sync";
import { sanitizeFileName } from "src/import-export/deck-note";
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
    lastSentReviewT: number;
    lastSyncAt: number;
}

function emptyState(profile: string): SyncState {
    return {
        profile,
        links: {},
        pendingAdds: {},
        cardStates: {},
        lastSentReviewT: 0,
        lastSyncAt: 0,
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
        if (!(await this.adapter.exists(path))) return emptyState(profile);
        const text = await this.adapter.read(path);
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
            return {
                profile,
                links: data.links,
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
                lastSentReviewT: Number(data.lastSentReviewT) || 0,
                lastSyncAt: Number(data.lastSyncAt) || 0,
            };
        } catch {
            await this.adapter.write(`${path}.bak`, text);
            return emptyState(profile);
        }
    }

    async save(state: SyncState): Promise<void> {
        const path = this.path(state.profile);
        const temp = `${path}.tmp`;
        await this.adapter.write(temp, JSON.stringify(state));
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

/** Forgets the pending adds that now have a record. */
export function settlePendingAdds(state: SyncState, records: LinkRecord[]): void {
    for (const record of records) delete state.pendingAdds[record.guid];
}
