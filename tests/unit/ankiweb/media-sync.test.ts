/**
 * @jest-environment node
 *
 * The media sync's own rules, against a fake AnkiWeb: batching, conflicts with changes made on another device, and
 * the count check. media-sync-server.test.ts runs it against a real Anki sync server.
 */
import { unzipSync } from "fflate";
import type { Database } from "sql.js";

import type { AnkiWebClient, MediaChange } from "src/ankiweb/client";
import {
    deleteMedia,
    ensureMediaTables,
    mediaName,
    mediaSync,
    sha1Hex,
    storeMedia,
} from "src/ankiweb/media-sync";
import { loadSql } from "src/import-export/sql-loader";

const bytes = (text: string) => new TextEncoder().encode(text);

class FakeAnkiWeb {
    usn = 0;
    changes: MediaChange[] = [];
    uploads: [string, string | null][][] = [];
    sane = true;

    mediaBegin = () => Promise.resolve(this.usn);
    mediaChanges = (lastUsn: number) =>
        Promise.resolve(this.changes.filter((change) => change.usn > lastUsn).slice(0, 3));
    mediaUpload = (zip: Uint8Array) => {
        const entries = unzipSync(zip);
        const meta = JSON.parse(new TextDecoder().decode(entries._meta)) as [
            string,
            string | null,
        ][];
        this.uploads.push(meta);
        this.usn += meta.length;
        return Promise.resolve({ processed: meta.length, usn: this.usn });
    };
    mediaSanity = () => Promise.resolve(this.sane);
}

async function setup(): Promise<{ db: Database; web: FakeAnkiWeb; client: AnkiWebClient }> {
    const SQL = await loadSql();
    const db = new SQL.Database();
    ensureMediaTables(db);
    const web = new FakeAnkiWeb();
    return { db, web, client: web as unknown as AnkiWebClient };
}

const index = (db: Database) =>
    (db.exec("SELECT name, data IS NULL, sha1, pending FROM fs_media ORDER BY name")[0]?.values ??
        []) as [string, number, string, number][];

describe("mediaSync", () => {
    it("sends files 25 at a time, and deletions with them", async () => {
        const { db, web, client } = await setup();
        for (let at = 0; at < 30; at++) await storeMedia(db, `f${at}.txt`, bytes(`file ${at}`));
        deleteMedia(db, "f0.txt");
        expect(await mediaSync(client, db)).toEqual({
            received: 0,
            sent: 30,
            resyncRequired: false,
        });
        expect(web.uploads.map((meta) => meta.length)).toEqual([25, 5]);
        expect(web.uploads[0][0]).toEqual(["f0.txt", null]);
        expect(web.uploads[0][1]).toEqual(["f1.txt", "1"]);
        // The deleted file leaves the index; the others stay, sent
        expect(index(db)).toHaveLength(29);
        expect(index(db).every(([, , , pending]) => pending === 0)).toBe(true);
        expect(await mediaSync(client, db)).toEqual({
            received: 0,
            sent: 0,
            resyncRequired: false,
        });
    });

    it("takes AnkiWeb's changes the way Anki does for its media folder", async () => {
        const { db, web, client } = await setup();
        const same = await sha1Hex(bytes("same"));
        await storeMedia(db, "pending-same.txt", bytes("same"));
        await storeMedia(db, "pending-other.txt", bytes("mine"));
        await storeMedia(db, "pending-gone.txt", bytes("kept"));
        web.changes = [
            { name: "new.txt", usn: 1, sha1: "aa" },
            // The same file as the one waiting here: nothing to send
            { name: "pending-same.txt", usn: 2, sha1: same },
            // Another device's version wins over the one waiting here
            { name: "pending-other.txt", usn: 3, sha1: "bb" },
            // Deleted elsewhere, changed here: the change here is kept and sent
            { name: "pending-gone.txt", usn: 4, sha1: "" },
            { name: "new.txt", usn: 5, sha1: "" },
        ];
        web.usn = 5;
        const result = await mediaSync(client, db);
        expect(result).toEqual({ received: 3, sent: 1, resyncRequired: false });
        expect(web.uploads).toEqual([[["pending-gone.txt", "0"]]]);
        expect(index(db)).toEqual([
            ["pending-gone.txt", 0, await sha1Hex(bytes("kept")), 0],
            ["pending-other.txt", 1, "bb", 0],
            ["pending-same.txt", 0, same, 0],
        ]);
    });

    it("starts again from nothing when AnkiWeb counts the files differently", async () => {
        const { db, web, client } = await setup();
        await storeMedia(db, "mine.txt", bytes("mine"));
        web.changes = [{ name: "theirs.txt", usn: 1, sha1: "cc" }];
        web.usn = 1;
        web.sane = false;
        expect((await mediaSync(client, db)).resyncRequired).toBe(true);
        // Files known by name only go; this device's own wait to be sent again
        expect(index(db)).toEqual([["mine.txt", 0, await sha1Hex(bytes("mine")), 1]]);
    });

    it("does not send a file stored again unchanged", async () => {
        const { db, web, client } = await setup();
        await storeMedia(db, "a.txt", bytes("a"));
        await mediaSync(client, db);
        await storeMedia(db, "a.txt", bytes("a"));
        expect((await mediaSync(client, db)).sent).toBe(0);
        expect(web.uploads).toHaveLength(1);
    });
});

describe("mediaName", () => {
    it("takes Anki's media names only", () => {
        expect(mediaName("cafe\u0301.png")).toBe("caf\u00e9.png");
        expect(mediaName("a/b.png")).toBeNull();
        expect(mediaName("a\\b.png")).toBeNull();
        expect(mediaName("..")).toBeNull();
        expect(mediaName("")).toBeNull();
    });
});
