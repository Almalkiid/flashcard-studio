import { ANKI_DECK_SEPARATOR } from "src/import-export/anki-types";
import { deckLevels, deckTags, joinPath, sanitizeFileName } from "src/import-export/deck-note";

/** Deck names and paths that differ only in case or Unicode form are the same. */
export function keyOf(text: string): string {
    return text.normalize("NFC").toLowerCase();
}

export function deckKey(deck: string): string {
    return keyOf(deckLevels(deck).join(ANKI_DECK_SEPARATOR));
}

/** Plain code-unit order, the same on every locale. */
export function byText(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** The folder a note is in. */
function folderOf(path: string): string {
    return path.split("/").slice(0, -1).join("/");
}

/** The levels a deck's folders are named after; a deck with no name is `Default`, as {@link deckNotePath} has it. */
function levelsOf(deck: string): string[] {
    const levels = deckLevels(deck);
    return levels.length === 0 ? ["Default"] : levels;
}

export interface NewDeckLayout {
    /** The folder being written. */
    folder: string;
    flashcardTag: string;
    /** The decks that get a new note. */
    newDecks: string[];
    /** The decks that have a note, with its path and line-1 tag. */
    owned: { deck: string; path: string; tag: string | null }[];
    /** Every path a note uses. */
    usedPaths: string[];
    /** The tags no new deck takes: every tag in the folder and in the vault. */
    usedTags: string[];
}

/**
 * The path and tag of each new deck (rules 3 and 4 of the shared deck map design). A deck's note goes in a folder
 * under the actual folder of its parent's note, or of its parent's new note, numbered (`C- 2`) around every path a
 * note uses; its tag goes under its parent's actual tag (see {@link deckTags}). The same input in any order gives
 * the same output.
 */
export function layOutNewDecks(layout: NewDeckLayout): Map<string, { path: string; tag: string }> {
    const ownedFolder = new Map(
        layout.owned.map(({ deck, path }) => [deckKey(deck), folderOf(path)]),
    );
    const used = new Set(layout.usedPaths.map(keyOf));

    // The levels that need a folder: each new deck, and its parents up to one that has a note
    const needed = new Map<string, string[]>();
    for (const deck of layout.newDecks) {
        const levels = levelsOf(deck);
        for (let depth = levels.length; depth >= 1; depth--) {
            const key = deckKey(levels.slice(0, depth).join(ANKI_DECK_SEPARATOR));
            if (ownedFolder.has(key)) break;
            if (!needed.has(key)) needed.set(key, levels.slice(0, depth));
        }
    }
    // Parents first; of names that make the same file name, the one that is a file name as it is keeps it
    const unsafe = (levels: string[]): number => {
        const level = levels[levels.length - 1];
        return Number(level !== sanitizeFileName(level));
    };
    const ordered = Array.from(needed).sort(
        ([keyA, a], [keyB, b]) =>
            a.length - b.length ||
            unsafe(a) - unsafe(b) ||
            byText(a[a.length - 1], b[b.length - 1]) ||
            byText(keyA, keyB),
    );

    const paths = new Map<string, string>();
    for (const [key, levels] of ordered) {
        const parent = deckKey(levels.slice(0, -1).join(ANKI_DECK_SEPARATOR));
        const parentFolder =
            levels.length === 1
                ? layout.folder
                : (ownedFolder.get(parent) ?? folderOf(paths.get(parent) ?? ""));
        const base = sanitizeFileName(levels[levels.length - 1]);
        const at = (name: string): string => joinPath(parentFolder, name, `${name}.md`);
        let name = base;
        for (let number = 2; used.has(keyOf(at(name))); number++) name = `${base} ${number}`;
        used.add(keyOf(at(name)));
        paths.set(key, at(name));
    }

    const existing = new Map<string, string>();
    for (const { deck, tag } of layout.owned) if (tag !== null) existing.set(deck, tag);
    const tags = deckTags(layout.flashcardTag, layout.newDecks, existing, layout.usedTags);
    return new Map(
        layout.newDecks.map((deck) => [
            deck,
            {
                path: paths.get(deckKey(levelsOf(deck).join(ANKI_DECK_SEPARATOR))) ?? "",
                tag: tags.get(deck) ?? layout.flashcardTag,
            },
        ]),
    );
}
