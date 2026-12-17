/**
 * A card in one of Anki's filtered decks (custom study) reports its place in that deck as its due, not its due day:
 * the sync leaves its schedule alone until it is back in its own deck, and never counts Anki's days from it.
 */
import { decodeGuid } from "src/import-export/guid-comment";
import { moment } from "src/utils/moment-en";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeAnki, FakeCard } from "./fake-anki";
import { settings, setup } from "./sync-setup";

beforeAll(() => unitTestSetupStandardDataStoreAlgorithm(settings));

const A = "Notes/a.md";
const SESSION = "Custom Study Session";
const day = (n: number) => moment().startOf("day").add(n, "days").format("YYYY-MM-DD");

/** Cards `aa`, `bb` and `cc`, linked and due in 5, 6 and 7 days in Anki and in the note. */
async function linked() {
    const made = setup({ [A]: "#flashcards/Spanish\n\naa::1\n\nbb::2\n\ncc::3\n" });
    const { fake, vault, runner } = made;
    await runner.syncNow();
    const cards = ["aa", "bb", "cc"].map((front, at) => {
        const line = new RegExp(`${front}::\\d\\n<!--anki:([^>]+)-->`).exec(vault.texts.get(A));
        const guid = decodeGuid(line[1]);
        const note = [...fake.notes.values()].find((one) => one.fields["FS id"] === guid);
        return fake.addFakeCard({
            cardId: note.cards[0],
            note: note.noteId,
            type: 2,
            queue: 2,
            due: fake.todayIndex + 5 + at,
            interval: 5,
            factor: 2500,
        });
    });
    await runner.syncNow();
    expect(vault.texts.get(A)).toContain(`aa::1\n<!--SR:!${day(5)},5,250-->`);
    return { ...made, cards };
}

/** Moves cards into a filtered deck as Anki does: `due` becomes a place in it, and `prop:due` reads the real due. */
function study(fake: FakeAnki, cards: FakeCard[]): { end(): void } {
    const real = new Map(cards.map((card) => [card.cardId, card.due]));
    const findCards = fake.handlers.get("findCards");
    fake.on("findCards", (p) => {
        const asked = /^cid:(\d+) prop:due<=(-?\d+)$/.exec(p.query as string);
        const due = asked === null ? undefined : real.get(Number(asked[1]));
        if (due === undefined) return findCards(p);
        return due - fake.todayIndex <= Number(asked[2]) ? [Number(asked[1])] : [];
    });
    fake.decks.add(SESSION);
    cards.forEach((card, at) => {
        card.due = -100_000 + at;
        card.mod = 5000;
        fake.filteredCards.add(card.cardId);
        fake.cardDecks.set(card.cardId, SESSION);
    });
    return {
        end: () => {
            for (const card of cards) {
                card.due = real.get(card.cardId);
                card.mod = 6000;
                real.delete(card.cardId);
                fake.filteredCards.delete(card.cardId);
                fake.cardDecks.delete(card.cardId);
            }
        },
    };
}

test("a card in a filtered deck keeps its date, and the other cards get their real ones", async () => {
    const { fake, vault, runner, cards } = await linked();
    study(fake, cards.slice(0, 2));
    Object.assign(cards[2], { due: fake.todayIndex + 20, interval: 20, mod: 5000 });
    await runner.syncNow();
    const text = vault.texts.get(A);
    expect(text).toContain(`aa::1\n<!--SR:!${day(5)},5,250-->`);
    expect(text).toContain(`bb::2\n<!--SR:!${day(6)},5,250-->`);
    expect(text).toContain(`cc::3\n<!--SR:!${day(20)},20,250-->`);
});

test("a filtered card read after a normal one keeps its date too", async () => {
    const { fake, vault, runner, cards } = await linked();
    study(fake, [cards[2]]);
    cards[0].mod = 5000;
    await runner.syncNow();
    expect(vault.texts.get(A)).toContain(`cc::3\n<!--SR:!${day(7)},5,250-->`);
});

test("a card still being learned in a filtered deck keeps its date", async () => {
    const { fake, vault, runner, cards } = await linked();
    study(fake, [cards[0]]);
    Object.assign(cards[0], { type: 3, queue: 1, due: 1_900_000_000 });
    await runner.syncNow();
    expect(vault.texts.get(A)).toContain(`aa::1\n<!--SR:!${day(5)},5,250-->`);
});

test("once the session ends, what was reviewed in it comes into the note", async () => {
    const { fake, vault, runner, cards } = await linked();
    const session = study(fake, [cards[0]]);
    await runner.syncNow();
    session.end();
    Object.assign(cards[0], { due: fake.todayIndex + 30, interval: 30 });
    await runner.syncNow();
    expect(vault.texts.get(A)).toContain(`aa::1\n<!--SR:!${day(30)},30,250-->`);
});

test("a session started while the sync runs changes no date", async () => {
    const { fake, vault, runner, cards } = await linked();
    Object.assign(cards[2], { due: fake.todayIndex + 20, interval: 20, mod: 5000 });
    const cardsInfo = fake.handlers.get("cardsInfo");
    let started = false;
    fake.on("cardsInfo", (p) => {
        if (!started && (p.cards as number[]).includes(cards[0].cardId)) {
            started = true;
            study(fake, [cards[0]]);
        }
        return cardsInfo(p);
    });
    await runner.syncNow();
    expect(started).toBe(true);
    expect(vault.texts.get(A)).toContain(`aa::1\n<!--SR:!${day(5)},5,250-->`);
    expect(vault.texts.get(A)).toContain(`cc::3\n<!--SR:!${day(20)},20,250-->`);
});

test("a wrong date an earlier version wrote is put right once, and later passes write nothing", async () => {
    const { vault, store, runner, written, fake } = await linked();
    // As 0.27.1 left it: the wrong date in the note, recorded as Anki's
    const wrong = "2303-01-01";
    vault.texts.set(A, vault.texts.get(A).replace(`!${day(7)},5`, `!${wrong},5`));
    const state = await store.load("User 1");
    delete (state.pulledCardMods as { version?: number }).version;
    for (const [id, schedule] of Object.entries(state.pulledCardMods.schedules))
        state.pulledCardMods.schedules[id] = schedule.replace(day(7), wrong);
    await store.save(state);
    await runner.syncNow();
    expect(vault.texts.get(A)).toContain(`cc::3\n<!--SR:!${day(7)},5,250-->`);
    const after = vault.texts.get(A);
    const asked = fake.calls.length;
    await runner.syncNow();
    expect(vault.texts.get(A)).toBe(after);
    expect(written.length).toBeLessThanOrEqual(1);
    expect(
        fake.calls.slice(asked).some((call) => JSON.stringify(call.params).includes("prop:due")),
    ).toBe(false);
});

test("a suspended card whose date cannot be read yet is read once another card gives Anki's day", async () => {
    const { vault, store, runner, cards } = await linked();
    const wrong = "2303-01-01";
    vault.texts.set(A, vault.texts.get(A).replace(`!${day(7)},5`, `!${wrong},5`));
    for (const card of cards) Object.assign(card, { queue: -1, mod: 5000 });
    const state = await store.load("User 1");
    delete state.pulledCardMods.version;
    await store.save(state);
    await runner.syncNow();
    Object.assign(cards[0], { queue: 2, mod: 6000 });
    await runner.syncNow();
    expect(vault.texts.get(A)).toMatch(new RegExp(`cc::3\\n<!--SR:!${day(7)},5,250`));
});

test("a suspended card's date is read from Anki's day of a card that did not change", async () => {
    const { vault, runner, cards } = await linked();
    Object.assign(cards[2], { queue: -1, interval: 40, mod: 7000 });
    await runner.syncNow();
    expect(vault.texts.get(A)).toMatch(new RegExp(`cc::3\\n<!--SR:!${day(7)},40,250`));
});
