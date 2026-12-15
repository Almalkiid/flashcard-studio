import { cardHash } from "src/anki-sync/card-text";
import { AnkiNoteView, matchAcrossDecks, planSync, SyncAction } from "src/anki-sync/plan-sync";
import { LinkRecord, SyncState } from "src/anki-sync/sync-state";
import { emptyCardMeta } from "src/data/card-meta";
import { LinkedCard } from "src/import-export/export-collector";

function card(over: Partial<LinkedCard> = {}): LinkedCard {
    return {
        deck: "Spanish",
        kind: "basic",
        front: "hola",
        back: "hello",
        tags: [],
        guid: "g1",
        sourcePath: "Spanish.md",
        firstLine: 2,
        lastLine: 2,
        guidLine: 3,
        srSegments: 1,
        clozeNumbers: [],
        segments: [{ cardId: null, meta: emptyCardMeta() }],
        ...over,
    };
}

function note(over: Partial<AnkiNoteView> = {}): AnkiNoteView {
    return {
        noteId: 100,
        fsId: "g1",
        deck: "Spanish",
        modelName: "Flashcard Studio Basic",
        fieldsMarkdown: { front: "hola", back: "hello" },
        tags: [],
        mod: 50,
        ...over,
    };
}

function record(over: Partial<LinkRecord> = {}): LinkRecord {
    return {
        guid: "g1",
        noteId: 100,
        ankiMod: 50,
        obsidianHash: cardHash("hola", "hello"),
        ankiMarkdownHash: cardHash("hola", "hello"),
        path: "Spanish.md",
        ...over,
    };
}

function state(...records: LinkRecord[]): SyncState {
    const links: Record<string, LinkRecord> = {};
    for (const r of records) links[r.guid] = r;
    return {
        profile: "User 1",
        links,
        pendingAdds: {},
        cardStates: {},
        lastSentReviewT: {},
        lastSyncAt: 0,
    };
}

function plan(input: {
    cards?: LinkedCard[];
    notes?: AnkiNoteView[];
    records?: LinkRecord[];
    indexReady?: boolean;
    knownPaths?: string[];
    pending?: SyncState["pendingAdds"];
    notSynced?: string[];
}): SyncAction[] {
    return planSync({
        cards: input.cards ?? [],
        notes: input.notes ?? [],
        state: { ...state(...(input.records ?? [])), pendingAdds: input.pending ?? {} },
        indexReady: input.indexReady ?? true,
        knownPaths: new Set(input.knownPaths ?? ["Spanish.md"]),
        notSyncedGuids: new Set(input.notSynced ?? []),
    });
}

const kinds = (actions: SyncAction[]) => actions.map((a) => a.kind);

describe("planSync: the sync-loop table", () => {
    it("does nothing when neither side changed", () => {
        expect(plan({ cards: [card()], notes: [note()], records: [record()] })).toEqual([]);
    });

    it("Obsidian changed, Anki not: push-update", () => {
        const c = card({ back: "hi" });
        expect(plan({ cards: [c], notes: [note()], records: [record()] })).toEqual([
            { kind: "push-update", card: c, noteId: 100, noteMod: 50 },
        ]);
    });

    it("a record flagged for a recheck sees an Anki edit whose mod did not move: pull-update, or conflict", () => {
        const edited = note({ fieldsMarkdown: { front: "hola", back: "hi" } });
        const c = card();
        expect(plan({ cards: [c], notes: [edited], records: [record()] })).toEqual([]);
        expect(plan({ cards: [c], notes: [edited], records: [record({ recheck: true })] })).toEqual(
            [{ kind: "pull-update", card: c, note: edited }],
        );
        const changed = card({ back: "hey" });
        expect(
            plan({ cards: [changed], notes: [edited], records: [record({ recheck: true })] }),
        ).toEqual([{ kind: "conflict", card: changed, note: edited }]);
        // Nothing differs: nothing to do
        expect(plan({ cards: [c], notes: [note()], records: [record({ recheck: true })] })).toEqual(
            [],
        );
    });

    it("Anki changed, Obsidian not: pull-update", () => {
        const c = card();
        const n = note({ mod: 60, fieldsMarkdown: { front: "hola", back: "hi" } });
        expect(plan({ cards: [c], notes: [n], records: [record()] })).toEqual([
            { kind: "pull-update", card: c, note: n },
        ]);
    });

    it("both changed: conflict, nothing else", () => {
        const c = card({ back: "hi there" });
        const n = note({ mod: 60, fieldsMarkdown: { front: "hola", back: "hi" } });
        expect(plan({ cards: [c], notes: [n], records: [record()] })).toEqual([
            { kind: "conflict", card: c, note: n },
        ]);
    });

    it("both changed to the same text: the record is stored again (relink), no conflict", () => {
        const c = card({ back: "hi" });
        const n = note({ mod: 60, fieldsMarkdown: { front: "hola", back: "hi" } });
        expect(plan({ cards: [c], notes: [n], records: [record()] })).toEqual([
            { kind: "relink", card: c, note: n },
        ]);
    });

    it("a card still in its note but no longer read (now an image cloze): not listed as deleted", () => {
        expect(
            plan({ notes: [note({ mod: 70 })], records: [record()], notSynced: ["g1"] }),
        ).toEqual([]);
    });

    it("previously exported deck links without duplicates: a guid-less card pairs with its FS-id-less note", () => {
        const c = card({ guid: null, guidLine: null });
        const n = note({ fsId: null, modelName: "Flashcard Studio Basic" });
        expect(plan({ cards: [c], notes: [n] })).toEqual([
            { kind: "match-imported", card: c, noteId: 100 },
        ]);
    });

    it("a guid-less card fitting two FS-id-less notes: ambiguous-match, no add on either side", () => {
        const c = card({ guid: null, guidLine: null });
        const n1 = note({ noteId: 100, fsId: null });
        const n2 = note({ noteId: 101, fsId: null });
        expect(plan({ cards: [c], notes: [n1, n2] })).toEqual([
            { kind: "unlinked", reason: "ambiguous-match", card: c, noteIds: [100, 101] },
        ]);
    });

    it("card new in Obsidian (no guid): push-add", () => {
        const c = card({ guid: null, guidLine: null });
        expect(plan({ cards: [c] })).toEqual([{ kind: "push-add", card: c }]);
    });

    it("card with a guid but no record and no match: unlinked needs-linking, not push-add", () => {
        const c = card({ guid: "fs-new" });
        expect(plan({ cards: [c] })).toEqual([
            { kind: "unlinked", reason: "needs-linking", card: c },
        ]);
    });

    it("note new in Anki: pull-add", () => {
        const n = note({
            noteId: 200,
            fsId: null,
            fieldsMarkdown: { front: "adiós", back: "bye" },
        });
        expect(plan({ notes: [n] })).toEqual([{ kind: "pull-add", note: n }]);
    });

    it("card gone from Obsidian, file still there: gone-in-obsidian, with the note's mod as listed", () => {
        const r = record();
        expect(plan({ notes: [note({ mod: 70 })], records: [r] })).toEqual([
            { kind: "gone-in-obsidian", record: r, noteMod: 70 },
        ]);
    });

    it("note gone from Anki: gone-in-anki", () => {
        const c = card();
        expect(plan({ cards: [c], records: [record()] })).toEqual([
            { kind: "gone-in-anki", card: c },
        ]);
    });
});

describe("planSync: extra cases", () => {
    it("Anki mod newer but Markdown hash unchanged: no action", () => {
        expect(plan({ cards: [card()], notes: [note({ mod: 99 })], records: [record()] })).toEqual(
            [],
        );
    });

    it("Anki Markdown differs only in whitespace: no action", () => {
        const n = note({ mod: 99, fieldsMarkdown: { front: " hola ", back: "hello\n" } });
        expect(plan({ cards: [card()], notes: [n], records: [record()] })).toEqual([]);
    });

    it("Anki text differs but mod not newer: no action", () => {
        const n = note({ mod: 50, fieldsMarkdown: { front: "hola", back: "other" } });
        expect(plan({ cards: [card()], notes: [n], records: [record()] })).toEqual([]);
    });

    it("note's deck in Anki differs: move-back", () => {
        expect(
            plan({ cards: [card()], notes: [note({ deck: "Other" })], records: [record()] }),
        ).toEqual([{ kind: "move-back", noteId: 100, deck: "Spanish" }]);
    });

    it("move-back comes with a text action when both apply", () => {
        const c = card({ back: "hi" });
        expect(
            kinds(plan({ cards: [c], notes: [note({ deck: "Other" })], records: [record()] })),
        ).toEqual(["push-update", "move-back"]);
    });

    it("indexReady false: no gone-* actions", () => {
        expect(plan({ notes: [note()], records: [record()], indexReady: false })).toEqual([]);
        expect(plan({ cards: [card()], records: [record()], indexReady: false })).toEqual([]);
    });

    it("card's file is gone but its guid is known: unlinked, not gone-in-obsidian", () => {
        const r = record({ path: "Old name.md" });
        expect(plan({ notes: [note()], records: [r], knownPaths: ["New name.md"] })).toEqual([
            { kind: "unlinked", reason: "file-missing", record: r },
        ]);
    });

    it("imported card with no FS id note, deck and front match: match-imported", () => {
        const c = card({ guid: "anki-orig" });
        const n = note({
            noteId: 300,
            fsId: null,
            fieldsMarkdown: { front: " hola", back: "hello " },
        });
        expect(plan({ cards: [c], notes: [n] })).toEqual([
            { kind: "match-imported", card: c, noteId: 300 },
        ]);
    });

    it("imported card with the same front but a different back: not linked, listed as back-differs", () => {
        const c = card({ guid: "anki-orig" });
        const n = note({ noteId: 300, fsId: null, fieldsMarkdown: { front: "hola", back: "x" } });
        expect(plan({ cards: [c], notes: [n] })).toEqual([
            { kind: "unlinked", reason: "back-differs", card: c, noteId: 300 },
        ]);
    });

    it("a same-front note with another back is not swallowed when the card links to the exact one", () => {
        const c = card({ guid: "anki-orig" });
        const differs = note({
            noteId: 300,
            fsId: null,
            fieldsMarkdown: { front: "hola", back: "x" },
        });
        const exact = note({ noteId: 301, fsId: null });
        expect(plan({ cards: [c], notes: [differs, exact] })).toEqual([
            { kind: "match-imported", card: c, noteId: 301 },
            { kind: "pull-add", note: differs },
        ]);
    });

    it("back-differs says when the Anki note is being linked to another card", () => {
        const first = card({ guid: "a1" });
        const second = card({ guid: "a2", back: "other", firstLine: 5, lastLine: 5 });
        const n = note({ noteId: 300, fsId: null });
        expect(plan({ cards: [first, second], notes: [n] })).toEqual([
            { kind: "match-imported", card: first, noteId: 300 },
            { kind: "unlinked", reason: "back-differs", card: second, noteId: 300, taken: true },
        ]);
    });

    it("back-differs is not 'taken' when the cards that fit the note are ambiguous and none is linked", () => {
        const c1 = card({ guid: "a1" });
        const c2 = card({ guid: "a2", firstLine: 5, lastLine: 5 });
        const c3 = card({ guid: "a3", back: "other", firstLine: 8, lastLine: 8 });
        const n = note({ noteId: 300, fsId: null });
        const actions = plan({ cards: [c1, c2, c3], notes: [n] });
        expect(actions.map((a) => (a.kind === "unlinked" ? a.reason : a.kind))).toEqual([
            "ambiguous-match",
            "ambiguous-match",
            "back-differs",
        ]);
        expect(actions[2]).toEqual({
            kind: "unlinked",
            reason: "back-differs",
            card: c3,
            noteId: 300,
        });
    });

    it("a guid-less card with the same front but a different back: not linked, not added", () => {
        const c = card({ guid: null, guidLine: null });
        const n = note({ noteId: 300, fsId: null, fieldsMarkdown: { front: "hola", back: "x" } });
        expect(plan({ cards: [c], notes: [n] })).toEqual([
            { kind: "unlinked", reason: "back-differs", card: c, noteId: 300 },
        ]);
    });

    it("imported card front matches a note in another deck: no match", () => {
        const c = card({ guid: "anki-orig" });
        const n = note({ noteId: 300, fsId: null, deck: "French" });
        expect(plan({ cards: [c], notes: [n] })).toEqual([
            { kind: "unlinked", reason: "needs-linking", card: c },
            { kind: "pull-add", note: n },
        ]);
    });

    it("imported card matching two notes: unlinked ambiguous-match, no pull-add", () => {
        const c = card({ guid: "anki-orig" });
        const a = note({ noteId: 300, fsId: null });
        const b = note({ noteId: 301, fsId: null });
        expect(plan({ cards: [c], notes: [b, a] })).toEqual([
            { kind: "unlinked", reason: "ambiguous-match", card: c, noteIds: [300, 301] },
        ]);
    });

    it("two imported cards matching one note: both ambiguous", () => {
        const c1 = card({ guid: "a1" });
        const c2 = card({ guid: "a2", firstLine: 5, lastLine: 5 });
        const n = note({ noteId: 300, fsId: null });
        expect(plan({ cards: [c2, c1], notes: [n] })).toEqual([
            { kind: "unlinked", reason: "ambiguous-match", card: c1, noteIds: [300] },
            { kind: "unlinked", reason: "ambiguous-match", card: c2, noteIds: [300] },
        ]);
    });

    it("re-link after lost state: same text, relink", () => {
        const c = card();
        const n = note();
        expect(plan({ cards: [c], notes: [n] })).toEqual([{ kind: "relink", card: c, note: n }]);
    });

    it("re-link after lost state: text differs, conflict (no evidence which side is newer)", () => {
        const c = card({ back: "hi" });
        const n = note();
        expect(plan({ cards: [c], notes: [n] })).toEqual([{ kind: "conflict", card: c, note: n }]);
    });

    it("re-link after lost state: deck differs, relink and move-back", () => {
        const c = card();
        const n = note({ deck: "Other" });
        expect(plan({ cards: [c], notes: [n] })).toEqual([
            { kind: "relink", card: c, note: n },
            { kind: "move-back", noteId: 100, deck: "Spanish" },
        ]);
    });

    it("duplicate guid with a record: unlinked duplicate-guid per copy, no pushes", () => {
        const c1 = card({ back: "one" });
        const c2 = card({ back: "two", firstLine: 7, lastLine: 7 });
        expect(plan({ cards: [c2, c1], notes: [note()], records: [record()] })).toEqual([
            { kind: "unlinked", reason: "duplicate-guid", card: c1 },
            { kind: "unlinked", reason: "duplicate-guid", card: c2 },
        ]);
    });

    it("duplicate guid without a record or note: no push-add, no gone", () => {
        const c1 = card({ guid: "fs-x" });
        const c2 = card({ guid: "fs-x", firstLine: 7, lastLine: 7 });
        expect(plan({ cards: [c1, c2] })).toEqual([
            { kind: "unlinked", reason: "duplicate-guid", card: c1 },
            { kind: "unlinked", reason: "duplicate-guid", card: c2 },
        ]);
    });

    it("duplicate guid whose note is gone: no gone-in-anki", () => {
        const c1 = card();
        const c2 = card({ firstLine: 7, lastLine: 7 });
        expect(kinds(plan({ cards: [c1, c2], records: [record()] }))).toEqual([
            "unlinked",
            "unlinked",
        ]);
    });

    it("a note claimed by a record is never pulled as new, even without FS id", () => {
        const c = card({ guid: "anki-orig" });
        const r = record({ guid: "anki-orig", noteId: 300 });
        const n = note({ noteId: 300, fsId: null });
        expect(plan({ cards: [c], notes: [n], records: [r] })).toEqual([]);
    });

    it("a note whose FS id has neither card nor record: unlinked orphan-note, not pull-add", () => {
        const n = note({ noteId: 400, fsId: "fs-other-device" });
        expect(plan({ notes: [n] })).toEqual([
            { kind: "unlinked", reason: "orphan-note", note: n },
        ]);
    });

    it("orders actions by guid and note id", () => {
        const cA = card({ guid: "b", back: "changed" });
        const cB = card({ guid: "a", back: "changed" });
        const rA = record({ guid: "b", noteId: 2 });
        const rB = record({ guid: "a", noteId: 1 });
        const nA = note({ noteId: 2, fsId: "b" });
        const nB = note({ noteId: 1, fsId: "a" });
        const n9 = note({ noteId: 9, fsId: null, fieldsMarkdown: { front: "z", back: "z" } });
        const n8 = note({ noteId: 8, fsId: null, fieldsMarkdown: { front: "y", back: "y" } });
        const actions = plan({ cards: [cA, cB], notes: [n9, nA, n8, nB], records: [rA, rB] });
        expect(
            actions.map((a) =>
                a.kind === "pull-add"
                    ? a.note.noteId
                    : a.kind === "push-update"
                      ? a.card.guid
                      : a.kind,
            ),
        ).toEqual(["a", "b", 8, 9]);
    });
});

describe("planSync: two linked cards with the same id= token", () => {
    const withId = (over: Partial<LinkedCard>, cardId: string | null) =>
        card({ segments: [{ cardId, meta: emptyCardMeta() }], ...over });

    test("each is listed in 'Fix by hand' as shared-id, apart from a shared guid", () => {
        const a = withId({ guid: "g1" }, "aaa111");
        const b = withId({ guid: "g2", firstLine: 6, lastLine: 6 }, "aaa111");
        const other = withId({ guid: "g3", firstLine: 9, lastLine: 9 }, "bbb222");
        const notes = [
            note(),
            note({ noteId: 200, fsId: "g2" }),
            note({ noteId: 300, fsId: "g3" }),
        ];
        const actions = plan({
            cards: [a, b, other],
            notes,
            records: [
                record(),
                record({ guid: "g2", noteId: 200 }),
                record({ guid: "g3", noteId: 300 }),
            ],
        });
        expect(actions).toEqual([
            { kind: "unlinked", reason: "shared-id", card: a },
            { kind: "unlinked", reason: "shared-id", card: b },
        ]);
    });

    test("cards sharing a guid are only duplicate-guid, not also shared-id", () => {
        const a = withId({ guid: "g1" }, "aaa111");
        const b = withId({ guid: "g1", firstLine: 6, lastLine: 6 }, "aaa111");
        const reasons = plan({ cards: [a, b], notes: [note()], records: [record()] }).map((x) =>
            x.kind === "unlinked" ? x.reason : x.kind,
        );
        expect(reasons).toEqual(["duplicate-guid", "duplicate-guid"]);
    });
});

describe("planSync: an add that did not finish (pendingAdds)", () => {
    const pending = { g1: { path: "Spanish.md", deck: "Spanish" } };

    test("guid written, note never made in Anki: the add is retried, not listed as needs-linking", () => {
        const c = card({ guid: "g1" });
        expect(plan({ cards: [c], pending })).toEqual([{ kind: "push-add", card: c }]);
    });

    test("guid written, note made, record lost: relink even when the texts differ after conversion", () => {
        const c = card({ guid: "g1", front: "**hola**" });
        const n = note({ fsId: "g1", fieldsMarkdown: { front: "hola", back: "hello" } });
        expect(plan({ cards: [c], notes: [n], pending })).toEqual([
            { kind: "relink", card: c, note: n },
        ]);
    });

    test("note made in Anki, guid comment never written: the card is relinked with the pending guid", () => {
        const c = card({ guid: null, guidLine: null });
        const n = note({ fsId: "g1" });
        expect(plan({ cards: [c], notes: [n], pending })).toEqual([
            { kind: "relink", card: { ...c, guid: "g1" }, note: n },
        ]);
    });

    test("note made, comment not written, but the card's front no longer matches: added again, note listed", () => {
        const c = card({ guid: null, guidLine: null, front: "adios" });
        const n = note({ fsId: "g1" });
        expect(kinds(plan({ cards: [c], notes: [n], pending }))).toEqual(["push-add", "unlinked"]);
    });
});

describe("planSync: code blocks", () => {
    test("changing significant indentation in a fenced Python block creates a sync action", () => {
        const before = "```python\nif ok:\n    run()\n    finish()\n```";
        const after = "```python\nif ok:\n    run()\nfinish()\n```";
        const hash = cardHash(before, "hello");
        const actions = plan({
            cards: [card({ front: after })],
            notes: [note({ fieldsMarkdown: { front: before, back: "hello" } })],
            records: [record({ obsidianHash: hash, ankiMarkdownHash: hash })],
        });
        expect(kinds(actions)).toContain("push-update");
    });
});

describe("matchAcrossDecks", () => {
    const vaultCard = { path: "Spanish.md", guid: "g1", front: "hola", back: "hello" };
    const free = (over: Partial<AnkiNoteView> = {}) => note({ fsId: null, ...over });

    test("finds an exact match in any deck", () => {
        const found = matchAcrossDecks([vaultCard], [free({ deck: "Other::Deck" })], new Set());
        expect(found.get("Spanish.md")).toEqual([{ guid: "g1", decks: ["Other::Deck"] }]);
    });

    test("the same question in two decks gives two decks", () => {
        const found = matchAcrossDecks(
            [vaultCard],
            [free({ noteId: 1, deck: "A" }), free({ noteId: 2, deck: "B" })],
            new Set(),
        );
        expect(found.get("Spanish.md")).toEqual([{ guid: "g1", decks: ["A", "B"] }]);
    });

    test("an edited card gives no match", () => {
        const found = matchAcrossDecks(
            [vaultCard],
            [free({ fieldsMarkdown: { front: "hola", back: "bye" } })],
            new Set(),
        );
        expect(found.get("Spanish.md") ?? []).toEqual([{ guid: "g1", decks: [] }]);
    });

    test("a claimed or FS id note is never a match", () => {
        const found = matchAcrossDecks(
            [vaultCard],
            [free({ noteId: 1 }), note({ noteId: 2, fsId: "g1" })],
            new Set([1]),
        );
        expect(found.get("Spanish.md")).toEqual([{ guid: "g1", decks: [] }]);
    });
});
