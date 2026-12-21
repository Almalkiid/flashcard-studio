/**
 * @jest-environment node
 *
 * Obsidian to AnkiWeb with no Anki app: the card sync runs against Flashcard Studio's copy of the collection
 * (LocalAnki), and the copy syncs with a real Anki sync server. Anki's own Python package plays a phone with Anki on
 * it. Needs the same variables as normal-sync-server.test.ts; skipped otherwise.
 *
 * The suites share one account, so run them one at a time: `jest tests/unit/ankiweb --runInBand`.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DataAdapter } from "obsidian";

import { AnkiConnect } from "src/anki-sync/anki-connect";
import type { SyncAction } from "src/anki-sync/plan-sync";
import { SyncRunner } from "src/anki-sync/sync-runner";
import { SyncStateStore } from "src/anki-sync/sync-state";
import { AnkiWebClient, clientVersionString, type HttpPost } from "src/ankiweb/client";
import { LocalAnki } from "src/ankiweb/local-anki";
import { type LocalCollection, openLocalCollection } from "src/ankiweb/local-collection";
import { normalSync } from "src/ankiweb/normal-sync";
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

const server = process.env.ANKI_SYNC_SERVER ?? "";
const login = process.env.ANKI_SYNC_LOGIN ?? ":";
const python = process.env.ANKI_PEER_PYTHON ?? "";
const run = server && python && login !== ":" ? describe : describe.skip;
const [user, password] = login.split(":");
const peerFolder = mkdtempSync(join(tmpdir(), "anki-phone-"));

const nodePost: HttpPost = (url, headers, body) =>
    new Promise((resolve, reject) => {
        const request = httpRequest(url, { method: "POST", headers }, (reply) => {
            const chunks: Buffer[] = [];
            reply.on("data", (chunk: Buffer) => chunks.push(chunk));
            reply.on("end", () =>
                resolve({
                    status: reply.statusCode ?? 0,
                    headers: Object.fromEntries(
                        Object.entries(reply.headers).map(([k, v]) => [k, String(v)]),
                    ),
                    body: new Uint8Array(Buffer.concat(chunks)),
                }),
            );
        });
        request.on("error", reject);
        request.end(Buffer.from(body));
    });

interface PhoneView {
    sync: string;
    notes: Record<string, { guid: string; fields: string[]; tags: string[] }>;
    cards: Record<string, { nid: number; did: number; type: number; queue: number; reps: number }>;
    decks: Record<string, string>;
    revlog: [number, number, number][];
}

function phone(command: string, args: object = {}): PhoneView {
    const out = execFileSync(
        python,
        [
            join(__dirname, "../../ankiweb-peer/peer.py"),
            peerFolder,
            server,
            user,
            password,
            command,
            JSON.stringify(args),
        ],
        { encoding: "utf8" },
    );
    return JSON.parse(out.trim().split("\n").pop() ?? "{}") as PhoneView;
}

const clientVersion = clientVersionString("test", "linux");
const PATH = "Spanish.md";

run("Obsidian to AnkiWeb with no Anki app", () => {
    let hostKey = "";
    let col: LocalCollection;
    let runner: SyncRunner;
    let client: AnkiConnect;
    const vault = new MemoryVault();
    const word = `libro${Date.now().toString(36)}`;
    const ankiWeb = () =>
        normalSync(
            new AnkiWebClient(nodePost, { clientVersion, endpoint: server, hostKey }),
            col.db,
        );
    const noteOnPhone = (view: PhoneView) =>
        Object.values(view.notes).find((note) => note.fields[0].startsWith(word));

    beforeAll(async () => {
        // The card sync uses window's timers, which Node has on its global object. Not window here: Node has none
        (global as unknown as { window: unknown }).window = global;
        unitTestSetupStandardDataStoreAlgorithm(settings);
        hostKey = (
            await new AnkiWebClient(nodePost, { clientVersion, endpoint: server }).login(
                user,
                password,
            )
        ).hostKey;
        phone("seed");
        col = openLocalCollection(
            await new AnkiWebClient(nodePost, {
                clientVersion,
                endpoint: server,
                hostKey,
            }).download(),
            await loadSql(),
        );
        col.markInSync();
        const local = new LocalAnki(col.db, { profile: "AnkiWeb" });
        client = new AnkiConnect("ankiweb://local", local.request);
        vault.texts.set(PATH, `#flashcards/Spanish\n\n${word}::book\n`);
        runner = new SyncRunner({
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
    }, 60_000);
    afterAll(() => col?.close());

    it("sends a card written in Obsidian to Anki on another device", async () => {
        const report = await runner.syncNow();
        expect(report).toMatchObject({ pushed: 1, errors: [] });
        const sent = await ankiWeb();
        expect(sent.sent).toMatchObject({ notes: 1, cards: 1 });
        // The plugin's note type and deck go with the first card sent: Anki on the phone could not hold the note
        // without its type

        const view = phone("sync");
        const note = noteOnPhone(view);
        expect(note?.fields.slice(0, 2)).toEqual([word, "book"]);
        const card = Object.values(view.cards).find((c) => view.notes[String(c.nid)] === note);
        expect(view.decks[String(card?.did)]).toBe("Spanish");
    }, 60_000);

    it("brings an edit made in Anki back into the Obsidian note", async () => {
        const view = phone("sync");
        const [id] = Object.entries(view.notes).find(([, note]) => note.fields[0] === word);
        const fields = view.notes[id].fields;
        phone("edit", { note: Number(id), fields: [fields[0], "a book", ...fields.slice(2)] });
        expect((await ankiWeb()).received.notes).toBe(1);
        const report = await runner.syncNow();
        expect(report).toMatchObject({ pulled: 1, errors: [] });
        expect(vault.texts.get(PATH)).toContain(`${word}::a book`);
    }, 60_000);

    it("sends an answer given in Obsidian to Anki on another device", async () => {
        const statement = col.db.prepare(
            "SELECT cards.id FROM cards JOIN notes ON notes.id = cards.nid WHERE notes.flds LIKE ?",
        );
        statement.bind([`${word}%`]);
        statement.step();
        const cardId = Number(statement.get()[0]);
        statement.free();
        // As the card sync sends a review (review-sync.ts)
        const { stateToken } = await client.rpc<{ stateToken: string }>("scheduling.predict", {
            cardId: String(cardId),
        });
        await client.rpc("scheduling.answer", {
            cardId: String(cardId),
            rating: "good",
            stateToken,
            elapsedMs: 3000,
        });
        expect((await ankiWeb()).sent.reviews).toBe(1);
        const view = phone("sync");
        // In learning, one step to go, as Anki's default preset schedules a new card answered good
        expect(view.cards[String(cardId)]).toMatchObject({ type: 1, queue: 1, reps: 1 });
        expect(view.revlog.filter(([, cid]) => cid === cardId).map(([, , ease]) => ease)).toEqual([
            3,
        ]);
    }, 60_000);

    it("lists a card deleted in Obsidian, and deletes it in Anki once the user chooses so", async () => {
        vault.texts.set(PATH, "#flashcards/Spanish\n\n");
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        // Never deleted unseen: the panel lists it for the user
        expect(report.deletions.map((action) => action.kind)).toEqual(["gone-in-obsidian"]);
        expect((await ankiWeb()).sent.deletions).toBe(0);
        expect(noteOnPhone(phone("sync"))).toBeDefined();

        // "Delete in Anki" in the panel makes this call
        const action = report.deletions[0] as Extract<SyncAction, { kind: "gone-in-obsidian" }>;
        await client.call("deleteNotes", { notes: [action.record.noteId] });
        expect((await ankiWeb()).sent.deletions).toBe(2);
        expect(noteOnPhone(phone("sync"))).toBeUndefined();
    }, 60_000);
});
