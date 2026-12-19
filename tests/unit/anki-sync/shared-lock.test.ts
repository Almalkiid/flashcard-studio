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
