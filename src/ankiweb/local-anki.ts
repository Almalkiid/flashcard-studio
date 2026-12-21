import type { Database, SqlValue } from "sql.js";

import type { AnkiRequest } from "src/anki-sync/anki-connect";
import {
    answerCard,
    type DayTiming,
    dayTiming,
    type DeckOptions,
    deckOptionsFromJson,
    deckOptionsFromProto,
    DEFAULT_DECK_OPTIONS,
    normalDeckOfKind,
    type Rating,
    SchedulingError,
} from "src/ankiweb/local-scheduler";
import {
    deleteMedia,
    ensureMediaTables,
    fromBase64,
    mediaName,
    storeMedia,
} from "src/ankiweb/media-sync";
import {
    ensureLegacyTable,
    fieldChecksum,
    markModified,
    readLegacy,
    stripHtmlKeepMedia,
    writeLegacy,
} from "src/ankiweb/normal-sync";
import { protoNumber, protoString, readProtoFields } from "src/import-export/protobuf-lite";

/**
 * Answers AnkiConnect's requests from Flashcard Studio's own copy of the AnkiWeb collection, so that the card sync,
 * written for AnkiConnect, runs unchanged without Anki. Only what the card sync asks for is answered, the way Anki
 * and AnkiConnect answer it. Every change is marked for the next AnkiWeb sync (usn -1).
 *
 * Changes that Anki itself could only send to AnkiWeb with a full sync (a field added to an existing note type, a
 * note moved to another type) are refused with a message. Answers to cards are scheduled the way Anki schedules them
 * (`local-scheduler.ts`), with SM-2 or FSRS as the collection is set.
 */

const PENDING = -1;
const RATINGS = ["again", "hard", "good", "easy"] as const;
const FIELD_SEPARATOR = "\x1f";
const NATIVE_SEPARATOR = "\x1f";
const GRAVE_CARD = 0;
const GRAVE_NOTE = 1;
const GUID_ALPHABET =
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!#$%&()*+,-./:;<=>?@[]^_`{|}~";
/** Fields a template can show that are not note fields. */
const SPECIAL_FIELDS = new Set([
    "FrontSide",
    "Tags",
    "Type",
    "Deck",
    "Subdeck",
    "Card",
    "CardFlag",
    "CardID",
]);

export class LocalAnkiError extends Error {
    constructor(
        message: string,
        /** The `/api/v1` error type, when this is an answer to that API. */
        readonly type?: string,
    ) {
        super(message);
        this.name = "LocalAnkiError";
    }
}

export const NEEDS_FULL_SYNC =
    "needs a one-way sync of the whole collection, which direct AnkiWeb sync does not do. Make this change in Anki, " +
    "or in AnkiWeb, then sync.";

interface NotetypeView {
    id: number;
    name: string;
    cloze: boolean;
    css: string;
    fields: string[];
    templates: { name: string; front: string; back: string }[];
    sortField: number;
}

interface DeckView {
    id: number;
    name: string;
    filtered: boolean;
}

interface NoteRow {
    id: number;
    guid: string;
    mid: number;
    mod: number;
    tags: string[];
    fields: string[];
}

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

const num = (value: SqlValue | undefined): number => Number(value ?? 0);
/** A parameter as text: AnkiConnect takes names and queries as strings, a number as its digits. */
const text = (value: unknown): string =>
    typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
const splitTags = (tags: string): string[] => tags.split(" ").filter((tag) => tag !== "");
const joinTags = (tags: string[]): string => (tags.length === 0 ? "" : ` ${tags.join(" ")} `);
const toNative = (deck: string): string => deck.split("::").join(NATIVE_SEPARATOR);
const fromNative = (deck: string): string => deck.split(NATIVE_SEPARATOR).join("::");

/** Takes the backslash escapes of an Anki search term away. */
const unescape = (text: string): string => text.replace(/\\(.)/g, "$1");

function randomGuid(): string {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let value = BigInt(0);
    for (const byte of bytes) value = (value << BigInt(8)) | BigInt(byte);
    let out = "";
    const base = BigInt(GUID_ALPHABET.length);
    do {
        out = GUID_ALPHABET[Number(value % base)] + out;
        value /= base;
    } while (value > BigInt(0));
    return out;
}

/** The field a template tag refers to: `{{text:Front}}` and `{{cloze:Text}}` refer to Front and Text. */
const fieldOfTag = (tag: string): string => {
    const parts = tag.trim().split(":");
    return parts[parts.length - 1].trim();
};

/**
 * Whether a card's front shows anything for these field values, which is Anki's rule for whether the card exists: a
 * field shown outside a section that hides it, and not empty.
 */
export function frontHasContent(front: string, values: Map<string, string>): boolean {
    const filled = (name: string) => (values.get(name) ?? "").trim() !== "";
    const shown: boolean[] = [];
    for (const match of front.matchAll(/\{\{([#^/]?)([^}]*)\}\}/g)) {
        const [, kind, tag] = match;
        const name = fieldOfTag(tag);
        if (kind === "#") shown.push(filled(name));
        else if (kind === "^") shown.push(!filled(name));
        else if (kind === "/") shown.pop();
        else if (!SPECIAL_FIELDS.has(name) && shown.every(Boolean) && filled(name)) return true;
    }
    return false;
}

/** The card ordinals of a cloze note: one per cloze number in the fields its front fills in. */
export function clozeOrdinals(front: string, values: Map<string, string>): number[] {
    const ords = new Set<number>();
    for (const match of front.matchAll(/\{\{cloze:([^}]*)\}\}/g)) {
        const text = values.get(match[1].trim()) ?? "";
        for (const cloze of text.matchAll(/\{\{c(\d+)::/g)) ords.add(Number(cloze[1]) - 1);
    }
    return ords.size === 0 ? [0] : [...ords].sort((a, b) => a - b);
}

export interface LocalAnkiOptions {
    /** The profile name the card sync keeps its state under. */
    profile: string;
    nowMs?: () => number;
    /** Minutes west of UTC at a time, as `Date.getTimezoneOffset()`. Defaults to this device's time zone. */
    utcOffsetAt?: (ms: number) => number;
    /** Downloads files AnkiWeb has that this copy knows only by name (`fetchMediaFiles`). */
    fetchMedia?: (names: string[]) => Promise<unknown>;
}

export class LocalAnki {
    private readonly now: () => number;

    constructor(
        readonly db: Database,
        private readonly options: LocalAnkiOptions,
    ) {
        this.now = options.nowMs ?? Date.now;
        ensureLegacyTable(db);
        ensureMediaTables(db);
    }

    /** An AnkiConnect transport for `new AnkiConnect(url, request)`. `/api/v1` answers JSON-RPC. */
    readonly request: AnkiRequest = async (params) => {
        let input: { action?: string; method?: string; params?: Record<string, unknown> };
        try {
            input = JSON.parse(params.body) as typeof input;
        } catch {
            return { status: 400, text: "bad request" };
        }
        if (/\/api\/v1\/?$/.test(params.url)) {
            try {
                const result = this.rpc(input.method ?? "", input.params ?? {});
                return { status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1, result }) };
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                const type = error instanceof LocalAnkiError ? error.type : undefined;
                const rpcError =
                    type === "methodNotFound"
                        ? { code: -32601, message }
                        : { code: 1, message, data: { type } };
                return {
                    status: 200,
                    text: JSON.stringify({ jsonrpc: "2.0", id: 1, error: rpcError }),
                };
            }
        }
        try {
            const result = await this.handleAsync(input.action ?? "", input.params ?? {});
            return { status: 200, text: JSON.stringify({ result, error: null }) };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return { status: 200, text: JSON.stringify({ result: null, error: message }) };
        }
    };

    // Reading the collection
    // ----------------------------------------------------------------

    notetypes(): NotetypeView[] {
        return rows(this.db, "SELECT id, name, config FROM notetypes ORDER BY id").map(
            ([id, name, config]) => this.notetypeView(num(id), String(name), config),
        );
    }

    private notetypeView(id: number, name: string, config: SqlValue): NotetypeView {
        const legacy = readLegacy(this.db, "notetype", id);
        if (legacy) {
            const fields = Array.isArray(legacy.flds) ? (legacy.flds as { name: string }[]) : [];
            const templates = Array.isArray(legacy.tmpls)
                ? (legacy.tmpls as { name: string; qfmt: string; afmt?: string }[])
                : [];
            return {
                id,
                name: legacy.name,
                cloze: legacy.type === 1,
                css: typeof legacy.css === "string" ? legacy.css : "",
                fields: fields.map((field) => field.name),
                templates: templates.map((t) => ({
                    name: t.name,
                    front: t.qfmt,
                    back: t.afmt ?? "",
                })),
                sortField: typeof legacy.sortf === "number" ? legacy.sortf : 0,
            };
        }
        const proto = config instanceof Uint8Array ? readProtoFields(config) : [];
        return {
            id,
            name,
            cloze: protoNumber(proto, 1) === 1,
            css: protoString(proto, 3),
            sortField: protoNumber(proto, 2),
            fields: rows(this.db, "SELECT name FROM fields WHERE ntid = ? ORDER BY ord", [id]).map(
                (r) => String(r[0]),
            ),
            templates: rows(
                this.db,
                "SELECT name, config FROM templates WHERE ntid = ? ORDER BY ord",
                [id],
            ).map(([templateName, templateConfig]) => {
                const fields =
                    templateConfig instanceof Uint8Array ? readProtoFields(templateConfig) : [];
                return {
                    name: String(templateName),
                    front: protoString(fields, 1),
                    back: protoString(fields, 2),
                };
            }),
        };
    }

    private notetypeById(id: number): NotetypeView | undefined {
        const found = rows(this.db, "SELECT name, config FROM notetypes WHERE id = ?", [id])[0];
        return found ? this.notetypeView(id, String(found[0]), found[1]) : undefined;
    }

    private notetypeByName(name: string): NotetypeView | undefined {
        return this.notetypes().find((notetype) => notetype.name === name);
    }

    decks(): DeckView[] {
        return rows(this.db, "SELECT id, name, kind FROM decks ORDER BY name").map(
            ([id, name, kind]) => {
                const legacy = readLegacy(this.db, "deck", num(id));
                const filtered = legacy
                    ? Boolean(legacy.dyn)
                    : kind instanceof Uint8Array &&
                      readProtoFields(kind).some((field) => field.field === 2);
                return {
                    id: num(id),
                    name: legacy ? legacy.name : fromNative(String(name)),
                    filtered,
                };
            },
        );
    }

    private deckById(id: number): DeckView | undefined {
        return this.decks().find((deck) => deck.id === id);
    }

    private deckByName(name: string): DeckView | undefined {
        const lower = name.toLowerCase();
        return this.decks().find((deck) => deck.name.toLowerCase() === lower);
    }

    private note(id: number): NoteRow | undefined {
        const found = rows(
            this.db,
            "SELECT id, guid, mid, mod, tags, flds FROM notes WHERE id = ?",
            [id],
        )[0];
        if (!found) return undefined;
        return {
            id: num(found[0]),
            guid: String(found[1]),
            mid: num(found[2]),
            mod: num(found[3]),
            tags: splitTags(String(found[4])),
            fields: String(found[5]).split(FIELD_SEPARATOR),
        };
    }

    private cardsOfNote(id: number): number[] {
        return rows(this.db, "SELECT id FROM cards WHERE nid = ? ORDER BY ord", [id]).map((r) =>
            num(r[0]),
        );
    }

    /** Anki's day number of today: whole days since the collection was created, counted from the day's start hour. */
    private today(): number {
        return this.timing().daysElapsed;
    }

    /** A value of Anki's `config` table, or undefined. */
    private configValue(key: string): unknown {
        const stored = rows(this.db, "SELECT val FROM config WHERE KEY = ?", [key])[0]?.[0];
        if (!(stored instanceof Uint8Array)) return undefined;
        try {
            return JSON.parse(new TextDecoder().decode(stored)) as unknown;
        } catch {
            return undefined;
        }
    }

    private schedulerVersion(): number {
        const version = this.configValue("schedVer");
        return typeof version === "number" ? version : 1;
    }

    private timing(): DayTiming {
        const nowMs = this.now();
        const rollover = this.configValue("rollover");
        const creationOffset = this.configValue("creationOffset");
        const offsetAt =
            this.options.utcOffsetAt ?? ((ms: number) => new Date(ms).getTimezoneOffset());
        return dayTiming({
            crtSecs: num(rows(this.db, "SELECT crt FROM col")[0]?.[0]),
            nowSecs: Math.floor(nowMs / 1000),
            rolloverHour:
                this.schedulerVersion() === 1 ? null : typeof rollover === "number" ? rollover : 4,
            creationOffset: typeof creationOffset === "number" ? creationOffset : null,
            currentOffset: offsetAt(nowMs),
        });
    }

    // Writing
    // ----------------------------------------------------------------

    private nextId(table: "notes" | "cards" | "notetypes" | "decks"): number {
        const max = num(rows(this.db, `SELECT max(id) FROM ${table}`)[0]?.[0]);
        return Math.max(this.now(), max + 1);
    }

    private nowSecs(): number {
        return Math.floor(this.now() / 1000);
    }

    private registerTags(tags: string[]): void {
        for (const tag of tags) {
            const known = rows(this.db, "SELECT tag FROM tags WHERE lower(tag) = lower(?)", [
                tag,
            ])[0];
            if (!known)
                this.db.run(
                    "INSERT INTO tags (tag, usn, collapsed, config) VALUES (?, ?, 0, NULL)",
                    [tag, PENDING],
                );
        }
    }

    private nextPosition(): number {
        const stored = rows(this.db, "SELECT val FROM config WHERE KEY = 'nextPos'")[0]?.[0];
        let position = 1;
        if (stored instanceof Uint8Array)
            position = Number(JSON.parse(new TextDecoder().decode(stored))) || 1;
        this.db.run(
            "INSERT OR REPLACE INTO config (KEY, usn, mtime_secs, val) VALUES ('nextPos', ?, ?, ?)",
            [PENDING, this.nowSecs(), new TextEncoder().encode(JSON.stringify(position + 1))],
        );
        return position;
    }

    /** Writes a note's fields with the sort field and checksum Anki keeps, and marks it for sync. */
    private async writeNote(note: NoteRow, notetype: NotetypeView, insert: boolean): Promise<void> {
        const sortField = stripHtmlKeepMedia(
            note.fields[notetype.sortField] ?? note.fields[0] ?? "",
        );
        const checksum = await fieldChecksum(note.fields[0] ?? "");
        const values: SqlValue[] = [
            note.guid,
            note.mid,
            note.mod,
            PENDING,
            joinTags(note.tags),
            note.fields.join(FIELD_SEPARATOR),
            sortField,
            checksum,
        ];
        if (insert)
            this.db.run("INSERT INTO notes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '')", [
                note.id,
                ...values,
            ]);
        else
            this.db.run(
                "UPDATE notes SET guid = ?, mid = ?, mod = ?, usn = ?, tags = ?, flds = ?, sfld = ?, csum = ? WHERE id = ?",
                [...values, note.id],
            );
    }

    /** Adds the cards a note should have and does not, as Anki does after every edit. It never removes one. */
    private generateCards(note: NoteRow, notetype: NotetypeView, deckId: number): void {
        const values = new Map(notetype.fields.map((name, at) => [name, note.fields[at] ?? ""]));
        const wanted = notetype.cloze
            ? clozeOrdinals(notetype.templates[0]?.front ?? "", values)
            : notetype.templates.flatMap((template, ord) =>
                  frontHasContent(template.front, values) ? [ord] : [],
              );
        const have = new Set(
            rows(this.db, "SELECT ord FROM cards WHERE nid = ?", [note.id]).map((row) =>
                num(row[0]),
            ),
        );
        for (const ord of wanted) {
            if (have.has(ord)) continue;
            this.db.run(
                "INSERT INTO cards VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, '')",
                [
                    this.nextId("cards"),
                    note.id,
                    deckId,
                    ord,
                    this.nowSecs(),
                    PENDING,
                    this.nextPosition(),
                ],
            );
        }
    }

    private createDeck(name: string): number {
        const parts = name.split("::").map((part) => part.trim());
        if (parts.some((part) => part === ""))
            throw new LocalAnkiError(`invalid deck name: ${name}`);
        let id = 0;
        for (let depth = 1; depth <= parts.length; depth++) {
            const path = parts.slice(0, depth).join("::");
            const existing = this.deckByName(path);
            if (existing) {
                id = existing.id;
                continue;
            }
            id = this.nextId("decks");
            const mod = this.nowSecs();
            const today = [0, 0];
            writeLegacy(this.db, "deck", {
                id,
                name: path,
                mod,
                usn: PENDING,
                lrnToday: today,
                revToday: today,
                newToday: today,
                timeToday: today,
                collapsed: false,
                browserCollapsed: false,
                desc: "",
                dyn: 0,
                conf: 1,
                extendNew: 0,
                extendRev: 0,
            });
            this.db.run(
                "INSERT INTO decks (id, name, mtime_secs, usn, common, kind) VALUES (?, ?, ?, ?, x'', x'')",
                [id, toNative(path), mod, PENDING],
            );
        }
        markModified(this.db, this.now());
        return id;
    }

    private createModel(params: Record<string, unknown>): unknown {
        const name = text(params.modelName);
        if (name === "") throw new LocalAnkiError("Model name must not be empty");
        if (this.notetypeByName(name)) throw new LocalAnkiError("Model name already exists");
        const fieldNames = (params.inOrderFields as string[] | undefined) ?? [];
        const templates =
            (params.cardTemplates as { Name: string; Front: string; Back: string }[] | undefined) ??
            [];
        const cloze = params.isCloze === true;
        const id = this.nextId("notetypes");
        const mod = this.nowSecs();
        const ordOf = (field: string) => fieldNames.indexOf(field);
        // A template with no deck of its own
        const noDeck: number | null = null;
        writeLegacy(this.db, "notetype", {
            id,
            name,
            type: cloze ? 1 : 0,
            mod,
            usn: PENDING,
            sortf: 0,
            did: 1,
            tmpls: templates.map((template, ord) => ({
                name: template.Name,
                ord,
                qfmt: template.Front,
                afmt: template.Back,
                bqfmt: "",
                bafmt: "",
                did: noDeck,
                bfont: "",
                bsize: 0,
            })),
            flds: fieldNames.map((field, ord) => ({
                name: field,
                ord,
                sticky: false,
                rtl: false,
                font: "Arial",
                size: 20,
                description: "",
            })),
            css: typeof params.css === "string" ? params.css : "",
            latexPre: "",
            latexPost: "",
            latexsvg: false,
            req: templates.map((template, ord) => [
                ord,
                "any",
                [...template.Front.matchAll(/\{\{[^#^/}]*?([^:}]+)\}\}/g)]
                    .map((match) => ordOf(match[1].trim()))
                    .filter((at) => at >= 0),
            ]),
        });
        this.db.run(
            "INSERT INTO notetypes (id, name, mtime_secs, usn, config) VALUES (?, ?, ?, ?, x'')",
            [id, name, mod, PENDING],
        );
        fieldNames.forEach((field, ord) =>
            this.db.run("INSERT INTO fields (ntid, ord, name, config) VALUES (?, ?, ?, x'')", [
                id,
                ord,
                field,
            ]),
        );
        templates.forEach((template, ord) =>
            this.db.run(
                "INSERT INTO templates (ntid, ord, name, mtime_secs, usn, config) VALUES (?, ?, ?, ?, ?, x'')",
                [id, ord, template.Name, mod, PENDING],
            ),
        );
        markModified(this.db, this.now());
        return { id, name };
    }

    private async addNote(params: Record<string, unknown>): Promise<number> {
        const input = params.note as {
            deckName: string;
            modelName: string;
            fields: Record<string, string>;
            tags?: string[];
            options?: { allowDuplicate?: boolean };
        };
        const notetype = this.notetypeByName(input.modelName);
        if (!notetype) throw new LocalAnkiError(`model was not found: ${input.modelName}`);
        const deck = this.deckByName(input.deckName);
        if (!deck) throw new LocalAnkiError(`deck was not found: ${input.deckName}`);
        const fields = notetype.fields.map((name) => input.fields[name] ?? "");
        if (stripHtmlKeepMedia(fields[0] ?? "") === "")
            throw new LocalAnkiError("cannot create note because it is empty");
        if (input.options?.allowDuplicate !== true) {
            const checksum = await fieldChecksum(fields[0]);
            const first = stripHtmlKeepMedia(fields[0]);
            const same = rows(this.db, "SELECT flds FROM notes WHERE mid = ? AND csum = ?", [
                notetype.id,
                checksum,
            ]);
            if (
                same.some(
                    ([flds]) =>
                        stripHtmlKeepMedia(String(flds).split(FIELD_SEPARATOR)[0]) === first,
                )
            )
                throw new LocalAnkiError("cannot create note because it is a duplicate");
        }
        const tags = [...new Set(input.tags ?? [])];
        const note: NoteRow = {
            id: this.nextId("notes"),
            guid: randomGuid(),
            mid: notetype.id,
            mod: this.nowSecs(),
            tags,
            fields,
        };
        await this.writeNote(note, notetype, true);
        this.generateCards(note, notetype, deck.id);
        this.registerTags(tags);
        markModified(this.db, this.now());
        return note.id;
    }

    private async updateNoteFields(params: Record<string, unknown>): Promise<null> {
        const input = params.note as { id: number; fields: Record<string, string> };
        const note = this.note(Number(input.id));
        if (!note) throw new LocalAnkiError("Note was not found");
        const notetype = this.notetypeById(note.mid);
        if (!notetype) throw new LocalAnkiError("Note type was not found");
        for (const [name, value] of Object.entries(input.fields ?? {})) {
            const at = notetype.fields.indexOf(name);
            // AnkiConnect leaves out a field the type does not have
            if (at >= 0) note.fields[at] = value;
        }
        note.mod = this.nowSecs();
        await this.writeNote(note, notetype, false);
        const deck = num(
            rows(this.db, "SELECT did FROM cards WHERE nid = ? ORDER BY ord LIMIT 1", [
                note.id,
            ])[0]?.[0],
        );
        this.generateCards(note, notetype, deck || 1);
        markModified(this.db, this.now());
        return null;
    }

    private deleteNotes(ids: number[]): null {
        for (const id of ids) {
            if (!this.note(id)) continue;
            for (const card of this.cardsOfNote(id)) {
                this.db.run("DELETE FROM cards WHERE id = ?", [card]);
                this.db.run("INSERT OR REPLACE INTO graves (oid, type, usn) VALUES (?, ?, ?)", [
                    card,
                    GRAVE_CARD,
                    PENDING,
                ]);
            }
            this.db.run("DELETE FROM notes WHERE id = ?", [id]);
            this.db.run("INSERT OR REPLACE INTO graves (oid, type, usn) VALUES (?, ?, ?)", [
                id,
                GRAVE_NOTE,
                PENDING,
            ]);
        }
        markModified(this.db, this.now());
        return null;
    }

    private addTags(ids: number[], tags: string[]): null {
        for (const id of ids) {
            const note = this.note(id);
            if (!note) continue;
            const added = tags.filter(
                (tag) => !note.tags.some((have) => have.toLowerCase() === tag.toLowerCase()),
            );
            if (added.length === 0) continue;
            this.db.run("UPDATE notes SET tags = ?, mod = ?, usn = ? WHERE id = ?", [
                joinTags([...note.tags, ...added]),
                this.nowSecs(),
                PENDING,
                id,
            ]);
        }
        this.registerTags(tags);
        markModified(this.db, this.now());
        return null;
    }

    private setSuspended(ids: number[], suspended: boolean): boolean {
        for (const id of ids) {
            const found = rows(this.db, "SELECT type, due FROM cards WHERE id = ?", [id])[0];
            if (!found) continue;
            const [type, due] = found.map(num);
            // Anki's way back from a suspension: learning cards whose due is a day number are day-learning (3)
            const queue = suspended
                ? -1
                : type === 0
                  ? 0
                  : type === 2
                    ? 2
                    : due > 1_000_000_000
                      ? 1
                      : 3;
            this.db.run("UPDATE cards SET queue = ?, mod = ?, usn = ? WHERE id = ?", [
                queue,
                this.nowSecs(),
                PENDING,
                id,
            ]);
        }
        markModified(this.db, this.now());
        return true;
    }

    private changeDeck(ids: number[], deckName: string): null {
        const deck = this.deckByName(deckName)?.id ?? this.createDeck(deckName);
        for (const id of ids) {
            const found = rows(this.db, "SELECT odid, odue FROM cards WHERE id = ?", [id])[0];
            if (!found) continue;
            const [odid, odue] = found.map(num);
            // A card in a filtered deck goes back to its own schedule first, as in Anki
            if (odid !== 0)
                this.db.run("UPDATE cards SET due = ?, odue = 0, odid = 0 WHERE id = ?", [
                    odue,
                    id,
                ]);
            this.db.run("UPDATE cards SET did = ?, mod = ?, usn = ? WHERE id = ?", [
                deck,
                this.nowSecs(),
                PENDING,
                id,
            ]);
        }
        markModified(this.db, this.now());
        return null;
    }

    // Searches
    // ----------------------------------------------------------------

    private cardsInDecks(deckIds: number[]): number[] {
        if (deckIds.length === 0) return [];
        const marks = deckIds.map(() => "?").join(",");
        return rows(
            this.db,
            `SELECT id FROM cards WHERE did IN (${marks}) ORDER BY id`,
            deckIds,
        ).map((r) => num(r[0]));
    }

    private deckAndChildren(name: string): number[] {
        const lower = name.toLowerCase();
        return this.decks()
            .filter(
                (deck) =>
                    deck.name.toLowerCase() === lower ||
                    deck.name.toLowerCase().startsWith(`${lower}::`),
            )
            .map((deck) => deck.id);
    }

    private filteredDeckIds(): number[] {
        return this.decks()
            .filter((deck) => deck.filtered)
            .map((deck) => deck.id);
    }

    findCards(query: string): number[] {
        if (query === "deck:filtered") return this.cardsInDecks(this.filteredDeckIds());
        const inDeck = /^deck:"((?:[^"\\]|\\.)*)"$/.exec(query);
        if (inDeck) return this.cardsInDecks(this.deckAndChildren(unescape(inDeck[1])));
        const filtered = /^cid:([\d,]+) deck:filtered$/.exec(query);
        if (filtered) {
            const inFiltered = new Set(this.cardsInDecks(this.filteredDeckIds()));
            return filtered[1]
                .split(",")
                .map(Number)
                .filter((id) => inFiltered.has(id));
        }
        const due = /^cid:(\d+) prop:due<=(-?\d+)$/.exec(query);
        if (due) {
            const found = rows(this.db, "SELECT queue, due FROM cards WHERE id = ?", [
                Number(due[1]),
            ])[0];
            if (!found) return [];
            const [queue, dueDay] = found.map(num);
            return (queue === 2 || queue === 3) && dueDay - this.today() <= Number(due[2])
                ? [Number(due[1])]
                : [];
        }
        throw new LocalAnkiError(`direct AnkiWeb sync cannot search for ${JSON.stringify(query)}`);
    }

    findNotes(query: string): number[] {
        const inDeck = /^deck:"((?:[^"\\]|\\.)*)"$/.exec(query);
        if (inDeck) {
            const cards = this.cardsInDecks(this.deckAndChildren(unescape(inDeck[1])));
            if (cards.length === 0) return [];
            return rows(
                this.db,
                `SELECT DISTINCT nid FROM cards WHERE id IN (${cards.map(() => "?").join(",")}) ORDER BY nid`,
                cards,
            ).map((r) => num(r[0]));
        }
        const byField = /^"([^:"\\]+):((?:[^"\\]|\\.)*)"$/.exec(query);
        if (byField) {
            const [, field, escaped] = byField;
            const value = unescape(escaped);
            const out: number[] = [];
            for (const notetype of this.notetypes()) {
                const at = notetype.fields.indexOf(field);
                if (at < 0) continue;
                for (const [id, flds] of rows(
                    this.db,
                    "SELECT id, flds FROM notes WHERE mid = ? AND instr(flds, ?) > 0",
                    [notetype.id, value],
                ))
                    if (String(flds).split(FIELD_SEPARATOR)[at] === value) out.push(num(id));
            }
            return out.sort((a, b) => a - b);
        }
        throw new LocalAnkiError(`direct AnkiWeb sync cannot search for ${JSON.stringify(query)}`);
    }

    // Answers
    // ----------------------------------------------------------------

    private notesInfo(ids: number[]): unknown[] {
        return ids.map((id) => {
            const note = this.note(id);
            if (!note) return {};
            const notetype = this.notetypeById(note.mid);
            const fields: Record<string, { value: string; order: number }> = {};
            (notetype?.fields ?? []).forEach((name, order) => {
                fields[name] = { value: note.fields[order] ?? "", order };
            });
            return {
                noteId: note.id,
                modelName: notetype?.name ?? "",
                tags: note.tags,
                fields,
                mod: note.mod,
                cards: this.cardsOfNote(note.id),
            };
        });
    }

    private cardsInfo(ids: number[]): unknown[] {
        const deckNames = new Map(this.decks().map((deck) => [deck.id, deck.name]));
        return ids.map((id) => {
            const found = rows(
                this.db,
                "SELECT nid, did, ord, type, queue, due, ivl, factor, reps, lapses, left, mod, flags FROM cards WHERE id = ?",
                [id],
            )[0];
            if (!found) return {};
            const [nid, did, ord, type, queue, due, ivl, factor, reps, lapses, left, mod, flags] =
                found.map(num);
            const note = this.note(nid);
            return {
                cardId: id,
                note: nid,
                deckName: deckNames.get(did) ?? "",
                modelName: note ? (this.notetypeById(note.mid)?.name ?? "") : "",
                ord,
                type,
                queue,
                due,
                interval: ivl,
                factor,
                reps,
                lapses,
                left,
                mod,
                flags,
            };
        });
    }

    private reviewsOfCards(ids: number[]): Record<string, unknown[]> {
        const out: Record<string, unknown[]> = {};
        for (const id of ids)
            out[String(id)] = rows(
                this.db,
                "SELECT id, usn, ease, ivl, lastIvl, factor, time, type FROM revlog WHERE cid = ? ORDER BY id",
                [id],
            ).map(([reviewId, usn, ease, ivl, lastIvl, factor, time, type]) => ({
                id: num(reviewId),
                usn: num(usn),
                ease: num(ease),
                ivl: num(ivl),
                lastIvl: num(lastIvl),
                factor: num(factor),
                time: num(time),
                type: num(type),
            }));
        return out;
    }

    private cardsGetMany(ids: string[]): unknown {
        return {
            items: ids.map((id, index) => {
                const found = rows(this.db, "SELECT data FROM cards WHERE id = ?", [Number(id)])[0];
                if (!found)
                    return {
                        index,
                        error: {
                            code: 1001,
                            message: "Card not found.",
                            data: { type: "notFound" },
                        },
                    };
                let memory: { difficulty: number; stabilityDays: number } | null = null;
                try {
                    const data = JSON.parse(String(found[0]) || "{}") as { s?: number; d?: number };
                    if (typeof data.s === "number" && typeof data.d === "number")
                        memory = { difficulty: data.d, stabilityDays: data.s };
                } catch {
                    // A card without memory state
                }
                return { index, result: { id, scheduling: { fsrsMemory: memory } } };
            }),
        };
    }

    // Answering
    // ----------------------------------------------------------------

    /**
     * The options of the preset of a deck, or Anki's defaults when the preset is missing. A deck's own desired
     * retention (FSRS) takes the place of the preset's.
     */
    private deckOptions(deckId: number): DeckOptions {
        const legacyDeck = readLegacy(this.db, "deck", deckId);
        let presetId: number | null = 1;
        let deckRetention: number | null = null;
        if (legacyDeck) {
            presetId = legacyDeck.dyn ? null : num(legacyDeck.conf as number) || 1;
            // The legacy JSON keeps a deck's own retention as a whole percentage
            if (typeof legacyDeck.desiredRetention === "number")
                deckRetention = legacyDeck.desiredRetention / 100;
        } else {
            const kind = rows(this.db, "SELECT kind FROM decks WHERE id = ?", [deckId])[0]?.[0];
            if (kind instanceof Uint8Array) {
                const normal = normalDeckOfKind(kind);
                presetId = normal?.presetId ?? null;
                deckRetention = normal?.desiredRetention ?? null;
            }
        }
        if (presetId === null)
            throw new LocalAnkiError("The card is in a filtered deck", "invalidState");
        const options = this.presetOptions(presetId);
        return deckRetention === null ? options : { ...options, desiredRetention: deckRetention };
    }

    private presetOptions(presetId: number): DeckOptions {
        const legacy = readLegacy(this.db, "deckConfig", presetId);
        if (legacy) return deckOptionsFromJson(legacy);
        const config = rows(this.db, "SELECT config FROM deck_config WHERE id = ?", [
            presetId,
        ])[0]?.[0];
        if (config instanceof Uint8Array && config.length > 0) return deckOptionsFromProto(config);
        const fallback = rows(this.db, "SELECT config FROM deck_config WHERE id = 1")[0]?.[0];
        return fallback instanceof Uint8Array && fallback.length > 0
            ? deckOptionsFromProto(fallback)
            : DEFAULT_DECK_OPTIONS;
    }

    /** A card that can be answered here, with a token that changes when its scheduling does. */
    private answerableCard(id: number): { id: number; token: string } {
        const found = rows(
            this.db,
            "SELECT id, did, odid, queue, type, due, reps, mod FROM cards WHERE id = ?",
            [id],
        )[0];
        if (!found) throw new LocalAnkiError("Card not found.", "notFound");
        const [, , odid, queue, type, due, reps, mod] = found.map(num);
        if (this.schedulerVersion() < 2)
            throw new LocalAnkiError(
                "This collection uses Anki's old v1 scheduler; open it in Anki once to upgrade it",
                "invalidState",
            );
        if (queue < 0) throw new LocalAnkiError("The card is suspended or buried", "invalidState");
        if (odid !== 0) throw new LocalAnkiError("The card is in a filtered deck", "invalidState");
        // Refused now rather than at the answer: a card FSRS cannot schedule yet
        this.schedule(id, 3, 0);
        return { id, token: [type, queue, due, reps, mod].join(":") };
    }

    /** Works out an answer as Anki would, without writing it. */
    private schedule(id: number, rating: Rating, takenMs: number) {
        const found = rows(
            this.db,
            "SELECT id, did, type, queue, due, ivl, factor, reps, lapses, left, data, nid FROM cards WHERE id = ?",
            [id],
        )[0];
        if (!found) throw new LocalAnkiError("Card not found.", "notFound");
        const nowMs = this.now();
        const options = this.deckOptions(num(found[1]));
        const lastReview = rows(
            this.db,
            "SELECT id / 1000 FROM revlog WHERE cid = ? AND ease BETWEEN 1 AND 4 AND (type != 3 OR factor != 0) " +
                "ORDER BY id DESC LIMIT 1",
            [id],
        )[0]?.[0];
        const fsrs =
            this.configValue("fsrs") === true
                ? {
                      params: options.fsrsParams,
                      desiredRetention: options.desiredRetention,
                      shortTermWithSteps:
                          this.configValue("fsrsShortTermWithStepsEnabled") === true,
                      lastReviewSecs: lastReview === undefined ? null : Math.floor(num(lastReview)),
                  }
                : null;
        let result;
        try {
            result = answerCard({
                card: {
                    id: num(found[0]),
                    type: num(found[2]),
                    queue: num(found[3]),
                    due: num(found[4]),
                    ivl: num(found[5]),
                    factor: num(found[6]),
                    reps: num(found[7]),
                    lapses: num(found[8]),
                    left: num(found[9]),
                    data: String(found[10] ?? ""),
                },
                options,
                rating,
                timing: this.timing(),
                nowMs,
                takenMs,
                fsrs,
            });
        } catch (error) {
            if (error instanceof SchedulingError)
                throw new LocalAnkiError(error.message, "invalidState");
            throw error;
        }
        return { result, nowMs, noteId: num(found[11]) };
    }

    /** Schedules one answer as Anki would, writes the revlog row, and marks both for sync. */
    private answer(id: number, rating: Rating, takenMs: number): void {
        const { result, nowMs, noteId } = this.schedule(id, rating, takenMs);
        const card = result.card;
        this.db.run(
            "UPDATE cards SET type = ?, queue = ?, due = ?, ivl = ?, factor = ?, reps = ?, lapses = ?, left = ?, " +
                "data = ?, mod = ?, usn = ? WHERE id = ?",
            [
                card.type,
                card.queue,
                card.due,
                card.ivl,
                card.factor,
                card.reps,
                card.lapses,
                card.left,
                card.data,
                Math.floor(nowMs / 1000),
                PENDING,
                id,
            ],
        );
        // Revlog ids are answer times in milliseconds and must not repeat
        let revlogId = result.revlog.id;
        while (rows(this.db, "SELECT 1 FROM revlog WHERE id = ?", [revlogId]).length > 0)
            revlogId++;
        const log = result.revlog;
        this.db.run("INSERT INTO revlog VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", [
            revlogId,
            log.cid,
            PENDING,
            log.ease,
            log.ivl,
            log.lastIvl,
            log.factor,
            log.time,
            log.type,
        ]);
        if (result.leeched) this.addTags([noteId], ["leech"]);
        markModified(this.db, nowMs);
    }

    // Dispatch
    // ----------------------------------------------------------------

    rpc(method: string, params: Record<string, unknown>): unknown {
        if (method === "cards.getMany")
            return this.cardsGetMany((params.ids as string[] | undefined) ?? []);
        if (method === "scheduling.predict") {
            const card = this.answerableCard(Number(params.cardId));
            return { stateToken: card.token };
        }
        if (method === "scheduling.answer") {
            const rating = RATINGS.indexOf(text(params.rating) as (typeof RATINGS)[number]) + 1;
            if (rating < 1) throw new LocalAnkiError(`unknown rating ${text(params.rating)}`);
            const card = this.answerableCard(Number(params.cardId));
            if (card.token !== params.stateToken)
                throw new LocalAnkiError(
                    "The card changed since its answer was predicted",
                    "invalidState",
                );
            this.write(() => this.answer(card.id, rating as Rating, Number(params.elapsedMs) || 0));
            return {};
        }
        throw new LocalAnkiError(`unknown method ${method}`, "methodNotFound");
    }

    /** Runs one AnkiConnect action. Writes are wrapped so that a failed one changes nothing. */
    handle(action: string, params: Record<string, unknown>): unknown {
        const ids = (key: string) =>
            ((params[key] as (number | string)[] | undefined) ?? []).map(Number);
        switch (action) {
            case "version":
                return 6;
            case "getActiveProfile":
                return this.options.profile;
            case "modelNames":
                return this.notetypes().map((notetype) => notetype.name);
            case "modelFieldNames": {
                const notetype = this.notetypeByName(text(params.modelName));
                if (!notetype)
                    throw new LocalAnkiError(`model was not found: ${text(params.modelName)}`);
                return notetype.fields;
            }
            case "modelFieldAdd":
                throw new LocalAnkiError(
                    `Adding a field to the note type "${text(params.modelName)}" ${NEEDS_FULL_SYNC}`,
                );
            case "updateNoteModel":
                throw new LocalAnkiError(`Changing a note's type ${NEEDS_FULL_SYNC}`);
            case "createModel":
                return this.write(() => this.createModel(params));
            case "deckNames":
                return this.decks().map((deck) => deck.name);
            case "createDeck":
                return this.write(() => this.createDeck(text(params.deck)));
            case "deleteNotes":
                return this.write(() => this.deleteNotes(ids("notes")));
            case "addTags":
                return this.write(() => this.addTags(ids("notes"), splitTags(text(params.tags))));
            case "notesModTime":
                return ids("notes").map((id) => {
                    const note = this.note(id);
                    return note ? { noteId: note.id, mod: note.mod } : {};
                });
            case "notesInfo":
                return this.notesInfo(ids("notes"));
            case "cardsInfo":
                return this.cardsInfo(ids("cards"));
            case "getReviewsOfCards":
                return this.reviewsOfCards(ids("cards"));
            case "answerCards": {
                const answers =
                    (params.answers as
                        { cardId: number; ease: number; duration?: number }[] | undefined) ?? [];
                return answers.map((item) => {
                    const ease = Number(item.ease);
                    if (![1, 2, 3, 4].includes(ease)) return false;
                    try {
                        const card = this.answerableCard(Number(item.cardId));
                        this.write(() =>
                            this.answer(
                                card.id,
                                ease as Rating,
                                (Number(item.duration) || 0) * 1000,
                            ),
                        );
                        return true;
                    } catch (error) {
                        if (error instanceof LocalAnkiError) return false;
                        throw error;
                    }
                });
            }
            case "suspend":
                return this.write(() => this.setSuspended(ids("cards"), true));
            case "unsuspend":
                return this.write(() => this.setSuspended(ids("cards"), false));
            case "setSpecificValueOfCard": {
                const keys = (params.keys as string[] | undefined) ?? [];
                const values = (params.newValues as unknown[] | undefined) ?? [];
                const card = Number(params.card);
                if (rows(this.db, "SELECT 1 FROM cards WHERE id = ?", [card]).length === 0)
                    throw new LocalAnkiError("Card was not found");
                return this.write(() =>
                    keys.map((key, at) => {
                        if (key !== "flags") return false;
                        this.db.run("UPDATE cards SET flags = ?, mod = ?, usn = ? WHERE id = ?", [
                            Number(values[at]) & 7,
                            this.nowSecs(),
                            PENDING,
                            card,
                        ]);
                        markModified(this.db, this.now());
                        return true;
                    }),
                );
            }
            case "findCards":
                return this.findCards(text(params.query));
            case "findNotes":
                return this.findNotes(text(params.query));
            case "changeDeck":
                return this.write(() => this.changeDeck(ids("cards"), text(params.deck)));
            case "deleteMediaFile": {
                const name = mediaName(text(params.filename));
                if (name) this.write(() => deleteMedia(this.db, name));
                return null;
            }
            default:
                throw new LocalAnkiError(`unsupported action: ${action}`);
        }
    }

    /**
     * A media file's base64 content, or false when AnkiWeb has no such file. A file known only by name is downloaded
     * first, when this copy was given a way to (`fetchMedia`).
     */
    private async retrieveMedia(filename: string): Promise<string | false> {
        const name = mediaName(filename);
        if (!name) return false;
        const read = () =>
            rows(this.db, "SELECT data, sha1 FROM fs_media WHERE name = ?", [name])[0] as
                [string | null, string] | undefined;
        let found = read();
        if (found && found[0] === null && found[1] !== "" && this.options.fetchMedia) {
            await this.options.fetchMedia([name]);
            found = read();
        }
        return found && found[0] !== null ? found[0] : false;
    }

    /** `addNote` and `updateNoteFields` work out a checksum, which is asynchronous, so they come through here. */
    async handleAsync(action: string, params: Record<string, unknown>): Promise<unknown> {
        if (action === "addNote") return this.writeAsync(() => this.addNote(params));
        if (action === "storeMediaFile") {
            const name = mediaName(text(params.filename));
            if (!name) throw new LocalAnkiError("invalid media file name");
            if (typeof params.data !== "string")
                throw new LocalAnkiError("only media given as data is supported");
            const data = fromBase64(params.data);
            await this.writeAsync(() => storeMedia(this.db, name, data));
            return name;
        }
        if (action === "retrieveMediaFile") return this.retrieveMedia(text(params.filename));
        if (action === "updateNoteFields")
            return this.writeAsync(() => this.updateNoteFields(params));
        if (action === "multi") {
            const out: { result: unknown; error: string | null }[] = [];
            for (const sub of (params.actions as {
                action: string;
                params?: Record<string, unknown>;
            }[]) ?? []) {
                try {
                    out.push({
                        result: await this.handleAsync(sub.action, sub.params ?? {}),
                        error: null,
                    });
                } catch (error) {
                    out.push({
                        result: null,
                        error: error instanceof Error ? error.message : String(error),
                    });
                }
            }
            return out;
        }
        return this.handle(action, params);
    }

    private write<T>(run: () => T): T {
        this.db.run("SAVEPOINT fs_write");
        try {
            const result = run();
            this.db.run("RELEASE fs_write");
            return result;
        } catch (error) {
            this.db.run("ROLLBACK TO fs_write");
            this.db.run("RELEASE fs_write");
            throw error;
        }
    }

    private async writeAsync<T>(run: () => Promise<T>): Promise<T> {
        this.db.run("SAVEPOINT fs_write");
        try {
            const result = await run();
            this.db.run("RELEASE fs_write");
            return result;
        } catch (error) {
            this.db.run("ROLLBACK TO fs_write");
            this.db.run("RELEASE fs_write");
            throw error;
        }
    }
}
