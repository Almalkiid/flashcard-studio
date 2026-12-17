import { AnkiConnect } from "src/anki-sync/anki-connect";
import { AnkiNoteView, SyncAction } from "src/anki-sync/plan-sync";
import {
    asksFirst,
    choicesFor,
    DeckNoteEntry,
    movedCards,
    movesTo,
    resolveAction,
    ResolveContext,
} from "src/anki-sync/resolve";
import { SyncState } from "src/anki-sync/sync-state";
import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { ExportMediaHost } from "src/import-export/anki-exporter";
import { resolveDeckMap } from "src/import-export/deck-map";
import { findDeckLine, formatDeckLine } from "src/import-export/guid-comment";

import { FakeHost } from "../import-export/helpers/fake-host";
import { FakeAnki } from "./fake-anki";

const PATH = "Flashcards/Imported/C-/C-.md";
const BODY = "\nq1::a1\n<!--anki:g1-->\n\nq2::a2\n<!--anki:g2-->\n\nq3::a3\n<!--anki:g3-->\n";
const OLDER = `#flashcards/C${BODY}`;

/** A deck-note entry as the sync lists it: an older note whose cards are in two decks. */
function entry(over: Partial<DeckNoteEntry> = {}): DeckNoteEntry {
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

class Vault extends FakeHost implements ExportMediaHost {
    resolve(): string | null {
        return null;
    }
    read(path: string): Promise<Uint8Array> {
        return this.readBinary(path);
    }
}

function context(files: Record<string, string>, state?: Partial<SyncState>) {
    const fake = new FakeAnki();
    const vault = new Vault();
    for (const [path, text] of Object.entries(files)) vault.texts.set(path, text);
    const ctx: ResolveContext = {
        client: new AnkiConnect("http://127.0.0.1:8765", fake.request),
        vault,
        state: {
            profile: "User 1",
            links: {},
            pendingAdds: {},
            cardStates: {},
            ...state,
        } as SyncState,
        ankiOptions: {},
        notesOptions: {
            settings: DEFAULT_SETTINGS,
            targetFolder: "Flashcards/Imported",
            flashcardTag: "#flashcards",
        },
        now: 1,
    };
    return { fake, vault, ctx };
}

describe("choicesFor: deck notes", () => {
    test("a mixed or unresolved note: this deck's for every candidate and evidence deck, then mixed and none", () => {
        expect(choicesFor(entry())).toEqual(["this-deck:C#", "this-deck:C?", "mixed", "none"]);
    });

    test("a deck that already has a note is offered as extra, never as a second owner", () => {
        expect(
            choicesFor(
                entry({
                    outcome: "unresolved",
                    reason: "owner-has-note",
                    decks: [{ deck: "C#", cards: 3, owned: true }],
                }),
            ),
        ).toEqual(["extra:C#", "mixed", "none"]);
    });

    test("a conflict: open both notes, or make this one extra", () => {
        expect(
            choicesFor(
                entry({
                    outcome: "conflict",
                    reason: "two-owners",
                    line: { kind: "owner", deck: "C#" },
                    others: ["Notes/other.md"],
                }),
            ),
        ).toEqual(["open-both", "make-extra"]);
    });

    test("a bulk entry offers confirm-all first", () => {
        expect(
            choicesFor(
                entry({
                    outcome: "unresolved",
                    reason: "text-short",
                    bulk: true,
                    decks: [{ deck: "C#", cards: 0, owned: false }],
                }),
            ),
        ).toEqual(["confirm-all", "this-deck:C#", "mixed", "none"]);
    });

    test("decide-later is not offered", () => {
        const all: SyncAction[] = [
            entry(),
            entry({ outcome: "conflict", reason: "two-owners", others: ["x.md"] }),
            entry({ outcome: "unresolved", reason: "text-short", bulk: true }),
            {
                kind: "unlinked",
                reason: "whole-note-move",
                path: PATH,
                ownerDeck: "C#",
                cards: [{ guid: "g1", deck: "C?" }],
            },
        ];
        for (const action of all)
            expect(choicesFor(action).some((choice) => /later/i.test(choice))).toBe(false);
    });

    test("whole-note move, pull preview and already in vault", () => {
        expect(
            choicesFor({
                kind: "unlinked",
                reason: "whole-note-move",
                path: PATH,
                ownerDeck: "Medicine",
                cards: [
                    { guid: "m0", deck: "Archive" },
                    { guid: "m1", deck: "Archive" },
                    { guid: "m2", deck: "Old" },
                ],
            }),
        ).toEqual(["move-to-owner", "make-note-deck:Archive", "make-note-deck:Old", "leave-cards"]);
        expect(
            choicesFor({ kind: "pull-preview", deck: "D", notes: [], sameQuestion: [] }),
        ).toEqual(["add-preview"]);
        const note: AnkiNoteView = {
            noteId: 1,
            fsId: null,
            deck: "D",
            modelName: "Basic",
            fieldsMarkdown: { front: "q", back: "a" },
            tags: [],
            mod: 1,
        };
        expect(
            choicesFor({ kind: "unlinked", reason: "already-in-vault", note, path: PATH }),
        ).toEqual(["link-existing"]);
    });

    test("the choices that write a deck line for a note decision or move cards ask first", () => {
        for (const choice of [
            "this-deck:C#",
            "confirm-all",
            "mixed",
            "none",
            "move-to-owner",
            "make-note-deck:Archive",
            "add-preview",
        ] as const)
            expect(asksFirst(choice)).toBe(true);
        for (const choice of [
            "extra:C#",
            "make-extra",
            "open-both",
            "leave-cards",
            "link-existing",
        ] as const)
            expect(asksFirst(choice)).toBe(false);
    });
});

describe("movesTo", () => {
    test("this-deck shows the cards that would move before it writes: per deck, the cards outside the chosen deck's tree", () => {
        expect(movesTo(entry(), "C#")).toEqual([{ deck: "C?", cards: 1 }]);
        expect(movesTo(entry(), "C?")).toEqual([{ deck: "C#", cards: 2 }]);
        // A subdeck of the chosen deck is in place; a card Anki tells nothing of is not moved
        expect(
            movesTo(
                entry({
                    cards: [
                        { guid: "g1", decks: ["C#::Basics"] },
                        { guid: "g2", decks: [] },
                        { guid: "g3", decks: ["Old"] },
                    ],
                }),
                "C#",
            ),
        ).toEqual([{ deck: "Old", cards: 1 }]);
    });
});

describe("resolveAction: deck notes write line 2 and nothing else", () => {
    const line = (text: string | undefined) => findDeckLine(text ?? "");

    test.each([
        ["this-deck:C#", { kind: "owner", deck: "C#" }],
        ["this-deck:C?", { kind: "owner", deck: "C?" }],
        ["mixed", { kind: "mixed" }],
        ["none", { kind: "none" }],
    ] as const)(
        "%s inserts its deck line after the tag line of an older note",
        async (choice, want) => {
            const { ctx, vault } = context({ [PATH]: OLDER });
            // Cards Anki tells nothing of: no move, only the line (moves: see "Rulings" below)
            const cards = ["g1", "g2", "g3"].map((guid) => ({ guid, decks: [] as string[] }));
            await resolveAction(ctx, entry({ cards }), choice);
            expect(vault.texts.get(PATH)).toBe(`#flashcards/C\n${formatDeckLine(want)}${BODY}`);
            expect(vault.log).toEqual([`process ${PATH}`]);
            expect(ctx.state.links).toEqual({});
        },
    );

    test("extra:<deck> writes the extra line", async () => {
        const { ctx, vault } = context({ [PATH]: OLDER });
        await resolveAction(
            ctx,
            entry({
                outcome: "unresolved",
                reason: "owner-has-note",
                decks: [{ deck: "C#", cards: 3, owned: true }],
            }),
            "extra:C#",
        );
        expect(line(vault.texts.get(PATH))).toEqual({ kind: "extra", deck: "C#" });
        expect(vault.texts.get(PATH)?.split("\n").slice(2).join("\n")).toBe(BODY.slice(1));
    });

    test("make-extra replaces a conflicting owner line with the extra line of that deck", async () => {
        const text = `#flashcards/C\n${formatDeckLine({ kind: "owner", deck: "C#" })}${BODY}`;
        const { ctx, vault } = context({ [PATH]: text });
        await resolveAction(
            ctx,
            entry({
                outcome: "conflict",
                reason: "two-owners",
                line: { kind: "owner", deck: "C#" },
                decks: [],
                others: ["Notes/other.md"],
            }),
            "make-extra",
        );
        expect(vault.texts.get(PATH)).toBe(
            `#flashcards/C\n${formatDeckLine({ kind: "extra", deck: "C#" })}${BODY}`,
        );
    });

    test("open-both writes nothing", async () => {
        const text = `#flashcards/C\n${formatDeckLine({ kind: "owner", deck: "C#" })}${BODY}`;
        const { ctx, vault } = context({ [PATH]: text });
        await resolveAction(
            ctx,
            entry({
                outcome: "conflict",
                reason: "two-owners",
                line: { kind: "owner", deck: "C#" },
            }),
            "open-both",
        );
        expect(vault.log).toEqual([]);
    });

    test("confirm-all writes the owner line of the note's one candidate", async () => {
        const { ctx, vault } = context({ [PATH]: OLDER });
        await resolveAction(
            ctx,
            entry({
                outcome: "unresolved",
                reason: "text-short",
                bulk: true,
                cards: [{ guid: "g1", decks: [] }],
                decks: [{ deck: "C#", cards: 0, owned: false }],
            }),
            "confirm-all",
        );
        expect(line(vault.texts.get(PATH))).toEqual({ kind: "owner", deck: "C#" });
    });

    test("a note whose first line is not a tag line is never written", async () => {
        const text = `---\nalias: c\n---\n${BODY}`;
        const { ctx, vault } = context({ [PATH]: text });
        await expect(resolveAction(ctx, entry({ tagLine: false }), "mixed")).rejects.toThrow(
            /tag line/i,
        );
        expect(vault.texts.get(PATH)).toBe(text);
    });

    test("a note whose deck line changed since it was listed is not written", async () => {
        const text = `#flashcards/C\n${formatDeckLine({ kind: "none" })}${BODY}`;
        const { ctx, vault } = context({ [PATH]: text });
        await expect(resolveAction(ctx, entry(), "this-deck:C#")).rejects.toThrow(/changed/i);
        expect(vault.texts.get(PATH)).toBe(text);
    });

    test("a choice the entry does not offer is refused", async () => {
        const { ctx, vault } = context({ [PATH]: OLDER });
        await expect(resolveAction(ctx, entry(), "this-deck:Elsewhere")).rejects.toThrow();
        expect(vault.log).toEqual([]);
    });

    test("a settled mixed note is not listed again", async () => {
        const { ctx, vault } = context({ [PATH]: OLDER });
        const input = (text: string) => ({
            folder: "Flashcards/Imported",
            flashcardTag: "#flashcards",
            facts: [
                {
                    path: PATH,
                    line: findDeckLine(text),
                    tag: "#flashcards/C",
                    guids: ["g1", "g2", "g3"],
                },
            ],
            knownDecks: ["C#", "C?"],
            evidence: new Map([
                ["g1", ["C#"]],
                ["g2", ["C#"]],
                ["g3", ["C?"]],
            ]),
            textMatches: new Map(),
            complete: true,
            ankiDecks: new Set(["C#", "C?"]),
            vaultTags: [] as string[],
        });
        const before = resolveDeckMap(input(OLDER)).notes.get(PATH);
        expect(before).toMatchObject({ outcome: "mixed", reason: "several-decks" });
        await resolveAction(ctx, entry(), "mixed");
        const after = resolveDeckMap(input(vault.texts.get(PATH) ?? "")).notes.get(PATH);
        expect(after?.outcome).toBe("mixed");
        expect(after?.reason).toBeUndefined();
    });
});

describe("resolveAction: whole-note move", () => {
    const MED = "Flashcards/Imported/Medicine/Medicine.md";
    const text = `#flashcards/Medicine\n${formatDeckLine({ kind: "owner", deck: "Medicine" })}\n\nq::a\n<!--anki:m0-->\n`;
    const move: SyncAction = {
        kind: "unlinked",
        reason: "whole-note-move",
        path: MED,
        ownerDeck: "Medicine",
        cards: [
            { guid: "m0", deck: "Archive" },
            { guid: "m1", deck: "Archive" },
        ],
    };
    const record = (guid: string, noteId: number) => ({
        guid,
        noteId,
        ankiMod: 1,
        obsidianHash: "h",
        ankiMarkdownHash: "h",
        path: MED,
    });

    test("leave-cards stores the accepted deck on each listed card's record and moves nothing", async () => {
        const { ctx, vault, fake } = context(
            { [MED]: text },
            { links: { m0: record("m0", 10), m1: record("m1", 11), m9: record("m9", 19) } },
        );
        await resolveAction(ctx, move, "leave-cards");
        expect(ctx.state.links.m0.acceptedDeck).toBe("Archive");
        expect(ctx.state.links.m1.acceptedDeck).toBe("Archive");
        expect(ctx.state.links.m9.acceptedDeck).toBeUndefined();
        expect(vault.log).toEqual([]);
        expect(fake.calls).toEqual([]);
    });

    test("make-note-deck:<deck> rewrites the owner line to that deck and moves nothing", async () => {
        const { ctx, vault, fake } = context({ [MED]: text });
        await resolveAction(ctx, move, "make-note-deck:Archive");
        expect(vault.texts.get(MED)).toBe(
            text.replace(
                formatDeckLine({ kind: "owner", deck: "Medicine" }),
                formatDeckLine({ kind: "owner", deck: "Archive" }),
            ),
        );
        expect(fake.calls).toEqual([]);
        expect(ctx.state.links).toEqual({});
    });
});

describe("Rulings: moves with this-deck, and never a second owner", () => {
    test("movesTo leaves a card where the user accepted it", () => {
        expect(
            movesTo(
                entry({
                    cards: [
                        { guid: "g1", decks: ["C#"] },
                        { guid: "g2", decks: ["Archive"], acceptedDeck: "Archive" },
                        { guid: "g3", decks: ["C?"] },
                    ],
                }),
                "C#",
            ),
        ).toEqual([{ deck: "C?", cards: 1 }]);
    });

    test("this-deck writes the line and moves the listed cards to the deck in the same action", async () => {
        const { ctx, vault, fake } = context({ [PATH]: OLDER });
        const linked = fake.addFakeNote({
            deck: "C?",
            fields: { Front: "q3", Back: "a3", "FS id": "g3" },
        });
        const byFsId = fake.addFakeNote({
            deck: "Old",
            fields: { Front: "q2", Back: "a2", "FS id": "g2" },
        });
        const kept = fake.addFakeNote({
            deck: "Archive",
            fields: { Front: "q1", Back: "a1", "FS id": "g1" },
        });
        ctx.state.links.g3 = {
            guid: "g3",
            noteId: linked.noteId,
            ankiMod: 1,
            obsidianHash: "h",
            ankiMarkdownHash: "h",
            path: PATH,
        };
        await resolveAction(
            ctx,
            entry({
                cards: [
                    { guid: "g1", decks: ["Archive"], acceptedDeck: "Archive" },
                    { guid: "g2", decks: ["Old"] },
                    { guid: "g3", decks: ["C?"] },
                ],
            }),
            "this-deck:C#",
        );
        expect(findDeckLine(vault.texts.get(PATH) ?? "")).toEqual({ kind: "owner", deck: "C#" });
        expect([linked.deck, byFsId.deck, kept.deck]).toEqual(["C#", "C#", "Archive"]);
    });

    test("this-deck tried again after its moves failed: the line already written is kept, and the moves are made", async () => {
        const { ctx, vault, fake } = context({ [PATH]: OLDER });
        const stray = fake.addFakeNote({
            deck: "C?",
            fields: { Front: "q3", Back: "a3", "FS id": "g3" },
        });
        const handlers = (fake as unknown as { handlers: Map<string, unknown> }).handlers;
        const changeDeck = handlers.get("changeDeck");
        fake.on("changeDeck", () => {
            throw new Error("collection is locked");
        });
        const listed = entry({ cards: [{ guid: "g3", decks: ["C?"] }] });
        await expect(resolveAction(ctx, listed, "this-deck:C#")).rejects.toThrow(/locked/);
        expect(findDeckLine(vault.texts.get(PATH) ?? "")).toEqual({ kind: "owner", deck: "C#" });
        const written = vault.texts.get(PATH);
        handlers.set("changeDeck", changeDeck);
        vault.log.length = 0;
        await resolveAction(ctx, listed, "this-deck:C#");
        expect(stray.deck).toBe("C#");
        expect(vault.texts.get(PATH)).toBe(written);
        // At most the one write that reads the note (it writes the same text back)
        expect(vault.log.length).toBeLessThanOrEqual(1);
    });

    const owned: SyncAction = {
        kind: "unlinked",
        reason: "whole-note-move",
        path: PATH,
        ownerDeck: "Medicine",
        cards: [
            { guid: "m0", deck: "Archive" },
            { guid: "m1", deck: "Old" },
        ],
        owned: ["Archive"],
    };

    test("a deck with a note of its own is offered as extra; making the note its owner is still listed, to be shown disabled", () => {
        expect(choicesFor(owned)).toEqual([
            "move-to-owner",
            "make-note-deck:Archive",
            "extra:Archive",
            "make-note-deck:Old",
            "leave-cards",
        ]);
    });

    test("make-note-deck is refused for a deck that has a note: no choice makes a conflict", async () => {
        const text = `#flashcards/Medicine\n${formatDeckLine({ kind: "owner", deck: "Medicine" })}\n\nq::a\n`;
        const { ctx, vault } = context({ [PATH]: text });
        await expect(resolveAction(ctx, owned, "make-note-deck:Archive")).rejects.toThrow(/note/i);
        expect(vault.texts.get(PATH)).toBe(text);
    });

    test("extra:<deck> on a whole-note move writes the extra line", async () => {
        const text = `#flashcards/Medicine\n${formatDeckLine({ kind: "owner", deck: "Medicine" })}\n\nq::a\n`;
        const { ctx, vault } = context({ [PATH]: text });
        await resolveAction(ctx, owned, "extra:Archive");
        expect(vault.texts.get(PATH)).toBe(
            "#flashcards/Medicine\n<!--anki-deck-extra:Archive-->\n\nq::a\n",
        );
    });
});

describe("a deck line choice reads the note once", () => {
    test.each([
        ["extra:<deck> of a deck note", "deck-note"],
        ["extra:<deck> of a whole-note move", "whole-note-move"],
    ])("%s: one read, in the write itself", async (_name, kind) => {
        const text =
            kind === "deck-note"
                ? OLDER
                : `#flashcards/Medicine\n${formatDeckLine({ kind: "owner", deck: "Medicine" })}\n\nq::a\n`;
        const { ctx, vault } = context({ [PATH]: text });
        const reads = jest.spyOn(vault, "readText");
        const action: SyncAction =
            kind === "deck-note"
                ? entry({
                      outcome: "unresolved",
                      reason: "owner-has-note",
                      decks: [{ deck: "C#", cards: 3, owned: true }],
                  })
                : {
                      kind: "unlinked",
                      reason: "whole-note-move",
                      path: PATH,
                      ownerDeck: "Medicine",
                      cards: [{ guid: "m0", deck: "Archive" }],
                      owned: ["Archive"],
                  };
        await resolveAction(ctx, action, kind === "deck-note" ? "extra:C#" : "extra:Archive");
        expect(reads).toHaveBeenCalledTimes(1);
        expect(findDeckLine(vault.texts.get(PATH) ?? "")?.kind).toBe("extra");
    });
});

describe("Fix round 1", () => {
    const MED = "Flashcards/Imported/Medicine/Medicine.md";
    const record = (guid: string, noteId: number) => ({
        guid,
        noteId,
        ankiMod: 1,
        obsidianHash: "h",
        ankiMarkdownHash: "h",
        path: MED,
    });

    test("move-to-owner refuses when line 2 no longer names the owner deck, and moves nothing", async () => {
        const text = `#flashcards/Medicine\n${formatDeckLine({ kind: "owner", deck: "Biology" })}\n\nq::a\n`;
        const { ctx, fake } = context({ [MED]: text });
        const note = fake.addFakeNote({
            deck: "Archive",
            fields: { Front: "q", Back: "a", "FS id": "m0" },
        });
        ctx.state.links.m0 = record("m0", note.noteId);
        const move: SyncAction = {
            kind: "unlinked",
            reason: "whole-note-move",
            path: MED,
            ownerDeck: "Medicine",
            cards: [{ guid: "m0", deck: "Archive" }],
        };
        await expect(resolveAction(ctx, move, "move-to-owner")).rejects.toThrow(/changed/i);
        expect(note.deck).toBe("Archive");
        expect(fake.calls.filter((call) => call.action === "changeDeck")).toEqual([]);
    });

    test("this-deck refuses, writing and moving nothing, when several Anki notes have a card's FS id", async () => {
        const { ctx, vault, fake } = context({ [PATH]: OLDER });
        const one = fake.addFakeNote({
            deck: "Old",
            fields: { Front: "q2", Back: "a2", "FS id": "g2" },
        });
        const two = fake.addFakeNote({
            deck: "Old",
            fields: { Front: "q2", Back: "a2", "FS id": "g2" },
        });
        await expect(
            resolveAction(ctx, entry({ cards: [{ guid: "g2", decks: ["Old"] }] }), "this-deck:C#"),
        ).rejects.toThrow(/several Anki notes/i);
        expect(vault.texts.get(PATH)).toBe(OLDER);
        expect([one.deck, two.deck]).toEqual(["Old", "Old"]);
    });

    test("a card whose Anki note is in two outside decks counts once in the total, and in each deck", () => {
        const both = entry({ cards: [{ guid: "g1", decks: ["A", "B"] }] });
        expect(movesTo(both, "C#")).toEqual([
            { deck: "A", cards: 1 },
            { deck: "B", cards: 1 },
        ]);
        expect(movedCards(both, "C#")).toBe(1);
    });
});
