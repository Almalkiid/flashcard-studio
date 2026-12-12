import type { App } from "obsidian";

import {
    deckFolding,
    FOLDED_DECKS_KEY,
} from "src/ui/obsidian-ui-components/content-container/deck-container/deck-folding";

/** Obsidian's local storage for one vault on one device, in memory. */
function fakeApp(initial: unknown = null) {
    const store = new Map<string, unknown>();
    if (initial !== null) store.set(FOLDED_DECKS_KEY, initial);
    const app = {
        loadLocalStorage: jest.fn((key: string) => store.get(key) ?? null),
        saveLocalStorage: jest.fn((key: string, value: unknown) => store.set(key, value)),
    };
    return { app: app as unknown as App, store, raw: app };
}

describe("which decks are folded, per device", () => {
    test("a deck nobody folded or opened by hand has no remembered state", () => {
        const { app } = fakeApp();
        expect(deckFolding(app).folded("Biology/Cells")).toBeUndefined();
    });

    test("folding and opening are remembered, also by a store made later (a reopened view)", () => {
        const { app } = fakeApp();
        deckFolding(app).remember("Biology/Cells", true);
        deckFolding(app).remember("Maths", false);
        const later = deckFolding(app);
        expect(later.folded("Biology/Cells")).toBe(true);
        expect(later.folded("Maths")).toBe(false);
        later.remember("Biology/Cells", false);
        expect(deckFolding(app).folded("Biology/Cells")).toBe(false);
    });

    test("a stored value that is not a map of decks reads as nothing remembered", () => {
        for (const bad of ["text", 3, [true], { deck: "yes" }]) {
            const { app } = fakeApp(bad);
            const folding = deckFolding(app);
            expect(folding.folded("deck")).toBeUndefined();
            folding.remember("other", true);
            expect(deckFolding(app).folded("other")).toBe(true);
        }
    });

    test("only valid entries of a partly damaged value are kept", () => {
        const { app } = fakeApp({ good: true, bad: "yes" });
        const folding = deckFolding(app);
        expect(folding.folded("good")).toBe(true);
        expect(folding.folded("bad")).toBeUndefined();
    });
});
