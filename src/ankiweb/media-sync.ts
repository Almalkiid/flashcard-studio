/**
 * Media sync with AnkiWeb, the way Anki syncs its media folder, for Flashcard Studio's copy of the collection.
 *
 * Flashcard Studio has no media folder: it keeps an index of AnkiWeb's media (name and SHA-1 of each file) in the
 * copy, with the content of the files it sent itself. Other files are downloaded only when the card sync asks for one
 * (`fetchMediaFiles`), so a large Anki media library is never copied to the device.
 */
import { unzipSync, zipSync } from "fflate";
import type { Database, SqlValue } from "sql.js";

import type { AnkiWebClient } from "src/ankiweb/client";
import { AnkiWebError } from "src/ankiweb/client";

/** As Anki: at most 25 files in one zip, and a new file is not added once a zip holds 2.5 MiB. */
export const MAX_FILES_IN_ZIP = 25;
export const TARGET_ZIP_BYTES = 2.5 * 1024 * 1024;
export const MAX_FILE_BYTES = 100 * 1024 * 1024;

// Made when first used: the module is loaded with the plugin, also where media is never synced
const encoder = { encode: (text: string) => new TextEncoder().encode(text) };
const decoder = { decode: (bytes: Uint8Array) => new TextDecoder().decode(bytes) };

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

/**
 * The media tables of the copy. `fs_media` holds one row per file AnkiWeb has or should have: `sha1` empty for a file
 * deleted here and not yet sent, `data` (base64) null for a file known only by name, `pending` 1 for a change to send.
 */
export function ensureMediaTables(db: Database): void {
    db.run(
        "CREATE TABLE IF NOT EXISTS fs_media (name text PRIMARY KEY NOT NULL, data text, " +
            "sha1 text NOT NULL DEFAULT '', pending integer NOT NULL)",
    );
    db.run(
        "CREATE TABLE IF NOT EXISTS fs_state (key text PRIMARY KEY NOT NULL, value text NOT NULL)",
    );
}

function mediaUsn(db: Database): number {
    const found = rows(db, "SELECT value FROM fs_state WHERE key = 'mediaUsn'")[0]?.[0];
    return found === undefined ? 0 : Number(found) || 0;
}

function setMediaUsn(db: Database, usn: number): void {
    db.run("INSERT OR REPLACE INTO fs_state (key, value) VALUES ('mediaUsn', ?)", [String(usn)]);
}

export function toBase64(data: Uint8Array): string {
    let binary = "";
    for (let at = 0; at < data.length; at += 0x8000)
        binary += String.fromCharCode(...data.subarray(at, at + 0x8000));
    return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at++) out[at] = binary.charCodeAt(at);
    return out;
}

export async function sha1Hex(data: Uint8Array): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", new Uint8Array(data)));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Anki's media file names: NFC, with no folder in them. Null for a name Anki would not take. */
export function mediaName(name: string): string | null {
    const normal = name.normalize("NFC");
    if (normal === "" || normal === "." || normal === ".." || /[\\/:\0]/.test(normal)) return null;
    return normal;
}

/** Adds or replaces a file in the copy, for the next media sync. */
export async function storeMedia(db: Database, name: string, data: Uint8Array): Promise<void> {
    const sha1 = await sha1Hex(data);
    const found = rows(db, "SELECT sha1, data FROM fs_media WHERE name = ?", [name])[0];
    // The same file again: nothing to send
    if (found && found[0] === sha1 && found[1] !== null) return;
    db.run("INSERT OR REPLACE INTO fs_media (name, data, sha1, pending) VALUES (?, ?, ?, ?)", [
        name,
        toBase64(data),
        sha1,
        found && found[0] === sha1 ? 0 : 1,
    ]);
}

/** Removes a file, for the next media sync. */
export function deleteMedia(db: Database, name: string): void {
    db.run("UPDATE fs_media SET data = NULL, sha1 = '', pending = 1 WHERE name = ?", [name]);
}

export interface MediaSyncResult {
    /** Files AnkiWeb added, changed or removed that the index took. */
    received: number;
    sent: number;
    /** AnkiWeb and the copy disagreed on the number of files: the next media sync goes through them all again. */
    resyncRequired: boolean;
}

type RequiredChange = "none" | "fetch" | "delete" | "clean";

/** What a change from AnkiWeb means here, as Anki decides it for its media folder. */
function requiredChange(
    local: string,
    remote: string,
    state: "absent" | "clean" | "pending",
): RequiredChange {
    if (local === "" && remote === "") return state === "absent" ? "none" : "delete";
    if (local === "") return "fetch";
    if (remote === "") return state === "pending" ? "none" : "delete";
    if (state === "pending" && local === remote) return "clean";
    return local === remote ? "none" : "fetch";
}

async function receiveChanges(client: AnkiWebClient, db: Database): Promise<number> {
    let lastUsn = mediaUsn(db);
    let received = 0;
    for (;;) {
        const batch = await client.mediaChanges(lastUsn);
        if (batch.length === 0) break;
        db.run("BEGIN");
        try {
            for (const change of batch) {
                const found = rows(db, "SELECT sha1, pending FROM fs_media WHERE name = ?", [
                    change.name,
                ])[0];
                const state = !found ? "absent" : Number(found[1]) === 1 ? "pending" : "clean";
                const action = requiredChange(found ? String(found[0]) : "", change.sha1, state);
                if (action === "fetch") {
                    // Known by name: the content comes when the card sync asks for it
                    db.run(
                        "INSERT OR REPLACE INTO fs_media (name, data, sha1, pending) VALUES (?, NULL, ?, 0)",
                        [change.name, change.sha1],
                    );
                    received++;
                } else if (action === "delete") {
                    db.run("DELETE FROM fs_media WHERE name = ?", [change.name]);
                    received++;
                } else if (action === "clean") {
                    db.run("UPDATE fs_media SET pending = 0 WHERE name = ?", [change.name]);
                }
            }
            lastUsn = batch[batch.length - 1].usn;
            setMediaUsn(db, lastUsn);
            db.run("COMMIT");
        } catch (error) {
            db.run("ROLLBACK");
            throw error;
        }
    }
    return received;
}

async function sendChanges(client: AnkiWebClient, db: Database): Promise<number> {
    let sent = 0;
    for (;;) {
        const pending = rows(
            db,
            "SELECT name, data, sha1 FROM fs_media WHERE pending = 1 ORDER BY rowid LIMIT ?",
            [MAX_FILES_IN_ZIP],
        ).map(([name, data, sha1]) => ({
            name: String(name),
            data: data === null ? null : fromBase64(String(data)),
            sha1: String(sha1),
        }));
        if (pending.length === 0) break;

        const files: Record<string, Uint8Array> = {};
        const meta: [string, string | null][] = [];
        const invalid: string[] = [];
        let bytes = 0;
        for (const entry of pending) {
            if (bytes > TARGET_ZIP_BYTES) break;
            if (entry.sha1 === "") {
                meta.push([entry.name, null]);
                continue;
            }
            // As Anki: a file it would not take leaves the index rather than block the sync
            if (!entry.data || entry.data.length === 0 || entry.data.length > MAX_FILE_BYTES) {
                invalid.push(entry.name);
                continue;
            }
            const inZip = String(meta.length);
            files[inZip] = entry.data;
            meta.push([entry.name, inZip]);
            bytes += entry.data.length;
        }
        if (invalid.length > 0) {
            for (const name of invalid) db.run("DELETE FROM fs_media WHERE name = ?", [name]);
            continue;
        }
        files._meta = encoder.encode(JSON.stringify(meta));
        const reply = await client.mediaUpload(zipSync(files, { level: 0 }));

        const done = meta.slice(0, reply.processed).map(([name]) => name);
        db.run("BEGIN");
        try {
            for (const name of done) {
                db.run("DELETE FROM fs_media WHERE name = ? AND sha1 = ''", [name]);
                db.run("UPDATE fs_media SET pending = 0 WHERE name = ?", [name]);
            }
            // AnkiWeb counts one usn per file; anything else means another device synced in between
            const lastUsn = mediaUsn(db);
            if (lastUsn + done.length === reply.usn) setMediaUsn(db, reply.usn);
            db.run("COMMIT");
        } catch (error) {
            db.run("ROLLBACK");
            throw error;
        }
        sent += done.length;
        if (reply.processed === 0)
            throw new AnkiWebError("refused", "AnkiWeb took none of the media files sent.");
    }
    return sent;
}

/**
 * Syncs the media index with AnkiWeb: takes in AnkiWeb's changes, then sends the files added or removed here. Run it
 * after a normal sync of the collection, as Anki does.
 */
export async function mediaSync(client: AnkiWebClient, db: Database): Promise<MediaSyncResult> {
    ensureMediaTables(db);
    const serverUsn = await client.mediaBegin();
    let received = 0;
    let acted = false;
    if (serverUsn !== mediaUsn(db)) {
        received = await receiveChanges(client, db);
        acted = true;
    }
    let sent = 0;
    if (rows(db, "SELECT 1 FROM fs_media WHERE pending = 1 LIMIT 1").length > 0) {
        sent = await sendChanges(client, db);
        acted = true;
    }
    let resyncRequired = false;
    if (acted) {
        const local = Number(rows(db, "SELECT count(*) FROM fs_media WHERE sha1 != ''")[0][0]);
        if (!(await client.mediaSanity(local))) {
            // As Anki: start again from nothing, sending every file this device holds
            db.run("DELETE FROM fs_media WHERE data IS NULL");
            db.run("UPDATE fs_media SET pending = 1");
            setMediaUsn(db, 0);
            resyncRequired = true;
        }
    }
    return { received, sent, resyncRequired };
}

/**
 * Downloads the content of files the index knows by name, and keeps it. Returns the names it got; AnkiWeb may send
 * fewer than asked in one reply, so it asks again for the rest.
 */
export async function fetchMediaFiles(
    client: AnkiWebClient,
    db: Database,
    names: string[],
): Promise<string[]> {
    const wanted = names.filter(
        (name) =>
            rows(db, "SELECT 1 FROM fs_media WHERE name = ? AND data IS NULL AND sha1 != ''", [
                name,
            ]).length > 0,
    );
    const got: string[] = [];
    let rest = wanted;
    while (rest.length > 0) {
        const batch = rest.slice(0, MAX_FILES_IN_ZIP);
        const entries = unzipSync(await client.mediaDownload(batch));
        const metaBytes = entries._meta;
        if (!metaBytes)
            throw new AnkiWebError("protocol", "AnkiWeb's media download had no index.");
        const meta = JSON.parse(decoder.decode(metaBytes)) as Record<string, string>;
        let taken = 0;
        for (const [inZip, data] of Object.entries(entries)) {
            if (inZip === "_meta") continue;
            const name = meta[inZip];
            if (typeof name !== "string")
                throw new AnkiWebError("protocol", "AnkiWeb's media download was malformed.");
            taken++;
            db.run("UPDATE fs_media SET data = ? WHERE name = ? AND pending = 0", [
                toBase64(data),
                name,
            ]);
            got.push(name);
        }
        if (taken === 0) break;
        rest = rest.filter((name) => !got.includes(name));
    }
    return got;
}
