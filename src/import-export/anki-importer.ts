import { parse, ParserOptions, parserOptionsFromSettings } from "src/cards/parse";
import { parseCommentMeta } from "src/data/card-meta";
import type { Deck } from "src/data/decks/deck";
import { DEFAULT_SETTINGS, StudioSettings } from "src/data/settings-model";
import { CURLY_CLOZE_PATTERN } from "src/import-export/anki-cloze";
import {
    emptyMigration,
    importedCardId,
    MigratedProgress,
    migrateProgress,
    MigrationOptions,
    MigrationSummary,
    writeImportedReviews,
} from "src/import-export/anki-progress";
import { AnkiNote } from "src/import-export/anki-types";
import {
    BasicStyle,
    buildCard,
    cardFrame,
    CardMarkers,
    CardSeparators,
    DEFAULT_SEPARATORS,
    NO_MARKERS,
} from "src/import-export/card-builder";
import { DeckEntry, NoteResult, resolveDeckMap } from "src/import-export/deck-map";
import { deckKey } from "src/import-export/deck-map-paths";
import {
    ankiTagToObsidianTag,
    appendToDeckNote,
    deckTagOfNote,
    formatCard,
    formatDeckNote,
    ImportedCard,
    joinPath,
    sanitizeFileName,
    tagLine,
} from "src/import-export/deck-note";
import { collectExportGuids } from "src/import-export/export-collector";
import {
    fieldToMarkdown,
    findMediaReferences,
    isExternalReference,
} from "src/import-export/field-to-markdown";
import {
    DeckLine,
    findGuids,
    setDeckLine,
    startsWithTagLine,
} from "src/import-export/guid-comment";
import { FactsVault, NoteFactsCache } from "src/import-export/note-facts";
import { t } from "src/lang/translate";
import { cyrb53 } from "src/utils/hash";

/** The vault operations an import needs. Obsidian's implementation is in `ObsidianImportHost`. */
export interface ImportHost {
    exists(path: string): Promise<boolean>;
    /** Creates the folder and any missing folders above it. */
    ensureFolder(path: string): Promise<void>;
    readText(path: string): Promise<string>;
    createText(path: string, text: string): Promise<void>;
    /** Rewrites a note in one step, so that a change made meanwhile is not lost. */
    processText(path: string, transform: (text: string) => string): Promise<void>;
    readBinary(path: string): Promise<Uint8Array>;
    createBinary(path: string, data: Uint8Array): Promise<void>;
    /** Paths of every Markdown note in the folder and its subfolders. */
    listNotes(folder: string): Promise<string[]>;
    /** Every tag in use in the vault, with the `#`, from Obsidian's index, without reading the notes. */
    vaultTags?(): string[];
}

/** The media files that came with the notes. A text file has none. */
export interface MediaSource {
    mediaNames: string[];
    readMedia(name: string): Uint8Array | null;
}

export const NO_MEDIA: MediaSource = { mediaNames: [], readMedia: () => null };

export interface ImportOptions {
    /** Where the deck notes go. The decks' folders are created in it, and the media in `attachments` in it. */
    targetFolder: string;
    basicStyle: BasicStyle;
    keepTags: boolean;
    /** Fields are text to show as it is, not HTML. */
    plainText?: boolean;
    /** Absent for a normal, content-only import and all text files. */
    migration?: MigrationOptions;
}

export type ImportPhase = "scanning" | "media" | "converting" | "writing";

export interface ImportContext {
    host: ImportHost &
        FactsVault & {
            /** The current deck tree and settings used by the export command. */
            getExportSource(): Promise<{ root: Deck; settings: StudioSettings }>;
        };
    /** Obsidian's `htmlToMarkdown`. */
    htmlToMarkdown: (html: string) => string;
    /** The tag that makes a note flashcards, from the settings (`#flashcards`). */
    flashcardTag: string;
    separators?: CardSeparators;
    /** The multi-line card markers from the settings. Cards that need them are written with them. */
    markers?: CardMarkers;
    /** How the notes are read, to check that the cards written read back as the same cards. */
    parserOptions?: ParserOptions;
    /** Persist the cloze parser setting once before writing any cloze deck. Never called for previews. */
    beforeClozeWrite?: () => Promise<void>;
    onProgress?: (phase: ImportPhase, done: number, total: number) => void;
}

export interface ImportResult {
    /** The preview includes unfinished history from a previous import. */
    resumingHistory?: boolean;
    migration?: MigrationSummary;
    /** Notes written as cards. */
    cards: number;
    /** Decks that got cards. */
    decks: number;
    mediaFiles: number;
    /** Notes left out because an earlier import already brought them. */
    duplicates: number;
    /** Total notes that could not be converted safely. */
    skipped: number;
    /** Subset of skipped notes whose question would split inside a code block. */
    skippedDividers?: number;
    /** True when there are clozes, which need the curly-bracket cloze pattern in the settings. */
    hasClozes: boolean;
    /** Media files the notes refer to that the package does not have. */
    missingMedia: string[];
    /** The deck notes written to. */
    notePaths: string[];
    /** Decks left out because their cards would not have read back as the same cards in the note. */
    refusedDecks: string[];
    /**
     * Decks that got nothing, because a note in the vault may be theirs and the package cannot show which, or because a
     * file is where their note would go. `notePath` is that note, and `candidates` the decks it may be for.
     */
    held: {
        deck: string;
        notePath: string;
        reason: NonNullable<NoteResult["reason"]>;
        candidates: string[];
        /** The decks the note's cards are in (a deck renamed in Anki): it can be made the note of these too. */
        evidenceDecks?: string[];
        /** The decks of `candidates` and `evidenceDecks` that another note owns: the note can only be their extra. */
        owned?: string[];
        /** True when the held deck's new note would go where a different note already is. */
        collision?: true;
    }[];
}

export const MEDIA_FOLDER = "attachments";

/** The parser's options for a note written with these separators and markers, when the settings are not at hand. */
function defaultParserOptions(separators: CardSeparators, markers: CardMarkers): ParserOptions {
    return parserOptionsFromSettings({
        ...DEFAULT_SETTINGS,
        clozePatterns: [...DEFAULT_SETTINGS.clozePatterns, CURLY_CLOZE_PATTERN],
        singleLineCardSeparator: separators.singleLine,
        singleLineReversedCardSeparator: separators.singleLineReversed,
        multilineCardSeparator: separators.multiLine,
        multilineReversedCardSeparator: separators.multiLineReversed,
        multilineCardStartMarker: markers.start,
        multilineCardEndMarker: markers.end,
    });
}

// Kept in guid-comment (the note facts read it too, and they cannot import this module); exported here as before
export { startsWithTagLine };

/** The text with the deck line set; a note that does not start with a tag line (frontmatter, say) is left as it is. */
export function stampedText(text: string, line: DeckLine): string {
    return startsWithTagLine(text) ? setDeckLine(text, line) : text;
}

/**
 * Why a deck of the batch gets nothing, or null when its note can be written. A deck the map has no entry for is held
 * too: it is never written and never counted.
 */
export function heldOf(
    deck: string,
    entry: DeckEntry | undefined,
    notes: ReadonlyMap<string, NoteResult>,
    /** The deck map's entries by deck key. */
    decks: ReadonlyMap<string, DeckEntry> = new Map(),
): ImportResult["held"][number] | null {
    if (entry === undefined)
        return { deck, notePath: "", reason: "held-by-other", candidates: [deck] };
    if (entry.status !== "held") return null;
    const holder = notes.get(entry.heldBy ?? "");
    const evidenceDecks = holder?.evidenceDecks ?? [];
    const owned = [...(holder?.candidates ?? []), ...evidenceDecks].filter((candidate) => {
        const other = decks.get(deckKey(candidate));
        return other?.status === "owned" && other.path !== entry.heldBy;
    });
    // A deck the holder is not for (a subdeck held with its parent) waits for that note: the holder's own reason is
    // about another deck
    const forDeck = [...(holder?.candidates ?? []), ...evidenceDecks].some(
        (deck) => deckKey(deck) === deckKey(entry.deck),
    );
    return {
        deck: entry.deck,
        notePath: entry.heldBy ?? "",
        reason: (forDeck ? holder?.reason : undefined) ?? "held-by-other",
        candidates: holder?.candidates ?? [entry.deck],
        ...(evidenceDecks.length === 0 ? {} : { evidenceDecks }),
        ...(owned.length === 0 ? {} : { owned }),
    };
}

/** Gives the browser a turn, so the progress display can update while a long import runs. */
const yieldToUi = (): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, 0));

/** A vault file name for a media file: characters a link cannot have are replaced, the extension is kept. */
export function sanitizeMediaName(name: string): string {
    const base = name.replace(/^.*[\\/]/, "");
    const dot = base.lastIndexOf(".");
    const hasExtension = dot > 0 && base.length - dot <= 11;
    const stem = sanitizeFileName(hasExtension ? base.slice(0, dot) : base);
    return hasExtension ? `${stem}${base.slice(dot).replace(/[^\w.-]/g, "")}` : stem;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

/** The package's name for the file a field refers to, trying the reference as written and percent-decoded. */
function findMediaName(reference: string, names: Set<string>): string | null {
    const candidates = [reference];
    try {
        candidates.push(decodeURIComponent(reference));
    } catch {
        // A stray % is not an encoding, the reference as written is all there is
    }
    return candidates.map((name) => name.normalize("NFC")).find((name) => names.has(name)) ?? null;
}

/** Writes one media file into the attachments folder, unless the same file is already there. */
export async function writeMediaFile(
    host: ImportHost,
    attachments: string,
    wanted: string,
    data: Uint8Array,
    preview = false,
): Promise<{ name: string; written: boolean }> {
    const dot = wanted.lastIndexOf(".");
    const stem = dot > 0 ? wanted.slice(0, dot) : wanted;
    const extension = dot > 0 ? wanted.slice(dot) : "";
    for (let attempt = 1; ; attempt++) {
        const name = attempt === 1 ? wanted : `${stem} ${attempt}${extension}`;
        const path = joinPath(attachments, name);
        if (!(await host.exists(path))) {
            if (preview) return { name, written: false };
            await host.createBinary(path, data);
            return { name, written: true };
        }
        // A file of the same name and content is what an earlier import left: use it
        if (sameBytes(await host.readBinary(path), data)) return { name, written: false };
    }
}

/**
 * The tags in use on notes anywhere in the vault. The host's index has them; without one, the notes outside the target
 * folder are read (those inside are read by the caller).
 */
export async function vaultFlashcardTags(
    host: ImportHost,
    targetFolder: string,
    flashcardTag: string,
): Promise<string[]> {
    if (host.vaultTags !== undefined) return host.vaultTags();
    const tags: string[] = [];
    if (targetFolder !== "") {
        const targetPrefix = `${targetFolder}/`;
        for (const path of await host.listNotes("")) {
            if (path.startsWith(targetPrefix)) continue;
            const tag = deckTagOfNote(await host.readText(path), flashcardTag);
            if (tag !== null) tags.push(tag);
        }
    }
    return tags;
}

function collectImportedIds(text: string, ids: Set<string>, repeated?: Set<string>): void {
    if (!text.includes("id=ak")) return;
    for (const [comment] of text.matchAll(/<!--SR:.*?-->/g))
        for (const meta of parseCommentMeta(comment))
            if (meta.id?.startsWith("ak")) {
                if (ids.has(meta.id)) repeated?.add(meta.id);
                ids.add(meta.id);
            }
}

// A missing GUID comment need not mean the corresponding schedule was removed.
// Check actual ordinals, including sparse clozes, even on content-only imports.
function hasImportedId(note: AnkiNote, ids: ReadonlySet<string>): boolean {
    if (!ids.size) return false;
    if (ids.has(importedCardId(note.guid, 0))) return true;
    const ordinals = note.cardOrdinals ?? note.study?.cards.map(({ card }) => card.ord);
    return ordinals?.some((ord) => ord !== 0 && ids.has(importedCardId(note.guid, ord))) ?? false;
}

function progressError(path: string, recovered: boolean, error: unknown): Error {
    const detail = error instanceof Error ? error.message : error;
    const message =
        t(recovered ? "ANKI_IMPORT_PROGRESS_RETRY" : "ANKI_IMPORT_PROGRESS_INCOMPLETE", { path }) +
        (typeof detail === "string" ? " " + detail : "");
    return Object.assign(new Error(message), { cause: error });
}

// The note and its pending marker are one write. No answer text or review data
// goes in the marker. Only the selected package can supply the missing reviews.
const PENDING = "<!--fs-anki-pending:";
// Said in the marker, for a person who opens the note's source
const PENDING_NOTE = " Flashcard Studio: import not finished, do not delete this line";
// Found anywhere in the note: text added below it is kept, as finishHistory keeps it, and
// a sync may turn the line endings into CRLF.
const PENDING_MARKER =
    /<!--fs-anki-pending:v([12]):([1-9]\d*):([a-f0-9]+)(?: [^>]*)?-->(?:\r?\n|$)/g;

function markedNote(
    body: string,
    path: string,
    migration: MigrationOptions,
    cards: ImportedCard[],
    progress: Map<string, MigratedProgress>,
    source?: ReadonlyMap<string, AnkiNote>,
): string {
    const rows = cards.flatMap(({ guid }) => progress.get(guid)?.entries ?? []);
    if (!rows.length) return body;
    const id = cyrb53(
        JSON.stringify([
            path,
            migration.logFolder,
            migration.scheduler,
            migration.foldersAsDecks,
            cyrb53(body),
            // Use source values, not a rendered due time that changes across time zones.
            // Version 1 markers used only the GUID and require a separate text comparison.
            cards.map(({ guid }) => {
                if (!source) return guid;
                const note = source.get(guid);
                return cyrb53(
                    JSON.stringify([
                        guid,
                        note.kind,
                        note.deck,
                        note.fields,
                        note.tags,
                        note.study?.dayZero,
                        note.study?.cards.map(({ card }) => card),
                    ]),
                );
            }),
            rows,
        ]),
    );
    return (
        body + PENDING + (source ? "v2:" : "v1:") + cards.length + ":" + id + PENDING_NOTE + "-->\n"
    );
}

async function finishHistory(host: ImportHost, path: string, marked: string, body: string) {
    if (marked === body) return;
    let expected: string | undefined;
    try {
        await host.processText(path, (current) => {
            // Preserve edits appended while the history was being saved.
            if (!current.startsWith(marked))
                throw new Error(t("ANKI_PROGRESS_VERIFY_NOTE", { path }));
            expected = body + current.slice(marked.length);
            return expected;
        });
    } catch (error) {
        // A provider may have finished the write before the connection failed.
        if (expected === undefined) throw error;
        if ((await host.readText(path).catch((): null => null)) === expected) return;
        throw progressError(path, false, error);
    }
    // Verify cleanup too. A provider can report success after a partial write.
    if (expected === undefined || (await host.readText(path).catch((): null => null)) !== expected)
        throw progressError(path, false, null);
}

/** Undo only this deck's write if its history failed. Keep any previously saved months
 * for an idempotent retry. An intervening edit, even a single character, aborts recovery. */
async function undoImportedCards(
    host: ImportHost,
    path: string,
    written: string,
    original: string,
): Promise<boolean> {
    try {
        await host.processText(path, (current) => {
            if (current !== written) throw new Error(t("ANKI_PROGRESS_VERIFY_NOTE", { path }));
            return original;
        });
        return (await host.readText(path)) === original;
    } catch {
        return false;
    }
}

/**
 * Writes Anki notes into the vault as one note per deck, in folders that follow the deck hierarchy, and their media into an
 * `attachments` folder.
 *
 * Notes an earlier import already brought are recognised by the Anki guid in the comment after each card, and left
 * out. New notes of a deck that has a note already are added to it.
 */
export async function importNotes(
    notes: AnkiNote[],
    media: MediaSource,
    options: ImportOptions,
    context: ImportContext,
): Promise<ImportResult> {
    const { host } = context;
    const migration = options.migration;
    const preview = migration?.preview === true;
    const progressByGuid = new Map<string, MigratedProgress>();
    const separators = context.separators ?? DEFAULT_SEPARATORS;
    const markers = context.markers ?? NO_MARKERS;
    const progress = context.onProgress ?? (() => undefined);
    const result: ImportResult = {
        ...(migration ? { migration: emptyMigration() } : {}),
        cards: 0,
        decks: 0,
        mediaFiles: 0,
        duplicates: 0,
        skipped: 0,
        hasClozes: false,
        missingMedia: [],
        notePaths: [],
        refusedDecks: [],
        held: [],
    };

    // A card can retain its schedule after its separate Anki GUID comment was removed.
    // Use the same fresh vault scan to prevent two cards sharing an imported history.
    const existingIds = new Set<string>();
    const repeatedIds = new Set<string>();
    const interrupted = new Map<string, string>();
    const { facts, vaultGuids, guidPaths } = await new NoteFactsCache().read(
        host,
        context.flashcardTag,
        (done, total) => progress("scanning", done, total),
        (text, path) => {
            collectImportedIds(text, existingIds, repeatedIds);
            if (text.includes(PENDING)) interrupted.set(path, text);
        },
    );
    const vaultTags = await vaultFlashcardTags(host, options.targetFolder, context.flashcardTag);
    const batchDecks = Array.from(new Set(notes.map((note) => note.deck)));
    const lineDecks = facts.flatMap(({ line }) =>
        line !== null && (line.kind === "owner" || line.kind === "extra") ? [line.deck] : [],
    );
    const evidence = new Map<string, string[]>();
    for (const note of notes)
        evidence.set(note.guid, [...(evidence.get(note.guid) ?? []), note.deck]);
    const deckMap = resolveDeckMap({
        folder: options.targetFolder,
        flashcardTag: context.flashcardTag,
        facts,
        knownDecks: [...batchDecks, ...lineDecks],
        evidence,
        textMatches: new Map(),
        complete: false,
        vaultTags,
    });
    const entries = new Map(
        Array.from(deckMap.decks.values(), (entry): [string, DeckEntry] => [
            deckKey(entry.deck),
            entry,
        ]),
    );
    const entryOf = (deck: string): DeckEntry | undefined => entries.get(deckKey(deck));

    // Exporting a native card never writes a GUID into the source note. Recreate
    // the export identities (including repeated cards' suffixes) only for packages
    // that could contain them. Recheck after preview, before any media or log writes.
    let exportedGuids: Set<string> | undefined;
    if (notes.some(({ guid }) => /^cw-[0-9a-f]+(?:-\d+)?$/.test(guid) && !vaultGuids.has(guid))) {
        const { root, settings } = await host.getExportSource();
        exportedGuids = await collectExportGuids(root, settings);
    }
    // The final N GUIDs belong to the interrupted append. Earlier cards, including
    // cards whose history was deliberately removed, remain ordinary duplicates.
    // `marked` is the note up to and including its marker as found; `checks` the texts
    // before the marker that may carry the hash, as written and with LF line endings,
    // and `marker` the marker as markedNote writes it.
    type Resume = {
        body: string;
        marked: string;
        legacy: boolean;
        checks: string[];
        marker: string;
    };
    const resume = new Map<string, Resume>();
    const continuing = new Set<string>();
    if (interrupted.size) {
        const source = new Map(notes.map((n) => [n.guid, n]));
        const counts = new Map<string, number>();
        for (const guids of guidPaths.values()) {
            for (const guid of guids) counts.set(guid, (counts.get(guid) ?? 0) + 1);
        }
        for (const [path, text] of interrupted) {
            const guids = guidPaths.get(path) ?? [];
            if (
                !guids.some((guid) => source.has(guid)) &&
                !batchDecks.some((name) => entryOf(name)?.path === path)
            )
                continue;
            const found = Array.from(text.matchAll(PENDING_MARKER));
            const match = found.length === 1 ? found[0] : null;
            const count = Number(match?.[2]);
            if (!migration || !match || count > guids.length)
                throw new Error(t("ANKI_PROGRESS_RESUME_MISMATCH", { path }));
            const body = text.slice(0, match.index);
            const marked = text.slice(0, match.index + match[0].length);
            for (const guid of guids.slice(-count)) {
                const note = source.get(guid);
                if (
                    !note ||
                    counts.get(guid) !== 1 ||
                    entryOf(note.deck)?.path !== path ||
                    hasImportedId(note, repeatedIds)
                )
                    throw new Error(t("ANKI_PROGRESS_RESUME_MISMATCH", { path }));
                continuing.add(guid);
            }
            resume.set(path, {
                body,
                marked,
                legacy: match[1] === "1",
                checks: [body, body.replace(/\r\n/g, "\n")],
                marker:
                    PENDING +
                    "v" +
                    match[1] +
                    ":" +
                    match[2] +
                    ":" +
                    match[3] +
                    PENDING_NOTE +
                    "-->\n",
            });
            result.resumingHistory = true;
        }
    }
    const pending = new Map<string, AnkiNote>();
    for (const note of notes) {
        if (
            pending.has(note.guid) ||
            (!continuing.has(note.guid) &&
                (vaultGuids.has(note.guid) ||
                    exportedGuids?.has(note.guid) ||
                    hasImportedId(note, existingIds)))
        ) {
            result.duplicates++;
        } else {
            pending.set(note.guid, note);
        }
    }
    const unseen = Array.from(pending.values());

    // A deck whose note is held, or whose new note's path has a file in it, gets nothing and is reported
    const writable = new Map<string, DeckEntry>();
    const heldKeys = new Set<string>();
    for (const deck of new Set(unseen.map((note) => note.deck))) {
        const entry = entryOf(deck);
        const key = deckKey(deck);
        const held = heldOf(deck, entry, deckMap.notes, entries);
        if (held !== null) {
            result.held.push(held);
            heldKeys.add(key);
        } else if (entry.status === "new" && (await host.exists(entry.path))) {
            result.held.push({
                deck: entry.deck,
                notePath: entry.path,
                reason: "other-deck",
                candidates: [entry.deck],
                collision: true,
            });
            heldKeys.add(key);
        } else {
            writable.set(key, entry);
        }
    }
    result.held.sort((a, b) => (a.deck < b.deck ? -1 : a.deck > b.deck ? 1 : 0));
    const fresh = unseen.filter((note) => !heldKeys.has(deckKey(note.deck)));

    // Media, one file at a time: only what the new notes use, each read, written and let go before the next
    const packageNames = new Set(media.mediaNames);
    const wanted = new Set<string>();
    const resumedMedia = new Set<string>();
    // A text file has no package: its references are files the user puts into the vault, not missing ones
    const missing = new Set<string>();
    for (const note of fresh) {
        for (const field of note.fields) {
            for (const reference of findMediaReferences(field)) {
                if (isExternalReference(reference)) continue;
                const name = findMediaName(reference, packageNames);
                if (name !== null) {
                    wanted.add(name);
                    if (resume.get(entryOf(note.deck)?.path)?.legacy) resumedMedia.add(name);
                } else if (media !== NO_MEDIA) missing.add(reference);
            }
        }
    }
    const attachments = joinPath(options.targetFolder, MEDIA_FOLDER);
    const vaultNames = new Map<string, string>();
    let folderReady = false;
    let position = 0;
    for (const name of wanted) {
        progress("media", position++, wanted.size);
        if (preview && !resumedMedia.has(name)) {
            // For a restart the existing media may already have been renamed to avoid
            // a collision. Resolve those names read-only before comparing the deck.
            vaultNames.set(name, sanitizeMediaName(name));
            continue;
        }
        const data = media.readMedia(name);
        if (data === null) {
            missing.add(name);
            continue;
        }
        if (!folderReady && !preview) {
            await host.ensureFolder(attachments);
            folderReady = true;
        }
        const written = await writeMediaFile(
            host,
            attachments,
            sanitizeMediaName(name),
            data,
            preview,
        );
        vaultNames.set(name, written.name);
        if (written.written) result.mediaFiles++;
        if (position % 20 === 0) await yieldToUi();
    }
    result.missingMedia = Array.from(missing);

    const resolveMedia = (reference: string): string | null => {
        if (isExternalReference(reference)) return null;
        const name = findMediaName(reference, packageNames);
        return (name !== null ? vaultNames.get(name) : undefined) ?? sanitizeMediaName(reference);
    };
    const syntax = context.parserOptions ?? defaultParserOptions(separators, markers);
    const readsBack = (before: string, after: string, added: ImportedCard[]): boolean => {
        const earlier = parse(before, syntax).map((card) => card.text);
        const now = parse(after, syntax).map((card) => card.text);
        return (
            now.length === earlier.length + added.length &&
            earlier.every((text, at) => now[at] === text) &&
            added.every((card, at) => now[earlier.length + at] === card.markdown)
        );
    };
    const conversion = { htmlToMarkdown: context.htmlToMarkdown, resolveMedia };

    const decks = new Map<string, { cards: ImportedCard[]; tags: Set<string> }>();
    for (const [index, note] of fresh.entries()) {
        progress("converting", index, fresh.length);
        const fields = note.fields.map((field) =>
            fieldToMarkdown(field, conversion, options.plainText),
        );
        const card = buildCard(
            note.kind,
            fields,
            options.basicStyle,
            separators,
            syntax.latexClozes,
        );
        if ("skipped" in card) {
            result.skipped++;
            if (card.skipped === "ambiguous-divider")
                result.skippedDividers = (result.skippedDividers ?? 0) + 1;
            continue;
        }
        result.hasClozes ||= card.clozeNeedsCurlyPattern;
        // Anki has one deck for names that differ only in case, as the map has
        const deck = decks.get(deckKey(note.deck)) ?? { cards: [], tags: new Set<string>() };
        const frame = cardFrame(card, markers) ?? undefined;
        let markdown = card.markdown;
        if (migration && note.study) {
            const entry = writable.get(deckKey(note.deck));
            const deckPath = migration.foldersAsDecks
                ? entry.path.split("/").slice(0, -1).join("/")
                : entry.tag.replace(/^#/, "");
            const migrated = migrateProgress(
                note,
                markdown,
                syntax,
                migration.scheduler,
                entry.path,
                deckPath,
            );
            if (migrated) {
                if (migrated.comment) markdown += "\n" + migrated.comment;
                progressByGuid.set(note.guid, migrated);
            } else {
                result.migration.unsupported += note.study.cards.length;
                for (const { reviews } of note.study.cards)
                    result.migration.omittedRows += reviews.length;
            }
        }
        deck.cards.push({ markdown, guid: note.guid, frame });
        if (options.keepTags) {
            for (const tag of note.tags) {
                const converted = ankiTagToObsidianTag(tag);
                if (converted !== null) deck.tags.add(converted);
            }
        }
        decks.set(deckKey(note.deck), deck);
        // Recovery writes no card: those already in the vault count as existing.
        if (continuing.has(note.guid)) result.duplicates++;
        else result.cards++;
        if (index % 50 === 49) await yieldToUi();
    }

    for (const [path, interruptedDeck] of resume) {
        const cards = Array.from(decks).find(([key]) => writable.get(key)?.path === path)?.[1]
            .cards;
        if (
            !cards ||
            !interruptedDeck.checks.some(
                (body) =>
                    (!interruptedDeck.legacy ||
                        body.endsWith("\n\n" + cards.map(formatCard).join("\n\n") + "\n")) &&
                    markedNote(
                        body,
                        path,
                        migration,
                        cards,
                        progressByGuid,
                        interruptedDeck.legacy ? undefined : pending,
                    ) ===
                        body + interruptedDeck.marker,
            )
        )
            throw new Error(t("ANKI_PROGRESS_RESUME_MISMATCH", { path }));
    }
    // Refuse conflicting history before writing any deck, even on a call without the UI preview.
    if (migration)
        await writeImportedReviews(
            host,
            migration.logFolder,
            Array.from(progressByGuid.values()).flatMap((item) => item.entries),
            true,
        );
    // The cards of each deck go to its note in one write, with the deck line the map gives that note
    const stampOf = new Map(deckMap.stamps.map(({ path, line }) => [path, line]));
    const notesOfDecks = Array.from(decks)
        .map(([key, deck]) => ({ deck, entry: writable.get(key) }))
        .filter((item): item is typeof item & { entry: DeckEntry } => item.entry !== undefined)
        .map((item) => ({ ...item, name: item.entry.deck }))
        .sort((a, b) => a.name.localeCompare(b.name));
    let prepareClozes = preview ? undefined : context.beforeClozeWrite;
    let written = 0;
    for (const { name: deckName, deck, entry } of notesOfDecks) {
        progress("writing", written++, notesOfDecks.length);
        const path = entry.path;
        const tags = Array.from(deck.tags).sort();
        const stamp = stampOf.get(path);
        const exists = entry.status === "owned";
        let proposed: string | null = null;
        const recovery = resume.get(path);
        let body: string;
        let original: string;
        let refused = false;
        const propose = (text: string): string => {
            // Sync can deliver the same card after the scan. Check inside the
            // atomic transform so the append cannot give two cards one history.
            if (exists) {
                const guids = new Set(findGuids(text));
                const ids = new Set<string>();
                collectImportedIds(text, ids);
                if (
                    deck.cards.some(
                        ({ guid }) => guids.has(guid) || hasImportedId(pending.get(guid), ids),
                    )
                )
                    throw new Error(t("ANKI_PROGRESS_VERIFY_NOTE", { path }));
            }
            original = text;
            body = refused ? null : proposeNote(text, exists ? "append" : "new");
            proposed =
                body !== null && migration
                    ? markedNote(body, path, migration, deck.cards, progressByGuid, pending)
                    : body;
            return proposed ?? (stamp === undefined ? text : stampedText(text, stamp));
        };
        const proposeNote = (existing: string, how: "append" | "new"): string | null => {
            const candidates =
                how === "new"
                    ? [formatDeckNote(tagLine(entry.tag, tags), deck.cards, deckName)]
                    : [
                          appendToDeckNote(existing, deck.cards, tags, ""),
                          ...(markers.end === ""
                              ? []
                              : [appendToDeckNote(existing, deck.cards, tags, markers.end)]),
                      ];
            // The text that is checked is the text that is written, deck line included
            const marked = candidates.map((text) =>
                stamp === undefined ? text : stampedText(text, stamp),
            );
            return marked.find((text) => readsBack(existing, text, deck.cards)) ?? null;
        };
        // A later failure can leave this deck complete. Its GUIDs will be skipped on retry.
        if (prepareClozes && deck.cards.some(({ guid }) => pending.get(guid)?.kind === "cloze")) {
            // Check the first cloze deck before changing settings. The atomic append
            // must still validate against the latest text after the settings save.
            refused =
                !recovery &&
                proposeNote(exists ? await host.readText(path) : "", exists ? "append" : "new") ===
                    null;
            if (!refused) {
                await prepareClozes();
                prepareClozes = undefined;
            }
        }
        let acknowledged = true;
        try {
            if (recovery) {
                body = recovery.body;
                proposed = recovery.marked;
                acknowledged = false;
            } else if (preview) {
                propose(exists ? await host.readText(path) : "");
            } else if (exists) {
                await host.processText(path, propose);
            } else {
                const text = propose("");
                if (text !== "" && proposed !== null) {
                    await host.ensureFolder(path.slice(0, path.lastIndexOf("/")));
                    await host.createText(path, text);
                }
            }
        } catch (error: unknown) {
            if (!migration || preview || proposed === null) throw error;
            // A provider can commit the deck but lose its acknowledgement.
            // Only complete history for an exact read-back. Never roll back
            // this ambiguous write, since another writer might own it.
            const current = await host.readText(path).catch((): null => null);
            if (exists && current === original) throw error;
            if (!exists && current === null && !(await host.exists(path).catch(() => true)))
                throw error;
            if (current !== proposed) throw progressError(path, false, error);
            acknowledged = false;
        }
        if (proposed === null) {
            result.refusedDecks.push(deckName);
            result.cards -= deck.cards.filter(({ guid }) => !continuing.has(guid)).length;
            continue;
        }
        if (migration) {
            const recorded = deck.cards
                .map(({ guid }) => progressByGuid.get(guid))
                .filter((item): item is MigratedProgress => item !== undefined);
            if (!preview) {
                try {
                    const current = await host.readText(path);
                    // A recovered note may have text added below its marker
                    if (recovery ? !current.startsWith(proposed) : current !== proposed) {
                        throw new Error(t("ANKI_PROGRESS_VERIFY_NOTE", { path }));
                    }
                    await writeImportedReviews(
                        host,
                        migration.logFolder,
                        recorded.flatMap((item) => item.entries),
                    );
                } catch (error: unknown) {
                    // Never delete a vault file. Leave newly created notes with their
                    // deck owner line so a retry appends to the same path and tag.
                    const recovered =
                        acknowledged &&
                        (await undoImportedCards(
                            host,
                            path,
                            proposed,
                            exists ? original : formatDeckNote(entry.tag, [], deckName),
                        ));
                    throw progressError(path, recovered, error);
                }
                // A failure here must never roll back a deck with verified history.
                await finishHistory(host, path, proposed, body);
            }
            for (const { summary } of recorded) {
                result.migration.schedules += summary.schedules;
                result.migration.reviews += summary.reviews;
                result.migration.estimated += summary.estimated;
                result.migration.suspended += summary.suspended;
                result.migration.omittedRows += summary.omittedRows;
            }
        }
        result.notePaths.push(path);
        result.decks++;
    }
    // A note the map marks with its deck that gets no card now is marked all the same
    const withCards = new Set(notesOfDecks.map(({ entry }) => entry.path));
    for (const [path, line] of stampOf) {
        if (!preview && !withCards.has(path))
            await host.processText(path, (text) => stampedText(text, line));
    }
    progress("writing", notesOfDecks.length, notesOfDecks.length);
    return result;
}
