import { App } from "obsidian";

import { Deck } from "src/data/decks/deck";

export const FOLDED_DECKS_KEY = "flashcard-studio-folded-decks";

/** Which decks were folded or opened by hand, by deck path ("Biology/Cells"). */
export interface DeckFolding {
    /** True when folded by hand, false when opened by hand, undefined when never touched: the tree's default then. */
    folded(key: string): boolean | undefined;
    remember(key: string, collapsed: boolean): void;
    /** Forgets every deck, so each follows its tree's default again (after "Expand decks" changes). */
    forget(): void;
    /** Forgets the decks that are not in this set: renamed or removed ones. */
    keepOnly(keys: ReadonlySet<string>): void;
}

function read(app: App): Record<string, boolean> {
    const stored: unknown = app.loadLocalStorage(FOLDED_DECKS_KEY);
    if (stored === null || typeof stored !== "object" || Array.isArray(stored)) return {};
    const decks: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(stored)) {
        if (typeof value === "boolean") decks[key] = value;
    }
    return decks;
}

/** Forgets every remembered deck on this device. */
export function forgetDeckFolding(app: App): void {
    app.saveLocalStorage(FOLDED_DECKS_KEY, null);
}

/**
 * The deck trees' folding, kept in Obsidian's per-vault local storage as `device-id.ts` keeps the device id: each
 * device remembers its own, and nothing is written to the synced settings on a click. Read once, when first asked;
 * a change reads again before it writes, so it keeps what another open view saved meanwhile.
 */
export function deckFolding(app: App): DeckFolding {
    let decks: Record<string, boolean> | null = null;
    const save = (next: Record<string, boolean>): void => {
        decks = next;
        app.saveLocalStorage(FOLDED_DECKS_KEY, next);
    };
    return {
        folded: (key) => (decks ??= read(app))[key],
        remember: (key, collapsed) => save({ ...read(app), [key]: collapsed }),
        forget: () => {
            decks = {};
            forgetDeckFolding(app);
        },
        keepOnly: (keys) => {
            const current = read(app);
            const kept = Object.fromEntries(
                Object.entries(current).filter(([key]) => keys.has(key)),
            );
            if (Object.keys(kept).length !== Object.keys(current).length) save(kept);
            else decks = current;
        },
    };
}

/**
 * Drops the entries of decks the vault no longer has (renamed or removed), after a scan of the whole vault. `root` must
 * be the vault's full deck tree, never a filtered one (custom study, one note): those would drop real entries. A tree
 * with no decks, as before the first scan, drops nothing.
 */
export function keepFoldingOfDecks(app: App, root: Deck): void {
    if (root.subdecks.length === 0) return;
    const keys = new Set<string>();
    const walk = (deck: Deck): void => {
        for (const sub of deck.subdecks) {
            keys.add(sub.getTopicPath().path.join("/"));
            walk(sub);
        }
    };
    walk(root);
    deckFolding(app).keepOnly(keys);
}
