import type { App } from "obsidian";

import { Deck } from "src/data/decks/deck";
import { TopicPath } from "src/data/decks/topic-path";
import {
    deckFolding,
    FOLDED_DECKS_KEY,
    keepFoldingOfDecks,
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
    test("one store reads the stored decks once, however many rows ask", () => {
        const { app, raw } = fakeApp({ a: true });
        const folding = deckFolding(app);
        for (let i = 0; i < 50; i++) folding.folded(`deck${i}`);
        expect(raw.loadLocalStorage).toHaveBeenCalledTimes(1);
    });

    test("forget() drops everything remembered, so every deck follows Expand decks again", () => {
        const { app } = fakeApp({ a: true, b: false });
        const folding = deckFolding(app);
        folding.forget();
        expect(folding.folded("a")).toBeUndefined();
        expect(deckFolding(app).folded("b")).toBeUndefined();
    });

    test("keepOnly() drops the entries of decks that are gone", () => {
        const { app } = fakeApp({ kept: true, renamed: false });
        deckFolding(app).keepOnly(new Set(["kept", "new"]));
        const later = deckFolding(app);
        expect(later.folded("kept")).toBe(true);
        expect(later.folded("renamed")).toBeUndefined();
    });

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

describe("after a scan of the vault", () => {
    function tree(...paths: string[][]): Deck {
        const root = new Deck("root", null);
        for (const path of paths) root.getOrCreateDeck(new TopicPath(path));
        return root;
    }

    test("the entries of decks that are no longer in the vault are dropped, every level of a deck is kept", () => {
        const { app } = fakeApp({ Biology: true, "Biology/Cells": false, "Old/Deck": true });
        keepFoldingOfDecks(app, tree(["Biology", "Cells"], ["Maths"]));
        const after = deckFolding(app);
        expect(after.folded("Biology")).toBe(true);
        expect(after.folded("Biology/Cells")).toBe(false);
        expect(after.folded("Old/Deck")).toBeUndefined();
    });

    test("a vault with no decks yet (not scanned) drops nothing", () => {
        const { app } = fakeApp({ Biology: true });
        keepFoldingOfDecks(app, tree());
        expect(deckFolding(app).folded("Biology")).toBe(true);
    });
});
