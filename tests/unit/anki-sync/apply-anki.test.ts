import { AnkiConnect } from "src/anki-sync/anki-connect";
import {
    ankiMediaFetcher,
    applyToAnki,
    assignGuids,
    guidDecksOf,
    readAnkiNotes,
} from "src/anki-sync/apply-anki";
import { cardHash } from "src/anki-sync/card-text";
import { ensureNoteTypes } from "src/anki-sync/note-types";
import { AnkiNoteView, SyncAction } from "src/anki-sync/plan-sync";
import { emptyCardMeta } from "src/data/card-meta";
import { ExportMediaHost } from "src/import-export/anki-exporter";
import { LinkedCard } from "src/import-export/export-collector";
import { cyrb53 } from "src/utils/hash";

import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";
import { FakeAnki } from "./fake-anki";

function card(over: Partial<LinkedCard> = {}): LinkedCard {
    return {
        deck: "Spanish",
        kind: "basic",
        front: "hola",
        back: "hello",
        tags: [],
        guid: "g1",
        sourcePath: "Spanish.md",
        firstLine: 2,
        lastLine: 2,
        guidLine: 3,
        srSegments: 1,
        clozeNumbers: [],
        segments: [{ cardId: null, meta: emptyCardMeta() }],
        ...over,
    };
}

function view(over: Partial<AnkiNoteView> = {}): AnkiNoteView {
    return {
        noteId: 100,
        fsId: "g1",
        deck: "Spanish",
        modelName: "Flashcard Studio Basic",
        fieldsMarkdown: { front: "hola", back: "hello" },
        tags: [],
        mod: 50,
        ...over,
    };
}

/** A vault with the given files, each embed target resolving to the file of that name. */
function media(files: Record<string, number[]> = {}): ExportMediaHost & { reads: string[] } {
    const reads: string[] = [];
    return {
        reads,
        resolve: (target) => (target in files ? target : null),
        read: async (path) => {
            reads.push(path);
            return new Uint8Array(files[path]);
        },
    };
}

const NOW = 1_765_700_000_000;
const options = { htmlToMarkdown: simpleHtmlToMarkdown, now: NOW };

async function setup(): Promise<{ fake: FakeAnki; client: AnkiConnect }> {
    const fake = new FakeAnki();
    const client = new AnkiConnect("http://127.0.0.1:8765", fake.request);
    await ensureNoteTypes(client);
    return { fake, client };
}

const callsOf = (fake: FakeAnki, action: string) => fake.calls.filter((c) => c.action === action);

describe("assignGuids", () => {
    test("gives each push-add without a guid a new one, keeps the rest, changes no input", () => {
        const fresh = card({ guid: null });
        const actions: SyncAction[] = [
            { kind: "push-add", card: fresh },
            { kind: "push-add", card: card({ guid: "kept" }) },
            { kind: "push-update", card: card(), noteId: 1, noteMod: 1 },
            { kind: "pull-add", note: view({ fsId: null }) },
        ];
        const out = assignGuids(actions);
        expect((out[3] as { guid?: string }).guid).toMatch(/^fs-/);
        expect(fresh.guid).toBeNull();
        const first = out[0] as { card: LinkedCard };
        expect(first.card.guid).toMatch(/^fs-/);
        expect((out[1] as { card: LinkedCard }).card.guid).toBe("kept");
        expect(out[2]).toBe(actions[2]);
    });
});

describe("applyToAnki", () => {
    test("push-add makes a note whose FS id is the guid, in the card's deck, and returns its record", async () => {
        const { fake, client } = await setup();
        const action: SyncAction = {
            kind: "push-add",
            card: card({ guid: "g-new", tags: ["verbs"] }),
        };
        const result = await applyToAnki(client, [action], media(), options);

        expect(result.failed).toEqual([]);
        expect(result.done).toEqual([action]);
        const notes = [...fake.notes.values()];
        expect(notes).toHaveLength(1);
        expect(notes[0]).toMatchObject({
            modelName: "Flashcard Studio Basic",
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "g-new" },
            tags: ["verbs"],
        });
        expect(result.records).toEqual([
            {
                guid: "g-new",
                noteId: notes[0].noteId,
                ankiMod: notes[0].mod,
                obsidianHash: cardHash("hola", "hello"),
                ankiMarkdownHash: cardHash("hola", "hello"),
                recheck: true,
                kind: "basic",
                path: "Spanish.md",
                linkedAt: NOW,
            },
        ]);
    });

    test("push-add of a card with no guid fails: guids are assigned first", async () => {
        const { fake, client } = await setup();
        const action: SyncAction = { kind: "push-add", card: card({ guid: null }) };
        const result = await applyToAnki(client, [action], media(), options);
        expect(result.done).toEqual([]);
        expect(result.failed).toEqual([
            { action, error: expect.stringContaining("guid") as string },
        ]);
        expect(fake.notes.size).toBe(0);
    });

    test("push-add of a cloze uses the cloze type", async () => {
        const { fake, client } = await setup();
        await applyToAnki(
            client,
            [{ kind: "push-add", card: card({ kind: "cloze", front: "x {{c1::y}}", back: "" }) }],
            media(),
            options,
        );
        expect([...fake.notes.values()][0]).toMatchObject({
            modelName: "Flashcard Studio Cloze",
            fields: { Text: "x {{c1::y}}", "Back Extra": "", "FS id": "g1" },
        });
    });

    test("push-update changes the fields and leaves an unknown extra field alone", async () => {
        const { fake, client } = await setup();
        fake.models.get("Flashcard Studio Basic")?.inOrderFields.push("Notes");
        const note = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            deck: "Spanish",
            fields: { Front: "old", Back: "old back", "FS id": "g1", Notes: "my note" },
        });
        const action: SyncAction = {
            kind: "push-update",
            card: card({ front: "new **front**" }),
            noteId: note.noteId,
            noteMod: note.mod,
        };
        const result = await applyToAnki(client, [action], media(), options);

        expect(result.failed).toEqual([]);
        expect(fake.notes.get(note.noteId)?.fields).toEqual({
            Front: "new <b>front</b>",
            Back: "hello",
            "FS id": "g1",
            Notes: "my note",
        });
        expect(result.records[0]).toMatchObject({
            guid: "g1",
            noteId: note.noteId,
            ankiMod: fake.notes.get(note.noteId)?.mod,
            obsidianHash: cardHash("new **front**", "hello"),
            ankiMarkdownHash: cardHash("new **front**", "hello"),
        });
        // An update keeps the card's first link time: storeRecords keeps the stored one
        expect(result.records[0].linkedAt).toBeUndefined();
    });

    test("push-update of an imported note writes its first two fields only, and adds tags without removing any", async () => {
        const { fake, client } = await setup();
        const note = fake.addFakeNote({
            modelName: "Basic",
            deck: "Spanish",
            fields: { Question: "q", Answer: "a", Extra: "keep" },
            tags: ["anki-only"],
        });
        const result = await applyToAnki(
            client,
            [
                {
                    kind: "push-update",
                    card: card({ tags: ["verbs"] }),
                    noteId: note.noteId,
                    noteMod: note.mod,
                },
            ],
            media(),
            options,
        );
        expect(result.failed).toEqual([]);
        expect(fake.notes.get(note.noteId)?.fields).toEqual({
            Question: "hola",
            Answer: "hello",
            Extra: "keep",
        });
        expect(fake.notes.get(note.noteId)?.tags).toEqual(["anki-only", "verbs"]);
    });

    test("push-update of a note edited in Anki after planning is not written and fails", async () => {
        const { fake, client } = await setup();
        const note = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            deck: "Spanish",
            fields: { Front: "edited in Anki", Back: "b", "FS id": "g1" },
        });
        const action: SyncAction = {
            kind: "push-update",
            card: card({ front: "new front" }),
            noteId: note.noteId,
            // The planner saw the note one tick before the edit
            noteMod: note.mod - 1,
        };
        const result = await applyToAnki(client, [action], media(), options);

        expect(callsOf(fake, "updateNoteFields")).toEqual([]);
        expect(fake.notes.get(note.noteId)?.fields.Front).toBe("edited in Anki");
        expect(result.done).toEqual([]);
        expect(result.records).toEqual([]);
        expect(result.failed).toEqual([
            {
                action,
                error: expect.stringContaining("changed in Anki during the sync") as string,
            },
        ]);
    });

    test("push-update of a note that is gone fails, and the others still run", async () => {
        const { fake, client } = await setup();
        const missing: SyncAction = { kind: "push-update", card: card(), noteId: 999, noteMod: 1 };
        const add: SyncAction = { kind: "push-add", card: card({ guid: "g2" }) };
        const result = await applyToAnki(client, [missing, add], media(), options);
        expect(result.failed).toEqual([
            { action: missing, error: expect.stringContaining("not found") as string },
        ]);
        expect(result.done).toEqual([add]);
        expect(fake.notes.size).toBe(1);
    });

    test("a picture embedded by two cards is uploaded once, under a name stable for its vault path", async () => {
        const { fake, client } = await setup();
        const vault = media({ "img/pic.png": [1, 2, 3] });
        const name = `pic-${parseInt(cyrb53("img/pic.png"), 16).toString(36)}.png`;
        const result = await applyToAnki(
            client,
            [
                { kind: "push-add", card: card({ guid: "a", front: "one ![[img/pic.png]]" }) },
                { kind: "push-add", card: card({ guid: "b", back: "two ![[img/pic.png]]" }) },
            ],
            vault,
            options,
        );
        expect(result.failed).toEqual([]);
        expect(callsOf(fake, "storeMediaFile")).toHaveLength(1);
        expect(vault.reads).toEqual(["img/pic.png"]);
        expect(fake.media.get(name)).toBe("AQID");
        const fronts = [...fake.notes.values()].map((n) => n.fields.Front);
        expect(fronts[0]).toContain(`<img src="${name}">`);

        // A later run names the same file the same way
        const again = await applyToAnki(
            client,
            [{ kind: "push-add", card: card({ guid: "c", front: "![[img/pic.png]]" }) }],
            vault,
            options,
        );
        expect(again.failed).toEqual([]);
        expect([...fake.media.keys()]).toEqual([name]);
    });

    test("two vault files of one name get two Anki names, so neither overwrites the other", async () => {
        const { fake, client } = await setup();
        const vault = media({ "a/pic.png": [1], "b/pic.png": [2] });
        await applyToAnki(
            client,
            [
                { kind: "push-add", card: card({ guid: "a", front: "![[a/pic.png]]" }) },
                { kind: "push-add", card: card({ guid: "b", front: "![[b/pic.png]]" }) },
            ],
            vault,
            options,
        );
        expect(fake.media.size).toBe(2);
    });

    test("a card that embeds a file the vault does not have fails, and Anki is not written", async () => {
        const { fake, client } = await setup();
        const note = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            deck: "Spanish",
            fields: { Front: '<img src="old.png">', Back: "b", "FS id": "g1" },
        });
        const update: SyncAction = {
            kind: "push-update",
            card: card({ front: "![[gone.png]]" }),
            noteId: note.noteId,
            noteMod: note.mod,
        };
        const add: SyncAction = {
            kind: "push-add",
            card: card({ guid: "n", back: "![[gone.png]]" }),
        };
        const result = await applyToAnki(client, [update, add], media(), options);
        expect(result.failed).toEqual([
            { action: update, error: "embedded file not in vault: gone.png" },
            { action: add, error: "embedded file not in vault: gone.png" },
        ]);
        expect(fake.notes.get(note.noteId)?.fields.Front).toBe('<img src="old.png">');
        expect(fake.notes.size).toBe(1);
    });

    test("pull-add writes the guid into FS id when the note's type has it; the record is the note side's", async () => {
        const { fake, client } = await setup();
        const own = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            deck: "Spanish",
            fields: { Front: "a", Back: "b", "FS id": "" },
        });
        const foreign = fake.addFakeNote({ deck: "Spanish", fields: { Front: "c", Back: "d" } });
        const first: SyncAction = {
            kind: "pull-add",
            guid: "p1",
            note: view({ noteId: own.noteId, fsId: null }),
        };
        const second: SyncAction = {
            kind: "pull-add",
            guid: "p2",
            note: view({ noteId: foreign.noteId, fsId: null }),
        };
        const missing: SyncAction = {
            kind: "pull-add",
            note: view({ noteId: own.noteId, fsId: null }),
        };
        const result = await applyToAnki(client, [first, second, missing], media(), options);
        expect(fake.notes.get(own.noteId)?.fields["FS id"]).toBe("p1");
        expect(fake.notes.get(foreign.noteId)?.fields).toEqual({ Front: "c", Back: "d" });
        expect(result.done).toEqual([first, second]);
        expect(result.failed).toEqual([
            { action: missing, error: expect.stringContaining("guid") as string },
        ]);
        expect(result.records).toEqual([]);
    });

    test("ankiMediaFetcher reads a file from Anki's media folder, or null when Anki has none", async () => {
        const { fake, client } = await setup();
        fake.media.set("x.png", "AQID");
        const fetch = ankiMediaFetcher(client);
        expect(await fetch("x.png")).toEqual(new Uint8Array([1, 2, 3]));
        expect(await fetch("none.png")).toBeNull();
    });

    test("move-back moves the note's cards to the card's deck", async () => {
        const { fake, client } = await setup();
        const note = fake.addFakeNote({ deck: "Elsewhere", fields: { Front: "a", Back: "b" } });
        const action: SyncAction = { kind: "move-back", noteId: note.noteId, deck: "Spanish" };
        const result = await applyToAnki(client, [action], media(), options);
        expect(result.done).toEqual([action]);
        expect(callsOf(fake, "changeDeck")[0].params).toEqual({
            cards: note.cards,
            deck: "Spanish",
        });
        expect(fake.notes.get(note.noteId)?.deck).toBe("Spanish");
        expect(result.records).toEqual([]);
    });

    test("match-imported writes the guid into FS id when the note's type has that field", async () => {
        const { fake, client } = await setup();
        const note = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "" },
        });
        const result = await applyToAnki(
            client,
            [{ kind: "match-imported", card: card({ guid: "imp" }), noteId: note.noteId }],
            media(),
            options,
        );
        expect(fake.notes.get(note.noteId)?.fields["FS id"]).toBe("imp");
        expect(result.records).toEqual([
            {
                guid: "imp",
                noteId: note.noteId,
                ankiMod: fake.notes.get(note.noteId)?.mod,
                obsidianHash: cardHash("hola", "hello"),
                ankiMarkdownHash: cardHash("hola", "hello"),
                recheck: true,
                kind: "basic",
                path: "Spanish.md",
                linkedAt: NOW,
            },
        ]);
    });

    test("match-imported leaves a note without FS id unchanged and returns the record (note id is the key)", async () => {
        const { fake, client } = await setup();
        const note = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello" },
        });
        const result = await applyToAnki(
            client,
            [{ kind: "match-imported", card: card({ guid: "imp" }), noteId: note.noteId }],
            media(),
            options,
        );
        expect(callsOf(fake, "updateNoteFields")).toHaveLength(0);
        expect(result.records).toEqual([
            expect.objectContaining({
                guid: "imp",
                noteId: note.noteId,
                ankiMod: note.mod,
                linkedAt: NOW,
            }),
        ]);
    });

    test("relink only returns the record from both hashes; nothing is sent", async () => {
        const { fake, client } = await setup();
        const before = fake.calls.length;
        const note = view({ noteId: 7, mod: 70, fieldsMarkdown: { front: "hola", back: "hello" } });
        const result = await applyToAnki(
            client,
            [{ kind: "relink", card: card(), note }],
            media(),
            options,
        );
        expect(fake.calls.length).toBe(before);
        expect(result.records).toEqual([
            {
                guid: "g1",
                noteId: 7,
                ankiMod: 70,
                obsidianHash: cardHash("hola", "hello"),
                ankiMarkdownHash: cardHash("hola", "hello"),
                recheck: true,
                path: "Spanish.md",
                linkedAt: NOW,
            },
        ]);
    });

    test("lists, conflicts and note-side actions are neither done nor failed, and nothing is sent", async () => {
        const { fake, client } = await setup();
        const before = fake.calls.length;
        const record = {
            guid: "g",
            noteId: 1,
            ankiMod: 1,
            obsidianHash: "",
            ankiMarkdownHash: "",
            path: "x.md",
        };
        const untouched: SyncAction[] = [
            { kind: "conflict", card: card(), note: view() },
            { kind: "gone-in-obsidian", record, noteMod: record.ankiMod },
            { kind: "gone-in-anki", card: card() },
            { kind: "unlinked", reason: "file-missing", record },
            { kind: "unlinked", reason: "orphan-note", note: view() },
            { kind: "pull-update", card: card(), note: view() },
        ];
        const result = await applyToAnki(client, untouched, media(), options);
        expect(result).toEqual({ done: [], failed: [], records: [] });
        expect(fake.calls.length).toBe(before);
    });
});

describe("readAnkiNotes", () => {
    test("reads the notes of the decks and their subdecks as Markdown views", async () => {
        const { fake, client } = await setup();
        const own = fake.addFakeNote({
            modelName: "Flashcard Studio Cloze",
            deck: "Spanish::Verbs",
            fields: { Text: "x <b>y</b>", "Back Extra": "extra", "FS id": "g9" },
            tags: ["t"],
        });
        const imported = fake.addFakeNote({
            modelName: "Basic",
            deck: "Spanish",
            fields: { Question: "q", Answer: "a<br>b", Extra: "ignored" },
        });
        const emptyId = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            deck: "Spanish",
            fields: { Front: "f", Back: "b", "FS id": "" },
        });
        fake.addFakeNote({ deck: "French", fields: { Front: "no", Back: "no" } });

        const views = await readAnkiNotes(client, ["Spanish"], options);
        const byId = new Map(views.map((v) => [v.noteId, v]));
        expect(views).toHaveLength(3);
        expect(byId.get(own.noteId)).toEqual({
            noteId: own.noteId,
            fsId: "g9",
            deck: "Spanish::Verbs",
            modelName: "Flashcard Studio Cloze",
            fieldsMarkdown: { front: "x **y**", back: "extra" },
            fieldsHtml: { front: "x <b>y</b>", back: "extra" },
            tags: ["t"],
            mod: own.mod,
        });
        expect(byId.get(imported.noteId)).toMatchObject({
            fsId: null,
            fieldsMarkdown: { front: "q", back: "a\nb" },
        });
        expect(byId.get(emptyId.noteId)?.fsId).toBeNull();
        expect(callsOf(fake, "findNotes")[0].params).toEqual({ query: 'deck:"Spanish"' });
    });

    test("quotes a deck name with a quote or wildcard in it", async () => {
        const { fake, client } = await setup();
        await readAnkiNotes(client, ['A "b" c_d*'], options);
        expect(callsOf(fake, "findNotes")[0].params).toEqual({
            query: 'deck:"A \\"b\\" c\\_d\\*"',
        });
    });

    test("also reads the given notes, wherever they are now, each once", async () => {
        const { fake, client } = await setup();
        const moved = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            deck: "Elsewhere",
            fields: { Front: "f", Back: "b", "FS id": "g5" },
        });
        const inDeck = fake.addFakeNote({ deck: "Spanish", fields: { Front: "s", Back: "t" } });

        const views = await readAnkiNotes(client, ["Spanish"], {
            ...options,
            noteIds: [moved.noteId, inDeck.noteId, 999_999],
        });
        expect(views.map((v) => [v.noteId, v.deck]).sort()).toEqual(
            [
                [moved.noteId, "Elsewhere"],
                [inDeck.noteId, "Spanish"],
            ].sort(),
        );
        // No linked deck, but notes to read: they are read
        expect(
            (await readAnkiNotes(client, [], { ...options, noteIds: [moved.noteId] })).map(
                (v) => v.noteId,
            ),
        ).toEqual([moved.noteId]);
    });

    test("no decks: no request", async () => {
        const { fake, client } = await setup();
        const before = fake.calls.length;
        expect(await readAnkiNotes(client, [], options)).toEqual([]);
        expect(fake.calls.length).toBe(before);
    });
});

describe("applyToAnki: a note edited in Anki while the media is prepared", () => {
    test("a remote edit during media upload is preserved rather than overwritten", async () => {
        const { fake, client } = await setup();
        const note = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            deck: "Spanish",
            fields: { Front: "old", Back: "old back", "FS id": "g1" },
        });
        const remoteEdit = "important edit made in Anki while upload was pending";
        const vaultMedia: ExportMediaHost = {
            resolve: () => "picture.png",
            read: async () => {
                note.fields.Back = remoteEdit;
                note.mod += 1;
                return new Uint8Array([1, 2, 3]);
            },
        };
        const action: SyncAction = {
            kind: "push-update",
            card: card({ front: "local update ![[picture.png]]" }),
            noteId: note.noteId,
            noteMod: note.mod,
        };
        await applyToAnki(client, [action], vaultMedia, options);
        expect(note.fields.Back).toBe(remoteEdit);
    });
});

describe("applyToAnki: an edit in the same second as the planner's read", () => {
    test("a note whose fields changed with the same mod is not overwritten", async () => {
        const { fake, client } = await setup();
        const note = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            deck: "Spanish",
            fields: { Front: "old", Back: "old back", "FS id": "g1" },
        });
        const planned = { front: "old", back: "old back" };
        // Anki's edit lands after the planner's read, in the same second: `mod` does not move
        note.fields.Back = "edit made in Anki";
        const action: SyncAction = {
            kind: "push-update",
            card: card({ front: "new front" }),
            noteId: note.noteId,
            noteMod: note.mod,
            noteHtml: planned,
        };
        const result = await applyToAnki(client, [action], media(), options);
        expect(result.failed).toHaveLength(1);
        expect(note.fields.Back).toBe("edit made in Anki");
    });
});

describe("guidDecksOf", () => {
    test("every guid is looked up, in batches", async () => {
        const { fake, client } = await setup();
        const guids: string[] = [];
        for (let i = 0; i < 60; i++) {
            guids.push(`g${i}`);
            fake.addFakeNote({
                modelName: "Flashcard Studio Basic",
                deck: "Spanish",
                fields: { Front: `f${i}`, Back: "b", "FS id": `g${i}` },
            });
        }
        fake.calls.length = 0;
        const found = await guidDecksOf(client, guids, {});
        expect(found.size).toBe(60);
        expect(found.get("g59")).toEqual(["Spanish"]);
        expect(callsOf(fake, "multi").length).toBeLessThanOrEqual(2);
    });

    test("a filtered-deck card gives no evidence", async () => {
        const { fake, client } = await setup();
        const note = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            deck: "Spanish",
            fields: { Front: "f", Back: "b", "FS id": "g1" },
        });
        fake.cardDecks.set(note.cards[0], "Filtered Deck 1");
        fake.filteredCards.add(note.cards[0]);
        expect((await guidDecksOf(client, ["g1"], {})).has("g1")).toBe(false);
    });

    test("an Anki note with cards in two decks gives both", async () => {
        const { fake, client } = await setup();
        const note = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            deck: "Spanish",
            cards: [501, 502, 503],
            fields: { Front: "f", Back: "b", "FS id": "g1" },
        });
        fake.cardDecks.set(502, "French");
        fake.cardDecks.set(503, "Filtered Deck 1");
        fake.filteredCards.add(503);
        const found = await guidDecksOf(client, ["g1", "g2"], {});
        expect(found.get("g1")).toEqual(["French", "Spanish"]);
        expect(found.has("g2")).toBe(false);
        const linked = await guidDecksOf(client, ["g9"], { g9: { noteId: note.noteId } });
        expect(linked.get("g9")).toEqual(["French", "Spanish"]);
    });

    test("a failed call throws", async () => {
        const { fake, client } = await setup();
        fake.closed = true;
        await expect(guidDecksOf(client, ["g1"], {})).rejects.toThrow();
    });
});

describe("applyToAnki: new notes go to Anki in batches", () => {
    const adds = (
        n: number,
        over: (at: number) => Partial<LinkedCard> = () => ({}),
    ): SyncAction[] =>
        Array.from({ length: n }, (_, at) => ({
            kind: "push-add" as const,
            card: card({
                guid: `g${at}`,
                front: `q${at}`,
                back: `a${at}`,
                tags: at % 2 === 0 ? ["verbs"] : [],
                deck: at % 3 === 0 ? "Spanish::Verbs" : "Spanish",
                ...over(at),
            }),
        }));

    test("120 new cards: 3 requests of addNote (50 each), every note as a single addNote writes it", async () => {
        const { fake, client } = await setup();
        fake.requests.length = 0;
        const actions = adds(120);
        const result = await applyToAnki(client, actions, media(), options);

        expect(result.failed).toEqual([]);
        expect(result.done).toEqual(actions);
        expect(result.records).toHaveLength(120);
        // One request per 50 notes; no note sent on its own
        expect(fake.requests.filter((action) => action === "multi")).toHaveLength(3);
        expect(fake.requests).not.toContain("addNote");
        // Each note exactly as one addNote made it: deck, type, fields, tags, duplicates allowed
        expect(callsOf(fake, "addNote").map((call) => call.params)).toEqual(
            actions.map((action) => {
                const c = (action as { card: LinkedCard }).card;
                return {
                    note: {
                        deckName: c.deck,
                        modelName: "Flashcard Studio Basic",
                        fields: { Front: c.front, Back: c.back, "FS id": c.guid },
                        tags: c.tags,
                        options: { allowDuplicate: true },
                    },
                };
            }),
        );
        const byGuid = new Map(result.records.map((record) => [record.guid, record.noteId]));
        for (const note of fake.notes.values())
            expect(byGuid.get(note.fields["FS id"])).toBe(note.noteId);
    });

    test("a note Anki refuses fails only its own card, in Anki's words as when sent alone", async () => {
        const { fake, client } = await setup();
        const addNote = fake.handlers.get("addNote");
        if (addNote === undefined) throw new Error("no addNote");
        const refusal =
            "The field values you have provided would make an empty question on all cards.";
        fake.on("addNote", (p) => {
            if ((p.note as { fields: Record<string, string> }).fields.Front === "q7")
                throw new Error(refusal);
            return addNote(p);
        });
        // Sent alone, the same note fails with this text
        const alone = await applyToAnki(client, adds(8).slice(7), media(), options);
        expect(alone.failed.map((entry) => entry.error)).toEqual([refusal]);
        fake.notes.clear();

        const actions = adds(60);
        const result = await applyToAnki(client, actions, media(), options);
        expect(result.failed).toEqual([{ action: actions[7], error: refusal }]);
        expect(result.done).toEqual(actions.filter((_, at) => at !== 7));
        expect(result.records.map((record) => record.guid)).toEqual(
            actions.flatMap((action, at) =>
                at === 7 ? [] : [(action as { card: LinkedCard }).card.guid],
            ),
        );
        expect(fake.notes.size).toBe(59);
    });

    test("a deck deleted in Anki after it was made: it is made once more and only its cards are sent again, once", async () => {
        const { fake, client } = await setup();
        const createDeck = fake.handlers.get("createDeck");
        if (createDeck === undefined) throw new Error("no createDeck");
        fake.on("createDeck", (p) => {
            const id = createDeck(p);
            // Deleted in Anki right after the first createDeck, before the notes arrive
            if (callsOf(fake, "createDeck").length === 2) fake.decks.delete("Spanish::Verbs");
            return id;
        });
        fake.requests.length = 0;
        const actions = adds(30);
        const result = await applyToAnki(client, actions, media(), options);
        expect(result.failed).toEqual([]);
        expect(result.done).toEqual(actions);
        expect(fake.notes.size).toBe(30);
        // One more createDeck, for the deck that went, and one more batch, of its 10 cards only
        expect(callsOf(fake, "createDeck").map((call) => call.params.deck)).toEqual([
            "Spanish::Verbs",
            "Spanish",
            "Spanish::Verbs",
        ]);
        expect(fake.requests.filter((action) => action === "multi")).toHaveLength(2);
        expect(callsOf(fake, "addNote")).toHaveLength(40);
    });

    test("a deck that is gone again on the retry: its cards fail with Anki's words, no further retry", async () => {
        const { fake, client } = await setup();
        const addNote = fake.handlers.get("addNote");
        if (addNote === undefined) throw new Error("no addNote");
        fake.on("addNote", (p) => {
            fake.decks.delete("Spanish::Verbs");
            return addNote(p);
        });
        const actions = adds(6);
        const result = await applyToAnki(client, actions, media(), options);
        const verbs = actions.filter((_, at) => at % 3 === 0);
        expect(result.failed).toEqual(
            verbs.map((action) => ({ action, error: "deck was not found: Spanish::Verbs" })),
        );
        expect(
            callsOf(fake, "createDeck").filter((c) => c.params.deck === "Spanish::Verbs"),
        ).toHaveLength(2);
        expect(fake.notes.size).toBe(4);
    });

    test("Anki killed during a batch: that batch and the later ones fail as unreachable, the earlier ones are done", async () => {
        const { fake, client } = await setup();
        fake.killMidRequest = true;
        const addNote = fake.handlers.get("addNote");
        if (addNote === undefined) throw new Error("no addNote");
        let added = 0;
        fake.on("addNote", (p) => {
            const id = addNote(p);
            // Killed after the 60th note: 10 notes of the second batch are in Anki, its reply is lost
            if (++added === 60) fake.closed = true;
            return id;
        });
        const actions = adds(120);
        const result = await applyToAnki(client, actions, media(), options);
        expect(fake.notes.size).toBe(60);
        expect(result.done).toEqual(actions.slice(0, 50));
        expect(result.failed.map((entry) => entry.action)).toEqual(actions.slice(50));
        expect(result.failed.every((entry) => entry.unreachable === true)).toBe(true);
    });
});
