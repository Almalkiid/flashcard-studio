import { Platform } from "obsidian";

import { AnkiConnect } from "src/anki-sync/anki-connect";
import * as applyAnkiModule from "src/anki-sync/apply-anki";
import * as cardTextModule from "src/anki-sync/card-text";
import { cardHash } from "src/anki-sync/card-text";
import * as planModule from "src/anki-sync/plan-sync";
import { SyncAction } from "src/anki-sync/plan-sync";
import { choicesFor, DeckNoteEntry } from "src/anki-sync/resolve";
import { ankiDeckResolver, SyncRunner } from "src/anki-sync/sync-runner";
import { SyncStateStore } from "src/anki-sync/sync-state";
import { importNotes, NO_MEDIA } from "src/import-export/anki-importer";
import { AnkiNote } from "src/import-export/anki-types";
import * as deckMapModule from "src/import-export/deck-map";
import { DeckMap, NoteOutcome, NoteResult } from "src/import-export/deck-map";
import {
    decodeGuid,
    findDeckLine,
    formatDeckLine,
    formatGuidComment,
} from "src/import-export/guid-comment";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";

import { FakeHost } from "../import-export/helpers/fake-host";
import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";
import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeAnki, FakeNote } from "./fake-anki";
import { deckOf, linkedNotesOf, MemoryAdapter, settings, setup } from "./sync-setup";

beforeAll(() => {
    unitTestSetupStandardDataStoreAlgorithm(settings);
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

const A = "Notes/a.md";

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
    test.each([
        ["$x=\\cloze{2}{root}$ and ==answer==", "$x=\\cloze[2]{2}{root}$ and ==1;;answer=="],
        [
            "$x=\\cloze{2}{Width #1}$ and ==answer==",
            "$x=\\cloze[2]{2}{Width #1}$ and ==1;;answer==",
        ],
        ["$x=\\cloze{2}{A & B}$ and ==answer==", "$x=\\cloze[2]{2}{A & B}$ and ==1;;answer=="],
        ["==Country== $\\cloze{2}$", "==1;;Country== $\\cloze[2]{2}{}$"],
    ])(
        "a mixed math cloze keeps its ordinals after a pull and stays quiet after restart: %s",
        async (source, expected) => {
            const over = { latexClozes: true };
            const { runner, vault, fake, store } = setup(
                { [A]: "#flashcards/Spanish\n\n" + source + "\n" },
                over,
            );
            expect(await runner.syncNow()).toMatchObject({ pushed: 1, pulled: 0, errors: [] });
            const [remote] = fake.notes.values();
            const guid = remote.fields["FS id"];
            expect(remote.fields.Text).toContain("{{c1::");
            expect(remote.fields.Text).toContain("{{c2::");
            vault.log.length = 0;
            expect(await runner.syncNow()).toMatchObject({
                pushed: 0,
                pulled: 0,
                errors: [],
                conflicts: [],
            });
            expect(vault.log).toEqual([]);

            remote.fields.Text = "Edit " + remote.fields.Text;
            remote.mod = 100_000;
            expect(await runner.syncNow()).toMatchObject({ pushed: 0, pulled: 1, errors: [] });
            expect(vault.texts.get(A)).toBe(
                "#flashcards/Spanish\n\nEdit " + expected + "\n" + formatGuidComment(guid) + "\n",
            );

            vault.log.length = 0;
            const restart = setup({}, over, { fake, vault, store });
            expect(await restart.runner.syncNow()).toMatchObject({
                pushed: 0,
                pulled: 0,
                errors: [],
                conflicts: [],
            });
            expect(vault.log).toEqual([]);
            expect(fake.notes.size).toBe(1);
        },
    );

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

    test("a pass that changes nothing writes nothing to the sync state's file", async () => {
        const { fake, runner } = setup({ [A]: "#flashcards/Spanish\n\nhola::hello\n" });
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "bye" } });
        expect((await runner.syncNow()).errors).toEqual([]);
        // The next pass clears the records' `recheck` (set on the first pass's writes): a change, written
        expect((await runner.syncNow()).errors).toEqual([]);
        const writes = ["write", "remove", "rename"].map((method) =>
            jest.spyOn(MemoryAdapter.prototype, method as "write"),
        );
        for (let pass = 0; pass < 3; pass++) expect((await runner.syncNow()).errors).toEqual([]);
        for (const spy of writes) expect(spy).not.toHaveBeenCalled();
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
        // Killed while adding the notes (sent in one request): every add fails, the request gets no reply
        fake.killMidRequest = true;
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

    test("an older note holding C#'s guids, C# renamed Csharp in Anki: the note waits for the user, nothing moves, nothing is pulled into it, it is not marked", async () => {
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
        expect(vault.texts.get("Flashcards/Imported/C-/C-.md")).toBe(older);
        expect([...vault.texts.keys()]).toEqual(["Flashcards/Imported/C-/C-.md"]);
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
        // A link record from an earlier version or an earlier manual link puts the card's note in C# (a held note's
        // card is never linked by its text in a pass)
        const state = await store.load("User 1");
        state.links.Zz9 = {
            guid: "Zz9",
            noteId: note.noteId,
            ankiMod: note.mod,
            obsidianHash: cardHash("q", "a"),
            ankiMarkdownHash: cardHash("q", "a"),
            path,
        };
        await store.save(state);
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

    test("a rename with no record and no FS id is seen by the card's text: the older note waits for the user and C?'s card is not pulled into it", async () => {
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
        // Only the ids of the filtered decks' cards, found every pass (a filtered deck is rebuilt under its name)
        expect(
            fake.calls
                .slice(from)
                .filter((call) => call.action === "findCards")
                .map((call) => call.params.query),
        ).toEqual(["deck:filtered"]);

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

describe("SyncRunner: deck notes through the shared deck map", () => {
    const IMPORTED = "Flashcards/Imported";
    const owner = (deck: string): string => formatDeckLine({ kind: "owner", deck });
    const extra = (deck: string): string => formatDeckLine({ kind: "extra", deck });
    const MIXED = formatDeckLine({ kind: "mixed" });
    const C = `${IMPORTED}/C-/C-.md`;
    const changeDecks = (fake: FakeAnki) =>
        fake.calls.filter((call) => call.action === "changeDeck");
    const reasons = (actions: planModule.SyncAction[]) =>
        actions.map((action) => (action.kind === "unlinked" ? action.reason : action.kind)).sort();
    const count = (vault: FakeHost, needle: string): number =>
        [...vault.texts.values()].reduce((n, text) => n + text.split(needle).length - 1, 0);
    const pkgNote = (guid: string, deck: string, front: string, back = "answer"): AnkiNote => ({
        guid,
        deck,
        kind: "basic",
        noteTypeName: "Basic",
        fieldNames: ["Front", "Back"],
        fields: [front, back],
        tags: [],
    });
    const importInto = (host: FakeHost, notes: AnkiNote[], targetFolder = IMPORTED) =>
        importNotes(
            notes,
            NO_MEDIA,
            { targetFolder, basicStyle: "multi", keepTags: true },
            { host, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" },
        );

    test("pull-add goes only into owned notes or new notes of owned decks", async () => {
        const spanish = `${IMPORTED}/Spanish/Spanish.md`;
        const extraNote = "Notes/more spanish.md";
        const extraText = `#flashcards/Spanish\n${extra("Spanish")}\n\nuno::one\n<!--anki:g2-->\n`;
        const { fake, vault, runner } = setup(
            {
                [spanish]: `#flashcards/Spanish\n${owner("Spanish")}\n\nhola::hello\n<!--anki:g1-->\n`,
                [extraNote]: extraText,
            },
            { ankiLinkedDecks: ["flashcards/Spanish", "flashcards/French"] },
        );
        fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "g1" },
        });
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "uno", Back: "one", "FS id": "g2" } });
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "bye" } });
        fake.addFakeNote({ deck: "French", fields: { Front: "bonjour", Back: "hello" } });

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(2);
        expect(vault.texts.get(spanish)).toContain("adios");
        expect(vault.texts.get(extraNote)).toBe(extraText);
        const french = vault.texts.get(`${IMPORTED}/French/French.md`);
        expect(french?.split("\n").slice(0, 2)).toEqual(["#flashcards/French", owner("French")]);
        expect(french).toContain("bonjour");
        expect(vault.texts.size).toBe(3);
    });

    test("nothing is pulled for a held deck", async () => {
        const older = "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n";
        const { fake, vault, runner } = setup(
            { [C]: older },
            { ankiLinkedDecks: ["flashcards/C"] },
        );
        fake.addFakeNote({ deck: "C?", fields: { Front: "q", Back: "a" } });
        fake.addFakeNote({ deck: "C?", fields: { Front: "z", Back: "new" } });
        fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(0);
        expect([...vault.texts.keys()]).toEqual([C]);
        expect(vault.texts.get(C)).toBe(older);
        expect(changeDecks(fake)).toEqual([]);
    });

    test("an Anki note exactly matching an unlinked vault card is listed already-in-vault, not pulled", async () => {
        const spanish = `${IMPORTED}/Spanish/Spanish.md`;
        const old = `${IMPORTED}/Old/Old.md`;
        const { fake, vault, runner } = setup({
            [spanish]: `#flashcards/Spanish\n${owner("Spanish")}\n\nhola::hello\n<!--anki:g1-->\n`,
            // A note the user settled as mixed: its cards are in the vault, not linked
            [old]: `#flashcards/Old\n${MIXED}\n\nperro::dog\n<!--anki:g9-->\n`,
        });
        fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "g1" },
        });
        const perro = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "perro", Back: "dog" },
        });

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(0);
        expect(count(vault, "perro")).toBe(1);
        const listed = report.unlinked.filter(
            (action) => action.kind === "unlinked" && action.reason === "already-in-vault",
        );
        expect(listed).toEqual([
            {
                kind: "unlinked",
                reason: "already-in-vault",
                note: expect.objectContaining({ noteId: perro.noteId }) as unknown,
                path: old,
            },
        ]);
        // Listed again, never pulled, on the next pass
        const again = await runner.syncNow();
        expect(again.pulled).toBe(0);
        expect(count(vault, "perro")).toBe(1);
    });

    test("the first pull-add into a released deck is a preview, not carried out", async () => {
        const biology = `${IMPORTED}/Biology/Biology.md`;
        // Settled as mixed by the user: Biology is released and gets a note of its own for new cards
        const mixed = `#flashcards/Science\n${MIXED}\n\ncell::unit of life\n<!--anki:g1-->\n\natom::smallest unit\n<!--anki:g2-->\n`;
        const { fake, vault, runner } = setup(
            { [biology]: mixed },
            { ankiLinkedDecks: ["flashcards/Biology"] },
        );
        const cell = fake.addFakeNote({
            deck: "Biology",
            fields: { Front: "cell", Back: "unit of life" },
        });
        const edited = fake.addFakeNote({
            deck: "Biology",
            fields: { Front: "atom", Back: "tiny particle" },
        });
        const mitosis = fake.addFakeNote({
            deck: "Biology",
            fields: { Front: "mitosis", Back: "cell division" },
        });

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(0);
        expect([...vault.texts.keys()]).toEqual([biology]);
        expect(vault.texts.get(biology)).toBe(mixed);
        expect(report.unlinked).toEqual([
            {
                kind: "unlinked",
                reason: "already-in-vault",
                note: expect.objectContaining({ noteId: cell.noteId }) as unknown,
                path: biology,
            },
        ]);
        expect(report.previews).toEqual([
            {
                kind: "pull-preview",
                deck: "Biology",
                notes: [
                    expect.objectContaining({ noteId: edited.noteId }),
                    expect.objectContaining({ noteId: mitosis.noteId }),
                ] as unknown,
                sameQuestion: [expect.objectContaining({ noteId: edited.noteId })] as unknown,
            },
        ]);

        // Accepted (Fix by hand makes Biology's note): from then on its new cards are pulled, with no preview
        const own = `${IMPORTED}/Biology 2/Biology 2.md`;
        vault.texts.set(own, `#flashcards/Biology-2\n${owner("Biology")}\n`);
        const next = await runner.syncNow();
        expect(next.errors).toEqual([]);
        expect(next.previews).toEqual([]);
        expect(next.pulled).toBe(2);
        expect(vault.texts.get(own)).toContain("mitosis");
        expect(count(vault, "cell\n")).toBe(0);
        expect(count(vault, "cell::")).toBe(1);
    });

    test("a pull-add into a hinted deck is a preview only when it has the question of a card of the hinting note; other new cards are pulled (N-C)", async () => {
        const spanish = `${IMPORTED}/Spanish/Spanish.md`;
        const espanol = `${IMPORTED}/Español/Español.md`;
        const older =
            "#flashcards/Spanish\n\nhola::hello\n<!--anki:a1-->\n\nadios::bye\n<!--anki:a2-->\n\ngracias::thanks\n<!--anki:a3-->\n";
        const { fake, vault, runner } = setup(
            {
                [spanish]: older,
                [espanol]: `#flashcards/Español\n${owner("Español")}\n`,
            },
            { ankiLinkedDecks: ["flashcards/Spanish", "flashcards/Español"] },
        );
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
        // Moved to Español in Anki: the older note's card points there by its text
        fake.addFakeNote({ deck: "Español", fields: { Front: "adios", Back: "bye" } });
        // Moved and edited: same question, another answer
        const gracias = fake.addFakeNote({
            deck: "Español",
            fields: { Front: "gracias", Back: "thank you" },
        });
        // New in Español, nothing to do with the older note
        fake.addFakeNote({ deck: "Español", fields: { Front: "perro", Back: "dog" } });

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(1);
        expect(vault.texts.get(espanol)).toContain("perro");
        expect(count(vault, "gracias")).toBe(1);
        expect(vault.texts.get(spanish)).toBe(older);
        expect(report.previews).toEqual([
            {
                kind: "pull-preview",
                deck: "Español",
                notes: [expect.objectContaining({ noteId: gracias.noteId })] as unknown,
                sameQuestion: [expect.objectContaining({ noteId: gracias.noteId })] as unknown,
            },
        ]);
        expect(changeDecks(fake)).toEqual([]);
    });

    test("an Anki note made again with the text of a card whose Anki note was deleted is listed already-in-vault, not pulled", async () => {
        const spanish = `${IMPORTED}/Spanish/Spanish.md`;
        const { fake, vault, runner } = setup({
            [spanish]: `#flashcards/Spanish\n${owner("Spanish")}\n\nhola::hello\n<!--anki:g1-->\n`,
        });
        const first = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "g1" },
        });
        expect((await runner.syncNow()).errors).toEqual([]);
        // Deleted in Anki, then made again (the deck imported into Anki once more): a new note, no FS id
        fake.notes.delete(first.noteId);
        const again = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello" },
        });

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(0);
        expect(count(vault, "hola")).toBe(1);
        expect(reasons(report.deletions)).toEqual(["gone-in-anki"]);
        expect(report.unlinked).toEqual([
            expect.objectContaining({
                reason: "already-in-vault",
                note: expect.objectContaining({ noteId: again.noteId }) as unknown,
                path: spanish,
            }),
        ]);
    });

    test("a 0.26 note with no link records, its deck renamed in Anki, settled as mixed: the renamed deck's first pull is a preview, an edited card is not pulled unseen (R2)", async () => {
        const spanish = `${IMPORTED}/Spanish/Spanish.md`;
        const settled = `#flashcards/Spanish\n${MIXED}\n\nhola::hello\n<!--anki:s1-->\n\nadios::bye\n<!--anki:s2-->\n`;
        const { fake, vault, runner } = setup(
            { [spanish]: settled },
            { ankiLinkedDecks: ["flashcards/Spanish", "flashcards/Espanol"] },
        );
        fake.decks.add("Spanish");
        // Spanish renamed Espanol in Anki: one card as it was, one edited, one new
        const adios = fake.addFakeNote({
            deck: "Espanol",
            fields: { Front: "adios", Back: "bye" },
        });
        const hola = fake.addFakeNote({
            deck: "Espanol",
            fields: { Front: "hola", Back: "hello, hi" },
        });
        const gato = fake.addFakeNote({ deck: "Espanol", fields: { Front: "gato", Back: "cat" } });

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(0);
        expect([...vault.texts.keys()]).toEqual([spanish]);
        expect(vault.texts.get(spanish)).toBe(settled);
        expect(report.unlinked).toEqual([
            expect.objectContaining({
                reason: "already-in-vault",
                note: expect.objectContaining({ noteId: adios.noteId }) as unknown,
            }),
        ]);
        expect(report.previews).toEqual([
            {
                kind: "pull-preview",
                deck: "Espanol",
                notes: [
                    expect.objectContaining({ noteId: hola.noteId }),
                    expect.objectContaining({ noteId: gato.noteId }),
                ] as unknown,
                sameQuestion: [expect.objectContaining({ noteId: hola.noteId })] as unknown,
            },
        ]);
    });

    test("stamps are written in the same write as the pulled cards", async () => {
        const path = `${IMPORTED}/Spanish Verbs/Spanish Verbs.md`;
        const { fake, vault, runner } = setup(
            { [path]: "#flashcards/Spanish-Verbs\n\nhablar::to speak\n<!--anki:Abc123xyz-->\n" },
            { ankiLinkedDecks: ["flashcards/Spanish-Verbs"] },
        );
        fake.addFakeNote({ deck: "Spanish Verbs", fields: { Front: "hablar", Back: "to speak" } });
        fake.addFakeNote({ deck: "Spanish Verbs", fields: { Front: "ir", Back: "to go" } });

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(1);
        expect(vault.log.filter((entry) => entry.endsWith(path))).toEqual([`process ${path}`]);
        const text = vault.texts.get(path);
        expect(text).toBe(
            `#flashcards/Spanish-Verbs\n${owner("Spanish Verbs")}\n\nhablar::to speak\n<!--anki:Abc123xyz-->\n\nir\n?\nto go\n${formatGuidComment(guidIn(text, "to go"))}\n`,
        );
    });

    test("a stamp with no cards to pull gets a write of its own, once", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const { fake, vault, runner } = setup({
            [path]: "#flashcards/Spanish\n\nhola::hello\n<!--anki:a1-->\n",
        });
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(vault.texts.get(path)).toBe(
            `#flashcards/Spanish\n${owner("Spanish")}\n\nhola::hello\n<!--anki:a1-->\n`,
        );
        vault.log.length = 0;
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(vault.log).toEqual([]);
    });

    test("a 0.26 import-only user's first sync settles unedited decks with no entries", async () => {
        const spanish = `${IMPORTED}/Spanish/Spanish.md`;
        const french = `${IMPORTED}/French/French.md`;
        const { fake, vault, runner, store } = setup(
            {
                [spanish]:
                    "#flashcards/Spanish\n\nhola::hello\n<!--anki:a1-->\n\nadios::bye\n<!--anki:a2-->\n",
                [french]: "#flashcards/French\n\nbonjour::hello\n<!--anki:b1-->\n",
            },
            { ankiLinkedDecks: ["flashcards/Spanish", "flashcards/French"] },
        );
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "bye" } });
        fake.addFakeNote({ deck: "French", fields: { Front: "bonjour", Back: "hello" } });

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report).toMatchObject({
            pulled: 0,
            pushed: 0,
            unlinked: [],
            previews: [],
            conflicts: [],
            deletions: [],
        });
        expect(vault.texts.get(spanish)?.split("\n")[1]).toBe(owner("Spanish"));
        expect(vault.texts.get(french)?.split("\n")[1]).toBe(owner("French"));
        expect(vault.texts.size).toBe(2);
        expect(Object.keys((await store.load("User 1")).links).sort()).toEqual(["a1", "a2", "b1"]);
        expect(changeDecks(fake)).toEqual([]);

        vault.log.length = 0;
        const again = await runner.syncNow();
        expect(again.errors).toEqual([]);
        expect(vault.log).toEqual([]);
    });

    test("a pending add in a note with no owner is listed under Not synced with its reason, and is sent once the note is a deck's", async () => {
        const path = `${IMPORTED}/C-/C-.md`;
        const { fake, vault, runner, store } = setup(
            { [path]: "#flashcards/C\n<!--anki-deck-mixed-->\n\nq::a\n<!--anki:Pend1-->\n" },
            { ankiLinkedDecks: ["flashcards/C"] },
        );
        await store.setLinkedProfile("User 1");
        const state = await store.load("User 1");
        // Its guid reached the card, its note never reached Anki
        state.pendingAdds.Pend1 = { path, deck: "C" };
        await store.save(state);
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pushed).toBe(0);
        expect(report.notSyncedCards).toEqual([
            { path, line: 3, guid: "Pend1", reason: "no-single-deck" },
        ]);
        fake.decks.add("C");
        vault.texts.set(path, "#flashcards/C\n<!--anki-deck:C-->\n\nq::a\n<!--anki:Pend1-->\n");
        const next = await runner.syncNow();
        expect(next.errors).toEqual([]);
        expect(next.pushed).toBe(1);
        expect(next.notSyncedCards).toEqual([]);
    });

    test("a file where a new deck's note would go holds the deck: nothing is written into it", async () => {
        const path = `${IMPORTED}/French/French.md`;
        const mine = "#flashcards/French\n\nMy own notes.\n";
        const { fake, vault, runner } = setup(
            { [path]: mine },
            { ankiLinkedDecks: ["flashcards/French"] },
        );
        // A file the vault's list does not have yet (made by another device's sync while the deck map was read)
        const listed = vault.listAllNotes.bind(vault);
        vault.listAllNotes = async () => (await listed()).filter((note) => note.path !== path);
        fake.addFakeNote({ deck: "French", fields: { Front: "bonjour", Back: "hello" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(0);
        expect(vault.texts.get(path)).toBe(mine);
        expect(count(vault, "bonjour")).toBe(0);
        // Not silent: the deck's new cards are listed with the file in the way
        expect(report.fileInTheWay).toEqual([{ deck: "French", path, notes: 1 }]);
    });

    test("a linked card whose Anki note is gone does not keep its older note from its deck", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const { fake, vault, runner, store } = setup({
            [path]: "#flashcards/Spanish\n\nhola::hello\n<!--anki:g1-->\n\nadios::bye\n<!--anki:a2-->\n",
        });
        await store.setLinkedProfile("User 1");
        const state = await store.load("User 1");
        // hola was linked; its Anki note was deleted since
        state.links.g1 = {
            guid: "g1",
            noteId: 999,
            ankiMod: 1,
            obsidianHash: cardHash("hola", "hello"),
            ankiMarkdownHash: cardHash("hola", "hello"),
            path,
        };
        await store.save(state);
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "bye" } });

        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(vault.texts.get(path)?.split("\n")[1]).toBe(owner("Spanish"));
    });

    test("a filtered deck gets no deck note: a new note whose card is in one is not pulled there", async () => {
        const { fake, vault, runner } = setup({});
        fake.decks.add("Custom Study Session");
        const note = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello" },
        });
        fake.cardDecks.set(note.cards[0], "Custom Study Session");
        fake.filteredCards.add(note.cards[0]);
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(vault.texts.has(`${IMPORTED}/Custom Study Session/Custom Study Session.md`)).toBe(
            false,
        );
    });

    test("a linked card sitting in a filtered deck is not moved back out of the study session", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const text = "#flashcards/Spanish\n\nhola::hello\n<!--anki:g1-->\n";
        const { fake, runner } = setup({ [path]: text });
        fake.decks.add("Custom Study Session");
        const note = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "g1" },
        });
        expect((await runner.syncNow()).errors).toEqual([]);
        // The card is now in a study session: a filtered deck, with its own name
        fake.cardDecks.set(note.cards[0], "Custom Study Session");
        fake.filteredCards.add(note.cards[0]);
        const spy = jest.spyOn(planModule, "planSync");
        const report = await runner.syncNow();
        // Nothing listed for the user (a lone card on loan is not a "whole note moved")
        expect(spy.mock.results[0].value).toEqual([]);
        expect(report.errors).toEqual([]);
        expect(fake.calls.filter((call) => call.action === "changeDeck")).toEqual([]);
        expect(fake.cardDecks.get(note.cards[0])).toBe("Custom Study Session");
    });

    describe("an AnkiConnect add-on without notesModTime", () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        // A deck line naming a deck Anki lacks: its guid's deck is asked of Anki, with the notes' stamp, every pass
        const text = `#flashcards/Spanish\n${owner("Español")}\n\nhola::hello\n<!--anki:g1-->\n`;
        // The decks of the guids' cards asked of Anki since call `from` (a `findCards` of their card ids)
        const askedOfGuid = (fake: FakeAnki, from: number): number =>
            fake.calls
                .slice(from)
                .filter(
                    (call) =>
                        call.action === "findCards" &&
                        (call.params.query as string).startsWith("cid:"),
                ).length;

        test("the pass still finishes and syncs an edit", async () => {
            const { fake, vault, runner } = setup({ [path]: text });
            fake.handlers.delete("notesModTime");
            const note = fake.addFakeNote({
                deck: "Spanish",
                fields: { Front: "hola", Back: "hello", "FS id": "g1" },
            });
            const first = await runner.syncNow();
            expect(first.errors).toEqual([]);
            note.fields.Back = "hi";
            note.mod += 100;
            const second = await runner.syncNow();
            expect(second.errors).toEqual([]);
            expect(vault.texts.get(path)).toContain("hola::hi");
        });

        test("no stale answer: the deck of a guid is asked of Anki again on every pass", async () => {
            const { fake, runner } = setup({ [path]: text });
            fake.handlers.delete("notesModTime");
            fake.addFakeNote({
                deck: "Spanish",
                fields: { Front: "hola", Back: "hello", "FS id": "g1" },
            });
            // The first pass links the card (its guid is asked again once its link changes): from the next, nothing
            // else changes, and a stamp that could tell would let the answer be reused
            expect((await runner.syncNow()).errors).toEqual([]);
            expect((await runner.syncNow()).errors).toEqual([]);
            const from = fake.calls.length;
            expect((await runner.syncNow()).errors).toEqual([]);
            expect(askedOfGuid(fake, from)).toBeGreaterThan(0);
        });

        test("another Anki error still stops the pass", async () => {
            const { fake, runner } = setup({ [path]: text });
            fake.handlers.set("notesModTime", () => {
                throw new Error("collection is not available");
            });
            fake.addFakeNote({
                deck: "Spanish",
                fields: { Front: "hola", Back: "hello", "FS id": "g1" },
            });
            const report = await runner.syncNow();
            expect(report.errors.join(" ")).toContain("collection is not available");
        });
    });

    test("a deck line naming a deck not in Anki holds the decks of its cards", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const text = `#flashcards/Spanish\n${owner("Español")}\n\nhola::hello\n<!--anki:g1-->\n`;
        const { fake, vault, runner } = setup({ [path]: text });
        fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "g1" },
        });
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "bye" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(0);
        expect(count(vault, "adios")).toBe(0);
        expect(vault.texts.get(path)).toBe(text);
    });

    test("a new deck's note keeps its own tag though a hand-made note has that tag (C8)", async () => {
        const { fake, vault, runner } = setup(
            { [A]: "#flashcards/French\n\nMy own notes.\n" },
            {
                ankiLinkedDecks: ["flashcards/French"],
            },
        );
        fake.addFakeNote({ deck: "French", fields: { Front: "bonjour", Back: "hello" } });
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(vault.texts.get(`${IMPORTED}/French/French.md`)?.split("\n")[0]).toBe(
            "#flashcards/French",
        );
    });

    test("Anki failing while the deck map is read stops the pass before anything is written (C12)", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const older = "#flashcards/Spanish\n\nhola::hello\n<!--anki:g1-->\n";
        const { fake, vault, runner } = setup({ [path]: older });
        fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "g1" },
        });
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "bye" } });
        const findCards = fake.handlers.get("findCards");
        fake.on("findCards", (p) => {
            if (typeof p.query === "string" && p.query.startsWith("cid:"))
                throw new Error("collection busy");
            return findCards(p);
        });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([expect.stringContaining("collection busy")]);
        expect(runner.status).toBe("error");
        expect(vault.log).toEqual([]);
        expect(vault.texts.get(path)).toBe(older);
    });

    test("an Anki note exactly matching a 0.26 card in a study note outside the pull folder and the linked decks is listed, not pulled", async () => {
        const spanish = `${IMPORTED}/Spanish/Spanish.md`;
        const study = "Study/biology.md";
        const { fake, vault, runner } = setup({
            [spanish]: `#flashcards/Spanish\n${owner("Spanish")}\n\nhola::hello\n<!--anki:g1-->\n`,
            // Moved here by hand: no deck line, no deck tag of a linked deck
            [study]: "#flashcards/Science\n\ncell::unit of life\n<!--anki:g7-->\n",
        });
        fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "g1" },
        });
        const cell = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "cell", Back: "unit of life" },
        });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(0);
        expect(count(vault, "cell")).toBe(1);
        expect(report.unlinked).toEqual([
            {
                kind: "unlinked",
                reason: "already-in-vault",
                note: expect.objectContaining({ noteId: cell.noteId }) as unknown,
                path: study,
            },
        ]);
    });

    test("the duplicate check hashes each vault card once, not once per new Anki note", async () => {
        const spanish = `${IMPORTED}/Spanish/Spanish.md`;
        const study = Array.from({ length: 40 }, (_, at) => `q${at}::a${at}\n<!--anki:s${at}-->`);
        const { fake, runner } = setup({
            [spanish]: `#flashcards/Spanish\n${owner("Spanish")}\n`,
            "Study/many.md": `#flashcards/Science\n${extra("Science")}\n\n${study.join("\n\n")}\n`,
        });
        // Same questions, other answers: not twins, so each is pulled
        for (let at = 0; at < 30; at++)
            fake.addFakeNote({ deck: "Spanish", fields: { Front: `q${at}`, Back: "other" } });
        const hashes = jest.spyOn(cardTextModule, "cardHash");
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(30);
        // Once per vault card and once or twice per new note; comparing each pair would be 40 x 30
        expect(hashes.mock.calls.length).toBeLessThan(300);
    });

    test("an unsettled older note's text matches are read again from Anki only when Anki changed", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        // Its deck is not linked, so its cards are never matched and linked by the plan: the note stays unsettled
        const older =
            "#flashcards/Spanish\n\nhola::hello\n<!--anki:a1-->\n\nadios::bye\n<!--anki:a2-->\n";
        const { fake, vault, runner } = setup(
            { [path]: older },
            { ankiLinkedDecks: ["flashcards/Other"] },
        );
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
        const edited = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "adios", Back: "goodbye" },
        });
        const notesInfo = (from: number) =>
            fake.calls.slice(from).filter((call) => call.action === "notesInfo").length;

        expect((await runner.syncNow()).errors).toEqual([]);
        expect(vault.texts.get(path)).toBe(older);
        let from = fake.calls.length;
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(notesInfo(from)).toBe(0);

        // Edited back in Anki: read again, and now every card matches, so the note is settled
        edited.fields.Back = "bye";
        edited.mod = 100_000;
        from = fake.calls.length;
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(notesInfo(from)).toBeGreaterThan(0);
        expect(vault.texts.get(path)?.split("\n")[1]).toBe(owner("Spanish"));
    });

    test("an unsettled older note's text is matched again only when its cards, Anki's notes or the links changed", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const older =
            "#flashcards/Spanish\n\nhola::hello\n<!--anki:a1-->\n\nadios::bye\n<!--anki:a2-->\n";
        const { fake, runner } = setup(
            { [path]: older },
            { ankiLinkedDecks: ["flashcards/Other"] },
        );
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
        const edited = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "adios", Back: "goodbye" },
        });
        const match = jest.spyOn(planModule, "matchAcrossDecks");
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(match).toHaveBeenCalledTimes(1);
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(match).toHaveBeenCalledTimes(1);
        edited.fields.Back = "still not bye";
        edited.mod = 100_000;
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(match).toHaveBeenCalledTimes(2);
    });

    describe("a warm pass re-reads nothing that did not change", () => {
        const SPANISH = `${IMPORTED}/Spanish/Spanish.md`;
        const MIX = `${IMPORTED}/Mix/Mix.md`;
        function warmSetup() {
            const env = setup(
                {
                    // An older note whose cards Anki can't tell of, one edited in Anki: it waits in the bulk entry
                    [SPANISH]:
                        "#flashcards/Spanish\n\nhola::hello\n<!--anki:a1-->\n\nadios::bye\n<!--anki:a2-->\n",
                    // A note kept as mixed, whose cards Anki tells of by their FS id
                    [MIX]: "#flashcards/Mix\n<!--anki-deck-mixed-->\n\nuno::one\n<!--anki:m1-->\n\ndos::two\n<!--anki:m2-->\n",
                },
                { ankiLinkedDecks: ["flashcards/Other"] },
            );
            env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
            env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "goodbye" } });
            env.fake.addFakeNote({
                deck: "Numbers A",
                fields: { Front: "uno", Back: "one", "FS id": "m1" },
            });
            const dos = env.fake.addFakeNote({
                deck: "Numbers B",
                fields: { Front: "dos", Back: "two", "FS id": "m2" },
            });
            const reads: string[] = [];
            const readText = env.vault.readText.bind(env.vault);
            env.vault.readText = (path: string) => {
                reads.push(path);
                return readText(path);
            };
            const guidDecks = jest.spyOn(applyAnkiModule, "guidDecksOf");
            const resolve = jest.spyOn(deckMapModule, "resolveDeckMap");
            const evidence = (guid: string) =>
                resolve.mock.calls[resolve.mock.calls.length - 1]?.[0].evidence.get(guid);
            return { ...env, dos, reads, guidDecks, evidence };
        }

        test("no note is read and no guid is asked of Anki for unchanged older and settled notes", async () => {
            const { runner, reads, guidDecks, evidence } = warmSetup();
            const cold = await runner.syncNow();
            expect(cold.errors).toEqual([]);
            expect(cold.deckNotes).toMatchObject([{ path: SPANISH, bulk: true }]);
            expect(evidence("m2")).toEqual(["Numbers B"]);
            reads.length = 0;
            guidDecks.mockClear();

            const warm = await runner.syncNow();
            expect(warm.errors).toEqual([]);
            expect(warm.deckNotes).toEqual(cold.deckNotes);
            expect(reads).toEqual([]);
            expect(guidDecks).not.toHaveBeenCalled();
            expect(evidence("m2")).toEqual(["Numbers B"]);
        });

        test("a card moved in Anki is asked of again; a note edited is read again", async () => {
            const { fake, vault, runner, dos, reads, guidDecks, evidence } = warmSetup();
            expect((await runner.syncNow()).errors).toEqual([]);
            expect((await runner.syncNow()).errors).toEqual([]);
            guidDecks.mockClear();
            reads.length = 0;

            fake.decks.add("Numbers C");
            fake.cardDecks.set(dos.cards[0], "Numbers C");
            expect((await runner.syncNow()).errors).toEqual([]);
            expect(guidDecks).toHaveBeenCalled();
            expect(evidence("m2")).toEqual(["Numbers C"]);
            expect(reads).toEqual([]);

            vault.texts.set(SPANISH, (vault.texts.get(SPANISH) ?? "").replace("bye", "goodbye"));
            const report = await runner.syncNow();
            expect(report.errors).toEqual([]);
            expect(reads).toContain(SPANISH);
            // Every card now matches exactly: the note is settled as Spanish's
            expect(vault.texts.get(SPANISH)?.split("\n")[1]).toBe(
                formatDeckLine({ kind: "owner", deck: "Spanish" }),
            );
        });
    });

    test("Confirm all over several bulk notes reads the deck map once, and settles each", async () => {
        const decks = ["Biology", "Chemistry", "Physics"];
        const files: Record<string, string> = {};
        for (const deck of decks)
            files[`${IMPORTED}/${deck}/${deck}.md`] =
                `#flashcards/${deck}\n\nq ${deck}::a\n<!--anki:${deck}1-->\n\nr ${deck}::b\n<!--anki:${deck}2-->\n`;
        const { fake, vault, runner } = setup(files, { ankiLinkedDecks: ["flashcards/Other"] });
        for (const deck of decks) {
            fake.addFakeNote({ deck, fields: { Front: `q ${deck}`, Back: "a" } });
            // Edited in Anki: the note falls short of every card matching, so it waits in the bulk entry
            fake.addFakeNote({ deck, fields: { Front: `r ${deck}`, Back: "edited" } });
        }
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.deckNotes.map((entry) => entry.kind === "deck-note" && entry.bulk)).toEqual([
            true,
            true,
            true,
        ]);
        const resolve = jest.spyOn(deckMapModule, "resolveDeckMap");
        const failed = await runner.resolveAll(report.deckNotes, "confirm-all");
        expect(failed).toEqual([]);
        expect(resolve).toHaveBeenCalledTimes(1);
        for (const deck of decks)
            expect(vault.texts.get(`${IMPORTED}/${deck}/${deck}.md`)?.split("\n")[1]).toBe(
                formatDeckLine({ kind: "owner", deck }),
            );
        expect(runner.lastReport?.deckNotes).toEqual([]);
    });

    test("a bulk note whose deck has a note already is left out of the bulk: listed as that deck's note's, and Confirm all fails none", async () => {
        const older = `${IMPORTED}/Biology/Biology.md`;
        const chemistry = `${IMPORTED}/Chemistry/Chemistry.md`;
        const { fake, vault, runner } = setup(
            {
                [older]: "#flashcards/Biology\n\ncell::unit of life\n<!--anki:b1-->\n",
                [chemistry]: "#flashcards/Chemistry\n\natom::smallest unit\n<!--anki:c1-->\n",
                "Study/Bio.md":
                    "#flashcards/Bio\n<!--anki-deck:Biology-->\n\ngene::unit of heredity\n<!--anki:b2-->\n",
            },
            { ankiLinkedDecks: ["flashcards/Other"] },
        );
        // Edited in Anki: neither older note is settled by its text
        fake.addFakeNote({ deck: "Biology", fields: { Front: "cell", Back: "edited" } });
        fake.addFakeNote({ deck: "Chemistry", fields: { Front: "atom", Back: "edited" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        const entries = report.deckNotes.flatMap((entry) =>
            entry.kind === "deck-note" ? [entry] : [],
        );
        expect(entries.map(({ path, reason, bulk }) => ({ path, reason, bulk }))).toEqual([
            { path: older, reason: "owner-has-note", bulk: undefined },
            { path: chemistry, reason: "text-short", bulk: true },
        ]);
        const failed = await runner.resolveAll(
            entries.filter((entry) => entry.bulk === true),
            "confirm-all",
        );
        expect(failed).toEqual([]);
        expect(vault.texts.get(older)?.split("\n")[1]).toBe("");
    });

    test("one choice for several entries that would make one deck's two owners: the second is refused, the first done", async () => {
        const first = `${IMPORTED}/C-/C-.md`;
        const second = "Elsewhere/C.md";
        const { fake, vault, runner } = setup(
            {
                [first]: "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n",
                [second]: "#flashcards/C\n<!--anki-deck-mixed-->\n\nx::y\n<!--anki:Xyz-->\n",
            },
            { ankiLinkedDecks: ["flashcards/Other"] },
        );
        // Edited in Anki: the older note is not settled by its text, and waits
        fake.addFakeNote({ deck: "C#", fields: { Front: "q", Back: "edited" } });
        expect((await runner.syncNow()).errors).toEqual([]);
        const entry = (path: string): SyncAction => ({
            kind: "deck-note",
            path,
            outcome: "unresolved",
            line: findDeckLine(vault.texts.get(path) ?? ""),
            tagLine: true,
            cards: [],
            decks: [{ deck: "C#", cards: 1, owned: false }],
            hints: [],
            others: [],
        });
        const failed = await runner.resolveAll([entry(first), entry(second)], "this-deck:C#");
        expect(failed.map(({ action }) => "path" in action && action.path)).toEqual([second]);
        expect(failed[0].error.message).toContain("C# has a note already");
        expect(vault.texts.get(first)?.split("\n")[1]).toBe(
            formatDeckLine({ kind: "owner", deck: "C#" }),
        );
        expect(vault.texts.get(second)?.split("\n")[1]).toBe("<!--anki-deck-mixed-->");
    });

    test("one choice for several entries: an entry that wrote its owner line and then failed still takes the deck", async () => {
        const first = `${IMPORTED}/C-/C-.md`;
        const second = "Elsewhere/C.md";
        const { fake, vault, runner } = setup(
            {
                [first]: "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n",
                [second]: "#flashcards/C\n<!--anki-deck-mixed-->\n\nx::y\n<!--anki:Xyz-->\n",
            },
            { ankiLinkedDecks: ["flashcards/Other"] },
        );
        fake.addFakeNote({ deck: "C#", fields: { Front: "q", Back: "edited" } });
        // The first note's card is in another deck: making the note C#'s moves it, and the move fails in Anki
        fake.addFakeNote({ deck: "Archive", fields: { Front: "m", Back: "n", "FS id": "Mv1" } });
        expect((await runner.syncNow()).errors).toEqual([]);
        fake.on("changeDeck", () => {
            throw new Error("collection is locked");
        });
        const entry = (path: string, cards: { guid: string; decks: string[] }[]): SyncAction => ({
            kind: "deck-note",
            path,
            outcome: "unresolved",
            line: findDeckLine(vault.texts.get(path) ?? ""),
            tagLine: true,
            cards,
            decks: [{ deck: "C#", cards: 1, owned: false }],
            hints: [],
            others: [],
        });
        const failed = await runner.resolveAll(
            [entry(first, [{ guid: "Mv1", decks: ["Archive"] }]), entry(second, [])],
            "this-deck:C#",
        );
        expect(failed.map(({ action }) => "path" in action && action.path)).toEqual([
            first,
            second,
        ]);
        expect(failed[1].error.message).toContain("C# has a note already");
        const owners = [...vault.texts.values()].filter(
            (text) => text.split("\n")[1] === formatDeckLine({ kind: "owner", deck: "C#" }),
        );
        expect(owners).toHaveLength(1);
        expect(vault.texts.get(second)?.split("\n")[1]).toBe("<!--anki-deck-mixed-->");
    });

    test("an older note's text matches are read again when a deck is renamed in its sorted place: they point at the new name", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const older =
            "#flashcards/Spanish\n\nhola::hello\n<!--anki:a1-->\n\nadios::bye\n<!--anki:a2-->\n";
        const { fake, runner } = setup(
            { [path]: older },
            { ankiLinkedDecks: ["flashcards/Other"] },
        );
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
        // Answer edited in Anki: the note waits, hinted at the deck of hola
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "goodbye" } });
        const resolve = jest.spyOn(deckMapModule, "resolveDeckMap");
        const hints = (): string[] | undefined =>
            resolve.mock.calls[resolve.mock.calls.length - 1]?.[0].textMatches
                .get(path)
                ?.flatMap((match): string[] => match.decks);
        expect((await runner.syncNow()).errors).toEqual([]);
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(hints()).toEqual(["Spanish"]);

        // Renamed in Anki: same note ids in the same place of the deck list, no note's mod changed
        const order = [...fake.decks];
        fake.decks.clear();
        for (const deck of order) fake.decks.add(deck === "Spanish" ? "Spanish 2" : deck);
        for (const note of fake.notes.values())
            if (note.deck === "Spanish") note.deck = "Spanish 2";
        const from = fake.calls.length;
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(fake.calls.slice(from).some((call) => call.action === "notesInfo")).toBe(true);
        expect(hints()).toEqual(["Spanish 2"]);
    });

    test("an older note's text matches are read again when the first card of a two-card note moves to a deck the note is already in", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const older =
            "#flashcards/Spanish\n\nhola::hello\n<!--anki:a1-->\n\nadios::bye\n<!--anki:a2-->\n";
        const { fake, runner } = setup(
            { [path]: older },
            { ankiLinkedDecks: ["flashcards/Other"] },
        );
        const hola = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello" },
            cards: [9001, 9002],
        });
        fake.decks.add("Spanish::Verbs");
        fake.cardDecks.set(9002, "Spanish::Verbs");
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "goodbye" } });
        const resolve = jest.spyOn(deckMapModule, "resolveDeckMap");
        const hints = (): string[] | undefined =>
            resolve.mock.calls[resolve.mock.calls.length - 1]?.[0].textMatches
                .get(path)
                ?.flatMap((match): string[] => match.decks);
        expect((await runner.syncNow()).errors).toEqual([]);
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(hints()).toEqual(["Spanish"]);

        // changeDeck moves a card: the card's mod changes, the note's does not; the note is in both decks before and after
        fake.cardDecks.set(hola.cards[0], "Spanish::Verbs");
        const from = fake.calls.length;
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(fake.calls.slice(from).some((call) => call.action === "notesInfo")).toBe(true);
        expect(hints()).toEqual(["Spanish::Verbs"]);
    });

    test("a filtered deck empty at first and rebuilt later is still left out: no note is made for it", async () => {
        const { fake, vault, runner } = setup({});
        fake.decks.add("Custom Study Session");
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "uno", Back: "one" } });
        expect((await runner.syncNow()).errors).toEqual([]);
        // Rebuilt: a new card of Spanish now sits in it; Anki's deck list is the same
        const note = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello" },
        });
        fake.cardDecks.set(note.cards[0], "Custom Study Session");
        fake.filteredCards.add(note.cards[0]);
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(vault.texts.has(`${IMPORTED}/Custom Study Session/Custom Study Session.md`)).toBe(
            false,
        );
    });

    // The audit reproductions (audit-senior-older-notes, audit-senior-deck-note), as the shared deck map settles them

    test("S1: first sync after a 0.26 import of C? alone, with C# also in Anki: the note is held, nothing moves or is pulled", async () => {
        const older = "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n";
        const { fake, vault, runner } = setup(
            { [C]: older },
            { ankiLinkedDecks: ["flashcards/C"] },
        );
        const question = fake.addFakeNote({ deck: "C?", fields: { Front: "q", Back: "a" } });
        fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(0);
        expect(question.deck).toBe("C?");
        expect(changeDecks(fake)).toEqual([]);
        // Unsettled (two decks share the path): the note is not stamped and takes no card of either deck
        expect([...vault.texts.keys()]).toEqual([C]);
        expect(vault.texts.get(C)).toBe(older);
    });

    test("S1b: on later passes the held note stays as it is and C#'s card is never pulled", async () => {
        const older = "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n";
        const { fake, vault, runner } = setup(
            { [C]: older },
            { ankiLinkedDecks: ["flashcards/C"] },
        );
        fake.addFakeNote({ deck: "C?", fields: { Front: "q", Back: "a" } });
        fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        const first = await runner.syncNow();
        const second = await runner.syncNow();
        expect(second.errors).toEqual([]);
        expect(vault.texts.get(C)).toBe(older);
        expect([...vault.texts.keys()]).toEqual([C]);
        expect(reasons(second.unlinked)).toEqual(reasons(first.unlinked));
    });

    test("S3: older C? note stamped by sync; then import C# alone; then sync: one x card, nothing unlinked, nothing moved", async () => {
        const { fake, vault, runner } = setup(
            { [C]: "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n" },
            { ankiLinkedDecks: ["flashcards/C", "flashcards/C-2"] },
        );
        fake.addFakeNote({ deck: "C?", fields: { Front: "q", Back: "a" } });
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(vault.texts.get(C)?.split("\n")[1]).toBe(owner("C?"));
        const sharp = fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        await importInto(vault, [pkgNote("Xg", "C#", "x", "y")]);
        expect(vault.texts.get(C)).not.toContain("<!--anki:Xg-->");
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.unlinked).toEqual([]);
        expect(count(vault, "\nx")).toBe(1);
        expect(sharp.deck).toBe("C#");
        expect(changeDecks(fake)).toEqual([]);
    });

    test("S3b: a card an older import put into C?'s owned note is never pulled again from C#: it is listed already-in-vault", async () => {
        const { fake, vault, runner } = setup(
            { [C]: "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n" },
            { ankiLinkedDecks: ["flashcards/C", "flashcards/C-2"] },
        );
        fake.addFakeNote({ deck: "C?", fields: { Front: "q", Back: "a" } });
        expect((await runner.syncNow()).errors).toEqual([]);
        // As an import before the shared deck map could leave it: C#'s card in C?'s note
        vault.texts.set(C, `${vault.texts.get(C)}\nx::y\n<!--anki:Xg-->\n`);
        const sharp = fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect([...vault.texts.keys()]).toEqual([C]);
        expect(count(vault, "x::y")).toBe(1);
        expect(reasons(report.unlinked)).toContain("already-in-vault");
        expect(sharp.deck).toBe("C#");
        expect(changeDecks(fake)).toEqual([]);
    });

    test("S4: a deck note the user renamed in its folder keeps getting its deck's cards (importer and sync agree)", async () => {
        const moved = `${IMPORTED}/Spanish/My Spanish.md`;
        const text = `#flashcards/Spanish\n${owner("Spanish")}\n\nhola::hello\n<!--anki:g1-->\n`;
        const host = new FakeHost();
        host.texts.set(moved, text);
        await importInto(host, [pkgNote("g2", "Spanish", "adios", "bye")]);
        expect([...host.texts.keys()]).toEqual([moved]);
        const { fake, vault, runner } = setup({ [moved]: text });
        fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "g1" },
        });
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "bye" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(1);
        expect([...vault.texts.keys()]).toEqual([moved]);
        expect(vault.texts.get(moved)).toContain("adios");
    });

    test("D3: an import of C# alone never takes an older note holding C?'s card; after sync, import and sync give C# the same note", async () => {
        const older = "#flashcards/C\n\nq::a\n<!--anki:g1-->\n";
        const { fake, vault, runner } = setup(
            { [C]: older },
            { ankiLinkedDecks: ["flashcards/C", "flashcards/C-2"] },
        );
        // Before any sync: the package cannot show whose the note is, so C# waits
        const held = await importInto(vault, [pkgNote("x1", "C#", "x", "y")]);
        expect(held.held.map((entry) => entry.deck)).toEqual(["C#"]);
        expect(vault.texts.get(C)).toBe(older);
        fake.addFakeNote({ deck: "C?", fields: { Front: "q", Back: "a", "FS id": "g1" } });
        fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        expect((await runner.syncNow()).errors).toEqual([]);
        const sharp = `${IMPORTED}/C- 2/C- 2.md`;
        expect(vault.texts.get(C)?.split("\n")[1]).toBe(owner("C?"));
        expect(vault.texts.get(sharp)?.split("\n").slice(0, 2)).toEqual([
            "#flashcards/C-2",
            owner("C#"),
        ]);
        const after = await importInto(vault, [pkgNote("x2", "C#", "w", "v")]);
        expect(after.notePaths).toEqual([sharp]);
        expect(vault.texts.get(C)).not.toContain("w\n");
    });

    // ChatGPT's reproductions (audit-recheck-sync-import, audit-storage-recheck-identity)

    test("two colliding deck names imported into separate notes relink without duplicate pull-adds", async () => {
        const { fake, vault, runner, store, over } = setup({}, { ankiLinkedDecks: ["flashcards"] });
        const imported = await importInto(vault, [
            pkgNote("g-one", "C#", "one", "Answer"),
            pkgNote("g-two", "C?", "two", "Answer"),
        ]);
        expect(new Set(imported.notePaths).size).toBe(2);
        over.ankiLinkedDecks = [...vault.texts.values()].map((text) =>
            text.split("\n")[0].replace(/^#/, ""),
        );
        const first = fake.addFakeNote({ deck: "C#", fields: { Front: "one", Back: "Answer" } });
        const second = fake.addFakeNote({ deck: "C?", fields: { Front: "two", Back: "Answer" } });
        const report = await runner.syncNow();
        const state = await store.load("User 1");
        expect(report.errors).toEqual([]);
        expect(report.pulled).toBe(0);
        expect([state.links["g-one"]?.noteId, state.links["g-two"]?.noteId]).toEqual([
            first.noteId,
            second.noteId,
        ]);
        expect(count(vault, "<!--anki:")).toBe(2);
    });

    test("adding a colliding deck to the next package keeps the original deck's note", async () => {
        const host = new FakeHost();
        const note = (guid: string, deck: string) => pkgNote(guid, deck, guid, "Answer");
        const first = await importInto(host, [note("old-question", "C?")], "Imports");
        const originalPath = first.notePaths[0];
        expect(host.texts.get(originalPath)?.split("\n")[1]).toBe(owner("C?"));
        const second = await importInto(
            host,
            [note("old-question", "C?"), note("new-question", "C?"), note("other-question", "C#")],
            "Imports",
        );
        expect(second).toMatchObject({ cards: 2, decks: 2, duplicates: 1, refusedDecks: [] });
        expect(host.texts.get(originalPath)).toContain("new-question");
        expect(host.texts.size).toBe(2);
        expect(
            [...host.texts.values()].filter((text) => text.split("\n")[1] === owner("C?")),
        ).toHaveLength(1);
    });

    test("a separately imported child belongs under its existing marked parent deck", async () => {
        const host = new FakeHost();
        const note = (guid: string, deck: string) => pkgNote(guid, deck, guid, "Answer");
        const first = await importInto(host, [note("parent-question", "Spanish")], "Imports");
        expect(host.texts.get(first.notePaths[0])?.split("\n").slice(0, 2)).toEqual([
            "#flashcards/Spanish",
            owner("Spanish"),
        ]);
        const child = await importInto(host, [note("child-question", "Spanish::Verbs")], "Imports");
        expect(child).toMatchObject({ cards: 1, decks: 1, refusedDecks: [] });
        expect(host.texts.get(child.notePaths[0])?.split("\n")[0]).toBe(
            "#flashcards/Spanish/Verbs",
        );
    });
});

describe("SyncRunner: which deck a card is in, and moves", () => {
    const MED = "Flashcards/Imported/Medicine/Medicine.md";
    const owner = (deck: string): string => formatDeckLine({ kind: "owner", deck });
    const linked = { ankiLinkedDecks: ["flashcards/Medicine", "flashcards/Biology"] };
    const changeDecks = (fake: FakeAnki) =>
        fake.calls.filter((call) => call.action === "changeDeck");
    const adds = (fake: FakeAnki) =>
        fake.calls.filter((call) => call.action === "addNote" || call.action === "addNotes");
    const wholeNote = (report: { unlinked: planModule.SyncAction[] }) =>
        report.unlinked.filter(
            (action) => action.kind === "unlinked" && action.reason === "whole-note-move",
        );
    const cardsText = (n: number): string =>
        Array.from(
            { length: n },
            (_, i) => `organ ${i}::part ${i}\n${formatGuidComment(`m${i}`)}\n`,
        ).join("\n");
    /** The owned note Medicine.md with `n` cards, all linked by a first pass. */
    async function linkedMedicine(n: number) {
        const ctx = setup(
            { [MED]: `#flashcards/Medicine\n${owner("Medicine")}\n\n${cardsText(n)}` },
            linked,
        );
        ctx.fake.decks.add("Biology");
        const notes = Array.from({ length: n }, (_, i) =>
            ctx.fake.addFakeNote({
                deck: "Medicine",
                fields: { Front: `organ ${i}`, Back: `part ${i}`, "FS id": `m${i}` },
            }),
        );
        const first = await ctx.runner.syncNow();
        expect(first.errors).toEqual([]);
        expect(Object.keys((await ctx.store.load("User 1")).links)).toHaveLength(n);
        ctx.fake.calls.length = 0;
        return { ...ctx, notes };
    }

    test("ankiDeckResolver: the owner's deck for owned and extra notes, null for every other outcome (C14)", () => {
        const result = (path: string, outcome: NoteOutcome, deck?: string): NoteResult => ({
            path,
            outcome,
            ...(deck === undefined ? {} : { deck }),
            candidates: [],
            evidenceDecks: [],
            hintDecks: [],
        });
        const map: DeckMap = {
            notes: new Map(
                [
                    result("o.md", "owned", "Medicine"),
                    result("e.md", "extra", "Medicine"),
                    result("u.md", "unresolved", "Medicne"),
                    result("h.md", "unresolved"),
                    result("m.md", "mixed"),
                    result("c.md", "conflict", "Medicine"),
                    result("n.md", "none"),
                    result("i.md", "ignored"),
                ].map((entry) => [entry.path, entry]),
            ),
            decks: new Map(),
            stamps: [],
        };
        const deckOfNote = ankiDeckResolver(map);
        expect(deckOfNote("o.md")).toBe("Medicine");
        expect(deckOfNote("e.md")).toBe("Medicine");
        for (const path of ["u.md", "h.md", "m.md", "c.md", "n.md", "i.md", "elsewhere.md"])
            expect(deckOfNote(path)).toBeNull();
    });

    test("a card in a held older note is never offered Send to Anki: listed under Not synced (C14, S1)", async () => {
        const C = "Flashcards/Imported/C-/C-.md";
        const { fake, runner } = setup(
            { [C]: "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n\nnew::card\n" },
            { ankiLinkedDecks: ["flashcards/C"] },
        );
        fake.addFakeNote({ deck: "C?", fields: { Front: "q", Back: "a" } });
        fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(adds(fake)).toEqual([]);
        expect(
            report.unlinked.filter((a) => a.kind === "unlinked" && a.reason === "needs-linking"),
        ).toEqual([]);
        expect(report.notSyncedCards).toEqual([
            { path: C, line: 2, guid: "Abc", reason: "no-single-deck" },
            { path: C, line: 5, reason: "no-single-deck" },
        ]);
    });

    test("a retag moves nothing", async () => {
        const { fake, vault, runner } = await linkedMedicine(3);
        vault.texts.set(
            MED,
            vault.texts.get(MED).replace("#flashcards/Medicine", "#flashcards/Biology"),
        );
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(changeDecks(fake)).toEqual([]);
        expect(wholeNote(report)).toEqual([]);
    });

    test("a deck line edited to another existing deck lists the move and moves nothing until confirmed", async () => {
        const { fake, vault, runner, notes } = await linkedMedicine(3);
        vault.texts.set(MED, vault.texts.get(MED).replace(owner("Medicine"), owner("Biology")));
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(changeDecks(fake)).toEqual([]);
        expect(notes.map((note) => note.deck)).toEqual(["Medicine", "Medicine", "Medicine"]);
        expect(wholeNote(report)).toEqual([
            {
                kind: "unlinked",
                reason: "whole-note-move",
                path: MED,
                ownerDeck: "Biology",
                cards: [
                    { guid: "m0", deck: "Medicine" },
                    { guid: "m1", deck: "Medicine" },
                    { guid: "m2", deck: "Medicine" },
                ],
            },
        ]);
    });

    test("a typo in the deck line moves nothing (deck-not-in-anki)", async () => {
        const { fake, vault, runner, notes } = await linkedMedicine(3);
        notes[0].deck = "Biology";
        vault.texts.set(
            MED,
            `${vault.texts.get(MED).replace(owner("Medicine"), owner("Medicne"))}\nnew::card\n`,
        );
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(changeDecks(fake)).toEqual([]);
        expect(adds(fake)).toEqual([]);
        expect(wholeNote(report)).toEqual([]);
        expect(fake.decks.has("Medicne")).toBe(false);
    });

    test("new hand-written cards in a non-owned note are listed under Not synced", async () => {
        const mixed = "Notes/mixed.md";
        const { fake, runner } = setup(
            {
                [mixed]: `#flashcards/Medicine\n${formatDeckLine({ kind: "mixed" })}\n\nnew::card\n`,
            },
            linked,
        );
        fake.decks.add("Medicine");
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(adds(fake)).toEqual([]);
        expect(report.pushed).toBe(0);
        expect(report.notSyncedCards).toEqual([{ path: mixed, line: 3, reason: "no-single-deck" }]);
    });

    test("the leeches sequence: 5 cards moved to Archive, leave them, sync three times: listed once, never moved", async () => {
        const { fake, vault, runner, store, notes } = await linkedMedicine(8);
        const text = vault.texts.get(MED);
        for (const note of notes.slice(0, 5)) note.deck = "Archive";
        fake.decks.add("Archive");
        const listed = await runner.syncNow();
        expect(listed.errors).toEqual([]);
        expect(changeDecks(fake)).toEqual([]);
        expect(wholeNote(listed)).toHaveLength(1);
        // "Leave these cards where they are" (the button is Task 9's): the accepted deck on each record
        const state = await store.load("User 1");
        for (const guid of ["m0", "m1", "m2", "m3", "m4"])
            state.links[guid].acceptedDeck = "Archive";
        await store.save(state);
        for (let pass = 0; pass < 3; pass++) {
            const report = await runner.syncNow();
            expect(report.errors).toEqual([]);
            expect(wholeNote(report)).toEqual([]);
            expect(report.movedBack).toEqual([]);
        }
        expect(changeDecks(fake)).toEqual([]);
        expect(notes.map((note) => note.deck)).toEqual([
            ...Array<string>(5).fill("Archive"),
            "Medicine",
            "Medicine",
            "Medicine",
        ]);
        // Owned throughout: its deck line is never changed, and the accepted decks are kept
        expect(vault.texts.get(MED)).toBe(text);
        const kept = await store.load("User 1");
        expect(["m0", "m1", "m2", "m3", "m4"].map((guid) => kept.links[guid].acceptedDeck)).toEqual(
            Array(5).fill("Archive"),
        );
    });

    describe("Fix round 1: the owner's deck is read for twins", () => {
        const bio = { ankiLinkedDecks: ["flashcards/Biology"] };
        /** The Anki note the card with this front is linked to. */
        const linkedNoteOf = async (
            store: SyncStateStore,
            text: string | undefined,
            front: string,
        ): Promise<number | undefined> =>
            (await store.load("User 1")).links[guidIn(text, front)]?.noteId;

        test("a new card in an owned note tagged to another deck is linked to its twin in the owner's deck, not added again", async () => {
            const { fake, vault, runner, store } = setup(
                { [MED]: `#flashcards/Biology\n${owner("Medicine")}\n\nheart::pump\n` },
                bio,
            );
            fake.decks.add("Biology");
            const twin = fake.addFakeNote({
                deck: "Medicine",
                fields: { Front: "heart", Back: "pump" },
            });
            const report = await runner.syncNow();
            expect(report.errors).toEqual([]);
            expect(adds(fake)).toEqual([]);
            expect(await linkedNoteOf(store, vault.texts.get(MED), "heart::pump")).toBe(
                twin.noteId,
            );
            expect(fake.notes.size).toBe(1);
        });

        test("the twin may be in a subdeck of the owner's deck", async () => {
            const { fake, vault, runner, store } = setup(
                { [MED]: `#flashcards/Biology\n${owner("Medicine")}\n\nheart::pump\n` },
                bio,
            );
            fake.decks.add("Biology");
            fake.decks.add("Medicine");
            const twin = fake.addFakeNote({
                deck: "Medicine::Cardiology",
                fields: { Front: "heart", Back: "pump" },
            });
            const report = await runner.syncNow();
            expect(report.errors).toEqual([]);
            expect(adds(fake)).toEqual([]);
            expect(await linkedNoteOf(store, vault.texts.get(MED), "heart::pump")).toBe(
                twin.noteId,
            );
            expect(twin.deck).toBe("Medicine::Cardiology");
            expect(changeDecks(fake)).toEqual([]);
        });

        test("an extra note's twin is found in its owner's deck, and the deck's new cards go only into the owner note", async () => {
            const more = "Notes/more medicine.md";
            const extraText = `#flashcards/Biology\n${formatDeckLine({ kind: "extra", deck: "Medicine" })}\n\nlung::breathe\n`;
            const { fake, vault, runner, store } = setup(
                {
                    [MED]: `#flashcards/Biology\n${owner("Medicine")}\n\nheart::pump\n${formatGuidComment("m0")}\n`,
                    [more]: extraText,
                },
                bio,
            );
            fake.decks.add("Biology");
            fake.addFakeNote({
                deck: "Medicine",
                fields: { Front: "heart", Back: "pump", "FS id": "m0" },
            });
            const twin = fake.addFakeNote({
                deck: "Medicine",
                fields: { Front: "lung", Back: "breathe" },
            });
            fake.addFakeNote({ deck: "Medicine", fields: { Front: "kidney", Back: "filter" } });
            const report = await runner.syncNow();
            expect(report.errors).toEqual([]);
            expect(adds(fake)).toEqual([]);
            expect(await linkedNoteOf(store, vault.texts.get(more), "lung::breathe")).toBe(
                twin.noteId,
            );
            expect(report.pulled).toBe(1);
            expect(vault.texts.get(MED)).toContain("kidney");
            expect(vault.texts.get(more)).not.toContain("kidney");
            expect(vault.texts.size).toBe(2);
        });

        test("a deck read only for an extra note's twins is never pulled from when its owner note is not synced", async () => {
            const more = "Notes/more medicine.md";
            const { fake, vault, runner, store } = setup(
                {
                    // The owner note's tag is not a linked deck: its cards are not synced
                    [MED]: `#flashcards/Medicine\n${owner("Medicine")}\n\nheart::pump\n`,
                    [more]: `#flashcards/Biology\n${formatDeckLine({ kind: "extra", deck: "Medicine" })}\n\nlung::breathe\n`,
                },
                bio,
            );
            fake.decks.add("Biology");
            const twin = fake.addFakeNote({
                deck: "Medicine",
                fields: { Front: "lung", Back: "breathe" },
            });
            fake.addFakeNote({ deck: "Medicine", fields: { Front: "kidney", Back: "filter" } });
            fake.addFakeNote({
                deck: "Medicine",
                fields: { Front: "liver", Back: "clean", "FS id": "elsewhere" },
            });
            const report = await runner.syncNow();
            expect(report.errors).toEqual([]);
            expect(adds(fake)).toEqual([]);
            expect(await linkedNoteOf(store, vault.texts.get(more), "lung::breathe")).toBe(
                twin.noteId,
            );
            expect(report.pulled).toBe(0);
            expect(report.previews).toEqual([]);
            expect(report.unlinked).toEqual([]);
            expect([...vault.texts.values()].join("\n")).not.toContain("kidney");
        });

        test("a deck note at a non-ASCII path (NFD, as macOS keeps it) gets its owner's deck, not its tag's", async () => {
            const path = "Anki/Español/Español.md".normalize("NFD");
            const { fake, runner } = setup(
                { [path]: `#flashcards/Biology\n${owner("Español")}\n\nperro::dog\n` },
                bio,
            );
            fake.decks.add("Biology");
            fake.decks.add("Español");
            const report = await runner.syncNow();
            expect(report.errors).toEqual([]);
            const added = adds(fake).map(
                (call) => (call.params as { note: { deckName: string } }).note.deckName,
            );
            expect(added).toEqual(["Español"]);
        });
    });
});

describe("SyncRunner: Fix by hand for deck notes (the panel's choices)", () => {
    const IMPORTED = "Flashcards/Imported";
    const C = `${IMPORTED}/C-/C-.md`;
    const owner = (deck: string): string => formatDeckLine({ kind: "owner", deck });
    const MIXED = formatDeckLine({ kind: "mixed" });
    const BODY = "\nq1::a1\n<!--anki:g1-->\n\nq2::a2\n<!--anki:g2-->\n\nq3::a3\n<!--anki:g3-->\n";
    const changeDecks = (fake: FakeAnki) =>
        fake.calls.filter((call) => call.action === "changeDeck");
    const reasonOf = (action: planModule.SyncAction) =>
        action.kind === "unlinked" ? action.reason : action.kind;

    /** An older note whose cards are in C# (two) and C? (one), told by their FS ids: listed as mixed. */
    function mixedOlder() {
        const env = setup({ [C]: `#flashcards/C${BODY}` }, { ankiLinkedDecks: ["flashcards/C"] });
        const notes = [
            env.fake.addFakeNote({
                deck: "C#",
                fields: { Front: "q1", Back: "a1", "FS id": "g1" },
            }),
            env.fake.addFakeNote({
                deck: "C#",
                fields: { Front: "q2", Back: "a2", "FS id": "g2" },
            }),
            env.fake.addFakeNote({
                deck: "C?",
                fields: { Front: "q3", Back: "a3", "FS id": "g3" },
            }),
        ];
        return { ...env, notes };
    }

    test("a note the deck map holds is listed: its card count, and each deck with its card count", async () => {
        const { runner, fake } = mixedOlder();
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(report.deckNotes).toEqual([
            {
                kind: "deck-note",
                path: C,
                outcome: "mixed",
                reason: "several-decks",
                line: null,
                tagLine: true,
                cards: [
                    { guid: "g1", decks: ["C#"] },
                    { guid: "g2", decks: ["C#"] },
                    { guid: "g3", decks: ["C?"] },
                ],
                decks: [
                    { deck: "C#", cards: 2, owned: false },
                    { deck: "C?", cards: 1, owned: false },
                ],
                hints: [],
                others: [],
            },
        ]);
        expect(changeDecks(fake)).toEqual([]);
    });

    test("this-deck writes the owner line, moves C?'s card to C#, the entry goes, and the next pass owns the note", async () => {
        const { runner, vault, fake, notes } = mixedOlder();
        const report = await runner.syncNow();
        await runner.resolve(report.deckNotes[0], "this-deck:C#");
        expect(vault.texts.get(C)).toBe(`#flashcards/C\n${owner("C#")}${BODY}`);
        expect(runner.lastReport?.deckNotes).toEqual([]);
        expect(notes.map((note) => note.deck)).toEqual(["C#", "C#", "C#"]);
        expect(changeDecks(fake)).toHaveLength(1);
        const next = await runner.syncNow();
        expect(next.errors).toEqual([]);
        expect(next.deckNotes).toEqual([]);
    });

    test("mixed writes the mixed line; the note is not listed again", async () => {
        const { runner, vault } = mixedOlder();
        const report = await runner.syncNow();
        await runner.resolve(report.deckNotes[0], "mixed");
        expect(vault.texts.get(C)).toBe(`#flashcards/C\n${MIXED}${BODY}`);
        for (let pass = 0; pass < 2; pass++) {
            const next = await runner.syncNow();
            expect(next.errors).toEqual([]);
            expect(next.deckNotes).toEqual([]);
        }
    });

    test("two notes saying they are one deck's are each listed with the other", async () => {
        const other = `${IMPORTED}/Other/Other.md`;
        const { runner, fake } = setup(
            {
                [C]: `#flashcards/C\n${owner("C#")}\n\nq1::a1\n`,
                [other]: `#flashcards/Other\n${owner("C#")}\n\nq2::a2\n`,
            },
            { ankiLinkedDecks: ["flashcards/C"] },
        );
        fake.decks.add("C#");
        const report = await runner.syncNow();
        expect(report.deckNotes).toEqual([
            expect.objectContaining({ path: C, outcome: "conflict", others: [other] }),
            expect.objectContaining({ path: other, outcome: "conflict", others: [C] }),
        ]);
    });

    test("move-to-owner moves the listed cards back to the owner's deck", async () => {
        const MED = `${IMPORTED}/Medicine/Medicine.md`;
        const cards = Array.from(
            { length: 4 },
            (_, i) => `organ ${i}::part ${i}\n${formatGuidComment(`m${i}`)}\n`,
        ).join("\n");
        const { runner, fake } = setup(
            { [MED]: `#flashcards/Medicine\n${owner("Medicine")}\n\n${cards}` },
            { ankiLinkedDecks: ["flashcards/Medicine"] },
        );
        const notes = Array.from({ length: 4 }, (_, i) =>
            fake.addFakeNote({
                deck: "Medicine",
                fields: { Front: `organ ${i}`, Back: `part ${i}`, "FS id": `m${i}` },
            }),
        );
        expect((await runner.syncNow()).errors).toEqual([]);
        for (const note of notes) note.deck = "Archive";
        fake.decks.add("Archive");
        const listed = await runner.syncNow();
        const move = listed.unlinked.find((action) => reasonOf(action) === "whole-note-move");
        expect(move).toBeDefined();
        expect(changeDecks(fake)).toEqual([]);
        await runner.resolve(move, "move-to-owner");
        expect(notes.map((note) => note.deck)).toEqual(Array(4).fill("Medicine"));
        const next = await runner.syncNow();
        expect(next.errors).toEqual([]);
        expect(next.unlinked).toEqual([]);
    });

    test("ruling 1: this-deck moves the confirmed cards in the same action; the next pass lists nothing for the note", async () => {
        const spanish = `${IMPORTED}/Spanish/Spanish.md`;
        const body = Array.from(
            { length: 5 },
            (_, i) => `\nword ${i}::meaning ${i}\n${formatGuidComment(`s${i}`)}\n`,
        ).join("");
        const { runner, vault, fake } = setup(
            { [spanish]: `#flashcards/Spanish${body}` },
            { ankiLinkedDecks: ["flashcards/Spanish"] },
        );
        fake.decks.add("Spanish");
        const notes = Array.from({ length: 5 }, (_, i) =>
            fake.addFakeNote({
                deck: "Español",
                fields: { Front: `word ${i}`, Back: `meaning ${i}`, "FS id": `s${i}` },
            }),
        );
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(changeDecks(fake)).toEqual([]);
        const listed = report.deckNotes.find((entry) => entry.kind === "deck-note");
        expect(listed).toMatchObject({ path: spanish, reason: "other-deck" });
        await runner.resolve(listed, "this-deck:Spanish");
        expect(vault.texts.get(spanish)).toBe(`#flashcards/Spanish\n${owner("Spanish")}${body}`);
        expect(notes.map((note) => note.deck)).toEqual(Array(5).fill("Spanish"));
        const next = await runner.syncNow();
        expect(next.errors).toEqual([]);
        expect(next.deckNotes).toEqual([]);
        expect(next.unlinked).toEqual([]);
        expect(next.movedBack).toEqual([]);
    });

    test("ruling 3: a whole-note move into a deck that has a note offers that deck as extra, and extra settles it", async () => {
        const MED = `${IMPORTED}/Medicine/Medicine.md`;
        const archive = `${IMPORTED}/Archive/Archive.md`;
        const cards = Array.from(
            { length: 4 },
            (_, i) => `organ ${i}::part ${i}\n${formatGuidComment(`m${i}`)}\n`,
        ).join("\n");
        const { runner, vault, fake } = setup(
            {
                [MED]: `#flashcards/Medicine\n${owner("Medicine")}\n\n${cards}`,
                [archive]: `#flashcards/Archive\n${owner("Archive")}\n`,
            },
            { ankiLinkedDecks: ["flashcards/Medicine"] },
        );
        fake.decks.add("Archive");
        const notes = Array.from({ length: 4 }, (_, i) =>
            fake.addFakeNote({
                deck: "Medicine",
                fields: { Front: `organ ${i}`, Back: `part ${i}`, "FS id": `m${i}` },
            }),
        );
        expect((await runner.syncNow()).errors).toEqual([]);
        for (const note of notes) note.deck = "Archive";
        const listed = await runner.syncNow();
        const move = listed.unlinked.find((action) => reasonOf(action) === "whole-note-move");
        expect(move).toMatchObject({ owned: ["Archive"] });
        await expect(runner.resolve(move, "make-note-deck:Archive")).rejects.toThrow();
        await runner.resolve(move, "extra:Archive");
        expect(vault.texts.get(MED)?.split("\n")[1]).toBe("<!--anki-deck-extra:Archive-->");
        const next = await runner.syncNow();
        expect(next.errors).toEqual([]);
        expect(next.unlinked).toEqual([]);
        expect(next.deckNotes).toEqual([]);
        expect(changeDecks(fake)).toEqual([]);
    });

    test("fix round 1: a deck two notes claim counts as owned: extra is offered and this-deck is refused", async () => {
        const X = `${IMPORTED}/X/X.md`;
        const a = `${IMPORTED}/A/A.md`;
        const b = `${IMPORTED}/B/B.md`;
        const older = "#flashcards/X\n\nq::a\n<!--anki:x1-->\n";
        const { runner, vault, fake } = setup(
            {
                [X]: older,
                [a]: `#flashcards/A\n${owner("X")}\n`,
                [b]: `#flashcards/B\n${owner("X")}\n`,
            },
            { ankiLinkedDecks: ["flashcards/X"] },
        );
        fake.addFakeNote({ deck: "X", fields: { Front: "q", Back: "a", "FS id": "x1" } });
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        const entry = report.deckNotes.find(
            (one) => one.kind === "deck-note" && one.path === X,
        ) as DeckNoteEntry;
        expect(entry.decks).toEqual([{ deck: "X", cards: 1, owned: true }]);
        expect(choicesFor(entry)).toContain("extra:X");
        expect(choicesFor(entry)).not.toContain("this-deck:X");
        // A stale entry that offered it: refused at choice time, nothing written
        const stale: DeckNoteEntry = { ...entry, decks: [{ deck: "X", cards: 1, owned: false }] };
        await expect(runner.resolve(stale, "this-deck:X")).rejects.toThrow(/has a note already/);
        expect(vault.texts.get(X)).toBe(older);
    });

    describe("a released deck", () => {
        const biology = `${IMPORTED}/Biology/Biology.md`;
        const mixed = `#flashcards/Science\n${MIXED}\n\ncell::unit of life\n<!--anki:g1-->\n\natom::smallest unit\n<!--anki:g2-->\n`;
        function released() {
            const env = setup({ [biology]: mixed }, { ankiLinkedDecks: ["flashcards/Biology"] });
            const cell = env.fake.addFakeNote({
                deck: "Biology",
                fields: { Front: "cell", Back: "unit of life", "FS id": "" },
            });
            const edited = env.fake.addFakeNote({
                deck: "Biology",
                fields: { Front: "atom", Back: "tiny particle", "FS id": "" },
            });
            const mitosis = env.fake.addFakeNote({
                deck: "Biology",
                fields: { Front: "mitosis", Back: "cell division", "FS id": "" },
            });
            return { ...env, cell, edited, mitosis };
        }

        test("add-preview adds the previewed notes into the deck's note now; the deck stops previewing", async () => {
            const { runner, vault, fake, edited, mitosis } = released();
            const report = await runner.syncNow();
            expect(report.previews).toHaveLength(1);
            // An older note that appeared since the pass: the deck map would stamp it, the choice does not
            const spanish = `${IMPORTED}/Spanish/Spanish.md`;
            const older = "#flashcards/Spanish\n\nhola::hello\n<!--anki:a1-->\n";
            vault.texts.set(spanish, older);
            fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
            await runner.resolve(report.previews[0], "add-preview");
            expect(vault.texts.get(spanish)).toBe(older);
            vault.texts.delete(spanish);
            expect(runner.lastReport?.previews).toEqual([]);
            const own = [...vault.texts.keys()].find(
                (path) => path !== biology && path !== spanish,
            );
            expect(vault.texts.get(own)?.split("\n")[1]).toBe(owner("Biology"));
            expect(vault.texts.get(own)).toContain("mitosis");
            expect(vault.texts.get(own)).toContain("tiny particle");
            expect(vault.texts.get(biology)).toBe(mixed);
            // Linked: their FS ids are the new cards' guids
            expect(edited.fields["FS id"]).not.toBe("");
            expect(mitosis.fields["FS id"]).not.toBe("");
            expect(changeDecks(fake)).toEqual([]);
            const next = await runner.syncNow();
            expect(next.errors).toEqual([]);
            expect(next.previews).toEqual([]);
            expect(next.pulled).toBe(0);
        });

        test("link-existing links the vault card to the Anki note and adds nothing", async () => {
            // The card is in a linked deck's note; its twin is a new Anki note in another deck
            const text = `#flashcards/Biology\n${MIXED}\n\ncell::unit of life\n<!--anki:g1-->\n`;
            const { runner, vault, fake, store } = setup(
                { [biology]: text },
                { ankiLinkedDecks: ["flashcards/Biology", "flashcards/Cells"] },
            );
            const cell = fake.addFakeNote({
                deck: "Cells",
                fields: { Front: "cell", Back: "unit of life", "FS id": "" },
            });
            const report = await runner.syncNow();
            expect(report.errors).toEqual([]);
            const listed = report.unlinked.find(
                (action) => reasonOf(action) === "already-in-vault",
            );
            expect(listed).toMatchObject({ path: biology, card: { guid: "g1" } });
            await runner.resolve(listed, "link-existing");
            expect(vault.texts.get(biology)).toBe(text);
            expect(cell.fields["FS id"]).toBe("g1");
            expect((await store.load("User 1")).links.g1?.noteId).toBe(cell.noteId);
            expect(
                fake.calls.filter(
                    (call) => call.action === "addNote" || call.action === "addNotes",
                ),
            ).toEqual([]);
            const next = await runner.syncNow();
            expect(next.errors).toEqual([]);
            expect(
                next.unlinked.filter((action) => reasonOf(action) === "already-in-vault"),
            ).toEqual([]);
            expect(changeDecks(fake)).toEqual([]);
            expect(vault.texts.size).toBe(1);
        });
    });
});

describe("Send to Anki for many cards", () => {
    /** A note of `n` imported cards (each with a guid) that Anki does not hold: each is listed needs-linking. */
    const imported = (n: number): string =>
        `#flashcards/Spanish\n\n${Array.from(
            { length: n },
            (_, at) => `q${at}::a${at}\n${formatGuidComment(`g${at}`)}`,
        ).join("\n\n")}\n`;

    /** Every card in Anki once, linked, with no add left pending: no duplicate and no orphan on either side. */
    async function expectOnePerCard(env: ReturnType<typeof setup>, n: number): Promise<void> {
        const fsIds = [...env.fake.notes.values()].map((note) => note.fields["FS id"]);
        expect(fsIds.sort()).toEqual(Array.from({ length: n }, (_, at) => `g${at}`).sort());
        const state = await env.store.load("User 1");
        expect(Object.keys(state.links).sort()).toEqual([...fsIds].sort());
        for (const [guid, link] of Object.entries(state.links))
            expect(env.fake.notes.get(link.noteId)?.fields["FS id"]).toBe(guid);
        expect(state.pendingAdds).toEqual({});
    }

    test("120 cards are written to Anki in 3 requests of addNote, not one request per card", async () => {
        const env = setup({ [A]: imported(120) });
        const report = await env.runner.syncNow();
        expect(report.unlinked).toHaveLength(120);
        env.fake.requests.length = 0;
        const failed = await env.runner.resolveAll(report.unlinked, "send-to-anki");
        expect(failed).toEqual([]);
        expect(env.fake.requests.filter((action) => action === "multi")).toHaveLength(3);
        expect(env.fake.requests).not.toContain("addNote");
        // A handful of requests per batch (connection, note types, decks, the notes, their read back), not per card
        expect(env.fake.requests.length).toBeLessThanOrEqual(3 * 8 + 2);
        await expectOnePerCard(env, 120);
        const next = await env.runner.syncNow();
        expect(next).toMatchObject({ unlinked: [], errors: [], pushed: 0 });
    });

    test("a card Anki refuses fails alone, with Anki's words; the others are linked", async () => {
        const env = setup({ [A]: imported(60) });
        const report = await env.runner.syncNow();
        const addNote = env.fake.handlers.get("addNote");
        if (addNote === undefined) throw new Error("no addNote");
        env.fake.on("addNote", (p) => {
            if ((p.note as { fields: Record<string, string> }).fields.Front === "q7")
                throw new Error("cannot create note because it is empty");
            return addNote(p);
        });
        const failed = await env.runner.resolveAll(report.unlinked, "send-to-anki");
        const g7 = report.unlinked.find(
            (action) =>
                action.kind === "unlinked" && "card" in action && action.card?.guid === "g7",
        );
        expect(failed.map(({ action, error }) => [action, error.message])).toEqual([
            [g7, "cannot create note because it is empty"],
        ]);
        const state = await env.store.load("User 1");
        expect(Object.keys(state.links)).toHaveLength(59);
        expect(state.links.g7).toBeUndefined();
        expect(state.pendingAdds).toEqual({});
        expect(env.fake.notes.size).toBe(59);
    });

    /** Imported cards where every fifth back reads back from Anki as other Markdown (`==x==` comes back as `x`). */
    const roundTrips = (n: number): string =>
        `#flashcards/Spanish\n\n${Array.from(
            { length: n },
            (_, at) =>
                `q${at}::${at % 5 === 0 ? `==a${at}==` : `a${at}`}\n${formatGuidComment(`g${at}`)}`,
        ).join("\n\n")}\n`;

    test.each([
        ["the request in flight gets no reply", true],
        ["the request in flight is answered", false],
    ])(
        "Anki killed at any point of a Send to Anki of 60 cards (%s): the next passes link quietly, each card in Anki once",
        async (_, killMidRequest) => {
            // How many actions Anki answers in an uncut Send to Anki
            const clean = setup({ [A]: roundTrips(60) });
            const listed = await clean.runner.syncNow();
            const from = clean.fake.calls.length;
            await clean.runner.resolveAll(listed.unlinked, "send-to-anki");
            const total = clean.fake.calls.length - from;
            expect(total).toBeGreaterThan(60);

            for (let k = 1; k <= total; k++) {
                const env = setup({ [A]: roundTrips(60) });
                const report = await env.runner.syncNow();
                env.fake.killMidRequest = killMidRequest;
                let calls = 0;
                for (const [action, handler] of [...env.fake.handlers])
                    env.fake.on(action, (params) => {
                        const result = handler(params);
                        if (++calls === k) env.fake.closed = true;
                        return result;
                    });
                const failed = await env.runner.resolveAll(report.unlinked, "send-to-anki");
                expect({ k, closed: env.fake.closed }).toEqual({ k, closed: true });
                // A card that failed is not linked; one whose note may be in Anki stays pending, so the next pass
                // links it quietly instead of listing a conflict
                const cut = await env.store.load("User 1");
                const inAnki = new Set(
                    [...env.fake.notes.values()].map((note) => note.fields["FS id"]),
                );
                for (const { action } of failed) {
                    const guid = (action as { card: { guid: string } }).card.guid;
                    expect({ k, guid, linked: guid in cut.links }).toEqual({
                        k,
                        guid,
                        linked: false,
                    });
                    if (inAnki.has(guid))
                        expect({ k, guid, pending: guid in cut.pendingAdds }).toEqual({
                            k,
                            guid,
                            pending: true,
                        });
                }

                // Anki back (relaunched): a pass, then Send to Anki for what it still lists, then a last pass
                env.fake.closed = false;
                env.fake.killMidRequest = false;
                const again = await env.runner.syncNow();
                expect({ k, errors: again.errors, conflicts: again.conflicts }).toEqual({
                    k,
                    errors: [],
                    conflicts: [],
                });
                const still = again.unlinked.filter(
                    (action) => action.kind === "unlinked" && action.reason === "needs-linking",
                );
                expect(await env.runner.resolveAll(still, "send-to-anki")).toEqual([]);
                const last = await env.runner.syncNow();
                expect({
                    k,
                    unlinked: last.unlinked,
                    errors: last.errors,
                    conflicts: last.conflicts,
                }).toEqual({
                    k,
                    unlinked: [],
                    errors: [],
                    conflicts: [],
                });
                await expectOnePerCard(env, 60);
            }
        },
    );

    test("the cards of a batch are saved as pending before Anki is written", async () => {
        const env = setup({ [A]: imported(60) });
        const report = await env.runner.syncNow();
        const saved: string[][] = [];
        const save = env.store.save.bind(env.store);
        env.store.save = async (state) => {
            saved.push(Object.keys(state.pendingAdds).sort());
            return save(state);
        };
        const atAdd: (string[] | undefined)[] = [];
        const addNote = env.fake.handlers.get("addNote");
        if (addNote === undefined) throw new Error("no addNote");
        env.fake.on("addNote", (p) => {
            atAdd.push(saved[saved.length - 1]);
            return addNote(p);
        });
        await env.runner.resolveAll(report.unlinked, "send-to-anki");
        const guidsOf = (actions: SyncAction[]) =>
            actions.map((action) => (action as { card: { guid: string } }).card.guid).sort();
        // When Anki gets the first note of each batch, the last save holds that batch's cards as pending
        expect(atAdd[0]).toEqual(guidsOf(report.unlinked.slice(0, 50)));
        expect(atAdd[50]).toEqual(guidsOf(report.unlinked.slice(50)));
    });
});
