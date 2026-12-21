import type { DataAdapter } from "obsidian";

import { AnkiConnect } from "src/anki-sync/anki-connect";
import {
    CLOUD_INTERVAL_MS,
    cloudBeforeLocal,
    parseCloudJournal,
    resetCloudTracking,
} from "src/anki-sync/cloud-sync";
import { SyncStateStore } from "src/anki-sync/sync-state";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeAnki, FakeRpcError } from "./fake-anki";
import { MemoryAdapter, settings, setup } from "./sync-setup";

const URL = "http://127.0.0.1:8765";
const NOTE = "Notes/a.md";
const files = { [NOTE]: "#flashcards/Spanish\n\nHola::Hello\n" };
const enabled = { ankiAutoCloudSync: true };
const profile = "User 1";

function cloud(fake: FakeAnki, state = "running") {
    const handle = { operationId: "op-1", method: "collection.sync", session: "session-1" };
    fake.onRpc("collection.get", () => ({ profile: fake.profile, session: handle.session }));
    fake.onRpc("collection.sync", () => handle);
    fake.onRpc("operations.get", () => ({
        ...handle,
        state,
        result: { collectionComplete: true, mediaComplete: true },
    }));
    return handle;
}

beforeAll(() => unitTestSetupStandardDataStoreAlgorithm(settings));

test("default disabled leaves legacy/local sync unchanged", async () => {
    const { fake, runner } = setup(files);
    expect(await runner.syncNow()).toMatchObject({ pushed: 1, errors: [] });
    expect(fake.rpcCalls.some((call) => call.method === "collection.sync")).toBe(false);
});

test("persisted operation survives restart, disabled cloud toggle and user choice; no local writes while pending", async () => {
    const { fake, runner, store, vault } = setup(files, enabled);
    cloud(fake, "waitingForUser");
    const report = await runner.syncNow();
    expect(report.cloudWaiting).toMatch(/decision/);
    expect(runner.status).toBe("cloud-pending");
    expect(fake.notes.size).toBe(0);
    expect(fake.models.size).toBe(0);
    expect(vault.texts.get(NOTE)).toBe(files[NOTE]);
    expect((await store.loadCloud(profile))?.pending).toEqual({
        session: "session-1",
        operationId: "op-1",
    });
    const restarted = setup({}, {}, { fake, store, vault });
    cloud(fake, "running");
    expect((await restarted.runner.syncNow()).cloudWaiting).toMatch(/in progress/);
    await expect(restarted.runner.recoverCloudSync()).rejects.toThrow(/still running/);
    await expect(restarted.runner.syncAgain("unknown")).rejects.toThrow(/Complete AnkiWeb/);
    cloud(fake, "succeeded");
    expect(await restarted.runner.syncNow()).toMatchObject({ pushed: 1, errors: [] });
    expect(fake.rpcCalls.filter((c) => c.method === "collection.sync")).toHaveLength(1);
    expect(fake.notes.size).toBe(1);
    expect(await store.loadCloud(profile)).toMatchObject({ refreshRequired: false });
    expect((await store.loadCloud(profile))?.pending).toBeUndefined();
});

test("unknown start outcome never retried without manual confirmation", async () => {
    const { fake, runner, store, vault } = setup(files, enabled);
    cloud(fake);
    fake.onRpc("collection.sync", () => {
        throw new Error("lost response");
    });
    expect((await runner.syncNow()).errors).not.toHaveLength(0);
    const stopped = setup({}, enabled, { fake, store, vault });
    expect((await stopped.runner.syncNow()).errors[0]).toMatch(/outcome is unknown/);
    expect(fake.rpcCalls.filter((c) => c.method === "collection.sync")).toHaveLength(1);
    expect(fake.notes.size).toBe(0);
    await stopped.runner.recoverCloudSync();
    cloud(fake, "succeeded");
    expect(await stopped.runner.syncNow()).toMatchObject({ pushed: 1, errors: [] });
});

test("wrong profile or endpoint cannot resume a pending operation", async () => {
    const { fake, runner, store } = setup(files, enabled);
    cloud(fake);
    await runner.syncNow();
    fake.profile = "Other";
    await runner.syncNow();
    expect(runner.status).toBe("paused-profile");
    const wrongEndpoint = new AnkiConnect("https://other.example", fake.request);
    await expect(cloudBeforeLocal(wrongEndpoint, store, profile, true)).rejects.toThrow(
        /endpoint changed/,
    );
    // The operation can't be checked at another endpoint; the user's confirmed reset stands.
    await resetCloudTracking(wrongEndpoint, store, profile);
    expect(await store.loadCloud(profile)).toMatchObject({
        endpoint: "https://other.example",
        refreshRequired: true,
    });
    expect((await store.loadCloud(profile))?.pending).toBeUndefined();
});

test("legacy API, invalid collection session, partial and failed operation do not claim success", async () => {
    const { fake, runner, store } = setup(files, enabled);
    fake.rpc = false;
    // Without API v1 nothing is asked of Anki, and the local sync still runs.
    const legacy = await runner.syncNow();
    expect(legacy.errors[0]).toMatch(/needs an AnkiConnect with API v1/);
    expect(legacy.pushed).toBe(1);
    expect(await store.loadCloud(profile)).toBeNull();
    fake.rpc = true;
    const handle = cloud(fake);
    fake.onRpc("collection.get", () => ({ profile: "Other", session: "session" }));
    expect((await runner.syncNow()).errors[0]).toMatch(/verify/);
    cloud(fake);
    fake.onRpc("operations.get", () => ({
        ...handle,
        state: "succeeded",
        result: { collectionComplete: true, mediaComplete: false },
    }));
    expect((await runner.syncNow()).errors[0]).toMatch(/whole collection and media/);
    const partial = await store.loadCloud(profile);
    expect(partial?.pending).toBeUndefined();
    expect(partial?.lastCompleteAt).toBe(0);
    expect(partial?.lastFailedAt).toBeGreaterThan(0);
});

test("a verified failed or cancelled cloud sync clears, lets local sync go on, and retries after the interval", async () => {
    for (const state of ["failed", "cancelled"]) {
        const { fake, runner, store } = setup(files, enabled);
        cloud(fake, state);
        const report = await runner.syncNow();
        expect(report.errors[0]).toMatch(state === "failed" ? /failed in Anki/ : /was cancelled/);
        expect(report.pushed).toBe(1);
        expect(fake.notes.size).toBe(1);
        const journal = await store.loadCloud(profile);
        expect(journal?.pending).toBeUndefined();
        // Within the interval no new operation starts and no error repeats.
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(fake.rpcCalls.filter((c) => c.method === "collection.sync")).toHaveLength(1);
        const client = new AnkiConnect(URL, fake.request);
        cloud(fake, "succeeded");
        await cloudBeforeLocal(
            client,
            store,
            profile,
            true,
            journal.lastFailedAt + CLOUD_INTERVAL_MS,
        );
        expect(fake.rpcCalls.filter((c) => c.method === "collection.sync")).toHaveLength(2);
    }
});

test("Anki refusing to start a cloud sync leaves nothing pending and keeps local sync working", async () => {
    const { fake, runner, store, vault } = setup(files, enabled);
    cloud(fake);
    fake.onRpc("collection.sync", () => {
        throw new FakeRpcError("Sign in to AnkiWeb first", "authenticationRequired");
    });
    const report = await runner.syncNow();
    expect(report.errors[0]).toMatch(/did not start: Sign in to AnkiWeb first/);
    expect(report.pushed).toBe(1);
    expect((await store.loadCloud(profile))?.pending).toBeUndefined();
    // Turned off, the earlier refusal leaves nothing to block on.
    const off = setup({}, {}, { fake, store, vault });
    expect((await off.runner.syncNow()).errors).toEqual([]);
});

test("an internal error from collection.sync stays unknown and is never retried automatically", async () => {
    const { fake, runner, store } = setup(files, enabled);
    cloud(fake);
    fake.onRpc("collection.sync", () => {
        throw new FakeRpcError("crashed", "internalError");
    });
    await runner.syncNow();
    expect((await store.loadCloud(profile))?.pending).toEqual({ session: "session-1" });
    expect((await runner.syncNow()).errors[0]).toMatch(/outcome is unknown/);
    expect(fake.rpcCalls.filter((c) => c.method === "collection.sync")).toHaveLength(1);
});

test("a new AnkiConnect address with nothing pending follows the address instead of blocking", async () => {
    const { fake, store, vault } = setup(files, enabled);
    const client = new AnkiConnect(URL, fake.request);
    cloud(fake, "succeeded");
    await cloudBeforeLocal(client, store, profile, true, CLOUD_INTERVAL_MS);
    const moved = new AnkiConnect("http://127.0.0.1:8766", fake.request);
    const gate = await cloudBeforeLocal(moved, store, profile, false, CLOUD_INTERVAL_MS + 1);
    expect(gate.journal).toMatchObject({
        endpoint: "http://127.0.0.1:8766",
        refreshRequired: true,
    });
    // The runner (on its own address) also keeps syncing with the option off.
    const off = setup({}, {}, { fake, store, vault });
    expect((await off.runner.syncNow()).errors).toEqual([]);
});

test("confirmed recovery works once API v1 is gone", async () => {
    const { fake, runner, store } = setup(files, enabled);
    cloud(fake);
    await runner.syncNow();
    expect((await store.loadCloud(profile))?.pending?.operationId).toBe("op-1");
    fake.rpc = false;
    await runner.recoverCloudSync();
    expect((await store.loadCloud(profile))?.pending).toBeUndefined();
});

test("a damaged journal: a half-written first save is dropped, a damaged journal is reset by recovery", async () => {
    const adapter = new MemoryAdapter();
    const store = new SyncStateStore(
        adapter as unknown as DataAdapter,
        ".obsidian/plugins/fs",
        "mac",
    );
    const fake = new FakeAnki();
    const client = new AnkiConnect(URL, fake.request);
    await store.saveCloud(profile, { endpoint: URL, lastCompleteAt: 0, refreshRequired: true });
    const path = [...adapter.files.keys()].find((key) => key.endsWith(".cloud"));
    await adapter.remove(path);
    await adapter.write(path + ".tmp", '{"endpo');
    expect(await store.loadCloud(profile)).toBeNull();
    expect(await adapter.exists(path + ".tmp")).toBe(false);
    await adapter.write(path, "{ broken");
    await expect(store.loadCloud(profile)).rejects.toThrow(/Invalid AnkiWeb/);
    await resetCloudTracking(client, store, profile);
    expect(await store.loadCloud(profile)).toEqual({
        endpoint: URL,
        lastCompleteAt: 0,
        refreshRequired: true,
    });
});

test("notes sharing an FS id (an Anki copy) don't stop the refresh after a cloud sync", async () => {
    const { fake, runner, vault, store } = setup(files);
    await runner.syncNow();
    const [note] = fake.notes.values();
    const cloudRunner = setup({}, enabled, { fake, vault, store });
    const handle = cloud(fake, "succeeded");
    fake.onRpc("collection.sync", () => {
        fake.addFakeNote({
            modelName: note.modelName,
            deck: note.deck,
            fields: { ...note.fields },
        });
        return handle;
    });
    const report = await cloudRunner.runner.syncNow();
    expect(report.errors.join("\n")).not.toMatch(/another card's id/);
    expect((await store.loadCloud(profile))?.refreshRequired).toBe(false);
});

test("expired operation cannot automatically resubmit; confirmed recovery can clear it", async () => {
    const { fake, runner, store } = setup(files, enabled);
    cloud(fake);
    await runner.syncNow();
    fake.onRpc("operations.get", () => {
        throw new FakeRpcError("expired", "notFound");
    });
    expect((await runner.syncNow()).errors).not.toHaveLength(0);
    expect(fake.rpcCalls.filter((c) => c.method === "collection.sync")).toHaveLength(1);
    await runner.recoverCloudSync();
    expect((await store.loadCloud(profile))?.pending).toBeUndefined();
});

test("five-minute cadence; new cloud operation requires a verified fresh session", async () => {
    const { fake, store } = setup({}, enabled);
    const client = new AnkiConnect(URL, fake.request);
    cloud(fake, "succeeded");
    expect(
        (await cloudBeforeLocal(client, store, profile, true, CLOUD_INTERVAL_MS)).journal
            ?.lastCompleteAt,
    ).toBe(CLOUD_INTERVAL_MS);
    await cloudBeforeLocal(client, store, profile, true, CLOUD_INTERVAL_MS * 2 - 1);
    expect(fake.rpcCalls.filter((c) => c.method === "collection.sync")).toHaveLength(1);
    await cloudBeforeLocal(client, store, profile, true, CLOUD_INTERVAL_MS * 2);
    expect(fake.rpcCalls.filter((c) => c.method === "collection.sync")).toHaveLength(2);
    expect(fake.rpcCalls.find((c) => c.method === "collection.sync")?.params).toEqual({
        session: "session-1",
        includeMedia: true,
    });
});

test("mismatched operation handle or changed profile after completion is never trusted", async () => {
    const { fake, store } = setup({}, enabled);
    const client = new AnkiConnect(URL, fake.request);
    const handle = cloud(fake);
    fake.onRpc("operations.get", () => ({ ...handle, operationId: "wrong", state: "succeeded" }));
    await expect(cloudBeforeLocal(client, store, profile, true)).rejects.toThrow(
        /unexpected operation/,
    );
    cloud(fake, "succeeded");
    fake.onRpc("collection.get", () => ({ profile: "Wrong", session: "session-2" }));
    await expect(cloudBeforeLocal(client, store, profile, true)).rejects.toThrow(/no longer open/);
    expect((await store.loadCloud(profile))?.pending).toBeDefined();
});

test.each([
    null,
    {},
    { endpoint: URL, lastCompleteAt: -1, refreshRequired: true },
    { endpoint: URL, lastCompleteAt: 1, refreshRequired: true, pending: {} },
])("invalid journal fails closed: %j", (value) => {
    expect(() => parseCloudJournal(JSON.stringify(value))).toThrow(/Invalid AnkiWeb/);
});

test("native full-sync replacement is reconciled even when the note mod did not change", async () => {
    const { fake, runner, vault, store } = setup(files);
    expect(await runner.syncNow()).toMatchObject({ pushed: 1 });
    const [note] = fake.notes.values();
    const before = note.mod;
    // Warm the runner and note cache first.
    await runner.syncNow();
    const cloudRunner = setup({}, enabled, { fake, vault, store });
    cloud(fake, "succeeded");
    const handle = { operationId: "op-1", method: "collection.sync", session: "session-1" };
    fake.onRpc("collection.sync", () => {
        // Conceptually Anki downloads another collection version with the same seconds-level mod.
        note.fields.Back = "Good morning";
        note.mod = before;
        return handle;
    });
    expect(await cloudRunner.runner.syncNow()).toMatchObject({ pulled: 1, errors: [] });
    expect(vault.texts.get(NOTE)).toContain("Good morning");
    expect(fake.notes.size).toBe(1);
});

test("cloud intent is written before submission, and an interrupted journal rename resumes", async () => {
    const adapter = new MemoryAdapter();
    const store = new SyncStateStore(
        adapter as unknown as DataAdapter,
        ".obsidian/plugins/fs",
        "mac",
    );
    const fake = new FakeAnki();
    const client = new AnkiConnect(URL, fake.request);
    const handle = cloud(fake);
    fake.onRpc("collection.sync", () => {
        const value = [...adapter.files.entries()].find(([path]) => path.endsWith(".cloud"));
        expect(value).toBeDefined();
        expect(parseCloudJournal(value[1]).pending).toEqual({ session: "session-1" });
        return handle;
    });
    expect((await cloudBeforeLocal(client, store, profile, true)).waiting).toMatch(/in progress/);
    const path = [...adapter.files.keys()].find((key) => key.endsWith(".cloud"));
    await adapter.rename(path, path + ".tmp");
    expect((await store.loadCloud(profile))?.pending?.operationId).toBe(handle.operationId);
    await adapter.write(path, "{ broken");
    await expect(cloudBeforeLocal(client, store, profile, true)).rejects.toThrow();
    expect(fake.rpcCalls.filter((call) => call.method === "collection.sync")).toHaveLength(1);
});

test("a cloud replacement with a different explicit FS id at a linked note ID fails closed", async () => {
    const { fake, runner, vault, store } = setup(files);
    await runner.syncNow();
    const original = vault.texts.get(NOTE);
    const [note] = fake.notes.values();
    const cloudRunner = setup({}, enabled, { fake, vault, store });
    const handle = cloud(fake, "succeeded");
    fake.onRpc("collection.sync", () => {
        note.fields["FS id"] = "different-card";
        note.fields.Back = "Unrelated answer";
        return handle;
    });
    const report = await cloudRunner.runner.syncNow();
    expect(report.errors[0]).toMatch(/now carries another card's id/);
    expect(cloudRunner.runner.status).toBe("error");
    expect(vault.texts.get(NOTE)).toBe(original);
    expect(fake.notes.size).toBe(1);
    expect(fake.answers).toHaveLength(0);
    expect((await store.loadCloud(profile))?.refreshRequired).toBe(true);
});
