import type { DataAdapter } from "obsidian";

import { SyncState, SyncStateStore } from "src/anki-sync/sync-state";

class MemoryAdapter {
    files = new Map<string, string>();
    async exists(p: string) {
        return this.files.has(p);
    }
    async read(p: string) {
        const t = this.files.get(p);
        if (t === undefined) throw new Error("ENOENT " + p);
        return t;
    }
    async write(p: string, t: string) {
        this.files.set(p, t);
    }
    async remove(p: string) {
        this.files.delete(p);
    }
    async rename(from: string, to: string) {
        if (this.files.has(to)) throw new Error("EEXIST");
        this.files.set(to, await this.read(from));
        this.files.delete(from);
    }
}

const DIR = ".obsidian/plugins/flashcard-studio";
const state: SyncState = {
    profile: "User 1/Work",
    links: { g1: { guid: "g1", noteId: 5, ankiMod: 9, obsidianHash: "a", ankiMarkdownHash: "b" } },
    lastSentReviewT: 123,
    lastSyncAt: 456,
};

function make() {
    const adapter = new MemoryAdapter();
    return {
        adapter,
        store: new SyncStateStore(adapter as unknown as DataAdapter, DIR, "mac-3f9a"),
    };
}

describe("SyncStateStore", () => {
    test("a missing file gives an empty state", async () => {
        const { store } = make();
        expect(await store.load("P")).toEqual({
            profile: "P",
            links: {},
            lastSentReviewT: 0,
            lastSyncAt: 0,
        });
    });

    test("save then load round-trips, with a filename-safe profile and no temp file left", async () => {
        const { store, adapter } = make();
        await store.save(state);
        await store.save(state);
        expect(await store.load("User 1/Work")).toEqual(state);
        const names = [...adapter.files.keys()];
        expect(names).toHaveLength(1);
        expect(names[0]).toBe(`${DIR}/anki-sync-mac-3f9a-User 1-Work.json`);
    });

    test("a different profile gives an empty state", async () => {
        const { store } = make();
        await store.save(state);
        expect((await store.load("Other")).links).toEqual({});
    });

    test("a corrupt file gives an empty state and keeps a .bak copy", async () => {
        const { store, adapter } = make();
        await store.save(state);
        const path = [...adapter.files.keys()][0];
        adapter.files.set(path, "{not json");
        expect((await store.load("User 1/Work")).links).toEqual({});
        expect(adapter.files.get(`${path}.bak`)).toBe("{not json");
    });
});
