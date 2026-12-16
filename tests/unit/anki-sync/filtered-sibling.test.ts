/**
 * A card in an Anki filtered deck (a study session) is never moved by a sync, whichever of its siblings is out of place,
 * and the sibling that really is out of place is still moved. Paths covered: the pass's `move-back` (a study note's
 * card), and the user-confirmed moves `move-to-owner` and `this-deck` (`move-back` through `settleWholeNote` and
 * `movesFor`). Every deck change goes through `applyToAnki`'s `move-back`, which is the one place that decides.
 */
import * as planModule from "src/anki-sync/plan-sync";
import { SyncAction } from "src/anki-sync/plan-sync";
import { formatDeckLine, formatGuidComment } from "src/import-export/guid-comment";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeAnki, FakeNote } from "./fake-anki";
import { settings, setup } from "./sync-setup";

beforeAll(() => {
    unitTestSetupStandardDataStoreAlgorithm(settings);
});

afterEach(() => {
    jest.restoreAllMocks();
});

const SESSION = "Custom Study Session";
const IMPORTED = "Flashcards/Imported";
const owner = (deck: string): string => formatDeckLine({ kind: "owner", deck });
const changeDecks = (fake: FakeAnki) => fake.calls.filter((call) => call.action === "changeDeck");
const deckOfCard = (fake: FakeAnki, note: FakeNote, id: number): string =>
    fake.cardDecks.get(id) ?? note.deck;

/** A note of two cards (like a basic-and-reversed note) with a review on each card. */
function twoCards(fake: FakeAnki, fields: Record<string, string>, deck = "Spanish"): FakeNote {
    const note = fake.addFakeNote({ deck, cards: [1001, 1002], fields });
    for (const [at, id] of note.cards.entries()) {
        fake.addFakeCard({
            cardId: id,
            note: note.noteId,
            ord: at,
            type: 2,
            queue: 2,
            due: 1010 + at,
            interval: 5 + at,
            factor: 2500,
            reps: 2,
        });
        fake.revlog.set(id, [
            {
                id: 1_700_000_000_000 + at,
                ease: 3,
                ivl: 5,
                lastIvl: 1,
                factor: 2500,
                time: 0,
                type: 1,
            },
        ]);
    }
    return note;
}

/** What Anki holds of a note, to compare before and after: ids, fields, schedules, history, filtered cards. */
const ankiState = (fake: FakeAnki, note: FakeNote) => ({
    cards: [...note.cards],
    fields: { ...note.fields },
    scheduling: note.cards.map((id) => ({ ...fake.cards.get(id) })),
    history: note.cards.map((id) => fake.revlog.get(id)),
    filtered: note.cards.filter((id) => fake.filteredCards.has(id)),
});

describe("a card in a filtered deck stays in its study session (study note: automatic move-back)", () => {
    const path = "Notes/a.md";
    const text = "#flashcards/Spanish\n\nhola::hello\n<!--anki:g1-->\n";

    /** Linked and in place, then card `filteredAt` goes to a study session and the other to a stray deck. */
    async function arrange(filteredAt: 0 | 1) {
        const env = setup({ [path]: text });
        env.fake.decks.add(SESSION);
        env.fake.decks.add("Stray");
        const note = twoCards(env.fake, { Front: "hola", Back: "hello", "FS id": "g1" });
        expect((await env.runner.syncNow()).errors).toEqual([]);
        const [protectedId, strayId] =
            filteredAt === 0 ? [note.cards[0], note.cards[1]] : [note.cards[1], note.cards[0]];
        env.fake.cardDecks.set(protectedId, SESSION);
        env.fake.filteredCards.add(protectedId);
        env.fake.cardDecks.set(strayId, "Stray");
        return { ...env, note, protectedId, strayId };
    }

    test.each([["the stray card first", 1 as const]])(
        "%s: the stray sibling goes back, the filtered one stays, twice over",
        async (_, at) => {
            const { fake, runner, note, protectedId, strayId } = await arrange(at);
            const before = ankiState(fake, note);
            const first = await runner.syncNow();
            expect(first.errors).toEqual([]);
            // Only the stray card is sent to changeDeck
            expect(changeDecks(fake).flatMap((call) => call.params.cards as number[])).toEqual([
                strayId,
            ]);
            expect(deckOfCard(fake, note, strayId)).toBe("Spanish");
            expect(deckOfCard(fake, note, protectedId)).toBe(SESSION);
            expect(fake.filteredCards.has(protectedId)).toBe(true);

            const calls = fake.calls.length;
            const second = await runner.syncNow();
            expect(second.errors).toEqual([]);
            expect(fake.calls.slice(calls).filter((call) => call.action === "changeDeck")).toEqual(
                [],
            );
            expect(deckOfCard(fake, note, strayId)).toBe("Spanish");
            expect(deckOfCard(fake, note, protectedId)).toBe(SESSION);
            // Ids, text, schedules, history and the study session are as they were
            expect(ankiState(fake, note)).toEqual(before);
        },
    );

    test("control: a normal two-card note with no filtered card moves both cards", async () => {
        const { fake, runner } = setup({ [path]: text });
        fake.decks.add("Stray");
        const note = twoCards(fake, { Front: "hola", Back: "hello", "FS id": "g1" });
        expect((await runner.syncNow()).errors).toEqual([]);
        note.deck = "Stray";
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(changeDecks(fake).flatMap((call) => call.params.cards as number[])).toEqual(
            note.cards,
        );
        expect(note.cards.map((id) => deckOfCard(fake, note, id))).toEqual(["Spanish", "Spanish"]);
    });

    test("a single filtered card is left alone, as before", async () => {
        const { fake, runner } = setup({ [path]: text });
        fake.decks.add(SESSION);
        const note = fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "g1" },
        });
        expect((await runner.syncNow()).errors).toEqual([]);
        fake.cardDecks.set(note.cards[0], SESSION);
        fake.filteredCards.add(note.cards[0]);
        expect((await runner.syncNow()).errors).toEqual([]);
        expect(changeDecks(fake)).toEqual([]);
        expect(fake.cardDecks.get(note.cards[0])).toBe(SESSION);
    });
});

describe("a card in a filtered deck stays in its study session (deck note: user-confirmed moves)", () => {
    const MED = `${IMPORTED}/Medicine/Medicine.md`;
    const body = Array.from(
        { length: 4 },
        (_, i) => `organ ${i}::part ${i}\n${formatGuidComment(`m${i}`)}\n`,
    ).join("\n");
    const reasonOf = (action: SyncAction) =>
        action.kind === "unlinked" ? action.reason : action.kind;

    /** Four notes of Medicine, the first with two cards; all go to Archive, then one card of the first to a session. */
    async function arrange(filteredAt: 0 | 1) {
        const env = setup(
            { [MED]: `#flashcards/Medicine\n${owner("Medicine")}\n\n${body}` },
            { ankiLinkedDecks: ["flashcards/Medicine"] },
        );
        const { fake } = env;
        fake.decks.add(SESSION);
        fake.decks.add("Archive");
        const first = twoCards(
            fake,
            { Front: "organ 0", Back: "part 0", "FS id": "m0" },
            "Medicine",
        );
        const rest = Array.from({ length: 3 }, (_, i) =>
            fake.addFakeNote({
                deck: "Medicine",
                fields: { Front: `organ ${i + 1}`, Back: `part ${i + 1}`, "FS id": `m${i + 1}` },
            }),
        );
        expect((await env.runner.syncNow()).errors).toEqual([]);
        for (const note of [first, ...rest]) note.deck = "Archive";
        const [protectedId, strayId] =
            filteredAt === 0 ? [first.cards[0], first.cards[1]] : [first.cards[1], first.cards[0]];
        fake.cardDecks.set(protectedId, SESSION);
        fake.filteredCards.add(protectedId);
        return { ...env, first, rest, protectedId, strayId };
    }

    test.each([["the stray card first", 1 as const]])(
        "%s: move-to-owner moves the stray sibling only; a second sync is quiet",
        async (_, at) => {
            const { fake, runner, first, rest, protectedId, strayId } = await arrange(at);
            const before = ankiState(fake, first);
            const listed = await runner.syncNow();
            const move = listed.unlinked.find((action) => reasonOf(action) === "whole-note-move");
            expect(move).toBeDefined();
            expect(changeDecks(fake)).toEqual([]);
            await runner.resolve(move, "move-to-owner");
            const moved = changeDecks(fake).flatMap((call) => call.params.cards as number[]);
            expect(moved).not.toContain(protectedId);
            expect(moved).toContain(strayId);
            expect(deckOfCard(fake, first, strayId)).toBe("Medicine");
            expect(deckOfCard(fake, first, protectedId)).toBe(SESSION);
            expect(fake.filteredCards.has(protectedId)).toBe(true);
            expect(rest.map((note) => note.deck)).toEqual(Array(3).fill("Medicine"));

            const calls = fake.calls.length;
            const next = await runner.syncNow();
            expect(next.errors).toEqual([]);
            expect(next.unlinked).toEqual([]);
            expect(fake.calls.slice(calls).filter((call) => call.action === "changeDeck")).toEqual(
                [],
            );
            expect(deckOfCard(fake, first, protectedId)).toBe(SESSION);
            expect(ankiState(fake, first)).toEqual(before);
        },
    );

    test.each([
        ["the filtered card first", 0 as const],
        ["the stray card first", 1 as const],
    ])(
        "%s: this-deck moves the stray sibling and leaves the filtered one in its session",
        async (_, at) => {
            const env = setup(
                { [MED]: `#flashcards/Medicine\n\n${body}` },
                { ankiLinkedDecks: ["flashcards/Medicine"] },
            );
            const { fake, runner } = env;
            fake.decks.add(SESSION);
            fake.decks.add("Medicine");
            const first = twoCards(
                fake,
                { Front: "organ 0", Back: "part 0", "FS id": "m0" },
                "Espanol",
            );
            for (let i = 1; i < 4; i++)
                fake.addFakeNote({
                    deck: "Espanol",
                    fields: { Front: `organ ${i}`, Back: `part ${i}`, "FS id": `m${i}` },
                });
            const [protectedId, strayId] =
                at === 0 ? [first.cards[0], first.cards[1]] : [first.cards[1], first.cards[0]];
            fake.cardDecks.set(protectedId, SESSION);
            fake.filteredCards.add(protectedId);
            const before = ankiState(fake, first);
            const report = await runner.syncNow();
            expect(report.errors).toEqual([]);
            const entry = report.deckNotes.find((one) => one.kind === "deck-note");
            expect(entry).toBeDefined();
            await runner.resolve(entry, "this-deck:Medicine");
            const sent = changeDecks(fake).flatMap((call) => call.params.cards as number[]);
            expect(sent).not.toContain(protectedId);
            expect(sent).toContain(strayId);
            expect(deckOfCard(fake, first, strayId)).toBe("Medicine");
            expect(deckOfCard(fake, first, protectedId)).toBe(SESSION);
            expect(fake.filteredCards.has(protectedId)).toBe(true);
            const calls = fake.calls.length;
            expect((await runner.syncNow()).errors).toEqual([]);
            expect(fake.calls.slice(calls).filter((call) => call.action === "changeDeck")).toEqual(
                [],
            );
            expect(deckOfCard(fake, first, protectedId)).toBe(SESSION);
            expect(ankiState(fake, first)).toEqual(before);
        },
    );

    test("control: a normal two-card note in a whole-note move goes back with both cards", async () => {
        const { fake, runner } = setup(
            { [MED]: `#flashcards/Medicine\n${owner("Medicine")}\n\n${body}` },
            { ankiLinkedDecks: ["flashcards/Medicine"] },
        );
        fake.decks.add("Archive");
        const first = twoCards(
            fake,
            { Front: "organ 0", Back: "part 0", "FS id": "m0" },
            "Medicine",
        );
        for (let i = 1; i < 4; i++)
            fake.addFakeNote({
                deck: "Medicine",
                fields: { Front: `organ ${i}`, Back: `part ${i}`, "FS id": `m${i}` },
            });
        expect((await runner.syncNow()).errors).toEqual([]);
        for (const note of fake.notes.values()) note.deck = "Archive";
        const listed = await runner.syncNow();
        const move = listed.unlinked.find((action) => reasonOf(action) === "whole-note-move");
        await runner.resolve(move, "move-to-owner");
        expect(first.cards.map((id) => deckOfCard(fake, first, id))).toEqual([
            "Medicine",
            "Medicine",
        ]);
        expect(
            changeDecks(fake)
                .flatMap((call) => call.params.cards as number[])
                .filter((id) => first.cards.includes(id)),
        ).toEqual(first.cards);
    });
});

describe("a note whose first card is on loan", () => {
    test("nothing is moved: the sibling stays in the deck it is in, as in 0.27.0", async () => {
        const path = "Notes/a.md";
        const { fake, runner } = setup({
            [path]: "#flashcards/Spanish\n\nhola::hello\n<!--anki:g1-->\n",
        });
        fake.decks.add(SESSION);
        fake.decks.add("Verbs");
        const note = twoCards(fake, { Front: "hola", Back: "hello", "FS id": "g1" });
        await runner.syncNow();
        fake.cardDecks.set(note.cards[0], SESSION);
        fake.filteredCards.add(note.cards[0]);
        fake.cardDecks.set(note.cards[1], "Verbs");
        const spy = jest.spyOn(planModule, "planSync");
        const result = await runner.syncNow();
        expect(result.errors).toEqual([]);
        const actions = spy.mock.results[0].value as SyncAction[];
        expect(actions.filter((action) => action.kind === "move-back")).toEqual([]);
        expect(changeDecks(fake)).toEqual([]);
        expect(deckOfCard(fake, note, note.cards[1])).toBe("Verbs");
        expect(deckOfCard(fake, note, note.cards[0])).toBe(SESSION);
    });
});
