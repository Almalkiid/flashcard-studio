import { DataAdapter, Platform } from "obsidian";

import { AnkiConnect } from "src/anki-sync/anki-connect";
import * as planModule from "src/anki-sync/plan-sync";
import { RunnerStatus, SyncRunner } from "src/anki-sync/sync-runner";
import { SyncStateStore } from "src/anki-sync/sync-state";
import { Deck } from "src/data/decks/deck";
import { TopicPath } from "src/data/decks/topic-path";
import { DeviceReviewEntry } from "src/data/review-log/review-log-store";
import { DEFAULT_SETTINGS, SettingsUtil, StudioSettings } from "src/data/settings-model";
import { ExportMediaHost } from "src/import-export/anki-exporter";
import { noteInLinkedDecks } from "src/import-export/export-collector";
import { decodeGuid, formatGuidComment } from "src/import-export/guid-comment";
import { Note } from "src/note-review/note";
import { TextDirection } from "src/utils/text";

import { FakeHost } from "../import-export/helpers/fake-host";
import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";
import { UnitTestNoteFile } from "../support/memory-note";
import { createTestNoteQuestionParser } from "../support/sample-decks";
import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeAnki, FakeNote } from "./fake-anki";

const settings: StudioSettings = {
    ...DEFAULT_SETTINGS,
    ankiSyncEnabled: true,
    // As the settings keep it: a Flashcard Studio deck path, with the flashcard tag first
    ankiLinkedDecks: ["flashcards/Spanish"],
};

beforeAll(() => {
    unitTestSetupStandardDataStoreAlgorithm(settings);
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

/** An in-memory vault: notes and files by path, embeds found by file name, and writes that can be made to fail. */
class MemoryVault extends FakeHost implements ExportMediaHost {
    failWrites = false;

    resolve(target: string): string | null {
        for (const path of [...this.binaries.keys(), ...this.texts.keys()])
            if (path === target || path.endsWith("/" + target)) return path;
        return null;
    }

    read(path: string): Promise<Uint8Array> {
        return this.readBinary(path);
    }

    async processText(path: string, transform: (text: string) => string): Promise<void> {
        if (this.failWrites) throw new Error("disk full");
        return super.processText(path, transform);
    }
}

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
        this.files.set(to, await this.read(from));
        this.files.delete(from);
    }
}

/**
 * The deck tree of every note in the vault, read as the plugin's scan reads it (`VaultCore.processFile`): the note's
 * deck from its tag or folder, and no cards from a note with an ignored tag.
 */
async function deckOf(vault: MemoryVault, current: StudioSettings = settings): Promise<Deck> {
    const deck = new Deck("Root", null);
    for (const [path, text] of vault.texts) {
        if (!path.endsWith(".md")) continue;
        const file = new UnitTestNoteFile(text, path);
        const topicPath = TopicPath.getTopicPathOfFile(file, current);
        if (
            !topicPath.hasPath ||
            SettingsUtil.isAnyTagIgnoredForFlashcards(current, file.getAllTagsFromCache())
        )
            continue;
        const questions = await createTestNoteQuestionParser(current).createQuestionList(
            file,
            TextDirection.Ltr,
            topicPath,
            true,
        );
        new Note(file, questions).appendCardsToDeck(deck);
    }
    return deck;
}

const A = "Notes/a.md";

/** The notes whose deck is linked, read from their tags as the plugin reads them from Obsidian's cache. */
function linkedNotesOf(vault: MemoryVault, current: StudioSettings): string[] {
    return [...vault.texts.entries()]
        .filter(
            ([path, text]) =>
                path.endsWith(".md") &&
                noteInLinkedDecks(
                    new UnitTestNoteFile(text, path),
                    current,
                    current.ankiLinkedDecks,
                ),
        )
        .map(([path]) => path);
}

function setup(files: Record<string, string>, over: Partial<StudioSettings> = {}) {
    const fake = new FakeAnki();
    const vault = new MemoryVault();
    for (const [path, text] of Object.entries(files)) vault.texts.set(path, text);
    const store = new SyncStateStore(
        new MemoryAdapter() as unknown as DataAdapter,
        ".obsidian/plugins/fs",
        "mac",
    );
    const entries: DeviceReviewEntry[] = [];
    const written: string[][] = [];
    const runner = new SyncRunner({
        client: new AnkiConnect("http://127.0.0.1:8765", fake.request),
        settings: () => ({ ...settings, ...over }),
        store,
        vault,
        deckRoot: () => deckOf(vault, { ...settings, ...over }),
        indexReady: () => true,
        vaultPaths: () => [...vault.texts.keys(), ...vault.binaries.keys()],
        linkedNotePaths: () => linkedNotesOf(vault, { ...settings, ...over }),
        reviewLog: () => ({ readAllWithDevice: () => Promise.resolve(entries) }),
        notesWritten: (paths) => {
            written.push(paths);
            return Promise.resolve();
        },
        htmlToMarkdown: simpleHtmlToMarkdown,
    });
    const statuses: RunnerStatus[] = [];
    runner.onStatus((status) => statuses.push(status));
    const passes = () => fake.calls.filter((call) => call.action === "version").length;
    return { fake, vault, store, runner, statuses, passes, written, over };
}

const guidIn = (text: string | undefined, front: string): string => {
    const found = new RegExp(`${front}[^\\n]*\\n<!--anki:([^>]+)-->`).exec(text ?? "");
    if (found === null) throw new Error(`no guid after ${front} in ${text}`);
    return decodeGuid(found[1]);
};

const noteWithGuid = (fake: FakeAnki, guid: string): FakeNote => {
    const note = [...fake.notes.values()].find((n) => n.fields["FS id"] === guid);
    if (note === undefined) throw new Error(`no note with FS id ${guid}`);
    return note;
};

describe("SyncRunner pass", () => {
    test("round trip: push, pull, then a pass with nothing to do writes nothing; an Anki subdeck note comes in and stays linked", async () => {
        const { fake, vault, runner, store, written } = setup({
            [A]: "#flashcards/Spanish\n\nhola::hello\n",
        });
        const verb = fake.addFakeNote({
            deck: "Spanish::Verbs",
            fields: { Front: "comer", Back: "to eat" },
        });

        const first = await runner.syncNow();
        expect(first.errors).toEqual([]);
        expect(first).toMatchObject({ pushed: 1, pulled: 1, conflicts: [], deletions: [] });
        const guid = guidIn(vault.texts.get(A), "hola::hello");
        const pushed = noteWithGuid(fake, guid);
        expect(pushed).toMatchObject({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
        // Pulled into the folder the importer uses, as a note of the subdeck
        const verbsPath = "Flashcards/Imported/Spanish/Verbs/Verbs.md";
        expect(vault.texts.get(verbsPath)).toContain("comer");
        expect(written[0]).toEqual(expect.arrayContaining([A, verbsPath]));

        // Edited in Anki: pulled into the card's line
        pushed.fields.Back = "hi";
        pushed.mod = 100_000;
        const second = await runner.syncNow();
        expect(second.errors).toEqual([]);
        expect(second.pulled).toBe(1);
        expect(vault.texts.get(A)).toBe(
            `#flashcards/Spanish\n\nhola::hi\n${formatGuidComment(guid)}\n`,
        );

        // Nothing changed on either side: no actions, no file written
        const plan = jest.spyOn(planModule, "planSync");
        vault.log.length = 0;
        const third = await runner.syncNow();
        expect(third.errors).toEqual([]);
        expect(plan).toHaveBeenCalledTimes(1);
        expect(plan.mock.results[0].value).toEqual([]);
        expect(vault.log).toEqual([]);
        expect(third).toMatchObject({ pushed: 0, pulled: 0, deletions: [], conflicts: [] });

        const state = await store.load("User 1");
        expect(Object.keys(state.links)).toHaveLength(2);
        expect(Object.values(state.links).map((link) => link.noteId)).toContain(verb.noteId);
        expect(state.pendingAdds).toEqual({});
        expect(state.lastSyncAt).toBeGreaterThan(0);
    });

    test("Anki failing halfway keeps the finished actions, and the rest run on the next pass", async () => {
        const { fake, vault, runner, store } = setup({
            [A]: "#flashcards/Spanish\n\nuno::one\n\ndos::two\n",
        });
        const addNote = fake.handlers.get("addNote");
        let adds = 0;
        fake.on("addNote", (p) => {
            if (++adds === 2) throw new Error("Anki was closed");
            return addNote(p);
        });

        const first = await runner.syncNow();
        expect(first.pushed).toBe(1);
        expect(first.errors).toHaveLength(1);
        let state = await store.load("User 1");
        expect(Object.keys(state.links)).toHaveLength(1);
        expect(Object.keys(state.pendingAdds)).toHaveLength(1);
        expect(fake.notes.size).toBe(1);

        fake.on("addNote", addNote);
        const second = await runner.syncNow();
        expect(second.errors).toEqual([]);
        expect(second.pushed).toBe(1);
        expect(fake.notes.size).toBe(2);
        const text = vault.texts.get(A);
        noteWithGuid(fake, guidIn(text, "uno::one"));
        noteWithGuid(fake, guidIn(text, "dos::two"));
        state = await store.load("User 1");
        expect(Object.keys(state.links)).toHaveLength(2);
        expect(state.pendingAdds).toEqual({});
    });

    test("a different Anki profile pauses the sync without changes", async () => {
        const { fake, vault, runner, statuses } = setup({
            [A]: "#flashcards/Spanish\n\nhola::hello\n",
        });
        await runner.syncNow();
        expect(statuses[statuses.length - 1]).toBe("synced");

        fake.profile = "Work";
        vault.texts.set(A, vault.texts.get(A) + "\nnew::card\n");
        vault.log.length = 0;
        const callsBefore = fake.calls.length;
        const report = await runner.syncNow();
        expect(statuses[statuses.length - 1]).toBe("paused-profile");
        expect(report.pushed).toBe(0);
        expect(vault.log).toEqual([]);
        // Only the connection check and the profile were asked for
        expect(fake.calls.slice(callsBefore).map((call) => call.action)).toEqual([
            "version",
            "getActiveProfile",
        ]);
    });

    test("a note whose deck tag was removed is unlinked, not listed for deletion", async () => {
        const { vault, runner } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        await runner.syncNow();
        vault.texts.set(A, vault.texts.get(A).replace("#flashcards/Spanish", "#notes"));

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.deletions).toEqual([]);
        expect(report.unlinked).toEqual([
            expect.objectContaining({ kind: "unlinked", reason: "file-missing" }),
        ]);
    });

    test("a linked note that gets an ignore tag is unlinked, not listed for deletion", async () => {
        const { vault, runner } = setup(
            { [A]: "#flashcards/Spanish\n\nhola::hello\n" },
            { flashcardTagsToIgnore: ["#skip"] },
        );
        await runner.syncNow();
        vault.texts.set(
            A,
            vault.texts.get(A).replace("#flashcards/Spanish", "#flashcards/Spanish #skip"),
        );

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.deletions).toEqual([]);
        expect(report.unlinked).toEqual([
            expect.objectContaining({ kind: "unlinked", reason: "file-missing" }),
        ]);
    });

    test("folders as decks: a card deleted from a note in a linked folder is listed; a note moved out is unlinked", async () => {
        const folders = { convertFoldersToDecks: true, ankiLinkedDecks: ["Spanish"] };
        const NOTE = "Spanish/a.md";
        const deleted = setup({ [NOTE]: "#flashcards\n\nhola::hello\n\nadios::bye\n" }, folders);
        expect((await deleted.runner.syncNow()).pushed).toBe(2);
        deleted.vault.texts.set(
            NOTE,
            deleted.vault.texts.get(NOTE).replace(/adios::bye\n<!--anki:[^>]*-->\n/, ""),
        );
        const listed = await deleted.runner.syncNow();
        expect(listed.errors).toEqual([]);
        expect(listed.deletions).toEqual([expect.objectContaining({ kind: "gone-in-obsidian" })]);

        const moved = setup({ [NOTE]: "#flashcards\n\nhola::hello\n" }, folders);
        await moved.runner.syncNow();
        moved.vault.texts.set("Other/a.md", moved.vault.texts.get(NOTE));
        moved.vault.texts.delete(NOTE);
        const report = await moved.runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.deletions).toEqual([]);
        expect(report.unlinked).toEqual([
            expect.objectContaining({ kind: "unlinked", reason: "file-missing" }),
        ]);
    });

    test("a deck unlinked in the settings lists none of its cards for deletion", async () => {
        const { runner, over } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        await runner.syncNow();
        over.ankiLinkedDecks = [];

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.deletions).toEqual([]);
    });

    test("Anki with no open profile: an error, and no profile is linked", async () => {
        const { fake, runner, store, statuses } = setup({
            [A]: "#flashcards/Spanish\n\nhola::hello\n",
        });
        fake.profile = "";
        const report = await runner.syncNow();
        expect(statuses[statuses.length - 1]).toBe("error");
        expect(report.errors).toEqual(["Anki has no open profile"]);
        expect(await store.linkedProfile()).toBeNull();
        expect(fake.notes.size).toBe(0);

        fake.profile = "User 1";
        await runner.syncNow();
        expect(statuses[statuses.length - 1]).toBe("synced");
        expect(await store.linkedProfile()).toBe("User 1");
    });

    test("a note moved to another deck in Anki is moved back, not reported as gone", async () => {
        const { fake, vault, runner } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        await runner.syncNow();
        const note = noteWithGuid(fake, guidIn(vault.texts.get(A), "hola::hello"));
        note.deck = "Elsewhere";

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.deletions).toEqual([]);
        expect(note.deck).toBe("Spanish");
    });

    test("Anki's suspend comes into the note; a card whose note could not be written keeps no new base", async () => {
        const { fake, vault, runner, store } = setup({
            [A]: "#flashcards/Spanish\n\nhola::hello\n",
        });
        await runner.syncNow();
        const guid = guidIn(vault.texts.get(A), "hola::hello");
        const note = noteWithGuid(fake, guid);
        fake.addFakeCard({ cardId: note.cards[0], note: note.noteId, type: 2, queue: -1 });

        vault.failWrites = true;
        const failed = await runner.syncNow();
        expect(failed.errors.length).toBeGreaterThan(0);
        expect((await store.load("User 1")).cardStates).toEqual({});

        vault.failWrites = false;
        const done = await runner.syncNow();
        expect(done.errors).toEqual([]);
        expect(vault.texts.get(A)).toMatch(/<!--SR:[^>]*susp[^>]*-->/);
        expect((await store.load("User 1")).cardStates).toEqual({
            [`${guid}:0`]: { susp: true, flag: 0 },
        });

        vault.log.length = 0;
        await runner.syncNow();
        expect(vault.log).toEqual([]);
    });

    test("a new card whose guid could not be written is not added to Anki", async () => {
        const { fake, vault, runner } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        vault.failWrites = true;
        const report = await runner.syncNow();
        expect(report.errors).toHaveLength(1);
        expect(report.pushed).toBe(0);
        expect(fake.notes.size).toBe(0);
    });

    test("schedules go to the cards' lines as they are after the pass wrote guids above them", async () => {
        const { fake, vault, runner } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        await runner.syncNow();
        const guid = guidIn(vault.texts.get(A), "hola::hello");
        const note = noteWithGuid(fake, guid);
        fake.addFakeCard({ cardId: note.cards[0], note: note.noteId, type: 2, queue: -1 });
        // A new card above it: its guid comment moves the linked card down a line in this pass
        vault.texts.set(A, vault.texts.get(A).replace("\n\nhola", "\n\nnew::card\n\nhola"));

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pushed).toBe(1);
        expect(vault.texts.get(A)).toMatch(/hola::hello\n<!--SR:[^>]*susp/);
    });

    test("Anki not open: the status says so and nothing is changed", async () => {
        const { vault, store, statuses } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        const runner = new SyncRunner({
            client: new AnkiConnect("http://127.0.0.1:8765", () =>
                Promise.reject(new Error("ECONNREFUSED")),
            ),
            settings: () => settings,
            store,
            vault,
            deckRoot: () => deckOf(vault),
            indexReady: () => true,
            vaultPaths: () => [...vault.texts.keys()],
            linkedNotePaths: () => linkedNotesOf(vault, settings),
            reviewLog: () => ({ readAllWithDevice: () => Promise.resolve([]) }),
        });
        runner.onStatus((status) => statuses.push(status));
        const report = await runner.syncNow();
        expect(statuses[statuses.length - 1]).toBe("not-running");
        expect(report.pushed).toBe(0);
        expect(vault.log).toEqual([]);
    });
});

describe("SyncRunner triggers", () => {
    test("two syncs asked for while one runs give exactly one follow-up", async () => {
        const { runner, passes } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        const first = runner.syncNow();
        const second = runner.syncNow();
        const third = runner.syncNow();
        expect(third).toBe(second);
        await runner.idle();
        expect(passes()).toBe(2);
        await Promise.all([first, second, third]);
    });

    test("on connect, 5 s after a linked note changes (debounced), and every 60 s; stop ends them", async () => {
        jest.useFakeTimers();
        const { runner, passes } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        runner.start();
        await jest.advanceTimersByTimeAsync(0);
        expect(passes()).toBe(1);

        // Two changes in the same second: one sync, 5 s after the last
        runner.noteModified(A);
        await jest.advanceTimersByTimeAsync(300);
        runner.noteModified(A);
        await jest.advanceTimersByTimeAsync(4999);
        expect(passes()).toBe(1);
        await jest.advanceTimersByTimeAsync(1);
        expect(passes()).toBe(2);

        // A note outside the linked decks is not a reason to sync
        runner.noteModified("Other/b.md");
        await jest.advanceTimersByTimeAsync(5000);
        expect(passes()).toBe(2);

        // The minute tick (the clock is at 10.3 s)
        await jest.advanceTimersByTimeAsync(49_700);
        expect(passes()).toBe(3);

        runner.stop();
        runner.noteModified(A);
        await jest.advanceTimersByTimeAsync(180_000);
        expect(passes()).toBe(3);
    });

    test("start does nothing when sync is off or not on the desktop app", async () => {
        jest.useFakeTimers();
        const off = setup(
            { [A]: "#flashcards/Spanish\n\nhola::hello\n" },
            { ankiSyncEnabled: false },
        );
        off.runner.start();
        await jest.advanceTimersByTimeAsync(120_000);
        expect(off.passes()).toBe(0);

        const mobile = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        const platform = Platform as { isDesktopApp: boolean };
        platform.isDesktopApp = false;
        try {
            mobile.runner.start();
            await jest.advanceTimersByTimeAsync(120_000);
            expect(mobile.passes()).toBe(0);
        } finally {
            platform.isDesktopApp = true;
        }
    });
});
