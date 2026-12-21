import type { Database, SqlValue } from "sql.js";

import { type AnkiWebClient, AnkiWebError, type ServerMeta } from "src/ankiweb/client";
import { protoNumber, readProtoFields } from "src/import-export/protobuf-lite";

/**
 * A normal (incremental) sync between Flashcard Studio's replica of the collection and AnkiWeb.
 *
 * Both sides number their changes with update sequence numbers (usn). A row the replica changed and AnkiWeb has not
 * seen yet carries usn -1. A sync:
 *
 * 1. compares the two sides' modification and schema times, to tell whether a sync is needed and whether a normal
 *    one is possible;
 * 2. `start`: AnkiWeb sends what it deleted since the replica's last sync, and the replica sends what it deleted;
 * 3. `applyChanges`: both sides swap changed note types, decks, deck presets and tags in one request each;
 * 4. `chunk`: AnkiWeb streams its changed review entries, cards and notes; `applyChunk`: the replica streams its own;
 * 5. `sanityCheck2`: both sides compare row counts, so that a sync that went wrong is noticed;
 * 6. `finish`: AnkiWeb commits and returns its new modification time.
 *
 * Everything the replica does in steps 2 to 6 happens inside one transaction, rolled back (and the server told to
 * abort) if anything fails, so a broken sync leaves the replica as it was.
 *
 * Note types, decks and deck presets travel in Anki's JSON layout, while the downloaded database stores them as
 * protobuf. Converting between the two is neither needed nor safe here: the JSON AnkiWeb sends is kept as it came, in
 * a table of the replica's own (`fs_legacy`), and is what the replica reads from then on. The native rows stay, with
 * the same id, name, time and usn, so that both sides still count the same objects.
 */

export const CHUNK_SIZE = 250;
const PENDING = -1;
/** How far the device clock may be from AnkiWeb's, as Anki allows. */
const MAX_CLOCK_SKEW_SECS = 300;
const NATIVE_SEPARATOR = "\x1f";
const FIELD_SEPARATOR = "\x1f";

const GRAVE_CARD = 0;
const GRAVE_NOTE = 1;
const GRAVE_DECK = 2;

export type LegacyKind = "notetype" | "deck" | "deckConfig";
type LegacyObject = Record<string, unknown> & {
    id: number;
    name: string;
    mod: number;
    usn: number;
};

export interface LocalMeta {
    modified: number;
    schema: number;
    usn: number;
    lastSync: number;
    empty: boolean;
}

export type SyncDecision =
    | { kind: "none" }
    | { kind: "normal"; localIsNewer: boolean }
    /** The two sides can no longer be merged: one must replace the other. */
    | { kind: "full"; uploadOk: boolean; downloadOk: boolean };

export interface SyncCounts {
    notes: number;
    cards: number;
    reviews: number;
    deletions: number;
    other: number;
}

export interface NormalSyncResult {
    decision: SyncDecision;
    /** What AnkiWeb sent and the replica took in. */
    received: SyncCounts;
    /** What the replica sent. */
    sent: SyncCounts;
    serverMessage: string;
}

export class SyncConflictError extends AnkiWebError {
    constructor(message: string) {
        super("refused", message);
        this.name = "SyncConflictError";
    }
}

interface Graves {
    cards: number[];
    notes: number[];
    decks: number[];
}

interface UnchunkedChanges {
    models: LegacyObject[];
    decks: [LegacyObject[], LegacyObject[]];
    tags: string[];
    conf?: Record<string, unknown>;
    crt?: number;
}

interface Chunk {
    done: boolean;
    revlog?: SqlValue[][];
    cards?: SqlValue[][];
    notes?: SqlValue[][];
}

interface SanityReply {
    status: "ok" | "bad";
    c?: unknown;
    s?: unknown;
}

const zero = (): SyncCounts => ({ notes: 0, cards: 0, reviews: 0, deletions: 0, other: 0 });

// Database helpers
// ----------------------------------------------------------------

function rows(db: Database, sql: string, params: SqlValue[] = []): SqlValue[][] {
    const statement = db.prepare(sql);
    try {
        statement.bind(params);
        const out: SqlValue[][] = [];
        while (statement.step()) out.push(statement.get());
        return out;
    } finally {
        statement.free();
    }
}

function scalar(db: Database, sql: string, params: SqlValue[] = []): number {
    const value = rows(db, sql, params)[0]?.[0];
    return typeof value === "number" ? value : Number(value ?? 0);
}

function ids(db: Database, sql: string, params: SqlValue[] = []): number[] {
    return rows(db, sql, params).map((row) => Number(row[0]));
}

export function ensureLegacyTable(db: Database): void {
    db.run(
        "CREATE TABLE IF NOT EXISTS fs_legacy (kind text NOT NULL, id integer NOT NULL, json text NOT NULL, " +
            "PRIMARY KEY (kind, id)) WITHOUT ROWID",
    );
}

export function readLegacy(db: Database, kind: LegacyKind, id: number): LegacyObject | null {
    const found = rows(db, "SELECT json FROM fs_legacy WHERE kind = ? AND id = ?", [kind, id])[0];
    return found ? (JSON.parse(String(found[0])) as LegacyObject) : null;
}

export function writeLegacy(db: Database, kind: LegacyKind, object: LegacyObject): void {
    db.run("INSERT OR REPLACE INTO fs_legacy (kind, id, json) VALUES (?, ?, ?)", [
        kind,
        object.id,
        JSON.stringify(object),
    ]);
}

export function localMeta(db: Database): LocalMeta {
    const [mod, scm, usn, ls] = rows(db, "SELECT mod, scm, usn, ls FROM col")[0].map(Number);
    return {
        modified: mod,
        schema: scm,
        usn,
        lastSync: ls,
        empty: scalar(db, "SELECT count() FROM (SELECT 1 FROM cards LIMIT 1)") === 0,
    };
}

/** Records a local change, so that the next sync knows there is something to send. */
export function markModified(db: Database, nowMs = Date.now()): void {
    db.run("UPDATE col SET mod = max(?, mod + 1)", [nowMs]);
}

/** Forces the next sync to be a full one, as Anki does after a failed sanity check. */
function markSchemaModified(db: Database, nowMs = Date.now()): void {
    db.run("UPDATE col SET scm = ?, mod = ?", [nowMs, nowMs]);
}

/** The same rules as Anki's: equal times mean nothing to do, a schema change means a full sync. */
export function decide(local: LocalMeta, remote: ServerMeta): SyncDecision {
    if (remote.modified === local.modified) return { kind: "none" };
    if (remote.schema !== local.schema)
        return {
            kind: "full",
            uploadOk: !local.empty || remote.empty,
            downloadOk: !remote.empty || local.empty,
        };
    return { kind: "normal", localIsNewer: local.modified > remote.modified };
}

// Text helpers for the sort field and checksum Anki keeps on every note
// ----------------------------------------------------------------

const ENTITIES: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
};

/** Strips HTML the way Anki does for sorting and duplicate checks, keeping the file names of images. */
export function stripHtmlKeepMedia(html: string): string {
    return html
        .replace(/<img[^>]*?src=["']?([^"'>\s]+)["']?[^>]*>/gi, " $1 ")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, "")
        .replace(/<[^>]+>/g, "")
        .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
            if (code.startsWith("#x") || code.startsWith("#X"))
                return String.fromCodePoint(parseInt(code.slice(2), 16));
            if (code.startsWith("#")) return String.fromCodePoint(parseInt(code.slice(1), 10));
            return ENTITIES[code.toLowerCase()] ?? whole;
        })
        .trim();
}

/** The first 32 bits of the SHA-1 of the stripped first field, which Anki uses to find duplicates. */
export async function fieldChecksum(field: string): Promise<number> {
    const digest = await crypto.subtle.digest(
        "SHA-1",
        new TextEncoder().encode(stripHtmlKeepMedia(field)),
    );
    return new DataView(digest).getUint32(0);
}

function sortFieldIndex(db: Database, notetypeId: number): number {
    const legacy = readLegacy(db, "notetype", notetypeId);
    if (legacy) return typeof legacy.sortf === "number" ? legacy.sortf : 0;
    const config = rows(db, "SELECT config FROM notetypes WHERE id = ?", [notetypeId])[0]?.[0];
    if (!(config instanceof Uint8Array)) return 0;
    // Notetype.Config: field 2 is sort_field_idx
    return protoNumber(readProtoFields(config), 2);
}

function fieldCount(
    db: Database,
    notetypeId: number,
): { fields: number; templates: number } | null {
    const legacy = readLegacy(db, "notetype", notetypeId);
    if (legacy)
        return {
            fields: Array.isArray(legacy.flds) ? legacy.flds.length : 0,
            templates: Array.isArray(legacy.tmpls) ? legacy.tmpls.length : 0,
        };
    if (scalar(db, "SELECT count() FROM notetypes WHERE id = ?", [notetypeId]) === 0) return null;
    return {
        fields: scalar(db, "SELECT count() FROM fields WHERE ntid = ?", [notetypeId]),
        templates: scalar(db, "SELECT count() FROM templates WHERE ntid = ?", [notetypeId]),
    };
}

// Applying what AnkiWeb sends
// ----------------------------------------------------------------

function applyGraves(db: Database, graves: Graves, usn: number): void {
    const add = (oid: number, kind: number) =>
        db.run("INSERT OR REPLACE INTO graves (oid, type, usn) VALUES (?, ?, ?)", [oid, kind, usn]);
    for (const id of graves.notes ?? []) {
        db.run("DELETE FROM notes WHERE id = ?", [id]);
        add(id, GRAVE_NOTE);
    }
    for (const id of graves.cards ?? []) {
        db.run("DELETE FROM cards WHERE id = ?", [id]);
        add(id, GRAVE_CARD);
    }
    for (const id of graves.decks ?? []) {
        db.run("DELETE FROM decks WHERE id = ?", [id]);
        db.run("DELETE FROM fs_legacy WHERE kind = 'deck' AND id = ?", [id]);
        add(id, GRAVE_DECK);
    }
}

/** Frees `name` in a table with a unique name, by renaming whichever other row holds it out of the way. */
function freeName(
    db: Database,
    table: "notetypes" | "decks" | "deck_config",
    id: number,
    name: string,
): void {
    for (const [other] of rows(db, `SELECT id FROM ${table} WHERE name = ? AND id != ?`, [
        name,
        id,
    ]))
        db.run(`UPDATE ${table} SET name = name || '_' || id WHERE id = ?`, [other]);
}

function upsertNative(
    db: Database,
    table: "notetypes" | "decks" | "deck_config",
    object: LegacyObject,
    name: string,
): void {
    freeName(db, table, object.id, name);
    const exists = scalar(db, `SELECT count() FROM ${table} WHERE id = ?`, [object.id]) > 0;
    if (exists) {
        db.run(`UPDATE ${table} SET name = ?, mtime_secs = ?, usn = ? WHERE id = ?`, [
            name,
            object.mod,
            object.usn,
            object.id,
        ]);
    } else if (table === "decks") {
        db.run(
            "INSERT INTO decks (id, name, mtime_secs, usn, common, kind) VALUES (?, ?, ?, ?, x'', x'')",
            [object.id, name, object.mod, object.usn],
        );
    } else {
        db.run(
            `INSERT INTO ${table} (id, name, mtime_secs, usn, config) VALUES (?, ?, ?, ?, x'')`,
            [object.id, name, object.mod, object.usn],
        );
    }
}

function nativeMtime(db: Database, table: string, id: number): number | null {
    const found = rows(db, `SELECT mtime_secs FROM ${table} WHERE id = ?`, [id])[0];
    return found ? Number(found[0]) : null;
}

function isLegacyObject(value: unknown): value is LegacyObject {
    if (typeof value !== "object" || value === null) return false;
    const object = value as Record<string, unknown>;
    return (
        typeof object.id === "number" &&
        typeof object.name === "string" &&
        typeof object.mod === "number"
    );
}

function applyChanges(db: Database, changes: UnchunkedChanges, usn: number): number {
    let applied = 0;
    for (const notetype of changes.models ?? []) {
        if (!isLegacyObject(notetype))
            throw new AnkiWebError("protocol", "AnkiWeb sent an unreadable note type.");
        const local = nativeMtime(db, "notetypes", notetype.id);
        if (local !== null && local > notetype.mod) continue;
        const counts = fieldCount(db, notetype.id);
        const fields = Array.isArray(notetype.flds) ? notetype.flds.length : 0;
        const templates = Array.isArray(notetype.tmpls) ? notetype.tmpls.length : 0;
        if (counts && (counts.fields !== fields || counts.templates !== templates))
            throw new SyncConflictError(
                `The note type "${notetype.name}" gained or lost fields or card types on another device. ` +
                    "Download the collection from AnkiWeb again.",
            );
        writeLegacy(db, "notetype", notetype);
        upsertNative(db, "notetypes", notetype, notetype.name);
        applied++;
    }
    const [decks, presets] = changes.decks ?? [[], []];
    for (const deck of decks ?? []) {
        if (!isLegacyObject(deck))
            throw new AnkiWebError("protocol", "AnkiWeb sent an unreadable deck.");
        const local = nativeMtime(db, "decks", deck.id);
        if (local !== null && local > deck.mod) continue;
        writeLegacy(db, "deck", deck);
        upsertNative(db, "decks", deck, deck.name.split("::").join(NATIVE_SEPARATOR));
        applied++;
    }
    for (const preset of presets ?? []) {
        if (!isLegacyObject(preset))
            throw new AnkiWebError("protocol", "AnkiWeb sent an unreadable deck preset.");
        const local = nativeMtime(db, "deck_config", preset.id);
        if (local !== null && local > preset.mod) continue;
        writeLegacy(db, "deckConfig", preset);
        upsertNative(db, "deck_config", preset, preset.name);
        applied++;
    }
    for (const tag of changes.tags ?? []) {
        const known = rows(db, "SELECT tag FROM tags WHERE lower(tag) = lower(?)", [tag])[0];
        if (known) db.run("UPDATE tags SET usn = ? WHERE tag = ?", [usn, known[0]]);
        else
            db.run("INSERT INTO tags (tag, usn, collapsed, config) VALUES (?, ?, 0, NULL)", [
                tag,
                usn,
            ]);
        applied++;
    }
    if (typeof changes.crt === "number") db.run("UPDATE col SET crt = ?", [changes.crt]);
    if (changes.conf) {
        const now = Math.floor(Date.now() / 1000);
        for (const [key, value] of Object.entries(changes.conf))
            db.run(
                "INSERT OR REPLACE INTO config (KEY, usn, mtime_secs, val) VALUES (?, ?, ?, ?)",
                [key, usn, now, new TextEncoder().encode(JSON.stringify(value))],
            );
    }
    return applied;
}

function isPendingAndNewer(
    db: Database,
    table: "cards" | "notes",
    id: number,
    remoteMod: number,
): boolean {
    const found = rows(db, `SELECT usn, mod FROM ${table} WHERE id = ?`, [id])[0];
    if (!found) return false;
    const [usn, mod] = found.map(Number);
    return usn === PENDING && mod >= remoteMod;
}

const NOTE_COLUMNS = 11;
const CARD_COLUMNS = 18;
const REVLOG_COLUMNS = 9;

function checkRow(row: SqlValue[], length: number, what: string): void {
    if (!Array.isArray(row) || row.length !== length)
        throw new AnkiWebError("protocol", `AnkiWeb sent an unreadable ${what}.`);
}

async function applyChunk(db: Database, chunk: Chunk, counts: SyncCounts): Promise<void> {
    for (const entry of chunk.revlog ?? []) {
        checkRow(entry, REVLOG_COLUMNS, "review");
        db.run("INSERT OR IGNORE INTO revlog VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", entry);
        counts.reviews++;
    }
    for (const entry of chunk.cards ?? []) {
        checkRow(entry, CARD_COLUMNS, "card");
        if (isPendingAndNewer(db, "cards", Number(entry[0]), Number(entry[4]))) continue;
        db.run(
            `INSERT OR REPLACE INTO cards VALUES (${Array(CARD_COLUMNS).fill("?").join(", ")})`,
            entry,
        );
        counts.cards++;
    }
    for (const entry of chunk.notes ?? []) {
        checkRow(entry, NOTE_COLUMNS, "note");
        const [id, guid, mid, mod, usn, tags, flds, , , flags, data] = entry;
        if (isPendingAndNewer(db, "notes", Number(id), Number(mod))) continue;
        const fields = String(flds).split(FIELD_SEPARATOR);
        const sortField = fields[sortFieldIndex(db, Number(mid))] ?? fields[0] ?? "";
        db.run("INSERT OR REPLACE INTO notes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [
            id,
            guid,
            mid,
            mod,
            usn,
            tags,
            flds,
            stripHtmlKeepMedia(sortField),
            await fieldChecksum(fields[0] ?? ""),
            flags ?? 0,
            data ?? "",
        ]);
        counts.notes++;
    }
}

// Gathering what the replica sends
// ----------------------------------------------------------------

function takePendingGraves(db: Database, usn: number): Graves {
    const graves: Graves = {
        cards: ids(db, "SELECT oid FROM graves WHERE usn = ? AND type = ?", [PENDING, GRAVE_CARD]),
        notes: ids(db, "SELECT oid FROM graves WHERE usn = ? AND type = ?", [PENDING, GRAVE_NOTE]),
        decks: ids(db, "SELECT oid FROM graves WHERE usn = ? AND type = ?", [PENDING, GRAVE_DECK]),
    };
    db.run("UPDATE graves SET usn = ? WHERE usn = ?", [usn, PENDING]);
    return graves;
}

function* graveChunks(graves: Graves): Generator<Graves> {
    const all = [
        ...graves.cards.map((id) => ["cards", id] as const),
        ...graves.notes.map((id) => ["notes", id] as const),
        ...graves.decks.map((id) => ["decks", id] as const),
    ];
    for (let start = 0; start < all.length; start += CHUNK_SIZE) {
        const chunk: Graves = { cards: [], notes: [], decks: [] };
        for (const [kind, id] of all.slice(start, start + CHUNK_SIZE)) chunk[kind].push(id);
        yield chunk;
    }
}

function takePendingLegacy(
    db: Database,
    table: "notetypes" | "decks" | "deck_config",
    kind: LegacyKind,
    usn: number,
): LegacyObject[] {
    const pending = ids(db, `SELECT id FROM ${table} WHERE usn = ?`, [PENDING]);
    const out: LegacyObject[] = [];
    for (const id of pending) {
        const object = readLegacy(db, kind, id);
        // Flashcard Studio writes a JSON copy of everything it creates or changes. A pending row without one was
        // changed by something else, and sending a guess at it could damage the collection on AnkiWeb.
        if (!object)
            throw new AnkiWebError(
                "protocol",
                `The local copy has an unsent ${kind} (${id}) it cannot describe to AnkiWeb. ` +
                    "Download the collection from AnkiWeb again.",
            );
        object.usn = usn;
        writeLegacy(db, kind, object);
        out.push(object);
    }
    db.run(`UPDATE ${table} SET usn = ? WHERE usn = ?`, [usn, PENDING]);
    return out;
}

function takeLocalChanges(db: Database, usn: number): UnchunkedChanges {
    const tags = rows(db, "SELECT tag FROM tags WHERE usn = ?", [PENDING]).map((row) =>
        String(row[0]),
    );
    db.run("UPDATE tags SET usn = ? WHERE usn = ?", [usn, PENDING]);
    // Config and the creation time are left out even when the replica is newer: Flashcard Studio does not change
    // them, and sending the replica's copies would overwrite settings made in Anki.
    return {
        models: takePendingLegacy(db, "notetypes", "notetype", usn),
        decks: [
            takePendingLegacy(db, "decks", "deck", usn),
            takePendingLegacy(db, "deck_config", "deckConfig", usn),
        ],
        tags,
    };
}

function* localChunks(db: Database, usn: number): Generator<Chunk> {
    const pending = {
        revlog: ids(db, "SELECT id FROM revlog WHERE usn = ?", [PENDING]),
        cards: ids(db, "SELECT id FROM cards WHERE usn = ?", [PENDING]),
        notes: ids(db, "SELECT id FROM notes WHERE usn = ?", [PENDING]),
    };
    for (;;) {
        const take = { revlog: [] as number[], cards: [] as number[], notes: [] as number[] };
        let room = CHUNK_SIZE;
        while (room > 0) {
            const before = room;
            for (const kind of ["revlog", "notes", "cards"] as const) {
                const id = pending[kind].pop();
                if (id !== undefined && room > 0) {
                    take[kind].push(id);
                    room--;
                }
            }
            if (room === before) break;
        }
        const select = (table: string, list: number[]) =>
            list.length === 0
                ? []
                : rows(
                      db,
                      `SELECT * FROM ${table} WHERE id IN (${list.map(() => "?").join(",")})`,
                      list,
                  );
        const chunk: Chunk = { done: room > 0 };
        const revlog = select("revlog", take.revlog).map((row) => withUsn(row, 2, usn));
        const cards = select("cards", take.cards).map((row) => withUsn(row, 5, usn));
        const notes = select("notes", take.notes).map((row) => {
            const entry = withUsn(row, 4, usn);
            // Anki sends the sort field and checksum empty, and no flags or data: the other side works them out
            entry[7] = "";
            entry[8] = "";
            entry[9] = 0;
            entry[10] = "";
            return entry;
        });
        if (revlog.length) chunk.revlog = revlog;
        if (cards.length) chunk.cards = cards;
        if (notes.length) chunk.notes = notes;
        for (const [table, list] of [
            ["revlog", take.revlog],
            ["cards", take.cards],
            ["notes", take.notes],
        ] as const)
            if (list.length)
                db.run(
                    `UPDATE ${table} SET usn = ? WHERE id IN (${list.map(() => "?").join(",")})`,
                    [usn, ...list],
                );
        yield chunk;
        if (chunk.done) return;
    }
}

function withUsn(row: SqlValue[], index: number, usn: number): SqlValue[] {
    const copy = [...row];
    copy[index] = usn;
    return copy;
}

function sanityCounts(db: Database): unknown[] {
    for (const table of [
        "cards",
        "notes",
        "revlog",
        "graves",
        "decks",
        "deck_config",
        "tags",
        "notetypes",
    ])
        if (scalar(db, `SELECT count() FROM ${table} WHERE usn = ?`, [PENDING]) > 0)
            throw new AnkiWebError(
                "protocol",
                `Unsent changes were left in ${table} after the sync.`,
            );
    const count = (table: string) => scalar(db, `SELECT count() FROM ${table}`);
    return [
        [0, 0, 0],
        count("cards"),
        count("notes"),
        count("revlog"),
        count("graves"),
        count("notetypes"),
        count("decks"),
        count("deck_config"),
    ];
}

// The sync itself
// ----------------------------------------------------------------

export interface NormalSyncOptions {
    nowMs?: () => number;
}

/**
 * Brings the replica and AnkiWeb up to date with each other. When the two can no longer be merged, nothing is changed
 * and the decision says so: replacing either side is a separate step the user has to confirm.
 */
export async function normalSync(
    client: AnkiWebClient,
    db: Database,
    options: NormalSyncOptions = {},
): Promise<NormalSyncResult> {
    const now = options.nowMs ?? Date.now;
    ensureLegacyTable(db);
    const remote = await client.meta();
    if (Math.abs(remote.serverTime - now() / 1000) > MAX_CLOCK_SKEW_SECS)
        throw new AnkiWebError(
            "refused",
            "This device's clock is more than five minutes off. Set the date and time correctly, then sync again.",
        );
    const local = localMeta(db);
    const decision = decide(local, remote);
    const result: NormalSyncResult = {
        decision,
        received: zero(),
        sent: zero(),
        serverMessage: remote.message,
    };
    if (decision.kind !== "normal") return result;

    const serverUsn = remote.usn;
    db.run("BEGIN");
    try {
        const theirGraves = await client.syncStep<Graves>("start", {
            minUsn: local.usn,
            lnewer: decision.localIsNewer,
        });
        const ourGraves = takePendingGraves(db, serverUsn);
        for (const chunk of graveChunks(ourGraves)) {
            await client.syncStep("applyGraves", { chunk });
            result.sent.deletions += chunk.cards.length + chunk.notes.length + chunk.decks.length;
        }
        applyGraves(db, theirGraves, serverUsn);
        result.received.deletions +=
            (theirGraves.cards?.length ?? 0) +
            (theirGraves.notes?.length ?? 0) +
            (theirGraves.decks?.length ?? 0);

        const ours = takeLocalChanges(db, serverUsn);
        result.sent.other +=
            ours.models.length + ours.decks[0].length + ours.decks[1].length + ours.tags.length;
        const theirs = await client.syncStep<UnchunkedChanges>("applyChanges", { changes: ours });
        result.received.other += applyChanges(db, theirs, serverUsn);

        for (;;) {
            const chunk = await client.syncStep<Chunk>("chunk", {});
            await applyChunk(db, chunk, result.received);
            if (chunk.done) break;
        }
        for (const chunk of localChunks(db, serverUsn)) {
            await client.syncStep("applyChunk", { chunk });
            result.sent.reviews += chunk.revlog?.length ?? 0;
            result.sent.cards += chunk.cards?.length ?? 0;
            result.sent.notes += chunk.notes?.length ?? 0;
        }

        const sanity = await client.syncStep<SanityReply>("sanityCheck2", {
            client: sanityCounts(db),
        });
        if (sanity.status !== "ok") {
            const error = new SyncConflictError(
                "AnkiWeb and the local copy disagree after the sync, so it was undone. " +
                    "Download the collection from AnkiWeb again.",
            );
            (error as SyncConflictError & { counts?: unknown }).counts = {
                local: sanity.c,
                server: sanity.s,
            };
            throw error;
        }
        const finished = await client.syncStep<number>("finish", {});
        if (typeof finished !== "number")
            throw new AnkiWebError("protocol", "AnkiWeb did not confirm the sync.");
        db.run("UPDATE col SET ls = ?, usn = ?, mod = ?", [finished, serverUsn + 1, finished]);
        db.run("COMMIT");
        return result;
    } catch (error) {
        db.run("ROLLBACK");
        try {
            await client.syncStep("abort", {});
        } catch {
            // The sync has failed already; a failed abort adds nothing
        }
        if (error instanceof SyncConflictError && /disagree/.test(error.message))
            markSchemaModified(db, now());
        throw error;
    }
}
