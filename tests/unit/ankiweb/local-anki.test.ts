/**
 * @jest-environment node
 *
 * The card sync against LocalAnki, over a collection that Anki itself wrote (tests/unit/fixtures/
 * anki-collection.anki2.gz: Anki's stock note types, a "Spanish" deck and one Basic note, hola / hello).
 */
import { gunzipSync } from "fflate";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DataAdapter } from "obsidian";

import { AnkiConnect, AnkiRpcMissingError } from "src/anki-sync/anki-connect";
import { SyncRunner } from "src/anki-sync/sync-runner";
import { SyncStateStore } from "src/anki-sync/sync-state";
import { clozeOrdinals, frontHasContent, LocalAnki } from "src/ankiweb/local-anki";
import { type LocalCollection, openLocalCollection } from "src/ankiweb/local-collection";
import { localMeta } from "src/ankiweb/normal-sync";
import { loadSql } from "src/import-export/sql-loader";

import {
    deckOf,
    linkedNotesOf,
    MemoryAdapter,
    MemoryVault,
    settings,
} from "../anki-sync/sync-setup";
import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";
import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";

const FIXTURE = join(__dirname, "../fixtures/anki-collection.anki2.gz");
const NOW = 1_800_000_000_000;

beforeAll(() => {
    // The card sync uses window's timers, which Node has on its global object. Not window here: Node has none
    (global as unknown as { window: unknown }).window = global;
    unitTestSetupStandardDataStoreAlgorithm(settings);
});

async function open(): Promise<{ col: LocalCollection; local: LocalAnki; client: AnkiConnect }> {
    const col = openLocalCollection(gunzipSync(readFileSync(FIXTURE)), await loadSql());
    col.markInSync();
    let clock = NOW;
    const local = new LocalAnki(col.db, { profile: "AnkiWeb", nowMs: () => (clock += 1000) });
    return { col, local, client: new AnkiConnect("ankiweb://local", local.request) };
}

const all = (col: LocalCollection, sql: string, params: (string | number)[] = []) => {
    const statement = col.db.prepare(sql);
    statement.bind(params);
    const out: (string | number | null)[][] = [];
    while (statement.step()) out.push(statement.get() as (string | number | null)[]);
    statement.free();
    return out;
};

function runnerOver(client: AnkiConnect, vault: MemoryVault): SyncRunner {
    return new SyncRunner({
        client,
        settings: () => settings,
        store: new SyncStateStore(
            new MemoryAdapter() as unknown as DataAdapter,
            ".obsidian/plugins/fs",
            "mac",
        ),
        vault,
        deckRoot: () => deckOf(vault, settings),
        indexReady: () => true,
        vaultPaths: () => [...vault.texts.keys()],
        linkedNotePaths: () => linkedNotesOf(vault, settings),
        reviewLog: () => ({ readAllWithDevice: () => Promise.resolve([]) }),
        notesWritten: () => Promise.resolve(),
        clozesTurnedOn: () => Promise.resolve(),
        htmlToMarkdown: simpleHtmlToMarkdown,
    });
}

describe("which cards a note has", () => {
    const values = (entries: Record<string, string>) => new Map(Object.entries(entries));
    it("follows Anki's rule for a card's front", () => {
        expect(frontHasContent("{{Front}}", values({ Front: "a" }))).toBe(true);
        expect(frontHasContent("{{Front}}", values({ Front: " " }))).toBe(false);
        expect(frontHasContent("{{FrontSide}}{{Tags}}", values({}))).toBe(false);
        expect(frontHasContent("{{#Rev}}{{Back}}{{/Rev}}", values({ Back: "b", Rev: "" }))).toBe(
            false,
        );
        expect(
            frontHasContent("{{#Rev}}{{text:Back}}{{/Rev}}", values({ Back: "b", Rev: "y" })),
        ).toBe(true);
        expect(frontHasContent("{{^Rev}}{{Back}}{{/Rev}}", values({ Back: "b", Rev: "" }))).toBe(
            true,
        );
    });
    it("makes one cloze card per cloze number", () => {
        const text = (t: string) => values({ Text: t });
        expect(clozeOrdinals("{{cloze:Text}}", text("{{c2::a}} {{c1::b}} {{c2::c}}"))).toEqual([
            0, 1,
        ]);
        expect(clozeOrdinals("{{cloze:Text}}", text("none"))).toEqual([0]);
    });
});

describe("LocalAnki", () => {
    it("reads Anki's own note types, decks and notes", async () => {
        const { client } = await open();
        expect(await client.call<string[]>("modelNames")).toEqual(
            expect.arrayContaining(["Basic", "Cloze"]),
        );
        expect(await client.call("modelFieldNames", { modelName: "Basic" })).toEqual([
            "Front",
            "Back",
        ]);
        expect(await client.call<string[]>("deckNames")).toEqual(
            expect.arrayContaining(["Default", "Spanish"]),
        );
        const [noteId] = await client.call<number[]>("findNotes", { query: 'deck:"Spanish"' });
        const [info] = await client.call<
            { fields: Record<string, { value: string }>; cards: number[] }[]
        >("notesInfo", { notes: [noteId] });
        expect(info.fields.Front.value).toBe("hola");
        const [card] = await client.call<{ deckName: string; queue: number }[]>("cardsInfo", {
            cards: info.cards,
        });
        expect(card).toMatchObject({ deckName: "Spanish", queue: 0 });
    });

    it("runs the card sync: a card written in Obsidian becomes a note, marked for AnkiWeb", async () => {
        const { col, client } = await open();
        const vault = new MemoryVault();
        vault.texts.set("Spanish.md", "#flashcards/Spanish\n\nlibro::book\n");
        const runner = runnerOver(client, vault);
        expect(await runner.syncNow()).toMatchObject({ pushed: 1, errors: [] });

        const [note] = all(col, "SELECT id, mid, flds, usn FROM notes WHERE flds LIKE 'libro%'");
        expect(String(note[2]).split("\x1f").slice(0, 2)).toEqual(["libro", "book"]);
        expect(note[3]).toBe(-1);
        const [type] = all(col, "SELECT name, usn FROM notetypes WHERE id = ?", [Number(note[1])]);
        expect(type).toEqual(["Flashcard Studio Basic", -1]);
        const json = JSON.parse(
            String(all(col, "SELECT json FROM fs_legacy WHERE id = ?", [Number(note[1])])[0][0]),
        ) as { flds: { name: string }[] };
        expect(json.flds.map((field) => field.name)).toEqual(["Front", "Back", "FS id"]);
        const [card] = all(
            col,
            "SELECT d.name, c.queue, c.usn FROM cards c JOIN decks d ON d.id = c.did WHERE nid = ?",
            [Number(note[0])],
        );
        expect(card).toEqual(["Spanish", 0, -1]);
        expect(localMeta(col.db).modified).toBeGreaterThan(localMeta(col.db).lastSync);

        // Nothing more to do on the next pass
        expect(await runner.syncNow()).toMatchObject({ pushed: 0, pulled: 0, errors: [] });

        // An edit that arrived from AnkiWeb comes into the note
        col.db.run(
            "UPDATE notes SET flds = replace(flds, 'book', 'a book'), mod = mod + 100 WHERE id = ?",
            [Number(note[0])],
        );
        expect(await runner.syncNow()).toMatchObject({ pulled: 1, errors: [] });
        expect(vault.texts.get("Spanish.md")).toContain("libro::a book");
    });

    it("adds cloze cards, and the new ones a later edit asks for", async () => {
        const { col, client } = await open();
        await client.call("createModel", {
            modelName: "C",
            inOrderFields: ["Text", "Extra"],
            isCloze: true,
            css: "",
            cardTemplates: [{ Name: "Cloze", Front: "{{cloze:Text}}", Back: "{{cloze:Text}}" }],
        });
        const id = await client.call<number>("addNote", {
            note: { deckName: "Spanish", modelName: "C", fields: { Text: "{{c1::a}} {{c2::b}}" } },
        });
        expect(all(col, "SELECT ord FROM cards WHERE nid = ? ORDER BY ord", [id])).toEqual([
            [0],
            [1],
        ]);
        await client.call("updateNoteFields", {
            note: { id, fields: { Text: "{{c1::a}} {{c3::c}}" } },
        });
        // Anki never deletes a card on an edit
        expect(all(col, "SELECT ord FROM cards WHERE nid = ? ORDER BY ord", [id])).toEqual([
            [0],
            [1],
            [2],
        ]);
    });

    it("finds notes by Flashcard Studio's id, and cards due by a day", async () => {
        const { col, client } = await open();
        await client.call("createModel", {
            modelName: "B",
            inOrderFields: ["Front", "Back", "FS id"],
            isCloze: false,
            css: "",
            cardTemplates: [{ Name: "Card 1", Front: "{{Front}}", Back: "{{Back}}" }],
        });
        const id = await client.call<number>("addNote", {
            note: {
                deckName: "Spanish",
                modelName: "B",
                fields: { Front: "x", "FS id": "ab_c:d" },
            },
        });
        expect(await client.call("findNotes", { query: '"FS id:ab\\_c\\:d"' })).toEqual([id]);
        expect(await client.call("findNotes", { query: '"FS id:ab"' })).toEqual([]);
        const [card] = await client.call<number[]>("findCards", { query: 'deck:"Spanish"' });
        col.db.run("UPDATE cards SET type = 2, queue = 2, due = 0 WHERE id = ?", [card]);
        expect(await client.call("findCards", { query: `cid:${card} prop:due<=100000` })).toEqual([
            card,
        ]);
        expect(await client.call("findCards", { query: `cid:${card} prop:due<=-100000` })).toEqual(
            [],
        );
    });

    it("suspends, flags and moves cards, each marked for AnkiWeb", async () => {
        const { col, client } = await open();
        const [card] = await client.call<number[]>("findCards", { query: 'deck:"Spanish"' });
        await client.call("suspend", { cards: [card] });
        expect(all(col, "SELECT queue, usn FROM cards WHERE id = ?", [card])).toEqual([[-1, -1]]);
        await client.call("unsuspend", { cards: [card] });
        expect(all(col, "SELECT queue FROM cards WHERE id = ?", [card])).toEqual([[0]]);
        expect(
            await client.call("setSpecificValueOfCard", { card, keys: ["flags"], newValues: [3] }),
        ).toEqual([true]);
        await client.call("changeDeck", { cards: [card], deck: "Spanish::Verbs" });
        const [info] = await client.call<{ deckName: string; flags: number }[]>("cardsInfo", {
            cards: [card],
        });
        expect(info).toMatchObject({ deckName: "Spanish::Verbs", flags: 3 });
        const decks = await client.call<string[]>("deckNames");
        expect(decks).toEqual(expect.arrayContaining(["Spanish", "Spanish::Verbs"]));
    });

    it("deletes notes with their cards and records the deletions for AnkiWeb", async () => {
        const { col, client } = await open();
        const [noteId] = await client.call<number[]>("findNotes", { query: 'deck:"Spanish"' });
        const cards = all(col, "SELECT id FROM cards WHERE nid = ?", [noteId]);
        await client.call("deleteNotes", { notes: [noteId] });
        expect(all(col, "SELECT count() FROM notes")).toEqual([[0]]);
        expect(all(col, "SELECT oid, type, usn FROM graves ORDER BY type")).toEqual([
            [cards[0][0], 0, -1],
            [noteId, 1, -1],
        ]);
    });

    it("refuses what only a full sync could send, and changes nothing", async () => {
        const { col, client } = await open();
        await expect(
            client.call("modelFieldAdd", { modelName: "Basic", fieldName: "X", index: 2 }),
        ).rejects.toThrow(/one-way sync/);
        await expect(
            client.call("updateNoteModel", { note: { id: 1, modelName: "Cloze", fields: {} } }),
        ).rejects.toThrow(/one-way sync/);
        const before = all(col, "SELECT count() FROM notes");
        await expect(
            client.call("addNote", {
                note: { deckName: "Nowhere", modelName: "Basic", fields: { Front: "x" } },
            }),
        ).rejects.toThrow(/deck was not found/);
        expect(all(col, "SELECT count() FROM notes")).toEqual(before);
    });

    it("runs each action of a multi on its own", async () => {
        const { client } = await open();
        const replies = await client.multiEach([
            {
                action: "addNote",
                params: {
                    note: { deckName: "Spanish", modelName: "Basic", fields: { Front: "uno" } },
                },
            },
            {
                action: "addNote",
                params: {
                    note: { deckName: "Spanish", modelName: "Basic", fields: { Front: "" } },
                },
            },
        ]);
        expect("result" in replies[0]).toBe(true);
        expect("error" in replies[1] && replies[1].error.message).toMatch(/empty/);
    });

    it("schedules an answer as Anki does, with a revlog row for the next sync", async () => {
        const { col, client } = await open();
        const [cardId] = all(col, "SELECT id FROM cards")[0] as number[];
        const { stateToken } = await client.rpc<{ stateToken: string }>("scheduling.predict", {
            cardId: String(cardId),
        });
        await client.rpc("scheduling.answer", {
            cardId: String(cardId),
            rating: "good",
            stateToken,
            elapsedMs: 4200,
        });
        // A new card answered good goes to the second learning step (10 minutes), as Anki's default preset says
        const [card] = all(col, "SELECT type, queue, left, reps, usn FROM cards WHERE id = ?", [
            cardId,
        ]);
        expect(card).toEqual([1, 1, 1, 1, -1]);
        expect(
            all(col, "SELECT cid, usn, ease, ivl, lastIvl, factor, time, type FROM revlog"),
        ).toEqual([[cardId, -1, 3, -600, 0, 0, 4200, 0]]);
        expect(localMeta(col.db).modified).toBeGreaterThan(localMeta(col.db).lastSync);
        // The same token again: the card has changed since
        await expect(
            client.rpc("scheduling.answer", { cardId: String(cardId), rating: "good", stateToken }),
        ).rejects.toMatchObject({ type: "invalidState" });
        // The classic action answers too
        expect(
            await client.call("answerCards", { answers: [{ cardId, ease: 3, duration: 2 }] }),
        ).toEqual([true]);
        expect(
            all(col, "SELECT type, queue, ivl, factor FROM cards WHERE id = ?", [cardId]),
        ).toEqual([[2, 2, 1, 2500]]);
        await expect(client.rpc("no.such.method")).rejects.toBeInstanceOf(AnkiRpcMissingError);
    });

    it("tags a leech, and refuses cards it cannot answer", async () => {
        const { col, local, client } = await open();
        const [cardId, noteId] = all(col, "SELECT id, nid FROM cards")[0] as number[];
        col.db.run(
            "UPDATE cards SET type = 2, queue = 2, due = 0, ivl = 20, factor = 2000, lapses = 7",
        );
        expect(await client.call("answerCards", { answers: [{ cardId, ease: 1 }] })).toEqual([
            true,
        ]);
        expect(all(col, "SELECT tags, usn FROM notes WHERE id = ?", [noteId])).toEqual([
            [" leech ", -1],
        ]);
        expect(all(col, "SELECT type, lapses FROM cards")).toEqual([[3, 8]]);

        col.db.run("UPDATE cards SET queue = -1");
        await expect(
            client.rpc("scheduling.predict", { cardId: String(cardId) }),
        ).rejects.toMatchObject({
            type: "invalidState",
        });
        await expect(client.rpc("scheduling.predict", { cardId: "1" })).rejects.toMatchObject({
            type: "notFound",
        });
        col.db.run("UPDATE cards SET queue = 2");
        col.db.run(
            "INSERT OR REPLACE INTO config (KEY, usn, mtime_secs, val) VALUES ('fsrs', 0, 0, ?)",
            [new TextEncoder().encode("true")],
        );
        // With FSRS on, a card that has no memory state yet waits: Anki works it out from the card's history
        await expect(
            client.rpc("scheduling.predict", { cardId: String(cardId) }),
        ).rejects.toMatchObject({
            type: "invalidState",
            message: expect.stringMatching(/memory state/) as string,
        });
        expect(await client.call("answerCards", { answers: [{ cardId, ease: 3 }] })).toEqual([
            false,
        ]);
        // A card with one is scheduled by FSRS, and keeps its new memory state
        col.db.run("UPDATE cards SET type = 2, queue = 2, ivl = 10, data = ?", [
            '{"s":12.3,"d":6.2}',
        ]);
        expect(await client.call("answerCards", { answers: [{ cardId, ease: 3 }] })).toEqual([
            true,
        ]);
        const [data] = all(col, "SELECT data FROM cards")[0] as string[];
        expect(Object.keys(JSON.parse(data) as object)).toEqual(["s", "d", "dr", "decay", "lrt"]);
        expect(local).toBeDefined();
    });
});
