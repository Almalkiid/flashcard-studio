/**
 * @jest-environment node
 *
 * Direct AnkiWeb sync as the plugin runs it: AnkiWebDirect signs in, keeps the copy, and syncs it with AnkiWeb around
 * each card-sync pass. Anki's Python package plays a phone. Needs the same variables as normal-sync-server.test.ts;
 * skipped otherwise. Run with the other server suites one at a time: `jest tests/unit/ankiweb --runInBand`.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DataAdapter } from "obsidian";

import { AnkiConnect } from "src/anki-sync/anki-connect";
import { SyncRunner } from "src/anki-sync/sync-runner";
import { SyncStateStore } from "src/anki-sync/sync-state";
import { clientVersionString, type HttpPost } from "src/ankiweb/client";
import { type AnkiWebAccount, AnkiWebDirect } from "src/ankiweb/direct-sync";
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
const peerFolder = mkdtempSync(join(tmpdir(), "anki-phone-direct-"));

let offline = false;
const nodePost: HttpPost = (url, headers, body) =>
    new Promise((resolve, reject) => {
        if (offline) {
            reject(new Error("network down"));
            return;
        }
        // The sign-in goes to AnkiWeb's address; here, to the test server
        const target = url.replace("https://sync.ankiweb.net/", server);
        const request = httpRequest(target, { method: "POST", headers }, (reply) => {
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
    notes: Record<string, { fields: string[] }>;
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

const PATH = "Spanish.md";

run("direct AnkiWeb sync, as the plugin runs it", () => {
    let saved: Uint8Array | null = null;
    let account: AnkiWebAccount | null = null;
    let downloadsConfirmed = 0;
    const direct = new AnkiWebDirect({
        post: nodePost,
        clientVersion: clientVersionString("test", "linux"),
        sql: loadSql,
        copy: {
            read: () => Promise.resolve(saved),
            write: (bytes) => {
                saved = bytes;
                return Promise.resolve();
            },
            remove: () => {
                saved = null;
                return Promise.resolve();
            },
        },
        account: { get: () => account, set: (value) => (account = value) },
        confirmDownload: () => {
            downloadsConfirmed++;
            return Promise.resolve(true);
        },
    });
    const vault = new MemoryVault();
    const word = `mesa${Date.now().toString(36)}`;
    let runner: SyncRunner;
    const noteOnPhone = (view: PhoneView) =>
        Object.entries(view.notes).find(([, note]) => note.fields[0] === word);

    beforeAll(async () => {
        // The card sync uses window's timers, which Node has on its global object. Not window here: Node has none
        (global as unknown as { window: unknown }).window = global;
        unitTestSetupStandardDataStoreAlgorithm(settings);
        phone("seed");
        vault.texts.set(PATH, `#flashcards/Spanish\n\n${word}::table\n`);
        runner = new SyncRunner({
            client: new AnkiConnect("ankiweb://local", direct.request),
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
            beforePass: () => direct.beforePass(),
            afterPass: () => direct.afterPass(),
        });
    }, 60_000);
    afterAll(() => direct.close());

    it("does not sync before signing in, and keeps no password", async () => {
        const report = await runner.syncNow();
        expect(report.errors.join(" ")).toMatch(/Sign in to AnkiWeb/);
        const signedIn = await direct.signIn(user, password);
        expect(signedIn.username).toBe(user);
        expect(JSON.stringify(account)).not.toContain(password);
    }, 60_000);

    it("downloads the collection on the first sync, and sends a card from Obsidian in the same pass", async () => {
        const report = await runner.syncNow();
        expect(report).toMatchObject({ pushed: 1, errors: [] });
        expect(saved).not.toBeNull();
        expect(noteOnPhone(phone("sync"))).toBeDefined();
    }, 60_000);

    it("brings a change made on the phone into the note", async () => {
        const [id, note] = noteOnPhone(phone("sync")) ?? ["", { fields: [] }];
        phone("edit", { note: Number(id), fields: [word, "the table", ...note.fields.slice(2)] });
        const report = await runner.syncNow();
        expect(report).toMatchObject({ pulled: 1, errors: [] });
        expect(vault.texts.get(PATH)).toContain(`${word}::the table`);
    }, 60_000);

    it("downloads AnkiWeb's collection when the phone forces a full sync, without asking when nothing is unsent", async () => {
        phone("force-full");
        const report = await runner.syncNow();
        expect(report.errors).toEqual([]);
        expect(downloadsConfirmed).toBe(0);
        expect(vault.texts.get(PATH)).toContain(`${word}::the table`);
    }, 60_000);

    it("keeps syncing on the copy without a network, and sends the change once it is back", async () => {
        // Notes keep their edit time in seconds and AnkiWeb keeps its own note on a tie,
        // so this edit must come a second after the phone's edit in the test before
        await new Promise((resolve) => setTimeout(resolve, 1100));
        // Change the answer only: the card keeps the Anki id the sync wrote under it
        const text = vault.texts.get(PATH) ?? "";
        vault.texts.set(PATH, text.replace(`${word}::the table`, `${word}::a table`));
        offline = true;
        const away = await runner.syncNow();
        offline = false;
        // The card changed in the copy; sending it to AnkiWeb failed
        expect(away.pushed).toBe(1);
        expect(away.errors.join(" ")).toMatch(/reach AnkiWeb/);
        const back = await runner.syncNow();
        expect(back.errors).toEqual([]);
        const onPhone = Object.values(phone("sync").notes).filter(
            (note) => note.fields[0] === word,
        );
        expect(onPhone.map((note) => note.fields[1])).toEqual(["a table"]);
    }, 60_000);
});
