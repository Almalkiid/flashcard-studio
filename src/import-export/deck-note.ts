import { ANKI_DECK_SEPARATOR } from "src/import-export/anki-types";
import {
    findDeckName,
    findGuids,
    formatDeckComment,
    formatGuidComment,
} from "src/import-export/guid-comment";

/** Characters that cannot be in a file name on some platform, or that break a link to the file in Obsidian. */
const UNSAFE_FILE_NAME_CHARS = /[\\/:*?"<>|#^[\]]/g;

/** A file or folder name for text that may hold characters a name cannot have. */
export function sanitizeFileName(name: string): string {
    const cleaned = name
        .normalize("NFC")
        .replace(UNSAFE_FILE_NAME_CHARS, "-")
        .replace(/\s+/g, " ")
        .replace(/^\.+/, "_")
        .replace(/[. ]+$/, "")
        .trim()
        .slice(0, 100)
        .trim();
    return cleaned === "" ? "Untitled" : cleaned;
}

/** Joins path parts with `/`, dropping empty parts and doubled or trailing slashes. */
export function joinPath(...parts: string[]): string {
    return parts
        .flatMap((part) => part.split("/"))
        .filter((part) => part !== "")
        .join("/");
}

/** The levels of an Anki deck name: `A::B` is `["A", "B"]`. */
export function deckLevels(deck: string): string[] {
    return deck
        .split(ANKI_DECK_SEPARATOR)
        .map((level) => level.trim())
        .filter((level) => level !== "");
}

/**
 * Where the note for a deck goes: a folder per deck level and a note named like the deck in the last folder. With
 * folders as decks, that folder path is the deck path, so it is the same tree as in Anki. `A::B` in `Target` is
 * `Target/A/B/B.md`.
 */
export function deckNotePath(targetFolder: string, deck: string): string {
    const levels = deckLevels(deck).map(sanitizeFileName);
    if (levels.length === 0) levels.push("Default");
    return joinPath(targetFolder, ...levels, `${levels[levels.length - 1]}.md`);
}

/**
 * The guids of the older notes (without a deck comment) whose path is the plain path of one of `decks`, one list per
 * note: the guids whose Anki deck tells whose the note is (see {@link deckNotePaths}).
 */
export function olderNoteGuids(
    targetFolder: string,
    decks: string[],
    existing: ReadonlyMap<string, ExistingDeckNote>,
): string[][] {
    const plain = new Set(decks.map((deck) => deckNotePath(targetFolder, deck).toLowerCase()));
    return Array.from(existing)
        .filter(([lower, note]) => plain.has(lower) && note.deck === null && note.guids.size > 0)
        .map(([, note]) => Array.from(note.guids));
}

/** The deck notes in `targetFolder`: the notes named like their folder, read, by path in lower case. */
export async function readDeckNotes(
    vault: DeckNoteVault,
    targetFolder: string,
    flashcardTag: string,
): Promise<Map<string, ExistingDeckNote>> {
    const existing = new Map<string, ExistingDeckNote>();
    for (const path of await vault.listNotes(targetFolder)) {
        if (!isDeckNotePath(path)) continue;
        existing.set(path.toLowerCase(), {
            ...describeDeckNote(await vault.readText(path), flashcardTag),
            path,
        });
    }
    return existing;
}

/** What a deck note that is already in the vault says of itself. */
export interface ExistingDeckNote {
    /** The Anki deck its `<!--anki-deck:-->` comment names, or null for a note without one (an older import's). */
    deck: string | null;
    /** The deck tag on its first line, or null. */
    tag: string | null;
    /** The Anki guids recorded in it. */
    guids: ReadonlySet<string>;
    /** Where the note is, as the vault names it, when the caller knows. */
    path?: string;
}

/** What shows that an older deck note, one without the deck comment, is a deck's. */
export interface DeckOwnership {
    flashcardTag: string;
    /** The Anki guids each deck brings, by deck name, whether or not they are new. */
    guids: ReadonlyMap<string, ReadonlySet<string>>;
}

/** Whether an older deck note holds a guid that `deck` brings: the one proof of ownership that is kept. */
export function sharesGuid(
    note: ExistingDeckNote,
    ownership: Pick<DeckOwnership, "guids"> | undefined,
    deck: string,
): boolean {
    const brings = ownership?.guids.get(deck);
    return brings !== undefined && Array.from(note.guids).some((guid) => brings.has(guid));
}

/** The vault operations that finding the notes of decks needs. */
export interface DeckNoteVault {
    listNotes(folder: string): Promise<string[]>;
    readText(path: string): Promise<string>;
}

/** What a deck note's text says of itself (see {@link ExistingDeckNote}). */
export function describeDeckNote(text: string, flashcardTag: string): ExistingDeckNote {
    return {
        deck: findDeckName(text),
        tag: deckTagOfNote(text, flashcardTag),
        guids: new Set(findGuids(text)),
    };
}

/** Whether a path is where a deck note is: a note named like the folder it is in (`A/B/B.md`, `A/B 2/B 2.md`). */
function isDeckNotePath(path: string): boolean {
    const parts = path.split("/");
    return parts.length >= 2 && parts[parts.length - 1] === `${parts[parts.length - 2]}.md`;
}

/**
 * {@link deckNotePaths} for a caller that does not have the notes in hand, such as the sync with Anki: reads the deck
 * notes in `targetFolder` (the notes that are named like their folder, which is where a deck's note is), so that a
 * deck keeps the note it has whichever other decks there are, and a vault of any size costs few reads.
 */
export async function allocateDeckNotePaths(
    vault: DeckNoteVault,
    targetFolder: string,
    decks: string[],
    ownership: DeckOwnership,
): Promise<Map<string, string>> {
    const existing = await readDeckNotes(vault, targetFolder, ownership.flashcardTag);
    return deckNotePaths(targetFolder, decks, existing, ownership);
}

/**
 * The tags of the parent decks of `decks` that have a deck note already, by deck name. A deck's tag is its identity: a
 * child deck is tagged under its parent's tag, whether or not the parent is in this batch. A note names its deck
 * (`<!--anki-deck:-->`); an older note, without, is the deck's at its plain path.
 */
export function ancestorTags(
    targetFolder: string,
    decks: string[],
    existing: ReadonlyMap<string, ExistingDeckNote>,
): Map<string, string> {
    const inBatch = new Set(decks.map((deck) => deck.toLowerCase()));
    const tags = new Map<string, string>();
    for (const deck of decks) {
        const levels = deckLevels(deck);
        for (let at = 1; at < levels.length; at++) {
            const parent = levels.slice(0, at).join(ANKI_DECK_SEPARATOR);
            if (inBatch.has(parent.toLowerCase()) || tags.has(parent)) continue;
            const named = Array.from(existing.values()).find(
                (note) => note.deck?.toLowerCase() === parent.toLowerCase() && note.tag !== null,
            );
            const older = existing.get(deckNotePath(targetFolder, parent).toLowerCase());
            const tag = named?.tag ?? (older?.deck === null ? older.tag : null);
            if (tag !== null && tag !== undefined) tags.set(parent, tag);
        }
    }
    return tags;
}

/**
 * The note path of each deck of one import (see {@link deckNotePath}). Decks whose names make the same folder or note
 * name, as `C#` and `C?` do, or that differ only in case, get a number after the name (`C- 2`) so that each deck
 * has a note of its own. The deck whose name is already a file name keeps it, then the others in order of name, so
 * the same decks always get the same paths.
 */
export function deckNotePaths(
    targetFolder: string,
    decks: string[],
    existing: ReadonlyMap<string, ExistingDeckNote> = new Map(),
    ownership?: DeckOwnership,
): Map<string, string> {
    const levelsOf = (deck: string): string[] => {
        const levels = deckLevels(deck);
        return levels.length === 0 ? [""] : levels;
    };
    // The levels of every deck from the top to each of its own levels, by the deck name up to that level
    const prefixes = new Map<string, { parent: string; level: string; depth: number }>();
    for (const deck of decks) {
        const levels = levelsOf(deck);
        levels.forEach((level, index) => {
            const key = levels.slice(0, index + 1).join(ANKI_DECK_SEPARATOR);
            prefixes.set(key, {
                parent: levels.slice(0, index).join(ANKI_DECK_SEPARATOR),
                level,
                depth: index,
            });
        });
    }
    const folderNames = new Map<string, string>();
    const ordered = Array.from(prefixes).sort(
        ([, a], [, b]) =>
            a.depth - b.depth ||
            Number(a.level !== sanitizeFileName(a.level)) -
                Number(b.level !== sanitizeFileName(b.level)) ||
            (a.level < b.level ? -1 : a.level > b.level ? 1 : 0),
    );
    // The names taken in each folder, in lower case, as the file systems of most vaults do not tell cases apart
    const taken = new Map<string, Set<string>>();
    for (const [key, { parent, level }] of ordered) {
        const used = taken.get(parent) ?? new Set<string>();
        taken.set(parent, used);
        const base = level === "" ? "Default" : sanitizeFileName(level);
        let name = base;
        for (let number = 2; used.has(name.toLowerCase()); number++) name = `${base} ${number}`;
        used.add(name.toLowerCase());
        folderNames.set(key, name);
    }
    const paths = new Map<string, string>();
    for (const deck of new Set(decks)) {
        const levels = levelsOf(deck);
        const names = levels.map((_, index) =>
            folderNames.get(levels.slice(0, index + 1).join(ANKI_DECK_SEPARATOR)),
        );
        paths.set(deck, joinPath(targetFolder, ...names, `${names[names.length - 1]}.md`));
    }

    // A deck that has a note keeps it, whichever other decks there are. A note that names its deck
    // (`<!--anki-deck:-->`) is that deck's. An older note, which does not, is the deck's whose plain path (see
    // `deckNotePath`) it is at, as the first version of the import had it; when several decks of this import have that
    // path, the one that brings a guid the note has, else the first of them that has the path. Names are compared in
    // lower case, as most disks do. Only the decks without a note are numbered, around every path a note is at.
    const plainPath = (deck: string): string => deckNotePath(targetFolder, deck).toLowerCase();
    const pinned = new Map<string, string>();
    for (const [lower, note] of Array.from(existing).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
    )) {
        if (note.deck === null) continue;
        const owner = Array.from(paths.keys()).find(
            (deck) => deck.toLowerCase() === note.deck.toLowerCase(),
        );
        if (owner !== undefined && !pinned.has(owner)) pinned.set(owner, note.path ?? lower);
    }
    const known = new Set(
        Array.from(ownership?.guids.values() ?? []).flatMap((set) => Array.from(set)),
    );
    for (const [lower, note] of existing) {
        if (note.deck !== null) continue;
        const candidates = Array.from(paths.keys()).filter(
            (deck) => !pinned.has(deck) && plainPath(deck) === lower,
        );
        // A note with a guid whose deck is known is the deck's that has it; with none sharing it, it is no deck's of
        // this batch and its path and tag stay taken. A note none of whose guids is known (or that has none) is the
        // plain path's.
        const owner = Array.from(note.guids).some((guid) => known.has(guid))
            ? candidates.find((deck) => sharesGuid(note, ownership, deck))
            : (candidates.find((deck) => paths.get(deck)?.toLowerCase() === lower) ??
              candidates[0]);
        if (owner !== undefined) pinned.set(owner, note.path ?? lower);
    }
    for (const [deck, path] of pinned) paths.set(deck, path);
    const usedPaths = new Set(existing.keys());
    for (const path of pinned.values()) usedPaths.add(path.toLowerCase());
    const unpinned = Array.from(paths.keys())
        .filter((deck) => !pinned.has(deck))
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const wanted = new Set(unpinned.map((deck) => paths.get(deck).toLowerCase()));
    for (const deck of unpinned) {
        const own = paths.get(deck);
        wanted.delete(own.toLowerCase());
        let current = own;
        if (usedPaths.has(current.toLowerCase()) || wanted.has(current.toLowerCase())) {
            const parts = own.split("/");
            const level = deckLevels(deck).map(sanitizeFileName).pop() ?? "Default";
            for (let number = 2; ; number++) {
                const named = `${level} ${number}`;
                current = [...parts.slice(0, -2), named, `${named}.md`].join("/");
                if (!usedPaths.has(current.toLowerCase()) && !wanted.has(current.toLowerCase()))
                    break;
            }
        }
        usedPaths.add(current.toLowerCase());
        paths.set(deck, current);
    }
    return paths;
}

/**
 * An Obsidian tag for an Anki tag, or null when nothing of it is left. Anki's `::` levels become `/` levels, and
 * characters a tag cannot have become `-`. Tags of only digits are not tags in Obsidian, so they get a `_` first.
 */
export function ankiTagToObsidianTag(tag: string): string | null {
    const levels = tag
        .split(ANKI_DECK_SEPARATOR)
        .flatMap((part) => part.split("/"))
        .map((part) =>
            part
                .replace(/[^\p{L}\p{N}_-]+/gu, "-")
                .replace(/-{2,}/g, "-")
                .replace(/^-+|-+$/g, ""),
        )
        .filter((part) => part !== "");
    if (levels.length === 0) return null;
    const joined = levels.join("/");
    return /^[\d/]+$/.test(joined) ? `_${joined}` : joined;
}

/** A deck level as a tag level: characters a tag cannot have become `-`, and a level with nothing else is `_`. */
export function tagLevel(level: string): string {
    const cleaned = level
        .replace(/[^\p{L}\p{N}_-]+/gu, "-")
        .replace(/-{2,}/g, "-")
        .replace(/^-+|-+$/g, "");
    return cleaned === "" ? "_" : cleaned;
}

/**
 * Orders decks level by level, so that a deck comes after its parent. Of levels that make the same tag level, the one
 * that is a tag level as it is comes first, so that it keeps it.
 */
function compareLevels(a: string[], b: string[]): number {
    const key = (level: string): string[] => {
        const tag = tagLevel(level);
        return [tag, level === tag ? "0" : "1", level];
    };
    for (let index = 0; index < Math.min(a.length, b.length); index++) {
        const [left, right] = [key(a[index]), key(b[index])];
        const differs = left.findIndex((part, at) => part !== right[at]);
        if (differs >= 0) return left[differs] < right[differs] ? -1 : 1;
    }
    return a.length - b.length;
}

/** The owner of the tags kept back for notes that are not for a deck of the import; no deck is named like this. */
const RESERVED_OWNER = "\0reserved";

/**
 * The tags of the decks of one import, by deck name. A deck's tag is its path as a tag path under the flashcard tag,
 * for example `#flashcards/Spanish/Verbs`, which is what makes the deck without folders as decks.
 *
 * Decks whose names differ only in characters a tag cannot have would get the same tag, and so become one deck. A
 * level whose tag another deck already has gets a number instead: `C`, `C#` and `C++` are `#flashcards/C`,
 * `#flashcards/C-2` and `#flashcards/C-3`.
 *
 * `existing` has the tag on the note of each deck that an earlier import made a note for. Such a deck keeps it, its
 * parents keep the levels of it above the deck, so that a new subdeck follows them, and no other deck gets one of
 * these tags. So does no deck get a tag in `reserved`, the tags of the deck notes already in the vault that are not
 * for a deck of this import.
 */
export function deckTags(
    flashcardTag: string,
    decks: string[],
    existing: ReadonlyMap<string, string> = new Map(),
    reserved: Iterable<string> = [],
): Map<string, string> {
    // Each tag and the deck, its levels joined with `::`, that it is for, both ways round
    const owners = new Map<string, string>();
    const ownTags = new Map<string, string>();
    const claim = (owner: string, tag: string): void => {
        if (owners.has(tag) || ownTags.has(owner)) return;
        owners.set(tag, owner);
        ownTags.set(owner, tag);
    };
    const ownerAt = (levels: string[], index: number): string =>
        levels.slice(0, index + 1).join(ANKI_DECK_SEPARATOR);
    const byLevels = (names: Iterable<string>) =>
        Array.from(new Set(names), (deck) => ({ deck, levels: deckLevels(deck) })).sort((a, b) =>
            compareLevels(a.levels, b.levels),
        );

    for (const { deck, levels } of byLevels(existing.keys())) {
        const tag = existing.get(deck);
        if (levels.length === 0 || !tag.startsWith(`${flashcardTag}/`)) continue;
        const tagLevels = tag.slice(flashcardTag.length + 1).split("/");
        if (tagLevels.length === levels.length) {
            levels.forEach((_, index) =>
                claim(
                    ownerAt(levels, index),
                    [flashcardTag, ...tagLevels.slice(0, index + 1)].join("/"),
                ),
            );
        } else {
            // A tag changed to one of another depth says nothing about the parents' tags
            claim(ownerAt(levels, levels.length - 1), tag);
        }
    }

    for (const tag of reserved) if (!owners.has(tag)) owners.set(tag, RESERVED_OWNER);

    const tags = new Map<string, string>();
    // The number to try next after each tag that is usedPaths. A tag once usedPaths stays usedPaths, so the numbers below it are
    // never free again, and many decks whose names give the same tag are each numbered without counting up from 2
    const nextNumber = new Map<string, number>();
    for (const { deck, levels } of byLevels(decks)) {
        let tag = flashcardTag;
        levels.forEach((level, index) => {
            const owner = ownerAt(levels, index);
            const base = `${tag}/${tagLevel(level)}`;
            tag = ownTags.get(owner) ?? base;
            if ((owners.get(tag) ?? owner) !== owner) {
                let number = nextNumber.get(base) ?? 2;
                do tag = `${base}-${number++}`;
                while ((owners.get(tag) ?? owner) !== owner);
                nextNumber.set(base, number);
            }
            claim(owner, tag);
        });
        tags.set(deck, tag);
    }
    return tags;
}

export interface ImportedCard {
    markdown: string;
    guid: string;
    /** Marker lines to write around the card (see `cardFrame`). */
    frame?: { before: string; after: string };
}

/** A card with the comment that remembers its Anki note, and the marker lines around them when it has a frame. */
export function formatCard(card: ImportedCard): string {
    const text = `${card.markdown}\n${formatGuidComment(card.guid)}`;
    if (card.frame === undefined) return text;
    return [card.frame.before, text, card.frame.after].filter((part) => part !== "").join("\n");
}

/** The text of a new deck note: the tag line, the deck it is for when that is given, then the cards. */
export function formatDeckNote(tagLine: string, cards: ImportedCard[], deck?: string): string {
    const head = deck === undefined ? tagLine : `${tagLine}\n${formatDeckComment(deck)}`;
    return `${head}\n\n${cards.map(formatCard).join("\n\n")}\n`;
}

/** Adds cards to the end of an existing deck note, after the `closing` line when there is one, and the Anki tags it does not have yet to its tag line. */
export function appendToDeckNote(
    existing: string,
    cards: ImportedCard[],
    tags: string[],
    closing: string = "",
    deck?: string,
): string {
    const lines = existing.trimEnd().split("\n");
    const isTagLine =
        lines[0].length > 0 && lines[0].split(/\s+/).every((word) => word.startsWith("#"));
    if (isTagLine) {
        const known = new Set(lines[0].split(/\s+/));
        const missing = tags.map((tag) => `#${tag}`).filter((tag) => !known.has(tag));
        if (missing.length > 0) lines[0] = `${lines[0]} ${missing.join(" ")}`;
        // An older note is marked with its deck now, so that it is known from here on
        if (deck !== undefined && findDeckName(existing) === null) {
            lines.splice(1, 0, formatDeckComment(deck));
        }
    }
    // `closing` is a line that ends the card the note ended with, such as the end marker
    const kept = closing === "" ? lines.join("\n") : `${lines.join("\n")}\n${closing}`;
    return `${kept}\n\n${cards.map(formatCard).join("\n\n")}\n`;
}

/** The tag line of a new deck note: the deck's tag (see `deckTags`), then the Anki tags of its notes. */
export function tagLine(deckTag: string, tags: string[]): string {
    return [deckTag, ...tags.map((tag) => `#${tag}`)].join(" ");
}

/** The deck tag at the start of a deck note's tag line, or null when its first line does not start with one. */
export function deckTagOfNote(text: string, flashcardTag: string): string | null {
    const end = text.indexOf("\n");
    const first = (end < 0 ? text : text.slice(0, end)).trim().split(/\s+/)[0];
    return first.startsWith(`${flashcardTag}/`) ? first : null;
}
