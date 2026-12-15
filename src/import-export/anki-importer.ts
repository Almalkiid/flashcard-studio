import { parse, ParserOptions, parserOptionsFromSettings } from "src/cards/parse";
import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { CURLY_CLOZE_PATTERN } from "src/import-export/anki-cloze";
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
import {
    ancestorTags,
    ankiTagToObsidianTag,
    appendToDeckNote,
    deckNotePaths,
    DeckOwnership,
    deckTagOfNote,
    deckTags,
    describeDeckNote,
    ExistingDeckNote,
    formatDeckNote,
    ImportedCard,
    joinPath,
    sanitizeFileName,
    sharesGuid,
    tagLine,
} from "src/import-export/deck-note";
import {
    fieldToMarkdown,
    findMediaReferences,
    isExternalReference,
} from "src/import-export/field-to-markdown";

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
}

export type ImportPhase = "scanning" | "media" | "converting" | "writing";

export interface ImportContext {
    host: ImportHost;
    /** Obsidian's `htmlToMarkdown`. */
    htmlToMarkdown: (html: string) => string;
    /** The tag that makes a note flashcards, from the settings (`#flashcards`). */
    flashcardTag: string;
    separators?: CardSeparators;
    /** The multi-line card markers from the settings. Cards that need them are written with them. */
    markers?: CardMarkers;
    /** How the notes are read, to check that the cards written read back as the same cards. */
    parserOptions?: ParserOptions;
    onProgress?: (phase: ImportPhase, done: number, total: number) => void;
}

export interface ImportResult {
    /** Notes written as cards. */
    cards: number;
    /** Decks that got cards. */
    decks: number;
    mediaFiles: number;
    /** Notes left out because an earlier import already brought them. */
    duplicates: number;
    /** Notes left out because they have no front or no back, or a broken cloze. */
    skipped: number;
    /** True when there are clozes, which need the curly-bracket cloze pattern in the settings. */
    hasClozes: boolean;
    /** Media files the notes refer to that the package does not have. */
    missingMedia: string[];
    /** The deck notes written to. */
    notePaths: string[];
    /** Decks left out because their cards would not have read back as the same cards in the note. */
    refusedDecks: string[];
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
): Promise<{ name: string; written: boolean }> {
    const dot = wanted.lastIndexOf(".");
    const stem = dot > 0 ? wanted.slice(0, dot) : wanted;
    const extension = dot > 0 ? wanted.slice(dot) : "";
    for (let attempt = 1; ; attempt++) {
        const name = attempt === 1 ? wanted : `${stem} ${attempt}${extension}`;
        const path = joinPath(attachments, name);
        if (!(await host.exists(path))) {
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
    const separators = context.separators ?? DEFAULT_SEPARATORS;
    const markers = context.markers ?? NO_MARKERS;
    const progress = context.onProgress ?? (() => undefined);
    const result: ImportResult = {
        cards: 0,
        decks: 0,
        mediaFiles: 0,
        duplicates: 0,
        skipped: 0,
        hasClozes: false,
        missingMedia: [],
        notePaths: [],
        refusedDecks: [],
    };

    // Notes that came in before, and notes repeated in this batch, are left out
    const knownGuids = new Set<string>();
    // The deck tags on the notes there, by path
    const noteTags = new Map<string, string>();
    // What each of them says of itself, by path in lower case
    const noteDecks = new Map<string, ExistingDeckNote>();
    const existingNotes = await host.listNotes(options.targetFolder);
    for (const [index, path] of existingNotes.entries()) {
        progress("scanning", index, existingNotes.length);
        const text = await host.readText(path);
        const described = describeDeckNote(text, context.flashcardTag);
        for (const guid of described.guids) knownGuids.add(guid);
        if (described.tag !== null) noteTags.set(path, described.tag);
        noteDecks.set(path.toLowerCase(), described);
    }
    // The tags on notes anywhere in the vault are in use too. The host's index has them; without one, the notes
    // outside the target folder are read (those inside have been read above)
    const vaultTags = await vaultFlashcardTags(host, options.targetFolder, context.flashcardTag);
    const fresh: AnkiNote[] = [];
    for (const note of notes) {
        if (knownGuids.has(note.guid)) {
            result.duplicates++;
        } else {
            knownGuids.add(note.guid);
            fresh.push(note);
        }
    }

    // Media, one file at a time: only what the new notes use, each read, written and let go before the next
    const packageNames = new Set(media.mediaNames);
    const wanted = new Set<string>();
    // A text file has no package: its references are files the user puts into the vault, not missing ones
    const missing = new Set<string>();
    for (const note of fresh) {
        for (const field of note.fields) {
            for (const reference of findMediaReferences(field)) {
                if (isExternalReference(reference)) continue;
                const name = findMediaName(reference, packageNames);
                if (name !== null) wanted.add(name);
                else if (media !== NO_MEDIA) missing.add(reference);
            }
        }
    }
    const attachments = joinPath(options.targetFolder, MEDIA_FOLDER);
    const vaultNames = new Map<string, string>();
    let folderReady = false;
    let position = 0;
    for (const name of wanted) {
        progress("media", position++, wanted.size);
        const data = media.readMedia(name);
        if (data === null) {
            missing.add(name);
            continue;
        }
        if (!folderReady) {
            await host.ensureFolder(attachments);
            folderReady = true;
        }
        const written = await writeMediaFile(host, attachments, sanitizeMediaName(name), data);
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
        const card = buildCard(note.kind, fields, options.basicStyle, separators);
        if ("skipped" in card) {
            result.skipped++;
            continue;
        }
        result.hasClozes ||= card.clozeNeedsCurlyPattern;
        const deck = decks.get(note.deck) ?? { cards: [], tags: new Set<string>() };
        const frame = cardFrame(card, markers) ?? undefined;
        deck.cards.push({ markdown: card.markdown, guid: note.guid, frame });
        if (options.keepTags) {
            for (const tag of note.tags) {
                const converted = ankiTagToObsidianTag(tag);
                if (converted !== null) deck.tags.add(converted);
            }
        }
        decks.set(note.deck, deck);
        result.cards++;
        if (index % 50 === 49) await yieldToUi();
    }

    // A deck of the batch that has a note keeps the tag on it, and a new deck note gets a tag none of those has. The
    // numbers are given over every deck of the batch, not only those with new notes, so that a deck note made again
    // gets the tag it had. The tags on notes for decks that are not in the batch are kept back from it.
    const batchDecks = Array.from(new Set(notes.map((note) => note.deck)));
    const ownership: DeckOwnership = {
        flashcardTag: context.flashcardTag,
        guids: new Map(
            batchDecks.map((deck) => [
                deck,
                new Set(notes.filter((note) => note.deck === deck).map((note) => note.guid)),
            ]),
        ),
    };
    const notePaths = deckNotePaths(options.targetFolder, batchDecks, noteDecks, ownership);
    // A note there is kept under the name it has, whatever the case of the deck's name now
    const nameOnDisk = new Map(existingNotes.map((path) => [path.toLowerCase(), path]));
    for (const [deckName, path] of notePaths) {
        notePaths.set(deckName, nameOnDisk.get(path.toLowerCase()) ?? path);
    }
    // The tag of a parent deck that has a note is that deck's, so a child deck is tagged under it
    const existingTags = ancestorTags(options.targetFolder, batchDecks, noteDecks);
    const batchPaths = new Set(notePaths.values());
    for (const deckName of batchDecks) {
        const tag = noteTags.get(notePaths.get(deckName));
        if (tag !== undefined) existingTags.set(deckName, tag);
    }
    // The tags of the notes there that are for other decks are not given again
    const reserved = [
        ...Array.from(noteTags)
            .filter(([path]) => !batchPaths.has(path))
            .map(([, tag]) => tag),
        ...vaultTags,
    ];
    const tagOfDeck = deckTags(context.flashcardTag, batchDecks, existingTags, reserved);
    let written = 0;
    for (const [deckName, deck] of Array.from(decks).sort(([a], [b]) => a.localeCompare(b))) {
        progress("writing", written++, decks.size);
        const path = notePaths.get(deckName);
        const tags = Array.from(deck.tags).sort();
        const exists = await host.exists(path);
        // An older note is marked with its deck only when a guid in it proves it is the deck's; a note that was only
        // taken to be the deck's by its path is looked at afresh each time
        const older = noteDecks.get(path.toLowerCase());
        const stamp =
            older !== undefined && older.deck === null && sharesGuid(older, ownership, deckName)
                ? deckName
                : undefined;
        let proposed: string | null = null;
        const propose = (text: string): string => {
            proposed = proposeNote(text, exists ? "append" : "new");
            return proposed ?? text;
        };
        const proposeNote = (existing: string, how: "append" | "new"): string | null => {
            const candidates =
                how === "new"
                    ? [formatDeckNote(tagLine(tagOfDeck.get(deckName), tags), deck.cards, deckName)]
                    : [
                          appendToDeckNote(existing, deck.cards, tags, "", stamp),
                          ...(markers.end === ""
                              ? []
                              : [appendToDeckNote(existing, deck.cards, tags, markers.end, stamp)]),
                      ];
            return candidates.find((text) => readsBack(existing, text, deck.cards)) ?? null;
        };
        if (exists) {
            await host.processText(path, propose);
        } else {
            const text = propose("");
            if (text !== "" && proposed !== null) {
                await host.ensureFolder(path.slice(0, path.lastIndexOf("/")));
                await host.createText(path, text);
            }
        }
        if (proposed === null) {
            result.refusedDecks.push(deckName);
            result.cards -= deck.cards.length;
            continue;
        }
        result.notePaths.push(path);
        result.decks++;
    }
    progress("writing", decks.size, decks.size);
    return result;
}
