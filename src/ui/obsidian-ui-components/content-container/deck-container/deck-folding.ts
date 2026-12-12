import { App } from "obsidian";

export const FOLDED_DECKS_KEY = "flashcard-studio-folded-decks";

/** Which decks were folded or opened by hand, by deck path ("Biology/Cells"). */
export interface DeckFolding {
    /** True when folded by hand, false when opened by hand, undefined when never touched: the tree's default then. */
    folded(key: string): boolean | undefined;
    remember(key: string, collapsed: boolean): void;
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

/**
 * The deck trees' folding, kept in Obsidian's per-vault local storage as `device-id.ts` keeps the device id: each
 * device remembers its own, and nothing is written to the synced settings on a click.
 */
export function deckFolding(app: App): DeckFolding {
    return {
        folded: (key) => read(app)[key],
        remember: (key, collapsed) => {
            const decks = read(app);
            decks[key] = collapsed;
            app.saveLocalStorage(FOLDED_DECKS_KEY, decks);
        },
    };
}
