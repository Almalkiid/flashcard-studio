import { AnkiConnect } from "src/anki-sync/anki-connect";
import { ankiReviewsSince, emptyAnkiHistory, logDeckPath } from "src/anki-sync/anki-history";
import type { LinkedSegment } from "src/anki-sync/review-sync";
import type { DeviceReviewEntry } from "src/data/review-log/review-log-store";
import type { LinkedCard } from "src/import-export/export-collector";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeAnki, type FakeReview } from "./fake-anki";
import { settings, setup } from "./sync-setup";

const A = "Notes/a.md";
const files = {
    [A]: "#flashcards/Spanish\n\nhola::hello\n<!--SR:!2026-12-01,1,230,id=abcd1234-->\n",
};
const on = { ankiReviewHistory: true };
const profile = "User 1";

/** Anki stamps a review with the wall-clock time it is made, as the send window expects. */
function realClock(fake: FakeAnki): void {
    Object.defineProperty(fake, "nowMs", { get: () => Date.now(), set: () => undefined });
}

/** The fake makes no cards for an added note: give the linked note its review card, as Anki has. */
async function withCard(
    fake: FakeAnki,
    runner: { syncNow: () => Promise<unknown> },
): Promise<number> {
    const [note] = fake.notes.values();
    fake.addFakeCard({
        cardId: note.cards[0],
        note: note.noteId,
        type: 2,
        queue: 2,
        due: fake.todayIndex + 5,
        interval: 5,
        factor: 2500,
        reps: 7,
    });
    await runner.syncNow();
    return note.cards[0];
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

function review(over: Partial<FakeReview> = {}): FakeReview {
    return {
        id: Date.now() - 1,
        ease: 3,
        ivl: 5,
        lastIvl: 2,
        factor: 2500,
        time: 4000,
        type: 1,
        ...over,
    };
}

function importedLog(vault: { texts: Map<string, string> }): string {
    return [...vault.texts.entries()]
        .filter(([path]) => path.endsWith(" anki-import.md"))
        .map(([, text]) => text)
        .join("\n");
}

beforeAll(() => unitTestSetupStandardDataStoreAlgorithm(settings));

test("off by default: nothing is brought in and no history is kept", async () => {
    const { fake, runner, vault, store } = setup(files);
    await runner.syncNow();
    const cardId = await withCard(fake, runner);
    fake.revlog.set(cardId, [review()]);
    expect((await runner.syncNow()).reviewsImported).toBeUndefined();
    expect(importedLog(vault)).toBe("");
    expect((await store.load(profile)).ankiHistory).toBeUndefined();
});

test("a review done in Anki on a linked card comes into the anki-import log once", async () => {
    const { fake, runner, vault, store } = setup(files, on);
    realClock(fake);
    await runner.syncNow();
    const cardId = await withCard(fake, runner);
    expect((await store.load(profile)).ankiHistory?.since).toBeGreaterThan(0);
    await pause();
    // An Anki review from before the option was on is never brought in
    fake.revlog.set(cardId, [review({ id: 1_000 }), review()]);
    const report = await runner.syncNow();
    expect(report.reviewsImported).toBe(1);
    const log = importedLog(vault);
    expect(log).toContain('"c":"abcd1234"');
    expect(log).toContain('"dk":"flashcards/Spanish"');
    expect(log).toContain(`"f":"${A}"`);
    expect(log).toContain('"ms":4000');
    expect(log).not.toContain('"t":1000,');
    expect((await runner.syncNow()).reviewsImported).toBe(0);
    expect(importedLog(vault)).toBe(log);
});

test("an answer sent from Flashcard Studio is not brought back; later Anki reviews are", async () => {
    const { fake, runner, vault, entries } = setup(files, on);
    realClock(fake);
    await runner.syncNow();
    const cardId = await withCard(fake, runner);
    await pause();
    const entry = {
        c: "abcd1234",
        t: Date.now(),
        r: 3,
        k: 1,
        ivl: 1,
        li: 0,
        ms: 1000,
        dk: "",
        f: A,
    };
    entries.push({ device: "mac", entry } as DeviceReviewEntry);
    const sent = await runner.syncNow();
    expect(sent.reviewsSent).toBe(1);
    expect(sent.reviewsImported).toBe(0);
    expect(importedLog(vault)).toBe("");
    await pause();
    fake.revlog.get(cardId).push(review());
    const later = await runner.syncNow();
    expect(later.reviewsImported).toBe(1);
    // It is written where the card's own answers were, and never sent back to Anki
    expect(importedLog(vault)).toContain('"dk":""');
    expect(later.reviewsSent).toBe(0);
    expect(fake.answers).toHaveLength(1);
});

function segment(ankiCardId: number, deck = "Spanish::Verbs"): LinkedSegment {
    const card = {
        deck,
        sourcePath: A,
        segments: [{ cardId: "abcd1234" }],
    } as unknown as LinkedCard;
    return { card, segment: 0, ankiCardId, linkedAt: 0 };
}

test("after a stop between a send and its record, the review the send made is still not brought in", async () => {
    const fake = new FakeAnki();
    const client = new AnkiConnect("http://127.0.0.1:8765", fake.request);
    const now = Date.now();
    const state = emptyAnkiHistory(now - 10_000);
    state.windows.push({ card: 7, from: now - 5_000 });
    // The send's review, then one done in Anki later
    fake.revlog.set(7, [review({ id: now - 4_990 }), review({ id: now - 1_000, ease: 1 })]);
    const { entries, next } = await ankiReviewsSince(
        client,
        [segment(7)],
        state,
        [],
        ["#flashcards"],
        now,
    );
    expect(entries.map((e) => [e.t, e.r])).toEqual([[now - 1_000, 1]]);
    expect(entries[0].dk).toBe("flashcards/Spanish/Verbs");
    expect(next.windows).toEqual([]);
    expect(next.seen["7"]).toBe(now - 1_000);
    expect(next.sent).toEqual([]);
});

test("a review inside a send window that is still open waits for the next pass", async () => {
    const fake = new FakeAnki();
    const client = new AnkiConnect("http://127.0.0.1:8765", fake.request);
    const now = Date.now();
    const state = emptyAnkiHistory(now - 10_000);
    state.sent.push(`7:${now - 3_000}`);
    state.windows.push({ card: 7, from: now - 2_000 });
    fake.revlog.set(7, [review({ id: now - 3_000 })]);
    const { entries, next } = await ankiReviewsSince(
        client,
        [segment(7)],
        state,
        [],
        ["#flashcards"],
        now,
    );
    expect(entries).toEqual([]);
    expect(next.windows).toHaveLength(1);
    expect(next.sent).toEqual([]);
});

test("manual resets and reschedules are not answers", async () => {
    const fake = new FakeAnki();
    const client = new AnkiConnect("http://127.0.0.1:8765", fake.request);
    const now = Date.now();
    fake.revlog.set(7, [review({ id: now - 2, ease: 0, type: 4 }), review({ id: now - 1 })]);
    const { entries } = await ankiReviewsSince(
        client,
        [segment(7)],
        emptyAnkiHistory(now - 10),
        [],
        ["#flashcards"],
        now,
    );
    expect(entries).toHaveLength(1);
});

test("the deck path follows the first flashcard tag", () => {
    expect(logDeckPath("Spanish::Irregular-Verbs", ["#flashcards"])).toBe(
        "flashcards/Spanish/Irregular-Verbs",
    );
    expect(logDeckPath("Default", ["#cards/sub"])).toBe("cards");
});
