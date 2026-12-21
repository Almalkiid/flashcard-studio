import type { Database, SqlJsStatic } from "sql.js";

/**
 * Flashcard Studio's own copy of the AnkiWeb collection, the "replica". Normal syncs exchange changes between it
 * and AnkiWeb, so it has to hold exactly what AnkiWeb holds.
 *
 * Anki declares a few columns `COLLATE unicase`, a collation sql.js does not have, and SQLite cannot even plan a
 * query that touches one. The working database therefore drops that word from the schema. The original statements
 * are kept, so the schema can be put back as it was before the file ever leaves this device.
 */

export interface CollectionSummary {
    notes: number;
    cards: number;
    decks: number;
    reviews: number;
    /** The schema version Anki stored in the collection (18 for current Anki). */
    schemaVersion: number;
    /** The collection's own update sequence number. */
    usn: number;
    /** When the collection last changed, in milliseconds. */
    modified: number;
}

export interface LocalCollection {
    readonly db: Database;
    summary(): CollectionSummary;
    /** Records that the collection matches AnkiWeb now, as Anki does after a full download or upload. */
    markInSync(): void;
    /** The database as Anki would store it, with its original schema. */
    exportOriginal(): Uint8Array;
    close(): void;
}

const COLLATION = /\s+collate\s+unicase\b/gi;

function single(db: Database, sql: string): number {
    const rows = db.exec(sql);
    const value = rows[0]?.values[0]?.[0];
    return typeof value === "number" ? value : Number(value ?? 0);
}

function setSchemaSql(db: Database, statements: Map<string, string>): void {
    if (statements.size === 0) return;
    db.run("PRAGMA writable_schema = ON");
    try {
        for (const [name, sql] of statements)
            db.run("UPDATE sqlite_master SET sql = ? WHERE name = ?", [sql, name]);
    } finally {
        db.run("PRAGMA writable_schema = OFF");
    }
}

export function openLocalCollection(bytes: Uint8Array, SQL: SqlJsStatic): LocalCollection {
    const db = new SQL.Database(bytes);
    const original = new Map<string, string>();
    try {
        const rows = db.exec(
            "SELECT name, sql FROM sqlite_master WHERE sql LIKE '%collate unicase%'",
        );
        for (const [name, sql] of rows[0]?.values ?? []) original.set(String(name), String(sql));
        setSchemaSql(
            db,
            new Map([...original].map(([name, sql]) => [name, sql.replace(COLLATION, "")])),
        );
        // A schema written through writable_schema takes effect for the next connection only
        const working = db.export();
        db.close();
        return wrap(new SQL.Database(working), original, SQL);
    } catch (error) {
        db.close();
        throw error;
    }
}

function wrap(db: Database, original: Map<string, string>, SQL: SqlJsStatic): LocalCollection {
    const check = db.exec("PRAGMA quick_check");
    if (check[0]?.values[0]?.[0] !== "ok") {
        db.close();
        throw new Error("The downloaded collection is damaged.");
    }
    return {
        db,
        summary: () => ({
            notes: single(db, "SELECT count() FROM notes"),
            cards: single(db, "SELECT count() FROM cards"),
            decks: single(db, "SELECT count() FROM decks"),
            reviews: single(db, "SELECT count() FROM revlog"),
            schemaVersion: single(db, "SELECT ver FROM col"),
            usn: single(db, "SELECT usn FROM col"),
            modified: single(db, "SELECT mod FROM col"),
        }),
        markInSync: () => db.run("UPDATE col SET ls = mod"),
        exportOriginal: () => {
            const copy = new SQL.Database(db.export());
            try {
                setSchemaSql(copy, original);
                return copy.export();
            } finally {
                copy.close();
            }
        },
        close: () => db.close(),
    };
}
