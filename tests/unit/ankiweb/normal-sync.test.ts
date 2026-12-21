/**
 * @jest-environment node
 */
import type { Database } from "sql.js";

import type { AnkiWebClient, ServerMeta, SyncStepMethod } from "src/ankiweb/client";
import {
    CHUNK_SIZE,
    decide,
    fieldChecksum,
    localMeta,
    markModified,
    normalSync,
    stripHtmlKeepMedia,
} from "src/ankiweb/normal-sync";
import { loadSql } from "src/import-export/sql-loader";

const NOW = 1_800_000_000_000;

async function replica(): Promise<Database> {
    const SQL = await loadSql();
    const db = new SQL.Database();
    db.run(`
        CREATE TABLE col (id integer PRIMARY KEY, crt integer, mod integer, scm integer, ver integer, dty integer,
            usn integer, ls integer, conf text, models text, decks text, dconf text, tags text);
        INSERT INTO col VALUES (1, 0, ${NOW - 5000}, 100, 18, 0, 10, ${NOW - 5000}, '', '', '', '', '');
        CREATE TABLE notes (id integer PRIMARY KEY, guid text, mid integer, mod integer, usn integer, tags text,
            flds text, sfld integer, csum integer, flags integer, data text);
        CREATE TABLE cards (id integer PRIMARY KEY, nid integer, did integer, ord integer, mod integer, usn integer,
            type integer, queue integer, due integer, ivl integer, factor integer, reps integer, lapses integer,
            left integer, odue integer, odid integer, flags integer, data text);
        CREATE TABLE revlog (id integer PRIMARY KEY, cid integer, usn integer, ease integer, ivl integer,
            lastIvl integer, factor integer, time integer, type integer);
        CREATE TABLE graves (oid integer, type integer, usn integer, PRIMARY KEY (oid, type)) WITHOUT ROWID;
        CREATE TABLE decks (id integer PRIMARY KEY, name text UNIQUE, mtime_secs integer, usn integer,
            common blob, kind blob);
        CREATE TABLE deck_config (id integer PRIMARY KEY, name text, mtime_secs integer, usn integer, config blob);
        CREATE TABLE notetypes (id integer PRIMARY KEY, name text UNIQUE, mtime_secs integer, usn integer,
            config blob);
        CREATE TABLE fields (ntid integer, ord integer, name text, config blob, PRIMARY KEY (ntid, ord));
        CREATE TABLE templates (ntid integer, ord integer, name text, mtime_secs integer, usn integer,
            config blob, PRIMARY KEY (ntid, ord));
        CREATE TABLE tags (tag text PRIMARY KEY, usn integer, collapsed boolean, config blob);
        CREATE TABLE config (KEY text PRIMARY KEY, usn integer, mtime_secs integer, val blob);
        INSERT INTO decks VALUES (1, 'Default', 0, 0, x'', x'');
        INSERT INTO deck_config VALUES (1, 'Default', 0, 0, x'');
        INSERT INTO notetypes VALUES (7, 'Basic', 0, 0, x'');
        INSERT INTO fields VALUES (7, 0, 'Front', x''), (7, 1, 'Back', x'');
        INSERT INTO templates VALUES (7, 0, 'Card 1', 0, 0, x'');
        INSERT INTO notes VALUES (1, 'g1', 7, 100, 5, '', 'a\x1fb', 'a', 0, 0, '');
        INSERT INTO cards VALUES (11, 1, 1, 0, 100, 5, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, '{}');
    `);
    return db;
}

const meta = (overrides: Partial<ServerMeta> = {}): ServerMeta => ({
    modified: NOW - 5000,
    schema: 100,
    usn: 20,
    serverTime: NOW / 1000,
    message: "",
    empty: false,
    mediaUsn: 0,
    ...overrides,
});

type Handler = (input: unknown) => unknown;

/** A server that answers each step from `handlers`, with harmless defaults for the rest. */
function fakeServer(remote: ServerMeta, handlers: Partial<Record<SyncStepMethod, Handler>> = {}) {
    const calls: { method: SyncStepMethod; input: unknown }[] = [];
    const defaults: Record<SyncStepMethod, Handler> = {
        start: () => ({ cards: [], notes: [], decks: [] }),
        applyGraves: () => null,
        applyChanges: () => ({ models: [], decks: [[], []], tags: [] }),
        chunk: () => ({ done: true }),
        applyChunk: () => null,
        sanityCheck2: () => ({ status: "ok" }),
        finish: () => NOW + 1000,
        abort: () => null,
    };
    const client = {
        meta: () => Promise.resolve(remote),
        syncStep: (method: SyncStepMethod, input: unknown) => {
            calls.push({ method, input });
            try {
                return Promise.resolve((handlers[method] ?? defaults[method])(input));
            } catch (error) {
                return Promise.reject(error instanceof Error ? error : new Error(String(error)));
            }
        },
    } as unknown as AnkiWebClient;
    return { client, calls, steps: () => calls.map((call) => call.method) };
}

const value = (db: Database, sql: string) => db.exec(sql)[0]?.values[0]?.[0];

describe("decide", () => {
    const local = { modified: 10, schema: 1, usn: 3, lastSync: 10, empty: false };
    it("follows Anki's rules", () => {
        expect(decide(local, meta({ modified: 10, schema: 1 }))).toEqual({ kind: "none" });
        expect(decide(local, meta({ modified: 12, schema: 1 }))).toEqual({
            kind: "normal",
            localIsNewer: false,
        });
        expect(decide({ ...local, modified: 20 }, meta({ modified: 12, schema: 1 }))).toEqual({
            kind: "normal",
            localIsNewer: true,
        });
        expect(decide(local, meta({ modified: 12, schema: 2, empty: true }))).toEqual({
            kind: "full",
            uploadOk: true,
            downloadOk: false,
        });
    });
});

describe("note text helpers", () => {
    it("strips HTML but keeps image file names", () => {
        expect(stripHtmlKeepMedia('<b>gato</b> <img src="cat.jpg"> &amp; &#233;')).toBe(
            "gato  cat.jpg  & é",
        );
    });
    it("checksums the stripped field like Anki", async () => {
        // sha1("hola") starts 99800b85
        expect(await fieldChecksum("<i>hola</i>")).toBe(0x99800b85);
    });
});

describe("normalSync", () => {
    it("does nothing when both sides are the same", async () => {
        const db = await replica();
        const { client, calls } = fakeServer(meta());
        expect((await normalSync(client, db, { nowMs: () => NOW })).decision).toEqual({
            kind: "none",
        });
        expect(calls).toEqual([]);
    });

    it("refuses when the device clock is far off", async () => {
        const db = await replica();
        const { client } = fakeServer(meta({ serverTime: NOW / 1000 + 600 }));
        await expect(normalSync(client, db, { nowMs: () => NOW })).rejects.toThrow(/clock/);
    });

    it("leaves both sides alone when only a full sync would do", async () => {
        const db = await replica();
        const { client, calls } = fakeServer(meta({ modified: NOW, schema: 999 }));
        const result = await normalSync(client, db, { nowMs: () => NOW });
        expect(result.decision.kind).toBe("full");
        expect(calls).toEqual([]);
    });

    it("runs the steps in order and records the new sync point", async () => {
        const db = await replica();
        db.run("UPDATE notes SET flds = 'x\x1fy', usn = -1, mod = 200 WHERE id = 1");
        db.run("INSERT INTO revlog VALUES (5, 11, -1, 3, 1, 0, 2500, 3000, 1)");
        db.run("INSERT INTO graves VALUES (99, 1, -1)");
        db.run("INSERT INTO tags VALUES ('new-tag', -1, 0, NULL)");
        markModified(db, NOW);
        const { client, calls, steps } = fakeServer(meta());
        const result = await normalSync(client, db, { nowMs: () => NOW });
        expect(steps()).toEqual([
            "start",
            "applyGraves",
            "applyChanges",
            "chunk",
            "applyChunk",
            "sanityCheck2",
            "finish",
        ]);
        expect(calls[0].input).toEqual({ minUsn: 10, lnewer: true });
        expect(calls[1].input).toEqual({ chunk: { cards: [], notes: [99], decks: [] } });
        expect(calls[2].input).toEqual({
            changes: { models: [], decks: [[], []], tags: ["new-tag"] },
        });
        expect(calls[4].input).toEqual({
            chunk: {
                done: true,
                revlog: [[5, 11, 20, 3, 1, 0, 2500, 3000, 1]],
                notes: [[1, "g1", 7, 200, 20, "", "x\x1fy", "", "", 0, ""]],
            },
        });
        expect(result.sent).toEqual({ notes: 1, cards: 0, reviews: 1, deletions: 1, other: 1 });
        expect(localMeta(db)).toMatchObject({
            modified: NOW + 1000,
            lastSync: NOW + 1000,
            usn: 21,
        });
        expect(value(db, "SELECT count() FROM notes WHERE usn = -1")).toBe(0);
    });

    it("takes in what the server sends, unless the local copy changed it later", async () => {
        const db = await replica();
        db.run("UPDATE cards SET reps = 9, usn = -1, mod = 500 WHERE id = 11");
        const { client } = fakeServer(meta({ modified: NOW }), {
            chunk: () => ({
                done: true,
                revlog: [[6, 11, 20, 3, 1, 0, 2500, 3000, 1]],
                // Older than the local change, so it loses
                cards: [[11, 1, 1, 0, 400, 20, 2, 2, 5, 5, 2500, 3, 0, 0, 0, 0, 0, "{}"]],
                notes: [[2, "g2", 7, 300, 20, " t ", "<b>new</b>\x1fback", "", "", 0, ""]],
            }),
            applyChanges: () => ({
                models: [],
                decks: [[{ id: 5, name: "Lang::Spanish", mod: 300, usn: 20, dyn: 0 }], []],
                tags: ["t"],
            }),
        });
        const result = await normalSync(client, db, { nowMs: () => NOW });
        expect(result.received).toEqual({ notes: 1, cards: 0, reviews: 1, deletions: 0, other: 2 });
        expect(value(db, "SELECT reps FROM cards WHERE id = 11")).toBe(9);
        expect(db.exec("SELECT sfld, csum FROM notes WHERE id = 2")[0].values[0]).toEqual([
            "new",
            await fieldChecksum("new"),
        ]);
        expect(value(db, "SELECT name FROM decks WHERE id = 5")).toBe("Lang\x1fSpanish");
        expect(
            JSON.parse(String(value(db, "SELECT json FROM fs_legacy WHERE id = 5"))),
        ).toMatchObject({
            name: "Lang::Spanish",
        });
    });

    it("applies the server's deletions", async () => {
        const db = await replica();
        const { client } = fakeServer(meta({ modified: NOW }), {
            start: () => ({ cards: [11], notes: [1], decks: [] }),
        });
        expect((await normalSync(client, db, { nowMs: () => NOW })).received.deletions).toBe(2);
        expect(value(db, "SELECT count() FROM notes")).toBe(0);
        expect(value(db, "SELECT count() FROM graves WHERE usn = 20")).toBe(2);
    });

    it("rolls everything back and tells the server to abort when a step fails", async () => {
        const db = await replica();
        db.run("UPDATE notes SET usn = -1, mod = 200 WHERE id = 1");
        markModified(db, NOW);
        const snapshot = () =>
            ["col", "notes", "cards", "revlog", "graves", "decks", "tags"].map((table) =>
                db.exec(`SELECT * FROM ${table}`),
            );
        const before = snapshot();
        const { client, steps } = fakeServer(meta(), {
            chunk: () => {
                throw new Error("connection lost");
            },
        });
        await expect(normalSync(client, db, { nowMs: () => NOW })).rejects.toThrow(
            "connection lost",
        );
        expect(steps()).toEqual(["start", "applyChanges", "chunk", "abort"]);
        expect(snapshot()).toEqual(before);
        expect(value(db, "SELECT usn FROM notes WHERE id = 1")).toBe(-1);
    });

    it("refuses a note type whose fields changed elsewhere, which needs a full sync", async () => {
        const db = await replica();
        const { client } = fakeServer(meta({ modified: NOW }), {
            applyChanges: () => ({
                models: [
                    { id: 7, name: "Basic", mod: 50, usn: 20, flds: [{}, {}, {}], tmpls: [{}] },
                ],
                decks: [[], []],
                tags: [],
            }),
        });
        await expect(normalSync(client, db, { nowMs: () => NOW })).rejects.toThrow(
            /fields or card types/,
        );
        expect(value(db, "SELECT count() FROM fs_legacy")).toBe(0);
    });

    it("undoes the sync and forces a full one when the counts disagree", async () => {
        const db = await replica();
        const { client } = fakeServer(meta({ modified: NOW }), {
            sanityCheck2: () => ({ status: "bad", c: [], s: [] }),
        });
        await expect(normalSync(client, db, { nowMs: () => NOW })).rejects.toThrow(/disagree/);
        expect(localMeta(db).schema).toBe(NOW);
    });

    it("will not send a pending note type it has no description of", async () => {
        const db = await replica();
        db.run("UPDATE notetypes SET usn = -1 WHERE id = 7");
        markModified(db, NOW);
        const { client, steps } = fakeServer(meta());
        await expect(normalSync(client, db, { nowMs: () => NOW })).rejects.toThrow(
            /cannot describe/,
        );
        expect(steps()).toEqual(["start", "abort"]);
    });

    it("sends large changes in chunks of the protocol's size", async () => {
        const db = await replica();
        for (let i = 0; i < CHUNK_SIZE + 10; i++)
            db.run("INSERT INTO revlog VALUES (?, 11, -1, 3, 1, 0, 2500, 3000, 1)", [1000 + i]);
        markModified(db, NOW);
        const { client, calls } = fakeServer(meta());
        await normalSync(client, db, { nowMs: () => NOW });
        const chunks = calls
            .filter((call) => call.method === "applyChunk")
            .map((call) => (call.input as { chunk: { done: boolean; revlog?: unknown[] } }).chunk);
        expect(chunks.map((chunk) => [chunk.revlog?.length ?? 0, chunk.done])).toEqual([
            [CHUNK_SIZE, false],
            [10, true],
        ]);
    });
});
