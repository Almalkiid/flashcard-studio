import { SyncLock } from "src/anki-sync/sync-runner";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { settings, setup } from "./sync-setup";

beforeAll(() => unitTestSetupStandardDataStoreAlgorithm(settings));

const A = "Notes/a.md";

// The plugin makes a new runner when the sync settings change, while the old runner's pass may still run
test("two runners sharing the plugin's lock never sync at the same time", async () => {
    const lock = new SyncLock();
    const first = setup({ [A]: "#flashcards/Spanish\n\nwarm::up\n" }, {}, undefined);
    const shared = { fake: first.fake, vault: first.vault, store: first.store, lock };
    const one = setup({}, {}, shared);
    const two = setup({}, {}, shared);
    await one.runner.syncNow();
    first.vault.texts.set(A, first.vault.texts.get(A) + "\nhola::hello\n");
    const [r1, r2] = await Promise.all([one.runner.syncNow(), two.runner.syncNow()]);
    expect([...r1.errors, ...r2.errors]).toEqual([]);
    const hola = [...first.fake.notes.values()].filter((note) => note.fields.Front === "hola");
    expect(hola).toHaveLength(1);
});

test("a runner's idle waits for a pass of another runner on the same lock", async () => {
    const lock = new SyncLock();
    const first = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
    const shared = { fake: first.fake, vault: first.vault, store: first.store, lock };
    const running = setup({}, {}, shared);
    const fresh = setup({}, {}, shared);
    const pass = running.runner.syncNow();
    await fresh.runner.idle();
    // The other runner's pass has ended: its card is in Anki
    expect([...first.fake.notes.values()].map((note) => note.fields.Front)).toEqual(["hola"]);
    await pass;
});

// A plugin turned off and on (or updated) loads this code again: its new runners must still wait for the old pass
test("the lock is the same after the sync code is loaded again", () => {
    let first: unknown;
    let second: unknown;
    jest.isolateModules(() => {
        first = (
            require("src/anki-sync/sync-runner") as typeof import("src/anki-sync/sync-runner")
        ).sharedSyncLock();
    });
    jest.isolateModules(() => {
        second = (
            require("src/anki-sync/sync-runner") as typeof import("src/anki-sync/sync-runner")
        ).sharedSyncLock();
    });
    expect(first).toBeDefined();
    expect(second).toBe(first);
});

test("a stopped runner does not make the pass that was waiting for the running one", async () => {
    const { runner } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
    const passes = jest.spyOn(runner as unknown as { runPass: () => Promise<unknown> }, "runPass");
    const running = runner.syncNow();
    const queued = runner.syncNow();
    runner.stop();
    await Promise.all([running, queued]);
    await runner.idle();
    expect(passes).toHaveBeenCalledTimes(1);
});

test("a stopped runner still makes a pass when asked after the stop (Sync now)", async () => {
    const { runner } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
    const passes = jest.spyOn(runner as unknown as { runPass: () => Promise<unknown> }, "runPass");
    runner.stop();
    await runner.syncNow();
    expect(passes).toHaveBeenCalledTimes(1);
});

test("idle settles even when a pass ended in an error thrown by a listener", async () => {
    const { runner } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
    runner.onStatus(() => {
        throw new Error("listener failed");
    });
    const pass = runner.syncNow();
    pass.catch((): void => undefined);
    await expect(runner.idle()).resolves.toBeUndefined();
});
