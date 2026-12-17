import { cardHash } from "src/anki-sync/card-text";
import {
    AnkiNoteView,
    clearAcceptedDecks,
    matchAcrossDecks,
    planSync,
    SyncAction,
} from "src/anki-sync/plan-sync";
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

    it("imported cards are matched by an index: each Anki note's text is read a fixed number of times", () => {
        let reads = 0;
        const notes = Array.from({ length: 200 }, (_, i) => {
            const fields = { front: `q${i}`, back: `a${i}` };
            const view = note({ noteId: 1000 + i, fsId: null });
            Object.defineProperty(view, "fieldsMarkdown", {
                get: () => {
                    reads++;
                    return fields;
                },
            });
            return view;
        });
        const cards = Array.from({ length: 200 }, (_, i) =>
            card({ guid: `imp${i}`, front: `q${i}`, back: `a${i}`, firstLine: i * 3 }),
        );
        const actions = plan({ cards, notes });
        expect(actions.filter((action) => action.kind === "match-imported")).toHaveLength(200);
        // Indexed: a handful of reads per note; compared with every card it is 40,000+
        expect(reads).toBeLessThanOrEqual(notes.length * 6);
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

    /** The matching as it was first written: every free note compared with every card. The indexed one must agree. */
    function naive(
        cards: { path: string; guid: string; front: string; back: string }[],
        notes: AnkiNoteView[],
        claimed: ReadonlySet<number>,
    ) {
        const frontKey = (front: string) => cardHash(front, "");
        const free = notes.filter((n) => n.fsId === null && !claimed.has(n.noteId));
        const byPath = new Map<string, { guid: string; decks: string[] }[]>();
        for (const c of cards) {
            const decks = free
                .filter(
                    (n) =>
                        frontKey(n.fieldsMarkdown.front) === frontKey(c.front) &&
                        cardHash(n.fieldsMarkdown.front, n.fieldsMarkdown.back) ===
                            cardHash(c.front, c.back),
                )
                .map((n) => n.deck);
            byPath.set(c.path, [...(byPath.get(c.path) ?? []), { guid: c.guid, decks }]);
        }
        return byPath;
    }

    test("gives exactly what comparing every note with every card gives (shuffled texts, decks, claims)", () => {
        let seed = 7;
        const rand = (n: number) => {
            seed = (seed * 1103515245 + 12345) % 2147483648;
            return seed % n;
        };
        const texts = ["a", "b", "c", "a ", "<b>a</b>", "d"];
        const cards = Array.from({ length: 120 }, (_, i) => ({
            path: `N${rand(6)}.md`,
            guid: `g${i}`,
            front: texts[rand(texts.length)],
            back: texts[rand(texts.length)],
        }));
        const notes = Array.from({ length: 150 }, (_, i) =>
            note({
                noteId: i,
                fsId: rand(5) === 0 ? `g${i}` : null,
                deck: ["A", "A::Sub", "B", "C"][rand(4)],
                fieldsMarkdown: {
                    front: texts[rand(texts.length)],
                    back: texts[rand(texts.length)],
                },
            }),
        );
        const claimed = new Set(Array.from({ length: 20 }, () => rand(150)));
        expect(matchAcrossDecks(cards, notes, claimed)).toEqual(naive(cards, notes, claimed));
    });

    test("reads each Anki note's text a fixed number of times, however many cards there are", () => {
        let reads = 0;
        const notes = Array.from({ length: 200 }, (_, i) => {
            const fields = { front: `q${i}`, back: `a${i}` };
            const view = note({ noteId: i, fsId: null, deck: "D" });
            Object.defineProperty(view, "fieldsMarkdown", {
                get: () => {
                    reads++;
                    return fields;
                },
            });
            return view;
        });
        const cards = Array.from({ length: 200 }, (_, i) => ({
            path: "Big.md",
            guid: `g${i}`,
            front: `q${i}`,
            back: `a${i}`,
        }));
        const found = matchAcrossDecks(cards, notes, new Set());
        expect(found.get("Big.md")?.every((match) => match.decks.length === 1)).toBe(true);
        // Indexed: a handful of reads per note; compared pairwise it is reads per note × cards (40,000+)
        expect(reads).toBeLessThanOrEqual(notes.length * 4);
    });
});

describe("planSync: which deck a card is in, and moves (deck notes)", () => {
    const MED = "Medicine.md";
    /** `n` linked cards in the owned note Medicine.md; the cards listed in `decks` are in that Anki deck. */
    function owned(n: number, decks: Record<number, string> = {}, over: Partial<LinkRecord> = {}) {
        const cards: LinkedCard[] = [];
        const notes: AnkiNoteView[] = [];
        const records: LinkRecord[] = [];
        for (let i = 0; i < n; i++) {
            const guid = `m${i}`;
            const front = `organ ${i}`;
            cards.push(
                card({
                    guid,
                    deck: "Medicine",
                    front,
                    back: "b",
                    sourcePath: MED,
                    firstLine: i * 2,
                }),
            );
            notes.push(
                note({
                    noteId: 1000 + i,
                    fsId: guid,
                    deck: decks[i] ?? "Medicine",
                    fieldsMarkdown: { front, back: "b" },
                }),
            );
            records.push(
                record({
                    guid,
                    noteId: 1000 + i,
                    obsidianHash: cardHash(front, "b"),
                    ankiMarkdownHash: cardHash(front, "b"),
                    path: MED,
                    ...over,
                }),
            );
        }
        return { cards, notes, records };
    }
    function planDecks(
        input: { cards: LinkedCard[]; notes: AnkiNoteView[]; records: LinkRecord[] },
        noteDecks: Record<string, string | null> = { [MED]: "Medicine" },
    ): SyncAction[] {
        return planSync({
            cards: input.cards,
            notes: input.notes,
            state: state(...input.records),
            indexReady: true,
            knownPaths: new Set([MED, ...Object.keys(noteDecks)]),
            noteDecks: new Map(Object.entries(noteDecks)),
        });
    }
    const wholeNote = (actions: SyncAction[]) =>
        actions.filter((a) => a.kind === "unlinked" && a.reason === "whole-note-move");

    it("a card in a subdeck of the owner is in place", () => {
        expect(planDecks(owned(4, { 0: "Medicine::Heart", 1: "medicine" }))).toEqual([]);
    });

    it("up to 3 stray cards (and not more than half) are moved back as today", () => {
        const actions = planDecks(owned(8, { 0: "Archive", 3: "Archive", 5: "Biology" }));
        expect(actions).toEqual([
            { kind: "move-back", noteId: 1000, deck: "Medicine" },
            { kind: "move-back", noteId: 1003, deck: "Medicine" },
            { kind: "move-back", noteId: 1005, deck: "Medicine" },
        ]);
    });

    it("more than 3 stray cards move nothing and list the note", () => {
        const actions = planDecks(
            owned(10, { 0: "Archive", 2: "Archive", 4: "Archive", 6: "Biology" }),
        );
        expect(kinds(actions)).not.toContain("move-back");
        expect(actions).toEqual([
            {
                kind: "unlinked",
                reason: "whole-note-move",
                path: MED,
                ownerDeck: "Medicine",
                cards: [
                    { guid: "m0", deck: "Archive" },
                    { guid: "m2", deck: "Archive" },
                    { guid: "m4", deck: "Archive" },
                    { guid: "m6", deck: "Biology" },
                ],
            },
        ]);
    });

    it("more than half stray cards move nothing", () => {
        const actions = planDecks(owned(3, { 0: "Archive", 1: "Archive" }));
        expect(kinds(actions)).toEqual(["unlinked"]);
        expect(wholeNote(actions)).toHaveLength(1);
        // Exactly half is not more than half: moved back
        expect(kinds(planDecks(owned(4, { 0: "Archive", 1: "Archive" })))).toEqual([
            "move-back",
            "move-back",
        ]);
    });

    it("a note listed for a whole-note move still pulls and pushes", () => {
        const input = owned(5, { 0: "Archive", 1: "Archive", 2: "Archive", 3: "Archive" });
        input.cards[0] = { ...input.cards[0], back: "edited in Obsidian" };
        input.notes[1] = {
            ...input.notes[1],
            mod: 99,
            fieldsMarkdown: { front: "organ 1", back: "edited in Anki" },
        };
        input.cards.push(
            card({
                guid: null,
                guidLine: null,
                deck: "Medicine",
                front: "new",
                back: "card",
                sourcePath: MED,
                firstLine: 40,
            }),
        );
        const actions = planDecks(input);
        expect(kinds(actions).sort()).toEqual([
            "pull-update",
            "push-add",
            "push-update",
            "unlinked",
        ]);
        expect(wholeNote(actions)).toHaveLength(1);
    });

    it("a card with acceptedDeck is in place and never moved", () => {
        const input = owned(6, {
            0: "Archive",
            1: "Archive",
            2: "Archive",
            3: "Archive",
            4: "Biology",
        });
        for (const at of [0, 1, 2, 3])
            input.records[at] = { ...input.records[at], acceptedDeck: "Archive" };
        // Only the Biology card is stray: 1 of 6, moved back as today
        expect(planDecks(input)).toEqual([{ kind: "move-back", noteId: 1004, deck: "Medicine" }]);
    });

    describe("a card sitting in a filtered deck is in place", () => {
        const FILTERED = "Custom Study Session";
        const filteredDecks = new Set([FILTERED]);
        const planFiltered = (
            input: { cards: LinkedCard[]; notes: AnkiNoteView[]; records: LinkRecord[] },
            noteDecks: Record<string, string | null> = { [MED]: "Medicine" },
        ): SyncAction[] =>
            planSync({
                cards: input.cards,
                notes: input.notes,
                state: state(...input.records),
                indexReady: true,
                knownPaths: new Set([MED, ...Object.keys(noteDecks)]),
                noteDecks: new Map(Object.entries(noteDecks)),
                filteredDecks,
            });

        it("2 of 6 cards of an owned note in a filtered deck: no move-back, nothing listed", () => {
            const input = owned(6, { 0: FILTERED, 1: FILTERED });
            expect(planFiltered(input)).toEqual([]);
        });

        it("4 of 6 in a filtered deck: no whole-note-move, no choice of the filtered deck", () => {
            const input = owned(6, { 0: FILTERED, 1: FILTERED, 2: FILTERED, 3: FILTERED });
            const actions = planFiltered(input);
            expect(wholeNote(actions)).toEqual([]);
            expect(JSON.stringify(actions)).not.toContain(FILTERED);
            expect(actions).toEqual([]);
        });

        it("a study note's card in a filtered deck is not moved back", () => {
            const c = card();
            const n = note({ deck: FILTERED });
            const records = [record()];
            const actions = planSync({
                cards: [c],
                notes: [n],
                state: state(...records),
                indexReady: true,
                knownPaths: new Set(["Spanish.md"]),
                filteredDecks,
            });
            expect(actions).toEqual([]);
        });

        it("an imported card matches its Anki note while that note's card is in a filtered deck", () => {
            const c = card({ guid: "anki-orig" });
            const n = note({
                noteId: 300,
                fsId: null,
                deck: FILTERED,
                fieldsMarkdown: { front: " hola", back: "hello " },
            });
            const actions = planSync({
                cards: [c],
                notes: [n],
                state: state(),
                indexReady: true,
                knownPaths: new Set(["Spanish.md"]),
                filteredDecks,
            });
            expect(actions).toEqual([{ kind: "match-imported", card: c, noteId: 300 }]);
        });

        it("control: 2 cards in a normal other deck still move back", () => {
            const input = owned(6, { 0: "Archive", 1: "Archive" });
            expect(planFiltered(input)).toEqual([
                { kind: "move-back", noteId: 1000, deck: "Medicine" },
                { kind: "move-back", noteId: 1001, deck: "Medicine" },
            ]);
        });

        it("a filtered deck is no reason to clear an accepted deck", () => {
            const input = owned(1, { 0: FILTERED }, { acceptedDeck: "Archive" });
            const syncState = state(...input.records);
            clearAcceptedDecks(
                syncState,
                input.cards,
                input.notes,
                new Map([[MED, "Medicine"]]),
                filteredDecks,
            );
            expect(syncState.links.m0.acceptedDeck).toBe("Archive");
        });
    });

    it("acceptedDeck clears when the card returns to the owner's tree", () => {
        const input = owned(
            3,
            { 0: "Medicine::Heart", 1: "Biology", 2: "Archive" },
            { acceptedDeck: "Archive" },
        );
        const syncState = state(...input.records);
        clearAcceptedDecks(syncState, input.cards, input.notes, new Map([[MED, "Medicine"]]));
        // Back under the owner, and moved again in Anki to another deck: cleared; still where accepted: kept
        expect(syncState.links.m0.acceptedDeck).toBeUndefined();
        expect(syncState.links.m1.acceptedDeck).toBeUndefined();
        expect(syncState.links.m2.acceptedDeck).toBe("Archive");
    });

    it("no move-back for cards in unresolved, mixed, conflict or none notes", () => {
        const input = owned(2, { 0: "Archive", 1: "Biology" });
        expect(planDecks(input, { [MED]: null })).toEqual([]);
        // A relink after lost state in such a note moves nothing either
        const relinked = planDecks({ ...input, records: [] }, { [MED]: null });
        expect(kinds(relinked)).toEqual(["relink", "relink"]);
    });

    it("new hand-written cards in a non-owned note are listed under Not synced", () => {
        const handWritten = card({
            guid: null,
            guidLine: null,
            deck: "Medicine",
            front: "new",
            back: "card",
            sourcePath: MED,
        });
        // An imported card that fits no Anki note is not offered "Send to Anki" either (S1)
        const imported = card({
            guid: "imp",
            deck: "Medicine",
            front: "q",
            back: "a",
            sourcePath: MED,
            firstLine: 9,
        });
        const actions = planDecks(
            { cards: [handWritten, imported], notes: [], records: [] },
            { [MED]: null },
        );
        expect(kinds(actions)).not.toContain("push-add");
        expect(actions).toEqual([
            { kind: "unlinked", reason: "no-single-deck", card: imported },
            { kind: "unlinked", reason: "no-single-deck", card: handWritten },
        ]);
    });

    it("an imported card in a note with no single deck is never linked by its text: the deck it is read with is a guess", () => {
        // Read with the deck its tag gives (C# of C# and C?), though its note is held: a match there decides nothing
        const imported = card({ guid: "Xg", deck: "C#", front: "x", back: "y", sourcePath: MED });
        const twin = note({
            noteId: 7,
            fsId: null,
            deck: "C#",
            fieldsMarkdown: { front: "x", back: "y" },
        });
        const actions = planDecks(
            { cards: [imported], notes: [twin], records: [] },
            { [MED]: null },
        );
        expect(kinds(actions)).not.toContain("match-imported");
        expect(actions).toEqual([
            { kind: "unlinked", reason: "no-single-deck", card: imported },
            { kind: "pull-add", note: twin },
        ]);
    });
});

describe("R22: an exact text match links; a loose one (the importer's adjusted text) is only listed", () => {
    const reasons = (actions: SyncAction[]) =>
        actions.map((a) => (a.kind === "unlinked" ? `${a.kind}:${a.reason}` : a.kind));

    test("a picture renamed by the import (diagram 2.png) with its one counterpart: listed to link, never linked", () => {
        const imported = card({
            guid: "imp1",
            front: "Which organ? ![[diagram 2.png]]",
            back: "liver",
        });
        const actions = plan({
            cards: [imported],
            notes: [
                note({
                    fsId: null,
                    noteId: 7,
                    fieldsMarkdown: { front: "Which organ? ![[diagram.png]]", back: "liver" },
                }),
            ],
        });
        expect(reasons(actions)).toEqual(["unlinked:already-in-vault"]);
        expect(actions[0]).toMatchObject({
            note: { noteId: 7 },
            path: imported.sourcePath,
            card: imported,
            differs: true,
        });
    });

    test("two pasted-image cards, each with an exact twin in Anki: two links", () => {
        const fronts = [
            "Which? ![[Pasted image 20231105142311.png]]",
            "Which? ![[Pasted image 20240101093000.png]]",
        ];
        const actions = plan({
            cards: fronts.map((front, at) => card({ guid: `i${at}`, front, back: "x" })),
            notes: fronts.map((front, at) =>
                note({ fsId: null, noteId: 7 + at, fieldsMarkdown: { front, back: "x" } }),
            ),
        });
        expect(actions).toEqual([
            expect.objectContaining({ kind: "match-imported", noteId: 7 }),
            expect.objectContaining({ kind: "match-imported", noteId: 8 }),
        ]);
    });

    test("Figure 1 and Figure 2 are never paired, linked or listed as one card", () => {
        for (const guid of ["imp1", null]) {
            const actions = plan({
                cards: [card({ guid, front: "Which organ? ![[Figure 2.png]]", back: "liver" })],
                notes: [
                    note({
                        fsId: null,
                        noteId: 7,
                        fieldsMarkdown: { front: "Which organ? ![[Figure 1.png]]", back: "liver" },
                    }),
                ],
            });
            expect(reasons(actions)).toEqual([
                guid === null ? "push-add" : "unlinked:needs-linking",
                "pull-add",
            ]);
        }
    });

    test("a card with no guid is matched exactly only: a loose counterpart does not stop its add", () => {
        const actions = plan({
            cards: [card({ guid: null, front: "a:&#58;b", back: "c" })],
            notes: [note({ fsId: null, noteId: 7, fieldsMarkdown: { front: "a::b", back: "c" } })],
        });
        expect(reasons(actions)).toEqual(["push-add", "pull-add"]);
    });
});
