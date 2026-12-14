import type { DataAdapter } from "obsidian";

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

/** The sync memory for one device and one Anki profile. Lives beside the plugin, not in data.json. */
export interface SyncState {
    profile: string;
    links: Record<string, LinkRecord>;
    lastSentReviewT: number;
    lastSyncAt: number;
}

function emptyState(profile: string): SyncState {
    return { profile, links: {}, lastSentReviewT: 0, lastSyncAt: 0 };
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
