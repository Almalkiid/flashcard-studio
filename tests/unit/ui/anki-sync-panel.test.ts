import { App } from "obsidian";

import { AnkiNoteView, SyncAction } from "src/anki-sync/plan-sync";
import { DeckNoteEntry } from "src/anki-sync/resolve";
import type { SyncReport, SyncRunner } from "src/anki-sync/sync-runner";
import { LinkedCard } from "src/import-export/export-collector";
import { AnkiSyncPanel } from "src/ui/anki-sync-panel";

// The confirmation dialog, as the panel opens it: its title and text, and its Confirm
const confirms: { title: string; text: string; confirm: () => unknown }[] = [];
jest.mock("src/ui/obsidian-ui-components/modals/confirm-modal", () => ({
    ConfirmationModal: jest.fn(
        (_app: unknown, title: string, text: string, _message: string, confirm: () => unknown) => ({
            open: () => confirms.push({ title, text, confirm }),
        }),
    ),
}));

// The helpers Obsidian adds to every element
const create = (tag: string): HTMLElement =>
    document.createElementNS("http://www.w3.org/1999/xhtml", tag);
function make(
    parent: HTMLElement,
    tag: string,
    options: DomElementInfo | string = {},
): HTMLElement {
    const o: DomElementInfo = typeof options === "string" ? { cls: options } : options;
    const el = create(tag);
    if (o.cls) el.className = String(o.cls);
    if (typeof o.text === "string") el.textContent = o.text;
    if (typeof o.type === "string") el.setAttribute("type", o.type);
    parent.appendChild(el);
    return el;
}
beforeAll(() => {
    Object.assign(HTMLElement.prototype, {
        createEl(this: HTMLElement, tag: string, options?: DomElementInfo | string) {
            return make(this, tag, options);
        },
        createDiv(this: HTMLElement, options?: DomElementInfo | string) {
            return make(this, "div", options);
        },
        addClass(this: HTMLElement, ...classes: string[]) {
            this.classList.add(...classes);
        },
        empty(this: HTMLElement) {
            this.replaceChildren();
        },
        appendText(this: HTMLElement, text: string) {
            this.append(text);
        },
    });
});

const PATH = "Flashcards/Imported/C-/C-.md";

function deckNote(over: Partial<DeckNoteEntry> = {}): DeckNoteEntry {
    return {
        kind: "deck-note",
        path: PATH,
        outcome: "mixed",
        reason: "several-decks",
        line: null,
        tagLine: true,
        cards: [
            { guid: "g1", decks: ["C#"] },
            { guid: "g2", decks: ["C#"] },
            { guid: "g3", decks: ["C?"] },
        ],
        decks: [
            { deck: "C#", cards: 2, owned: false },
            { deck: "C?", cards: 1, owned: false },
        ],
        hints: [],
        others: [],
        ...over,
    };
}

const ankiNote = (noteId: number, front: string): AnkiNoteView => ({
    noteId,
    fsId: null,
    deck: "Biology",
    modelName: "Basic",
    fieldsMarkdown: { front, back: "b" },
    tags: [],
    mod: 1,
});

function report(over: Partial<SyncReport> = {}): SyncReport {
    return {
        pushed: 0,
        pulled: 0,
        reviewsSent: 0,
        conflicts: [],
        deletions: [],
        unlinked: [],
        previews: [],
        deckNotes: [],
        movedBack: [],
        fileInTheWay: [],
        notSynced: 0,
        notSyncedCards: [],
        ignoredCards: [],
        errors: [],
        ...over,
    };
}

function open(last: SyncReport) {
    confirms.length = 0;
    const resolve = jest.fn((_entry: SyncAction, _choice: string) => Promise.resolve());
    const openLinkText = jest.fn(() => Promise.resolve());
    const runner = {
        lastReport: last,
        lastReportAt: 1,
        status: "synced",
        onReport: () => (): void => undefined,
        onStatus: () => (): void => undefined,
        syncNow: jest.fn(),
        syncAgain: jest.fn(),
        resolve,
        // The runner's batch, as `resolve` once per entry: the tests see each entry's choice
        resolveAll: async (entries: SyncAction[], choice: string) => {
            const failed: { action: SyncAction; error: Error }[] = [];
            for (const entry of entries)
                await resolve(entry, choice).catch((error: Error) => {
                    failed.push({ action: entry, error });
                });
            return failed;
        },
    } as unknown as SyncRunner;
    const app = { workspace: { openLinkText } } as unknown as App;
    const panel = new AnkiSyncPanel(app, runner);
    panel.open();
    const el = panel.contentEl;
    const button = (choice: string, scope: ParentNode = el) =>
        [...scope.querySelectorAll<HTMLButtonElement>("button[data-choice]")].find(
            (found) => found.dataset.choice === choice,
        );
    return { el, resolve, openLinkText, button };
}

describe("AnkiSyncPanel: Fix by hand for deck notes", () => {
    test("the entry text names the note, its card count and each deck with its card count", () => {
        const { el } = open(report({ deckNotes: [deckNote()] }));
        const section = el.querySelector('[data-list="by-hand"]');
        expect(section).not.toBeNull();
        const text = section?.textContent ?? "";
        expect(text).toContain(PATH);
        expect(text).toContain("3 cards");
        expect(text).toContain("C# (2)");
        expect(text).toContain("C? (1)");
        expect(el.querySelector(".fs-anki-sync-all-done")).toBeNull();
    });

    test("each choice is a button; decide-later is not offered", () => {
        const { el } = open(report({ deckNotes: [deckNote()] }));
        const choices = [...el.querySelectorAll<HTMLButtonElement>("button[data-choice]")].map(
            (button) => button.dataset.choice,
        );
        expect(choices).toEqual(["this-deck:C#", "this-deck:C?", "mixed", "none"]);
        expect(el.textContent).not.toMatch(/later/i);
    });

    test("this-deck shows the cards that would move before it writes", async () => {
        const entry = deckNote();
        const { button, resolve } = open(report({ deckNotes: [entry] }));
        button("this-deck:C#")?.click();
        expect(resolve).not.toHaveBeenCalled();
        expect(confirms).toHaveLength(1);
        expect(confirms[0].text).toContain("1 card");
        expect(confirms[0].text).toContain("C? (1)");
        await confirms[0].confirm();
        expect(resolve).toHaveBeenCalledWith(entry, "this-deck:C#");
    });

    test("confirm-all shows total cards and total moves", async () => {
        const bulk = (path: string, n: number): DeckNoteEntry =>
            deckNote({
                path,
                outcome: "unresolved",
                reason: "text-short",
                bulk: true,
                cards: Array.from({ length: n }, (_, i) => ({
                    guid: `${path}${i}`,
                    decks: [] as string[],
                })),
                decks: [{ deck: path, cards: 0, owned: false }],
            });
        const first = bulk("A/A.md", 3);
        const second = bulk("B/B.md", 4);
        const { el, resolve } = open(report({ deckNotes: [first, second] }));
        const bar = el.querySelector('[data-list="bulk"]');
        expect(bar?.textContent).toContain("2 older notes");
        bar?.querySelector<HTMLButtonElement>('button[data-choice="confirm-all"]')?.click();
        expect(confirms).toHaveLength(1);
        expect(confirms[0].text).toContain("2 notes");
        expect(confirms[0].text).toContain("7 cards");
        expect(confirms[0].text).toContain("0 cards to move");
        await confirms[0].confirm();
        expect(resolve.mock.calls).toEqual([
            [first, "confirm-all"],
            [second, "confirm-all"],
        ]);
    });

    test.each(["mixed", "none"])("%s says that its decks are released", (choice) => {
        const { button } = open(report({ deckNotes: [deckNote()] }));
        button(choice)?.click();
        expect(confirms).toHaveLength(1);
        expect(confirms[0].text).toMatch(/released/);
        expect(confirms[0].text).toContain("C#");
        expect(confirms[0].text).toContain("C?");
    });

    test("extra writes at once, with no confirmation", () => {
        const entry = deckNote({
            outcome: "unresolved",
            reason: "owner-has-note",
            decks: [{ deck: "C#", cards: 3, owned: true }],
        });
        const { button, resolve } = open(report({ deckNotes: [entry] }));
        button("extra:C#")?.click();
        expect(confirms).toEqual([]);
        expect(resolve).toHaveBeenCalledWith(entry, "extra:C#");
    });

    test("a note whose line 1 is not a tag line: its choices are disabled, with the reason", () => {
        const { el, button } = open(report({ deckNotes: [deckNote({ tagLine: false })] }));
        expect(button("mixed")?.disabled).toBe(true);
        expect(button("this-deck:C#")?.disabled).toBe(true);
        expect(el.textContent).toMatch(/not a tag line/);
    });

    test("open-both opens the two notes and writes nothing", () => {
        const entry = deckNote({
            outcome: "conflict",
            reason: "two-owners",
            line: { kind: "owner", deck: "C#" },
            others: ["Notes/other.md"],
        });
        const { button, resolve, openLinkText } = open(report({ deckNotes: [entry] }));
        button("open-both")?.click();
        expect(resolve).not.toHaveBeenCalled();
        expect(openLinkText.mock.calls.map((call: unknown[]) => call[0])).toEqual([
            PATH,
            "Notes/other.md",
        ]);
    });

    test("a whole-note move, a pull preview and a card already in the vault are listed with their choices", () => {
        const move: SyncAction = {
            kind: "unlinked",
            reason: "whole-note-move",
            path: PATH,
            ownerDeck: "Medicine",
            cards: [
                { guid: "m0", deck: "Archive" },
                { guid: "m1", deck: "Archive" },
            ],
        };
        const preview: SyncAction = {
            kind: "pull-preview",
            deck: "Biology",
            notes: [ankiNote(1, "atom"), ankiNote(2, "mitosis")],
            sameQuestion: [ankiNote(1, "atom")],
        };
        const already: SyncAction = {
            kind: "unlinked",
            reason: "already-in-vault",
            note: ankiNote(3, "cell"),
            path: "Notes/b.md",
        };
        const { el, button } = open(report({ unlinked: [move, already], previews: [preview] }));
        expect(el.querySelector(".fs-anki-sync-all-done")).toBeNull();
        const text = el.textContent ?? "";
        expect(text).toContain("Archive (2)");
        expect(text).toContain("Medicine");
        expect(text).toMatch(/2 cards from Anki/);
        expect(button("move-to-owner")).not.toBeNull();
        expect(button("make-note-deck:Archive")).not.toBeNull();
        expect(button("leave-cards")).not.toBeNull();
        expect(button("add-preview")).not.toBeNull();
        // Its card is not in a linked deck: nothing to link it to
        expect(button("link-existing")?.disabled).toBe(true);
    });

    test("add-preview and move-to-owner ask first; leave-cards does not", async () => {
        const move: SyncAction = {
            kind: "unlinked",
            reason: "whole-note-move",
            path: PATH,
            ownerDeck: "Medicine",
            cards: [{ guid: "m0", deck: "Archive" }],
        };
        const preview: SyncAction = {
            kind: "pull-preview",
            deck: "Biology",
            notes: [ankiNote(1, "atom"), ankiNote(2, "mitosis")],
            sameQuestion: [ankiNote(1, "atom")],
        };
        const { button, resolve } = open(report({ unlinked: [move], previews: [preview] }));
        button("add-preview")?.click();
        expect(confirms[0].text).toContain("2 cards");
        expect(confirms[0].text).toContain("1 of them");
        button("move-to-owner")?.click();
        expect(confirms[1].text).toContain("Archive (1)");
        expect(resolve).not.toHaveBeenCalled();
        button("leave-cards")?.click();
        expect(resolve).toHaveBeenCalledWith(move, "leave-cards");
    });

    test("a card in a note with no single deck is listed under Not synced with the reason", () => {
        const { el } = open(
            report({
                notSynced: 1,
                notSyncedCards: [{ path: PATH, line: 3, reason: "no-single-deck" }],
            }),
        );
        expect(el.querySelector(".fs-anki-sync-all-done")).toBeNull();
        expect(el.querySelector('[data-list="not-synced"]')?.textContent).toMatch(/no single deck/);
    });

    test("All done only when nothing stands", () => {
        const { el } = open(report());
        expect(el.querySelector(".fs-anki-sync-all-done")).not.toBeNull();
    });

    test("a card already in the vault in a linked deck's note can be linked at once", () => {
        const card = { guid: "g1", sourcePath: "Notes/b.md", firstLine: 2 } as LinkedCard;
        const already: SyncAction = {
            kind: "unlinked",
            reason: "already-in-vault",
            note: ankiNote(3, "cell"),
            path: "Notes/b.md",
            card,
        };
        const { button, resolve } = open(report({ unlinked: [already] }));
        const link = button("link-existing");
        expect(link?.disabled).toBe(false);
        link?.click();
        expect(resolve).toHaveBeenCalledWith(already, "link-existing");
    });

    test("make-note-deck is disabled for a deck that has a note, with Extra note of it offered", () => {
        const move: SyncAction = {
            kind: "unlinked",
            reason: "whole-note-move",
            path: PATH,
            ownerDeck: "Medicine",
            cards: [{ guid: "m0", deck: "Archive" }],
            owned: ["Archive"],
        };
        const { el, button, resolve } = open(report({ unlinked: [move] }));
        expect(button("make-note-deck:Archive")?.disabled).toBe(true);
        expect(el.textContent).toMatch(/has a note/);
        const extra = button("extra:Archive");
        expect(extra?.disabled).toBe(false);
        extra?.click();
        expect(confirms).toEqual([]);
        expect(resolve).toHaveBeenCalledWith(move, "extra:Archive");
    });

    test("this-deck says the cards are moved now, and leaves accepted cards out", () => {
        const entry = deckNote({
            cards: [
                { guid: "g1", decks: ["C#"] },
                { guid: "g2", decks: ["Archive"], acceptedDeck: "Archive" },
                { guid: "g3", decks: ["C?"] },
            ],
        });
        const { button } = open(report({ deckNotes: [entry] }));
        button("this-deck:C#")?.click();
        expect(confirms[0].text).toContain("C? (1)");
        expect(confirms[0].text).not.toContain("Archive");
        expect(confirms[0].text).toMatch(/to C# now/);
    });

    test("fix round 1: one card in two outside decks counts once in the confirmation", () => {
        const entry = deckNote({ cards: [{ guid: "g1", decks: ["A", "B"] }] });
        const { button } = open(report({ deckNotes: [entry] }));
        button("this-deck:C#")?.click();
        expect(confirms[0].text).toMatch(/^.*\b1 card\b/);
        expect(confirms[0].text).not.toMatch(/2 card/);
        expect(confirms[0].text).toContain("A (1), B (1)");
    });

    test("fix round 1: counts read as plain English, an empty release is not mentioned, and the owned deck is named", () => {
        const one = deckNote({
            outcome: "unresolved",
            reason: "owner-has-note",
            cards: [{ guid: "g1", decks: ["C#"] }],
            decks: [{ deck: "C#", cards: 1, owned: true }],
        });
        const { el } = open(report({ deckNotes: [one] }));
        expect(el.textContent).toContain("1 card.");
        expect(el.textContent).not.toContain("1 cards");
        expect(el.textContent).toMatch(/C# has a note already/);
        const empty = deckNote({ decks: [] });
        for (const choice of ["mixed", "none"]) {
            const { button } = open(report({ deckNotes: [empty] }));
            button(choice)?.click();
            expect(confirms[0].text).not.toMatch(/released/);
        }
    });

    test("owner-has-note names the deck even when no deck of the entry carries the owned flag", () => {
        const entry = deckNote({
            outcome: "unresolved",
            reason: "owner-has-note",
            cards: [{ guid: "g1", decks: ["C#"] }],
            decks: [{ deck: "C#", cards: 1, owned: false }],
        });
        const { el } = open(report({ deckNotes: [entry] }));
        expect(el.textContent).toMatch(/C# has a note already/);
        expect(el.textContent).not.toMatch(/(^|\.)\s*has a note already/);
        const hinted = deckNote({
            outcome: "unresolved",
            reason: "owner-has-note",
            decks: [],
            hints: [{ deck: "C?", cards: 1 }],
        });
        expect(open(report({ deckNotes: [hinted] })).el.textContent).toMatch(
            /C\? has a note already/,
        );
    });

    test("Confirm all leaves out a bulk note whose deck has a note already", async () => {
        const bulk = (path: string, owned: boolean): DeckNoteEntry =>
            deckNote({
                path,
                outcome: "unresolved",
                reason: "text-short",
                bulk: true,
                cards: [{ guid: path, decks: [] }],
                decks: [{ deck: path, cards: 0, owned }],
            });
        const ready = bulk("A/A.md", false);
        const taken = bulk("B/B.md", true);
        const { el, resolve } = open(report({ deckNotes: [ready, taken] }));
        el.querySelector<HTMLButtonElement>(
            '[data-list="bulk"] button[data-choice="confirm-all"]',
        )?.click();
        expect(confirms[0].text).toContain("1 note");
        await confirms[0].confirm();
        expect(resolve.mock.calls).toEqual([[ready, "confirm-all"]]);
    });

    test("new Anki cards a file in the way keeps out are listed with that file", () => {
        const path = "Flashcards/Imported/French/French.md";
        const { el, openLinkText } = open(
            report({ fileInTheWay: [{ deck: "French", path, notes: 2 }] }),
        );
        const section = el.querySelector('[data-list="file-in-the-way"]');
        expect(section?.textContent).toContain("French: 2 new cards");
        expect(section?.textContent).toContain(path);
        expect(el.querySelector(".fs-anki-sync-all-done")).toBeNull();
        section?.querySelector("a")?.dispatchEvent(new MouseEvent("click"));
        expect(openLinkText).toHaveBeenCalledWith(path, "", "tab");
    });

    test("a card whose type changed has one button, asked first; with a loss in Anki it has none", async () => {
        const card = {
            guid: "g1",
            sourcePath: "Notes/b.md",
            firstLine: 2,
            kind: "basic",
            front: "cell",
        } as LinkedCard;
        const entry: SyncAction = {
            kind: "unlinked",
            reason: "type-changed",
            card,
            note: ankiNote(3, "cell"),
        };
        const { el, button, resolve } = open(report({ unlinked: [entry] }));
        expect(el.textContent).toMatch(/Anki still has the old one/);
        button("change-type")?.click();
        expect(resolve).not.toHaveBeenCalled();
        const asked = confirms[confirms.length - 1];
        expect(asked.text).toMatch(/keeps its review history and tags/);
        await asked.confirm();
        expect(resolve).toHaveBeenCalledWith(entry, "change-type");

        const byHand = open(report({ unlinked: [{ ...entry, byHand: true }] }));
        expect(byHand.button("change-type")).toBeUndefined();
        expect(byHand.el.textContent).toContain("Flashcard Studio Basic");
    });

    test("a card no longer read as one says it is still linked, and what to do", () => {
        const { el } = open(
            report({ notSyncedCards: [{ path: PATH, line: 4, guid: "g1", reason: "unreadable" }] }),
        );
        expect(el.textContent).toContain(`${PATH}:5`);
        expect(el.textContent).toMatch(/not read as a card of a synced deck/);
    });

    test("an Anki card that matches a vault card only loosely says why before it is linked", () => {
        const entry: SyncAction = {
            kind: "unlinked",
            reason: "already-in-vault",
            note: ankiNote(7, "Flag? ![[flag.png]]"),
            path: PATH,
            differs: true,
        };
        const { el } = open(report({ unlinked: [entry] }));
        expect(el.textContent).toMatch(/picture's name or a `::` was written differently/);
    });

    test("Confirm all checks the bulk note's one candidate deck: a note with none, or another deck owned, is left out", async () => {
        const bulk = (path: string, decks: DeckNoteEntry["decks"]): DeckNoteEntry =>
            deckNote({
                path,
                outcome: "unresolved",
                reason: "text-short",
                bulk: true,
                cards: [{ guid: path, decks: [] }],
                decks,
            });
        const ready = bulk("A/A.md", [{ deck: "A", cards: 0, owned: false }]);
        const none = bulk("B/B.md", []);
        const two = bulk("C/C.md", [
            { deck: "C", cards: 0, owned: false },
            { deck: "D", cards: 0, owned: true },
        ]);
        const { el, resolve } = open(report({ deckNotes: [ready, none, two] }));
        el.querySelector<HTMLButtonElement>(
            '[data-list="bulk"] button[data-choice="confirm-all"]',
        )?.click();
        await confirms[0].confirm();
        expect(resolve.mock.calls).toEqual([[ready, "confirm-all"]]);
    });
});
