/**
 * @jest-environment node
 */
import type { SqlJsStatic } from "sql.js";

import { openLocalCollection } from "src/ankiweb/local-collection";
import { loadSql } from "src/import-export/sql-loader";

const DECKS =
    "CREATE TABLE decks (id integer PRIMARY KEY NOT NULL, name text NOT NULL COLLATE unicase)";

/** A tiny database shaped like an Anki collection, with a column declared the way Anki declares it. */
function fakeCollection(SQL: SqlJsStatic): Uint8Array {
    const db = new SQL.Database();
    db.run("CREATE TABLE col (ver integer, mod integer, usn integer, ls integer)");
    db.run("INSERT INTO col VALUES (18, 500, 7, 0)");
    db.run("CREATE TABLE notes (id integer)");
    db.run("INSERT INTO notes VALUES (1), (2)");
    db.run("CREATE TABLE cards (id integer)");
    db.run("INSERT INTO cards VALUES (1), (2), (3)");
    db.run("CREATE TABLE revlog (id integer)");
    db.run("CREATE TABLE decks (id integer PRIMARY KEY NOT NULL, name text NOT NULL)");
    db.run("INSERT INTO decks VALUES (1, 'Default'), (2, 'spanish')");
    // SQLite refuses to create a table with a collation it does not know, so it is written into the schema
    db.run("PRAGMA writable_schema = ON");
    db.run("UPDATE sqlite_master SET sql = ? WHERE name = 'decks'", [DECKS]);
    db.run("PRAGMA writable_schema = OFF");
    const bytes = db.export();
    db.close();
    return bytes;
}

describe("openLocalCollection", () => {
    it("opens a collection whose schema uses Anki's unicase collation", async () => {
        const SQL = await loadSql();
        const bytes = fakeCollection(SQL);
        // sql.js on its own cannot query it
        const plain = new SQL.Database(bytes);
        expect(() => plain.exec("SELECT name FROM decks ORDER BY name")).toThrow(/unicase/);
        plain.close();

        const col = openLocalCollection(bytes, SQL);
        expect(col.db.exec("SELECT name FROM decks ORDER BY name")[0].values).toEqual([
            ["Default"],
            ["spanish"],
        ]);
        expect(col.summary()).toEqual({
            notes: 2,
            cards: 3,
            decks: 2,
            reviews: 0,
            schemaVersion: 18,
            usn: 7,
            modified: 500,
        });
        col.markInSync();
        expect(col.db.exec("SELECT ls FROM col")[0].values[0][0]).toBe(500);

        const restored = new SQL.Database(col.exportOriginal());
        expect(
            restored.exec("SELECT sql FROM sqlite_master WHERE name = 'decks'")[0].values[0][0],
        ).toBe(DECKS);
        expect(restored.exec("SELECT ls FROM col")[0].values[0][0]).toBe(500);
        restored.close();
        col.close();
    });

    it("refuses a file that is not a database", async () => {
        const SQL = await loadSql();
        expect(() =>
            openLocalCollection(new TextEncoder().encode("not sqlite at all, sorry"), SQL),
        ).toThrow();
    });
});
