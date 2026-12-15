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
import { importNotes, NO_MEDIA } from "src/import-export/anki-importer";
import { AnkiNote } from "src/import-export/anki-types";
import { noteInLinkedDecks } from "src/import-export/export-collector";
import { decodeGuid, formatGuidComment } from "src/import-export/guid-comment";
import { Note } from "src/note-review/note";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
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
    let conversions = 0;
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
        htmlToMarkdown: (html) => {
            conversions++;
            return simpleHtmlToMarkdown(html);
        },
    });
    const statuses: RunnerStatus[] = [];
    runner.onStatus((status) => statuses.push(status));
    const passes = () => fake.calls.filter((call) => call.action === "version").length;
    return {
        fake,
        vault,
        store,
        runner,
        statuses,
        passes,
        written,
        over,
        entries,
        conversions: () => conversions,
    };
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

    test("Anki closing mid-pass gives one 'Anki can't be reached' line, not one per action", async () => {
        const { fake, runner } = setup({
            [A]: "#flashcards/Spanish\n\nuno::one\n\ndos::two\n\ntres::three\n",
        });
        const addNote = fake.handlers.get("addNote");
        fake.on("addNote", (p) => {
            const id = addNote(p);
            fake.closed = true;
            return id;
        });
        const report = await runner.syncNow();
        expect(report.errors).toEqual(["Anki can't be reached"]);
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

    test("Anki with no open profile: says so, and no profile is linked", async () => {
        const { fake, runner, store, statuses } = setup({
            [A]: "#flashcards/Spanish\n\nhola::hello\n",
        });
        fake.profile = "";
        const report = await runner.syncNow();
        expect(statuses[statuses.length - 1]).toBe("no-profile");
        expect(report.errors).toEqual(["Anki has no open profile"]);
        expect(await store.linkedProfile()).toBeNull();
        expect(fake.notes.size).toBe(0);

        fake.profile = "User 1";
        await runner.syncNow();
        expect(statuses[statuses.length - 1]).toBe("synced");
        expect(await store.linkedProfile()).toBe("User 1");
    });

    test("previously exported deck links without duplicates on either side", async () => {
        const { fake, vault, runner, store } = setup({
            [A]: "#flashcards/Spanish\n\nhola::hello\n\nadiós::bye\n",
        });
        // As the .apkg export leaves it: our type's name, no FS id field, notes with no FS id
        fake.models.set("Flashcard Studio Basic", {
            modelName: "Flashcard Studio Basic",
            inOrderFields: ["Front", "Back"],
            css: "",
            isCloze: false,
            cardTemplates: [{ Name: "Card 1", Front: "{{Front}}", Back: "{{Back}}" }],
        });
        for (const [front, back] of [
            ["hola", "hello"],
            ["adiós", "bye"],
        ])
            fake.addFakeNote({
                modelName: "Flashcard Studio Basic",
                deck: "Spanish",
                fields: { Front: front, Back: back },
            });

        const first = await runner.syncNow();
        expect(first.errors).toEqual([]);
        expect(first).toMatchObject({ pulled: 0, conflicts: [], deletions: [], unlinked: [] });
        expect(fake.calls.filter((call) => call.action === "addNote")).toEqual([]);
        expect(fake.notes.size).toBe(2);
        expect([...vault.texts.keys()]).toEqual([A]);
        const text = vault.texts.get(A);
        noteWithGuid(fake, guidIn(text, "hola::hello"));
        noteWithGuid(fake, guidIn(text, "adiós::bye"));
        expect(Object.keys((await store.load("User 1")).links)).toHaveLength(2);

        const plan = jest.spyOn(planModule, "planSync");
        await runner.syncNow();
        expect(plan.mock.results[0].value).toEqual([]);
    });

    test("a linked card that is no longer read (now an occlusion block) is not listed as deleted", async () => {
        const { vault, runner } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        await runner.syncNow();
        const comment = /<!--anki:[^>]+-->/.exec(vault.texts.get(A))[0];
        vault.texts.set(
            A,
            `#flashcards/Spanish\n\n\`\`\`image-occlusion\nimage: [[Heart.png]]\nquestion: Name\nmask: a rect 0 0 .5 .5 | Left\n\`\`\`\n${comment}\n`,
        );
        const report = await runner.syncNow();
        expect(report.notSynced).toBe(1);
        expect(report.deletions).toEqual([]);
    });

    test("an Anki deck with spaces (Spanish::Irregular Verbs) is the deck of its tag (Irregular-Verbs)", async () => {
        const B = "Notes/b.md";
        const { fake, vault, runner } = setup({
            [B]: "#flashcards/Spanish/Irregular-Verbs\n\nir::to go\n",
        });
        const tener = fake.addFakeNote({
            deck: "Spanish::Irregular Verbs",
            fields: { Front: "tener", Back: "to have" },
        });

        const first = await runner.syncNow();
        expect(first.errors).toEqual([]);
        expect(first).toMatchObject({ pushed: 1, pulled: 1 });
        const ir = noteWithGuid(fake, guidIn(vault.texts.get(B), "ir::to go"));
        expect(ir.deck).toBe("Spanish::Irregular Verbs");
        expect(fake.decks.has("Spanish::Irregular-Verbs")).toBe(false);

        const plan = jest.spyOn(planModule, "planSync");
        const second = await runner.syncNow();
        expect(second.errors).toEqual([]);
        expect(plan.mock.results[0].value).toEqual([]);
        expect(tener.deck).toBe("Spanish::Irregular Verbs");
        expect(fake.calls.filter((call) => call.action === "changeDeck")).toEqual([]);
    });

    test("an older deck note imported for C? stays C?'s when a deck C# is made in Anki: nothing moves", async () => {
        const { fake, vault, runner } = setup(
            {
                "Flashcards/Imported/C-/C-.md": "#flashcards/C\n\nq::a\n<!--anki:g1-->\n",
            },
            { ankiLinkedDecks: ["flashcards/C"] },
        );
        const note = fake.addFakeNote({
            deck: "C?",
            fields: { Front: "q", Back: "a", "FS id": "g1" },
        });
        fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.unlinked).toEqual([]);
        expect(note.deck).toBe("C?");
        expect(fake.calls.filter((call) => call.action === "changeDeck")).toEqual([]);
        expect(vault.texts.get("Flashcards/Imported/C-/C-.md")).toContain("<!--anki:g1-->");
    });

    test("import, then first sync: cards of C# and C? are linked to their Anki notes, not pulled again", async () => {
        const { fake, vault, runner, store } = setup(
            {},
            { ankiLinkedDecks: ["flashcards/C", "flashcards/C-2"] },
        );
        const ankiNote = (guid: string, deck: string, front: string): AnkiNote => ({
            guid,
            deck,
            kind: "basic",
            noteTypeName: "Basic",
            fieldNames: ["Front", "Back"],
            fields: [front, "answer"],
            tags: [],
        });
        await importNotes(
            [ankiNote("i1", "C#", "sharp"), ankiNote("i2", "C?", "question")],
            NO_MEDIA,
            { targetFolder: "Flashcards/Imported", basicStyle: "multi", keepTags: false },
            { host: vault, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" },
        );
        expect([...vault.texts.keys()].sort()).toEqual([
            "Flashcards/Imported/C- 2/C- 2.md",
            "Flashcards/Imported/C-/C-.md",
        ]);
        const sharp = fake.addFakeNote({ deck: "C#", fields: { Front: "sharp", Back: "answer" } });
        const question = fake.addFakeNote({
            deck: "C?",
            fields: { Front: "question", Back: "answer" },
        });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report).toMatchObject({ pulled: 0, pushed: 0, unlinked: [], conflicts: [] });
        expect(fake.notes.size).toBe(2);
        expect(sharp.deck).toBe("C#");
        expect(question.deck).toBe("C?");
        expect(fake.calls.filter((call) => call.action === "changeDeck")).toEqual([]);
        const links = Object.values((await store.load("User 1")).links);
        expect(links.map((link) => link.noteId).sort()).toEqual(
            [sharp.noteId, question.noteId].sort(),
        );
        const cards = [...vault.texts.values()].flatMap(
            (text): string[] => text.match(/<!--anki:/g) ?? [],
        );
        expect(cards).toHaveLength(2);
    });

    test("known limit: an older note holding C#'s guids is C?'s when C# is renamed Csharp in Anki, but nothing moves in Anki and the note is not marked", async () => {
        const older = "#flashcards/C\n\nq::a\n<!--anki:g1-->\n";
        const { fake, vault, runner } = setup(
            { "Flashcards/Imported/C-/C-.md": older },
            { ankiLinkedDecks: ["flashcards/C"] },
        );
        const renamed = fake.addFakeNote({
            deck: "Csharp",
            fields: { Front: "q", Back: "a", "FS id": "g1" },
        });
        fake.addFakeNote({ deck: "C?", fields: { Front: "x", Back: "y" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(renamed.deck).not.toBe("C?");
        expect(
            fake.calls.filter((call) => call.action === "changeDeck" && call.params.deck === "C?"),
        ).toEqual([]);
        expect(vault.texts.get("Flashcards/Imported/C-/C-.md")).not.toContain("anki-deck");
    });

    test("an older imported note (Anki's own guid, no FS id in Anki, no record) stays its deck's: no second note, no move, nothing gone", async () => {
        const path = "Flashcards/Imported/Spanish Verbs/Spanish Verbs.md";
        const older = "#flashcards/Spanish-Verbs\n\nhablar::to speak\n<!--anki:Abc123xyz-->\n";
        const { fake, vault, runner } = setup(
            { [path]: older },
            { ankiLinkedDecks: ["flashcards/Spanish-Verbs"] },
        );
        const note = fake.addFakeNote({
            deck: "Spanish Verbs",
            fields: { Front: "hablar", Back: "to speak" },
        });
        // A card only Anki has is pulled into the deck's note
        fake.addFakeNote({ deck: "Spanish Verbs", fields: { Front: "ir", Back: "to go" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.deletions).toEqual([]);
        expect(note.deck).toBe("Spanish Verbs");
        expect(fake.calls.filter((call) => call.action === "changeDeck")).toEqual([]);
        expect(fake.calls.filter((call) => call.action === "createDeck")).toEqual([]);
        expect([...vault.texts.keys()]).toEqual([path]);
        expect(vault.texts.get(path)?.split("\n")[0]).toBe("#flashcards/Spanish-Verbs");
        expect(report.unlinked).toEqual([]);
        expect(report.pulled).toBe(1);
        expect(vault.texts.get(path)).toContain("ir");
    });

    test("a rename found by the link records: C#'s linked note is in Csharp, so the older note is not C?'s", async () => {
        const path = "Flashcards/Imported/C-/C-.md";
        const older = "#flashcards/C\n\nq::a\n<!--anki:Zz9-->\n";
        const { fake, vault, runner, store } = setup(
            { [path]: older },
            { ankiLinkedDecks: ["flashcards/C"] },
        );
        const note = fake.addFakeNote({ deck: "C#", fields: { Front: "q", Back: "a" } });
        fake.addFakeNote({ deck: "C?", fields: { Front: "x", Back: "y" } });
        // First sync links the imported card to its note: C# is the deck of the older note
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(Object.values((await store.load("User 1")).links).map((l) => l.noteId)).toContain(
            note.noteId,
        );
        // C# is renamed Csharp in Anki
        note.deck = "Csharp";
        fake.decks.add("Csharp");
        fake.calls.length = 0;
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(
            fake.calls.filter((call) => call.action === "changeDeck" && call.params.deck === "C?"),
        ).toEqual([]);
        expect(vault.texts.get(path)).not.toContain("anki-deck:C%3F");
        expect(vault.texts.get(path)).toBe(older);
    });

    test("a rename with no record and no FS id cannot be told: the older note is the plain path's deck (the known limit)", async () => {
        const path = "Flashcards/Imported/C-/C-.md";
        const { fake, vault, runner } = setup(
            { [path]: "#flashcards/C\n\nq::a\n<!--anki:Zz9-->\n" },
            { ankiLinkedDecks: ["flashcards/C"] },
        );
        fake.addFakeNote({ deck: "Csharp", fields: { Front: "q", Back: "a" } });
        fake.addFakeNote({ deck: "C?", fields: { Front: "x", Back: "y" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect([...vault.texts.keys()]).toEqual([path]);
    });

    test("a pass reads the collection once: one notesInfo, one cardsInfo, no history of unchanged cards", async () => {
        const { fake, vault, runner, conversions } = setup(
            { [A]: "#flashcards/Spanish\n\nhola::hello\n\nadiós::bye\n" },
            { algorithm: SchedulerKind.FSRS },
        );
        await runner.syncNow();
        let cardId = 1;
        for (const front of ["hola::hello", "adiós::bye"]) {
            const note = noteWithGuid(fake, guidIn(vault.texts.get(A), front));
            fake.addFakeCard({
                cardId: note.cards[0],
                note: note.noteId,
                type: 2,
                queue: 2,
                due: fake.todayIndex + 3 + cardId++,
                interval: 5,
                factor: 2500,
                reps: 2,
            });
        }
        const callsOf = (from: number) => {
            const count = new Map<string, number>();
            for (const call of fake.calls.slice(from))
                count.set(call.action, (count.get(call.action) ?? 0) + 1);
            return count;
        };

        // Anki's schedules come in once
        let from = fake.calls.length;
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(vault.texts.get(A)).toMatch(/<!--SR:!fsrs/);
        expect(callsOf(from).get("getReviewsOfCards")).toBe(1);

        // Nothing changed: the collection is read once, no history is read and no note is converted again
        from = fake.calls.length;
        const converted = conversions();
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(conversions()).toBe(converted);
        let calls = callsOf(from);
        expect(calls.get("notesInfo")).toBe(1);
        expect(calls.get("cardsInfo")).toBe(1);
        expect(calls.get("getReviewsOfCards")).toBeUndefined();
        expect(calls.get("findCards")).toBeUndefined();

        // A card reviewed in Anki: only its history is read
        const changed = [...fake.cards.values()][0];
        changed.mod += 100;
        changed.interval = 9;
        from = fake.calls.length;
        expect((await runner.syncNow()).errors).toEqual([]);
        calls = callsOf(from);
        expect(calls.get("cardsInfo")).toBe(1);
        const history = fake.calls
            .slice(from)
            .filter((call) => call.action === "getReviewsOfCards");
        expect(history.map((call) => call.params.cards)).toEqual([[changed.cardId]]);
    });

    test("a schedule changed only in Obsidian is taken back from Anki, though Anki's card did not change", async () => {
        const { fake, vault, runner } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        await runner.syncNow();
        const note = noteWithGuid(fake, guidIn(vault.texts.get(A), "hola::hello"));
        fake.addFakeCard({
            cardId: note.cards[0],
            note: note.noteId,
            type: 2,
            queue: 2,
            due: fake.todayIndex + 5,
            interval: 5,
            factor: 2500,
        });
        expect((await runner.syncNow()).errors).toEqual([]);
        const pulled = /<!--SR:![^>]*-->/.exec(vault.texts.get(A))?.[0];
        expect(pulled).toMatch(/,5,250/);

        // Rescheduled by hand in Obsidian: Anki keeps the schedule, so the next pass writes Anki's back
        vault.texts.set(
            A,
            vault.texts.get(A).replace(/!\d{4}-\d{2}-\d{2},5,250/, "!2030-01-01,9,130"),
        );
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(/<!--SR:![^>]*-->/.exec(vault.texts.get(A))?.[0]).toBe(pulled);
    });

    test("a card reset to new in Anki becomes new in the note; one only ever new in Anki keeps its schedule", async () => {
        const { fake, vault, runner } = setup({
            [A]: "#flashcards/Spanish\n\nhola::hello\n\nperro::dog\n",
        });
        await runner.syncNow();
        const text = vault.texts.get(A);
        const hola = noteWithGuid(fake, guidIn(text, "hola::hello"));
        const perro = noteWithGuid(fake, guidIn(text, "perro::dog"));
        // hola was reviewed in Anki; perro is new in Anki but has history in Obsidian
        fake.addFakeCard({
            cardId: hola.cards[0],
            note: hola.noteId,
            type: 2,
            queue: 2,
            due: fake.todayIndex + 5,
            interval: 5,
            factor: 2500,
        });
        vault.texts.set(
            A,
            vault.texts.get(A).replace("perro::dog\n", "perro::dog\n<!--SR:!2030-01-01,9,130-->\n"),
        );
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(vault.texts.get(A)).toMatch(/,5,250/);
        expect(vault.texts.get(A)).toContain("!2030-01-01,9,130");

        // Reset in Anki: hola is new again (its mod moves on)
        Object.assign(fake.cards.get(hola.cards[0]), {
            type: 0,
            queue: 0,
            due: 3,
            interval: 0,
            reps: 0,
            mod: 99_999,
        });
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(vault.texts.get(A)).not.toMatch(/,5,250/);
        expect(vault.texts.get(A)).toContain("!2000-01-01,");
        expect(vault.texts.get(A)).toContain("!2030-01-01,9,130");
        expect(perro.cards).toHaveLength(1);

        // Nothing more to do on the next pass
        const settled = vault.texts.get(A);
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(vault.texts.get(A)).toBe(settled);
    });

    test("two Anki decks of one tag: the deck is the one the import gave that tag (its deck note's tag)", async () => {
        // An earlier import made "Irregular. Verbs" the deck of #flashcards/Spanish/Irregular-Verbs; "Irregular Verbs"
        // came later in Anki. Without the deck note's tag, the new deck would take the tag and the card would go there
        const B = "Flashcards/Imported/Spanish/Irregular. Verbs/Irregular. Verbs.md";
        const { fake, vault, runner } = setup({
            [B]: "#flashcards/Spanish/Irregular-Verbs\n\nir::to go\n",
        });
        fake.decks.add("Spanish::Irregular Verbs");
        fake.decks.add("Spanish::Irregular. Verbs");

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pushed).toBe(1);
        expect(noteWithGuid(fake, guidIn(vault.texts.get(B), "ir::to go")).deck).toBe(
            "Spanish::Irregular. Verbs",
        );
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
        // Noted in the panel
        expect(report.movedBack).toEqual([{ deck: "Spanish", front: "hola" }]);
        expect((await runner.syncNow()).movedBack).toEqual([]);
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

describe("SyncRunner: an Anki edit in the same second as the sync's own write", () => {
    const CARD = "#flashcards/Spanish\n\nhola::hello\n";

    test("it is pulled by the next pass though the note's mod did not move, and is not read again after", async () => {
        const { fake, vault, runner, conversions } = setup({ [A]: CARD });
        await runner.syncNow();
        const guid = guidIn(vault.texts.get(A), "hola::hello");
        const note = noteWithGuid(fake, guid);
        // Edited in Anki in the same whole second: the mod is the one the sync recorded
        note.fields.Back = "hi";
        const second = await runner.syncNow();
        expect(second.errors).toEqual([]);
        expect(second.pulled).toBe(1);
        expect(vault.texts.get(A)).toBe(
            `#flashcards/Spanish\n\nhola::hi\n${formatGuidComment(guid)}\n`,
        );

        // The pull is a write too, so that note is read once more; then it is settled and not converted again
        const third = await runner.syncNow();
        expect(third.pulled).toBe(0);
        const read = conversions();
        const fourth = await runner.syncNow();
        expect([fourth.pulled, fourth.pushed, fourth.conflicts.length]).toEqual([0, 0, 0]);
        expect(conversions()).toBe(read);
    });

    test("the flag stays while the read is in the same second as the note's mod, and clears in a later one", async () => {
        const { vault, runner, store } = setup({ [A]: CARD });
        await runner.syncNow();
        const guid = guidIn(vault.texts.get(A), "hola::hello");
        const flagged = async (ankiMod: number) => {
            const state = await store.load("User 1");
            state.links[guid].ankiMod = ankiMod;
            await store.save(state);
        };
        const nowSeconds = Math.floor(Date.now() / 1000);
        // The note was written in this very second: a pass now must keep the flag for the next one
        await flagged(nowSeconds + 60);
        await runner.syncNow();
        expect((await store.load("User 1")).links[guid].recheck).toBe(true);
        // Written in an earlier second: one pass settles it
        await flagged(nowSeconds - 5);
        await runner.syncNow();
        expect((await store.load("User 1")).links[guid].recheck).toBeUndefined();
    });

    test("with the card also edited in Obsidian it is a conflict, and stays listed until chosen", async () => {
        const { fake, vault, runner } = setup({ [A]: CARD });
        await runner.syncNow();
        const guid = guidIn(vault.texts.get(A), "hola::hello");
        noteWithGuid(fake, guid).fields.Back = "hi there";
        vault.texts.set(A, vault.texts.get(A).replace("hola::hello", "hola::hey"));
        const second = await runner.syncNow();
        expect(second.conflicts).toHaveLength(1);
        const third = await runner.syncNow();
        expect(third.conflicts).toHaveLength(1);
        expect(noteWithGuid(fake, guid).fields.Back).toBe("hi there");
    });
});

describe("SyncRunner resolve (the panel's choices)", () => {
    const CARD = "#flashcards/Spanish\n\nhola::hello\n";

    /** A card pushed to Anki, then edited on both sides: the pass lists one conflict. */
    async function conflicted() {
        const env = setup({ [A]: CARD });
        await env.runner.syncNow();
        const guid = guidIn(env.vault.texts.get(A), "hola::hello");
        const note = noteWithGuid(env.fake, guid);
        note.fields.Back = "hi there";
        note.mod = 100_000;
        env.vault.texts.set(A, env.vault.texts.get(A).replace("hola::hello", "hola::good day"));
        const report = await env.runner.syncNow();
        expect(report.conflicts).toHaveLength(1);
        return { ...env, guid, note, conflict: report.conflicts[0] };
    }

    test("Keep Anki writes Anki's text into the card's line; the next pass has nothing to do", async () => {
        const { runner, vault, conflict, guid } = await conflicted();
        await runner.resolve(conflict, "keep-anki");
        expect(vault.texts.get(A)).toBe(
            `#flashcards/Spanish\n\nhola::hi there\n${formatGuidComment(guid)}\n`,
        );
        expect(runner.lastReport?.conflicts).toEqual([]);
        const next = await runner.syncNow();
        expect(next).toMatchObject({ pushed: 0, pulled: 0, conflicts: [], errors: [] });
    });

    test("Keep Obsidian writes the card into the Anki note; the next pass has nothing to do", async () => {
        const { runner, note, conflict } = await conflicted();
        await runner.resolve(conflict, "keep-obsidian");
        expect(note.fields).toMatchObject({ Front: "hola", Back: "good day" });
        const next = await runner.syncNow();
        expect(next).toMatchObject({ pushed: 0, pulled: 0, conflicts: [], errors: [] });
    });

    test("Keep Obsidian refuses when the Anki note changed again since the list was made", async () => {
        const { runner, note, conflict } = await conflicted();
        note.fields.Back = "changed again";
        note.mod = 200_000;
        await expect(runner.resolve(conflict, "keep-obsidian")).rejects.toThrow(/changed/i);
        expect(note.fields.Back).toBe("changed again");
    });

    test("Keep Anki refuses when the card changed since the list was made, and leaves the note", async () => {
        const { runner, vault, conflict } = await conflicted();
        const edited = vault.texts.get(A).replace("hola::good day", "hola::good evening");
        vault.texts.set(A, edited);
        await expect(runner.resolve(conflict, "keep-anki")).rejects.toThrow(/changed/i);
        expect(vault.texts.get(A)).toBe(edited);
    });

    /** A card pushed to Anki, then deleted from its note (with its comment): listed as deleted in Obsidian. */
    async function goneInObsidian() {
        const env = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n\nadios::bye\n" });
        await env.runner.syncNow();
        const guid = guidIn(env.vault.texts.get(A), "hola::hello");
        const note = noteWithGuid(env.fake, guid);
        env.vault.texts.set(
            A,
            env.vault.texts.get(A).replace(`hola::hello\n${formatGuidComment(guid)}\n`, ""),
        );
        const report = await env.runner.syncNow();
        expect(report.deletions).toEqual([expect.objectContaining({ kind: "gone-in-obsidian" })]);
        return { ...env, guid, note, deletion: report.deletions[0] };
    }

    test("Delete in Anki deletes the note; the next pass lists nothing", async () => {
        const { runner, fake, note, deletion } = await goneInObsidian();
        await runner.resolve(deletion, "delete-in-anki");
        expect(fake.notes.has(note.noteId)).toBe(false);
        expect(runner.lastReport?.deletions).toEqual([]);
        const next = await runner.syncNow();
        expect(next).toMatchObject({ deletions: [], unlinked: [], errors: [], pulled: 0 });
    });

    test("Unlink keeps the Anki note and stops listing it (not even as a note only in Anki)", async () => {
        const { runner, fake, note, deletion } = await goneInObsidian();
        await runner.resolve(deletion, "unlink");
        expect(fake.notes.has(note.noteId)).toBe(true);
        const next = await runner.syncNow();
        expect(next).toMatchObject({ deletions: [], unlinked: [], errors: [], pulled: 0 });
    });

    /** Two cards pushed to Anki, then the first note deleted in Anki: listed as deleted in Anki. */
    async function goneInAnki(
        text = "#flashcards/Spanish\n\nhola::hello\n\nadios::bye\n",
        lastLine = "hola::hello",
    ) {
        const env = setup({ [A]: text });
        await env.runner.syncNow();
        const guid = guidIn(env.vault.texts.get(A), lastLine);
        env.fake.notes.delete(noteWithGuid(env.fake, guid).noteId);
        const report = await env.runner.syncNow();
        expect(report.deletions).toEqual([expect.objectContaining({ kind: "gone-in-anki" })]);
        return { ...env, guid, deletion: report.deletions[0] };
    }

    test("Delete in Obsidian removes only the card's lines and its comments", async () => {
        const { runner, vault, deletion } = await goneInAnki();
        const other = guidIn(vault.texts.get(A), "adios::bye");
        await runner.resolve(deletion, "delete-in-obsidian");
        expect(vault.texts.get(A)).toBe(
            `#flashcards/Spanish\n\n\nadios::bye\n${formatGuidComment(other)}\n`,
        );
        const next = await runner.syncNow();
        expect(next).toMatchObject({ deletions: [], unlinked: [], errors: [], pushed: 0 });
    });

    test("Delete in Obsidian takes the card's schedule comment with it", async () => {
        const text =
            "#flashcards/Spanish\n\nhola\n?\nhello\n<!--SR:!2026-12-20,3,250-->\n\nadios::bye\n";
        const { runner, vault, deletion } = await goneInAnki(text, "<!--SR:!2026-12-20,3,250-->");
        await runner.resolve(deletion, "delete-in-obsidian");
        const after = vault.texts.get(A);
        expect(after).not.toContain("hola");
        expect(after).not.toContain("<!--SR:!2026-12-20");
        expect(after).toMatch(/^#flashcards\/Spanish\n\n\nadios::bye\n<!--anki:/);
    });

    test("Delete in Obsidian refuses when the card changed since the list was made", async () => {
        const { runner, vault, deletion } = await goneInAnki();
        const edited = vault.texts.get(A).replace("hola::hello", "hola::hi");
        vault.texts.set(A, edited);
        await expect(runner.resolve(deletion, "delete-in-obsidian")).rejects.toThrow(/changed/i);
        expect(vault.texts.get(A)).toBe(edited);
    });

    test("Send to Anki again adds a new note with the card's guid; the next pass lists nothing", async () => {
        const { runner, fake, guid, deletion } = await goneInAnki();
        await runner.resolve(deletion, "send-to-anki");
        expect(noteWithGuid(fake, guid).fields).toMatchObject({ Front: "hola", Back: "hello" });
        const next = await runner.syncNow();
        expect(next).toMatchObject({ deletions: [], unlinked: [], errors: [], pushed: 0 });
    });

    test("Unlink of a card deleted in Anki keeps the card and stops syncing it", async () => {
        const { runner, fake, vault, deletion } = await goneInAnki();
        const before = vault.texts.get(A);
        const notes = fake.notes.size;
        await runner.resolve(deletion, "unlink");
        const next = await runner.syncNow();
        expect(next).toMatchObject({ deletions: [], unlinked: [], errors: [], pushed: 0 });
        expect(vault.texts.get(A)).toBe(before);
        expect(fake.notes.size).toBe(notes);
    });

    test("a card with a guid that fits no note: Send to Anki adds it, Unlink stops listing it", async () => {
        const text = `#flashcards/Spanish\n\nhola::hello\n${formatGuidComment("abc123")}\n\nadios::bye\n${formatGuidComment("def456")}\n`;
        const { runner, fake } = setup({ [A]: text });
        const report = await runner.syncNow();
        expect(report.unlinked).toHaveLength(2);
        expect(
            report.unlinked.every((a) => a.kind === "unlinked" && a.reason === "needs-linking"),
        ).toBe(true);

        await runner.resolve(report.unlinked[0], "send-to-anki");
        await runner.resolve(report.unlinked[1], "unlink");
        expect([...fake.notes.values()].map((n) => n.fields["FS id"])).toEqual(["abc123"]);
        const next = await runner.syncNow();
        expect(next).toMatchObject({ unlinked: [], errors: [], pushed: 0 });
    });

    test("a note only in Anki (FS id nobody has): Bring into Obsidian writes it with its own guid", async () => {
        const { runner, fake, vault } = setup({ [A]: CARD });
        fake.models.set("Flashcard Studio Basic", {
            modelName: "Flashcard Studio Basic",
            inOrderFields: ["Front", "Back", "FS id"],
            css: "",
            isCloze: false,
            cardTemplates: [],
        });
        fake.addFakeNote({
            deck: "Spanish",
            modelName: "Flashcard Studio Basic",
            fields: { Front: "gato", Back: "cat", "FS id": "orphan1" },
        });
        const report = await runner.syncNow();
        const orphan = report.unlinked.find(
            (a) => a.kind === "unlinked" && a.reason === "orphan-note",
        );
        expect(orphan).toBeDefined();
        await runner.resolve(orphan, "bring-into-obsidian");
        const path = "Flashcards/Imported/Spanish/Spanish.md";
        expect(vault.texts.get(path)).toContain("gato");
        expect(guidIn(vault.texts.get(path), "cat")).toBe("orphan1");
        const next = await runner.syncNow();
        expect(next).toMatchObject({ unlinked: [], errors: [], pushed: 0, pulled: 0 });
    });

    test("a note only in Anki: Ignore stops listing it and changes nothing", async () => {
        const { runner, fake, vault } = setup({ [A]: CARD });
        fake.addFakeNote({
            deck: "Spanish",
            modelName: "Flashcard Studio Basic",
            fields: { Front: "gato", Back: "cat", "FS id": "orphan1" },
        });
        const report = await runner.syncNow();
        const orphan = report.unlinked.find(
            (a) => a.kind === "unlinked" && a.reason === "orphan-note",
        );
        const before = [...vault.texts.entries()];
        await runner.resolve(orphan, "ignore");
        expect(runner.lastReport?.unlinked).toEqual([]);
        const next = await runner.syncNow();
        expect(next).toMatchObject({ unlinked: [], errors: [], pulled: 0 });
        expect([...vault.texts.entries()]).toEqual(before);
    });

    test("a note whose deck tag was removed: Unlink forgets it; its Anki note is not listed after", async () => {
        const { runner, vault, fake } = setup({ [A]: CARD });
        await runner.syncNow();
        vault.texts.set(A, vault.texts.get(A).replace("#flashcards/Spanish", "#other"));
        const report = await runner.syncNow();
        expect(report.unlinked).toEqual([
            expect.objectContaining({ kind: "unlinked", reason: "file-missing" }),
        ]);
        await runner.resolve(report.unlinked[0], "unlink");
        const next = await runner.syncNow();
        expect(next).toMatchObject({ unlinked: [], deletions: [], errors: [] });
        expect(fake.notes.size).toBe(1);
    });

    test("Delete in Anki refuses an Anki edit made after the card was listed; after Sync again it deletes", async () => {
        const { runner, fake, note, deletion } = await goneInObsidian();
        note.fields.Back = "edited in Anki";
        note.mod = 500_000;
        await expect(runner.resolve(deletion, "delete-in-anki")).rejects.toThrow(
            /changed in Anki since the last sync\. Sync again, then choose/,
        );
        expect(fake.notes.has(note.noteId)).toBe(true);

        // The next pass lists it again with the edit seen, so the user chooses knowing it
        const next = await runner.syncNow();
        expect(next.deletions).toEqual([
            expect.objectContaining({ kind: "gone-in-obsidian", noteMod: 500_000 }),
        ]);
        await runner.resolve(next.deletions[0], "delete-in-anki");
        expect(fake.notes.has(note.noteId)).toBe(false);
    });

    test("Delete in Anki refuses when the note is already gone from Anki", async () => {
        const { runner, fake, note, deletion } = await goneInObsidian();
        fake.notes.delete(note.noteId);
        const calls = fake.calls.length;
        await expect(runner.resolve(deletion, "delete-in-anki")).rejects.toThrow(
            /no longer in Anki/,
        );
        expect(fake.calls.slice(calls).map((call) => call.action)).not.toContain("deleteNotes");
    });

    test("Send to Anki again that fails keeps the link: still listed, and never added on its own", async () => {
        const { runner, fake, deletion } = await goneInAnki();
        const addNote = fake.handlers.get("addNote");
        fake.on("addNote", () => {
            throw new Error("collection is busy");
        });
        await expect(runner.resolve(deletion, "send-to-anki")).rejects.toThrow(/busy/);
        fake.on("addNote", addNote);
        const notes = fake.notes.size;
        const next = await runner.syncNow();
        expect(next.deletions).toEqual([expect.objectContaining({ kind: "gone-in-anki" })]);
        expect(next.pushed).toBe(0);
        expect(fake.notes.size).toBe(notes);
    });

    test("an unlinked card is listed as unlinked; Sync again puts it back in the sync", async () => {
        const { runner, guid, deletion } = await goneInAnki();
        await runner.resolve(deletion, "unlink");
        const listed = await runner.syncNow();
        expect(listed.ignoredCards.map((card) => card.guid)).toEqual([guid]);

        await runner.syncAgain(guid);
        expect(runner.lastReport?.ignoredCards).toEqual([]);
        const next = await runner.syncNow();
        expect(next.ignoredCards).toEqual([]);
        // Its Anki note is gone, so it is listed again: a card with an Anki id and no note
        expect(next.unlinked).toEqual([
            expect.objectContaining({ kind: "unlinked", reason: "needs-linking" }),
        ]);
    });

    test("a choice that does not fit the entry is refused", async () => {
        const { runner, conflict } = await conflicted();
        await expect(runner.resolve(conflict, "delete-in-anki")).rejects.toThrow();
    });

    test("nothing is done while Anki has another profile open", async () => {
        const { runner, fake, note, conflict } = await conflicted();
        fake.profile = "Someone else";
        await expect(runner.resolve(conflict, "keep-obsidian")).rejects.toThrow(/profile/i);
        expect(note.fields.Back).toBe("hi there");
    });

    test("a resolve asked for during a pass runs after it", async () => {
        const { runner, conflict } = await conflicted();
        const order: string[] = [];
        const pass = runner.syncNow().then(() => order.push("pass"));
        const resolved = runner.resolve(conflict, "keep-anki").then(() => order.push("resolve"));
        await Promise.all([pass, resolved]);
        expect(order).toEqual(["pass", "resolve"]);
    });

    test("the report lists where the cards are that are not synced", async () => {
        const { runner } = setup({
            [A]: "#flashcards/Spanish\n\nhola::hello\n\n![[cell.png]]\n<!--occlusion\n{}\n-->\n",
        });
        const report = await runner.syncNow();
        expect(report.notSyncedCards.length).toBe(report.notSynced);
    });
});

describe("SyncRunner: a deck unticked for a while keeps the links of its cards", () => {
    test("an Anki reset remains recognized after the deck is unselected for one completed pass", async () => {
        const { fake, vault, runner, store, over } = setup(
            {
                [A]: "#flashcards/Spanish\n\nhola::hello\n",
                "Notes/b.md": "#flashcards/Other\n\nperro::dog\n",
            },
            { ankiLinkedDecks: ["flashcards/Spanish", "flashcards/Other"] },
        );
        await runner.syncNow();
        const hola = noteWithGuid(fake, guidIn(vault.texts.get(A), "hola::hello"));
        const ankiCard = fake.addFakeCard({
            cardId: hola.cards[0],
            note: hola.noteId,
            type: 2,
            queue: 2,
            due: fake.todayIndex + 5,
            interval: 5,
            factor: 2500,
        });
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(vault.texts.get(A)).toMatch(/,5,250/);
        const prior = await store.load("User 1");
        expect(prior.pulledCardMods.fromAnki[String(ankiCard.cardId)]).toBe(true);
        over.ankiLinkedDecks = ["flashcards/Other"];
        await runner.syncNow();
        Object.assign(ankiCard, { type: 0, queue: 0, due: 3, interval: 0, reps: 0, mod: 99_999 });
        over.ankiLinkedDecks = ["flashcards/Spanish", "flashcards/Other"];
        await runner.syncNow();
        expect(vault.texts.get(A)).not.toMatch(/,5,250/);
        expect(vault.texts.get(A)).toContain("!2000-01-01,");
    });

    test("unselecting a still-existing deck does not expire its pending answer merely because the answer is old", async () => {
        const { vault, runner, store, over } = setup(
            {
                [A]: "#flashcards/Spanish\n\nhola::hello\n",
                "Notes/b.md": "#flashcards/Other\n\nperro::dog\n",
            },
            { ankiLinkedDecks: ["flashcards/Spanish", "flashcards/Other"] },
        );
        await runner.syncNow();
        const guid = guidIn(vault.texts.get(A), "hola::hello");
        vault.texts.set(
            A,
            vault.texts
                .get(A)
                .replace("hola::hello\n", "hola::hello\n<!--SR:!2026-10-01,5,250,id=aaa111-->\n"),
        );
        const state = await store.load("User 1");
        state.links[guid].linkedAt = Date.now() - 50 * 86400000;
        const t = Date.now() - 40 * 86400000;
        state.refusedReviews = [
            {
                device: "mac",
                entry: {
                    t,
                    c: "aaa111",
                    r: 3,
                    k: 1,
                    ivl: 5,
                    li: 2,
                    ms: 4000,
                    dk: "flashcards/Spanish",
                    f: A,
                },
            },
        ];
        state.lastSentReviewT = { mac: t };
        await store.save(state);
        over.ankiLinkedDecks = ["flashcards/Other"];
        await runner.syncNow();
        expect(vault.texts.get(A)).toContain("id=aaa111");
        const after = await store.load("User 1");
        expect(after.links[guid]).toBeDefined();
        expect(after.refusedReviews).toHaveLength(1);
    });
});

describe("SyncRunner: answers of cards that are never sent to Anki", () => {
    test("an answer on an image occlusion card in a linked deck is not queued and shows no line", async () => {
        const { runner, store, entries } = setup({
            [A]: "#flashcards/Spanish\n\nhola::hello\n\n```image-occlusion\nimage: [[Heart.png]]\nquestion: Name\nmask: a rect 0 0 .5 .5 | Left\n```\n<!--SR:!2026-12-10,4,250,id=occ111-->\n",
        });
        entries.push({
            device: "mac",
            entry: { t: 1000, c: "occ111", r: 3, k: 1, ivl: 1, li: 1, ms: 4000, dk: "S", f: A },
        });
        const report = await runner.syncNow();
        expect(report.notSynced).toBe(1);
        expect(report.errors).toEqual([]);
        expect((await store.load("User 1")).refusedReviews).toEqual([]);
        const again = await runner.syncNow();
        expect(again.errors).toEqual([]);
    });

    test("answers waiting for a card whose link was removed are dropped at once, with one line", async () => {
        const { vault, runner, store, over } = setup({
            [A]: "#flashcards/Spanish\n\nhola::hello\n<!--SR:!2026-12-10,4,250,id=aaa111-->\n",
        });
        await runner.syncNow();
        const state = await store.load("User 1");
        const [guid] = Object.keys(state.links);
        state.cardIds = { aaa111: guid };
        state.refusedReviews = [
            {
                device: "mac",
                entry: { t: 1000, c: "aaa111", r: 3, k: 1, ivl: 1, li: 1, ms: 4000, dk: "S", f: A },
            },
        ];
        delete state.links[guid];
        await store.save(state);
        // The card is out of the vault's decks too, so only the kept id says what the answer was for
        over.ankiLinkedDecks = ["flashcards/Other"];
        vault.texts.set(A, "#flashcards/Spanish\n\nother::text\n");
        const report = await runner.syncNow();
        expect(report.errors).toContain("1 answer dropped: its card is no longer linked");
        const after = await store.load("User 1");
        expect(after.refusedReviews).toEqual([]);
        expect(after.cardIds).toEqual({});
    });
});
