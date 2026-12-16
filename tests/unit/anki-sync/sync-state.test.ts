import type { DataAdapter } from "obsidian";

import {
    recordPendingAdds,
    settlePendingAdds,
    storeRecords,
    SyncState,
    SyncStateStore,
} from "src/anki-sync/sync-state";
import { emptyCardMeta } from "src/data/card-meta";
import type { LinkedCard } from "src/import-export/export-collector";
import { cyrb53 } from "src/utils/hash";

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
    links: {
        g1: {
            guid: "g1",
            noteId: 5,
            ankiMod: 9,
            obsidianHash: "a",
            ankiMarkdownHash: "b",
            path: "Spanish.md",
            linkedAt: 100,
        },
    },
    pendingAdds: { g9: { path: "Spanish.md", deck: "Spanish" } },
    cardStates: { "g1:0": { susp: true, flag: 3 } },
    lastSentReviewT: { "mac-3f9a": 123 },
    lastSyncAt: 456,
    refusedReviews: [
        {
            device: "mac-3f9a",
            entry: { t: 100, c: "aaa111", r: 3, k: 1, ivl: 1, li: 1, ms: 4000, dk: "S", f: "a.md" },
        },
    ],
    cardIds: { aaa111: "g1" },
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
            pendingAdds: {},
            cardStates: {},
            lastSentReviewT: {},
            lastSyncAt: 0,
            refusedReviews: [],
            cardIds: {},
        });
    });

    test("save then load round-trips, with a filename-safe profile and no temp file left", async () => {
        const { store, adapter } = make();
        await store.save(state);
        await store.save(state);
        expect(await store.load("User 1/Work")).toEqual(state);
        const names = [...adapter.files.keys()];
        expect(names).toHaveLength(1);
        expect(names[0]).toBe(
            `${DIR}/anki-sync-mac-3f9a-User 1-Work-${cyrb53("User 1/Work")}.json`,
        );
    });

    test("saving a state the file already holds writes nothing; a changed state is written", async () => {
        const { store, adapter } = make();
        await store.save(state);
        const write = jest.spyOn(adapter, "write");
        const remove = jest.spyOn(adapter, "remove");
        await store.save(JSON.parse(JSON.stringify(state)) as SyncState);
        expect(write).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
        await store.save({ ...state, lastSyncAt: 789 });
        expect(write).toHaveBeenCalledTimes(1);
        expect((await store.load("User 1/Work")).lastSyncAt).toBe(789);
    });

    test("a stop between removing the file and the rename keeps the links: load reads the .tmp file", async () => {
        const { store, adapter } = make();
        await store.save(state);
        const path = [...adapter.files.keys()][0];
        // The crash window of save: the new state is in .tmp and the old file is gone
        adapter.files.set(`${path}.tmp`, adapter.files.get(path));
        adapter.files.delete(path);
        expect(await store.load("User 1/Work")).toEqual(state);
    });

    test("a different profile gives an empty state", async () => {
        const { store } = make();
        await store.save(state);
        expect((await store.load("Other")).links).toEqual({});
    });

    test("profiles whose names sanitize alike keep separate files", async () => {
        const { store, adapter } = make();
        await store.save({ ...state, profile: "A/B" });
        expect((await store.load("A-B")).links).toEqual({});
        await store.save({ ...state, profile: "A-B", lastSyncAt: 1 });
        expect((await store.load("A/B")).lastSyncAt).toBe(456);
        expect((await store.load("A-B")).lastSyncAt).toBe(1);
        expect([...adapter.files.keys()].some((k) => k.endsWith(".bak"))).toBe(false);
    });

    test("a file holding another profile is not mine: empty state, no .bak, file untouched", async () => {
        const { store, adapter } = make();
        await store.save(state);
        const path = [...adapter.files.keys()][0];
        const before = adapter.files.get(path);
        adapter.files.set(path, JSON.stringify({ ...state, profile: "Someone else" }));
        const other = adapter.files.get(path);
        expect((await store.load("User 1/Work")).links).toEqual({});
        expect(adapter.files.size).toBe(1);
        expect(adapter.files.get(path)).toBe(other);
        expect(before).not.toBe(other);
    });

    test("a corrupt file gives an empty state and keeps a .bak copy", async () => {
        const { store, adapter } = make();
        await store.save(state);
        const path = [...adapter.files.keys()][0];
        adapter.files.set(path, "{not json");
        expect((await store.load("User 1/Work")).links).toEqual({});
        expect(adapter.files.get(`${path}.bak`)).toBe("{not json");
    });

    test("a file from before pending adds loads with none", async () => {
        const { store, adapter } = make();
        await store.save(state);
        const path = [...adapter.files.keys()][0];
        const old = JSON.parse(adapter.files.get(path) ?? "") as Record<string, unknown>;
        delete old.pendingAdds;
        adapter.files.set(path, JSON.stringify(old));
        const loaded = await store.load("User 1/Work");
        expect(loaded.pendingAdds).toEqual({});
        expect(loaded.links).toEqual(state.links);
    });

    test("a file with one number as lastSentReviewT loads per device, and old links get it as linkedAt", async () => {
        const { store, adapter } = make();
        await store.save(state);
        const path = [...adapter.files.keys()][0];
        const old = JSON.parse(adapter.files.get(path) ?? "") as Record<string, unknown>;
        old.lastSentReviewT = 777;
        delete (old.links as { g1: Record<string, unknown> }).g1.linkedAt;
        adapter.files.set(path, JSON.stringify(old));
        const loaded = await store.load("User 1/Work");
        expect(loaded.lastSentReviewT).toEqual({});
        expect(loaded.links.g1.linkedAt).toBe(777);
    });

    test("a link without linkedAt in a new file gets the last sync time, so history is not replayed", async () => {
        const { store, adapter } = make();
        await store.save(state);
        const path = [...adapter.files.keys()][0];
        const old = JSON.parse(adapter.files.get(path) ?? "") as Record<string, unknown>;
        delete (old.links as { g1: Record<string, unknown> }).g1.linkedAt;
        adapter.files.set(path, JSON.stringify(old));
        const loaded = await store.load("User 1/Work");
        expect(loaded.links.g1.linkedAt).toBe(456);
        expect(loaded.lastSentReviewT).toEqual({ "mac-3f9a": 123 });
    });

    test("a file from before refused reviews loads with none", async () => {
        const { store, adapter } = make();
        await store.save(state);
        const path = [...adapter.files.keys()][0];
        const old = JSON.parse(adapter.files.get(path) ?? "") as Record<string, unknown>;
        delete old.refusedReviews;
        adapter.files.set(path, JSON.stringify(old));
        expect((await store.load("User 1/Work")).refusedReviews).toEqual([]);
    });

    test("a file from before card ids loads with none", async () => {
        const { store, adapter } = make();
        await store.save(state);
        const path = [...adapter.files.keys()][0];
        const old = JSON.parse(adapter.files.get(path) ?? "") as Record<string, unknown>;
        delete old.cardIds;
        adapter.files.set(path, JSON.stringify(old));
        expect((await store.load("User 1/Work")).cardIds).toEqual({});
    });

    test("a file from before card states loads with none", async () => {
        const { store, adapter } = make();
        await store.save(state);
        const path = [...adapter.files.keys()][0];
        const old = JSON.parse(adapter.files.get(path) ?? "") as Record<string, unknown>;
        delete old.cardStates;
        adapter.files.set(path, JSON.stringify(old));
        const loaded = await store.load("User 1/Work");
        expect(loaded.cardStates).toEqual({});
        expect(loaded.links).toEqual(state.links);
    });
});

describe("linked profile", () => {
    test("none until set; then kept per device, beside the states", async () => {
        const { store, adapter } = make();
        expect(await store.linkedProfile()).toBeNull();
        await store.setLinkedProfile("User 1");
        expect(await store.linkedProfile()).toBe("User 1");
        expect([...adapter.files.keys()]).toEqual([`${DIR}/anki-sync-mac-3f9a-profile.json`]);
        const other = new SyncStateStore(adapter as unknown as DataAdapter, DIR, "pc-1");
        expect(await other.linkedProfile()).toBeNull();
    });

    test("an unreadable file counts as none", async () => {
        const { store, adapter } = make();
        adapter.files.set(`${DIR}/anki-sync-mac-3f9a-profile.json`, "{oops");
        expect(await store.linkedProfile()).toBeNull();
    });
});

describe("storeRecords", () => {
    test("stores records, keeping the linkedAt of a card already linked", () => {
        const s: SyncState = {
            ...state,
            links: { ...state.links, g1: { ...state.links.g1, linkedAt: 50 } },
        };
        const fresh = { ...state.links.g1, ankiMod: 99 };
        const added = { ...state.links.g1, guid: "g2", linkedAt: 900 };
        storeRecords(s, [fresh, added]);
        expect(s.links.g1).toMatchObject({ ankiMod: 99, linkedAt: 50 });
        expect(s.links.g2.linkedAt).toBe(900);
    });
});

describe("pending adds", () => {
    const linked = (guid: string | null): LinkedCard => ({
        deck: "Spanish",
        kind: "basic",
        front: "a",
        back: "b",
        tags: [],
        guid,
        sourcePath: "Spanish.md",
        firstLine: 2,
        lastLine: 2,
        guidLine: null,
        srSegments: 1,
        clozeNumbers: [],
        segments: [{ cardId: null, meta: emptyCardMeta() }],
    });

    test("recordPendingAdds remembers each push-add with a guid; settlePendingAdds forgets those with a record", () => {
        const s: SyncState = {
            profile: "P",
            links: {},
            pendingAdds: {},
            cardStates: {},
            lastSentReviewT: {},
            lastSyncAt: 0,
        };
        recordPendingAdds(s, [
            { kind: "push-add", card: linked("n1") },
            { kind: "push-add", card: linked("n2") },
            { kind: "push-add", card: linked(null) },
            { kind: "move-back", noteId: 1, deck: "Spanish" },
        ]);
        expect(s.pendingAdds).toEqual({
            n1: { path: "Spanish.md", deck: "Spanish" },
            n2: { path: "Spanish.md", deck: "Spanish" },
        });
        settlePendingAdds(s, [
            {
                guid: "n1",
                noteId: 1,
                ankiMod: 1,
                obsidianHash: "",
                ankiMarkdownHash: "",
                path: "Spanish.md",
            },
        ]);
        expect(s.pendingAdds).toEqual({ n2: { path: "Spanish.md", deck: "Spanish" } });
    });
});
