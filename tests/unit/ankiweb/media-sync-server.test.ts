/**
 * @jest-environment node
 *
 * Media between Flashcard Studio's copy of the collection and Anki on another device, through a real Anki sync server.
 * Needs the same variables as normal-sync-server.test.ts; skipped otherwise. Run with the other server suites one at a
 * time: `jest tests/unit/ankiweb --runInBand`.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AnkiConnect } from "src/anki-sync/anki-connect";
import { AnkiWebClient, clientVersionString, type HttpPost } from "src/ankiweb/client";
import { LocalAnki } from "src/ankiweb/local-anki";
import { type LocalCollection, openLocalCollection } from "src/ankiweb/local-collection";
import { fetchMediaFiles, mediaSync } from "src/ankiweb/media-sync";
import { loadSql } from "src/import-export/sql-loader";

const server = process.env.ANKI_SYNC_SERVER ?? "";
const login = process.env.ANKI_SYNC_LOGIN ?? ":";
const python = process.env.ANKI_PEER_PYTHON ?? "";
const run = server && python && login !== ":" ? describe : describe.skip;
const [user, password] = login.split(":");
const peerFolder = mkdtempSync(join(tmpdir(), "anki-phone-media-"));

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

function phone(
    command: string,
    args: object = {},
): { media: Record<string, string>; name?: string } {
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
    return JSON.parse(out.trim().split("\n").pop() ?? "{}") as {
        media: Record<string, string>;
        name?: string;
    };
}

const clientVersion = clientVersionString("test", "linux");
const sha1 = (text: string) => createHash("sha1").update(text).digest("hex");
const base64 = (text: string) => Buffer.from(text).toString("base64");

run("media with AnkiWeb", () => {
    let col: LocalCollection;
    let web: AnkiWebClient;
    let client: AnkiConnect;
    const tag = Date.now().toString(36);
    const fromObsidian = `obsidian-${tag}.txt`;
    const fromPhone = `phone-${tag}.txt`;

    beforeAll(async () => {
        const { hostKey } = await new AnkiWebClient(nodePost, {
            clientVersion,
            endpoint: server,
        }).login(user, password);
        web = new AnkiWebClient(nodePost, { clientVersion, endpoint: server, hostKey });
        phone("media");
        col = openLocalCollection(await web.download(), await loadSql());
        col.markInSync();
        const local = new LocalAnki(col.db, {
            profile: "AnkiWeb",
            fetchMedia: (names) => fetchMediaFiles(web, col.db, names),
        });
        client = new AnkiConnect("ankiweb://local", local.request);
        // A first media sync takes in what AnkiWeb already has
        expect((await mediaSync(web, col.db)).resyncRequired).toBe(false);
    }, 60_000);
    afterAll(() => col?.close());

    it("sends a file stored in Obsidian to Anki on another device", async () => {
        await client.call("storeMediaFile", {
            filename: fromObsidian,
            data: base64("from obsidian"),
        });
        expect(await mediaSync(web, col.db)).toEqual({
            received: 0,
            sent: 1,
            resyncRequired: false,
        });
        expect(phone("media").media[fromObsidian]).toBe(sha1("from obsidian"));
        // Nothing more to do
        expect(await mediaSync(web, col.db)).toEqual({
            received: 0,
            sent: 0,
            resyncRequired: false,
        });
    }, 60_000);

    it("knows a file added in Anki by name, and downloads it when the card sync asks for it", async () => {
        expect(phone("add-media", { name: fromPhone, text: "from the phone" }).name).toBe(
            fromPhone,
        );
        const result = await mediaSync(web, col.db);
        expect(result).toMatchObject({ sent: 0, resyncRequired: false });
        expect(result.received).toBeGreaterThanOrEqual(1);
        const stored = col.db.exec("SELECT data, sha1 FROM fs_media WHERE name = ?", [fromPhone]);
        expect(stored[0].values).toEqual([[null, sha1("from the phone")]]);
        expect(await client.call("retrieveMediaFile", { filename: fromPhone })).toBe(
            base64("from the phone"),
        );
    }, 60_000);

    it("deletes files both ways", async () => {
        await client.call("deleteMediaFile", { filename: fromObsidian });
        expect(await mediaSync(web, col.db)).toMatchObject({ sent: 1, resyncRequired: false });
        expect(phone("media").media[fromObsidian]).toBeUndefined();

        phone("delete-media", { name: fromPhone });
        expect(await mediaSync(web, col.db)).toMatchObject({ received: 1, resyncRequired: false });
        expect(await client.call("retrieveMediaFile", { filename: fromPhone })).toBe(false);
    }, 60_000);
});
