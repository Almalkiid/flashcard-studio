/**
 * @jest-environment node
 *
 * Two-way sync against a real Anki sync server, with Anki's own Python package playing a second device.
 *
 * Needs ANKI_SYNC_SERVER (http://127.0.0.1:27701/), ANKI_SYNC_LOGIN (user:password) and ANKI_PEER_PYTHON (a Python
 * that has the `anki` package). An empty account is given a first collection. Skipped otherwise.
 *
 * The suites share one account, so run them one at a time: `jest tests/unit/ankiweb --runInBand`.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AnkiWebClient, clientVersionString, type HttpPost } from "src/ankiweb/client";
import { type LocalCollection, openLocalCollection } from "src/ankiweb/local-collection";
import { markModified, normalSync } from "src/ankiweb/normal-sync";
import { loadSql } from "src/import-export/sql-loader";

const server = process.env.ANKI_SYNC_SERVER ?? "";
const login = process.env.ANKI_SYNC_LOGIN ?? ":";
const python = process.env.ANKI_PEER_PYTHON ?? "";
const run = server && python && login !== ":" ? describe : describe.skip;
const [user, password] = login.split(":");
const peerFolder = mkdtempSync(join(tmpdir(), "anki-peer-"));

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

interface PeerView {
    sync: string;
    note?: number;
    deck?: number;
    notes: Record<string, { guid: string; fields: string[]; tags: string[] }>;
    cards: Record<string, { nid: number; did: number; type: number; queue: number; reps: number }>;
    decks: Record<string, string>;
    revlog: [number, number, number][];
}

function peer(command: string, args: object = {}): PeerView {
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
    return JSON.parse(out.trim().split("\n").pop() ?? "{}") as PeerView;
}

const clientVersion = clientVersionString("test", "linux");
let hostKey = "";
const newClient = () => new AnkiWebClient(nodePost, { clientVersion, endpoint: server, hostKey });

const one = (col: LocalCollection, sql: string, params: (string | number)[] = []) => {
    const statement = col.db.prepare(sql);
    statement.bind(params);
    const row = statement.step() ? statement.get() : null;
    statement.free();
    return row;
};

run("normal sync against Anki's own sync server", () => {
    let col: LocalCollection;

    beforeAll(async () => {
        hostKey = (
            await new AnkiWebClient(nodePost, { clientVersion, endpoint: server }).login(
                user,
                password,
            )
        ).hostKey;
        peer("seed");
        col = openLocalCollection(await newClient().download(), await loadSql());
        col.markInSync();
    }, 60_000);
    afterAll(() => col?.close());

    it("has nothing to do right after a download", async () => {
        const result = await normalSync(newClient(), col.db);
        expect(result.decision).toEqual({ kind: "none" });
    });

    it("receives a note another device added", async () => {
        const view = peer("add", { fields: ["perro", "dog"], deck: "Spanish", tags: ["animals"] });
        const result = await normalSync(newClient(), col.db);
        expect(result.decision).toEqual({ kind: "normal", localIsNewer: false });
        expect(result.received).toMatchObject({ notes: 1, cards: 1 });
        const note = one(col, "SELECT flds, tags, sfld FROM notes WHERE id = ?", [view.note]);
        expect(note).toEqual(["perro\x1fdog", " animals ", "perro"]);
        expect((await normalSync(newClient(), col.db)).decision.kind).toBe("none");
    }, 60_000);

    it("receives a review another device made", async () => {
        const [cardId] = Object.entries(peer("sync").cards).find(([, card]) => card.reps === 0);
        const view = peer("review", { card: Number(cardId), ease: 3 });
        const result = await normalSync(newClient(), col.db);
        expect(result.received.reviews).toBe(1);
        expect(one(col, "SELECT reps FROM cards WHERE id = ?", [Number(cardId)])).toEqual([1]);
        expect(view.revlog.some(([, cid]) => cid === Number(cardId))).toBe(true);
    }, 60_000);

    it("sends a note edited and a review made here", async () => {
        const [noteId] = one(col, "SELECT id FROM notes ORDER BY id LIMIT 1") as [number];
        const [cardId] = one(col, "SELECT id FROM cards WHERE nid = ?", [noteId]) as [number];
        const nowSecs = Math.floor(Date.now() / 1000);
        col.db.run("UPDATE notes SET flds = ?, mod = ?, usn = -1 WHERE id = ?", [
            "hola!\x1fhello!",
            nowSecs,
            noteId,
        ]);
        col.db.run("UPDATE cards SET reps = reps + 1, mod = ?, usn = -1 WHERE id = ?", [
            nowSecs,
            cardId,
        ]);
        const reviewId = Date.now();
        col.db.run("INSERT INTO revlog VALUES (?, ?, -1, 3, 1, 0, 2500, 4000, 0)", [
            reviewId,
            cardId,
        ]);
        markModified(col.db);

        const result = await normalSync(newClient(), col.db);
        expect(result.decision).toEqual({ kind: "normal", localIsNewer: true });
        expect(result.sent).toMatchObject({ notes: 1, cards: 1, reviews: 1 });
        expect((await normalSync(newClient(), col.db)).decision.kind).toBe("none");

        const view = peer("sync");
        expect(view.notes[String(noteId)].fields).toEqual(["hola!", "hello!"]);
        expect(view.revlog).toContainEqual([reviewId, cardId, 3]);
        // The other device's sync moves AnkiWeb's clock on, but brings nothing new
        const after = await normalSync(newClient(), col.db);
        expect(after.received).toEqual({ notes: 0, cards: 0, reviews: 0, deletions: 0, other: 0 });
    }, 60_000);

    it("keeps a local edit that is newer than the other device's", async () => {
        const [noteId] = one(col, "SELECT id FROM notes ORDER BY id LIMIT 1") as [number];
        peer("edit", { note: noteId, fields: ["older", "remote"] });
        col.db.run("UPDATE notes SET flds = ?, mod = ?, usn = -1 WHERE id = ?", [
            "newer\x1flocal",
            Math.floor(Date.now() / 1000) + 60,
            noteId,
        ]);
        markModified(col.db);
        await normalSync(newClient(), col.db);
        expect(one(col, "SELECT flds FROM notes WHERE id = ?", [noteId])).toEqual([
            "newer\x1flocal",
        ]);
        expect(peer("sync").notes[String(noteId)].fields).toEqual(["newer", "local"]);
    }, 60_000);

    it("deletes what another device deleted, and the other way round", async () => {
        const added = peer("add", { fields: ["borrar", "delete me"], deck: "Spanish" });
        await normalSync(newClient(), col.db);
        expect(one(col, "SELECT count() FROM notes WHERE id = ?", [added.note])).toEqual([1]);
        peer("delete", { note: added.note });
        const result = await normalSync(newClient(), col.db);
        expect(result.received.deletions).toBe(2);
        expect(one(col, "SELECT count() FROM notes WHERE id = ?", [added.note])).toEqual([0]);
        expect(one(col, "SELECT count() FROM cards WHERE nid = ?", [added.note])).toEqual([0]);

        const second = peer("add", { fields: ["quitar", "remove here"], deck: "Spanish" });
        await normalSync(newClient(), col.db);
        const [cardId] = one(col, "SELECT id FROM cards WHERE nid = ?", [second.note]) as [number];
        col.db.run("DELETE FROM cards WHERE id = ?", [cardId]);
        col.db.run("DELETE FROM notes WHERE id = ?", [second.note]);
        col.db.run("INSERT INTO graves VALUES (?, 0, -1), (?, 1, -1)", [cardId, second.note]);
        markModified(col.db);
        expect((await normalSync(newClient(), col.db)).sent.deletions).toBe(2);
        expect(peer("sync").notes[String(second.note)]).toBeUndefined();
    }, 60_000);

    it("receives new and renamed decks as Anki describes them", async () => {
        const run = Date.now().toString(36);
        const added = peer("add-deck", { name: `Spanish::Verbs ${run}` });
        await normalSync(newClient(), col.db);
        expect(one(col, "SELECT name FROM decks WHERE id = ?", [added.deck])).toEqual([
            `Spanish\x1fVerbs ${run}`,
        ]);
        const renamed = peer("rename-deck", {
            deck: added.deck,
            name: `Spanish::Irregular ${run}`,
        });
        await normalSync(newClient(), col.db);
        const name = renamed.decks[String(added.deck)];
        expect(name).toBe(`Spanish::Irregular ${run}`);
        expect(one(col, "SELECT name FROM decks WHERE id = ?", [added.deck])).toEqual([
            name.split("::").join("\x1f"),
        ]);
        const legacy = one(col, "SELECT json FROM fs_legacy WHERE kind = 'deck' AND id = ?", [
            added.deck,
        ]);
        expect(JSON.parse(String(legacy?.[0]))).toMatchObject({ name });
    }, 60_000);
});
