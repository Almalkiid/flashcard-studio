import { AnkiConnect } from "src/anki-sync/anki-connect";
import { applyScheduleUpdates, CHANGED_SINCE_PLANNING } from "src/anki-sync/apply-notes";
import {
    cardOrd,
    describeHeld,
    LinkedSegment,
    linkSegments,
    pullSchedules,
    ScheduleUpdate,
    sendReviews,
    syncStates,
} from "src/anki-sync/review-sync";
import { LinkRecord } from "src/anki-sync/sync-state";
import { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import { DeviceReviewEntry } from "src/data/review-log/review-log-store";
import { DEFAULT_SETTINGS, StudioSettings } from "src/data/settings-model";
import { CURLY_CLOZE_PATTERN } from "src/import-export/anki-cloze";
import { collectLinkedCards, LinkedCard } from "src/import-export/export-collector";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import { globalDateProvider, setupStaticDateProvider } from "src/utils/clock";

import { deckFromText } from "../import-export/helpers/deck-from-text";
import { FakeHost } from "../import-export/helpers/fake-host";
import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeAnki } from "./fake-anki";

const settings: StudioSettings = {
    ...DEFAULT_SETTINGS,
    clozePatterns: [...DEFAULT_SETTINGS.clozePatterns, CURLY_CLOZE_PATTERN],
};
const PATH = "Notes/a.md";
const DAY = 24 * 60 * 60 * 1000;

beforeAll(() => {
    unitTestSetupStandardDataStoreAlgorithm(settings);
});
beforeEach(() => {
    setupStaticDateProvider("2026-12-14");
});

async function cardsOf(text: string): Promise<LinkedCard[]> {
    return (await collectLinkedCards(await deckFromText(text, settings, PATH), settings, ["S"]))
        .cards;
}

function record(guid: string, noteId: number, linkedAt = 0): LinkRecord {
    return {
        guid,
        noteId,
        ankiMod: 1,
        obsidianHash: "",
        ankiMarkdownHash: "",
        path: PATH,
        linkedAt,
    };
}

function entry(
    t: number,
    c: string,
    r: ReviewLogEntry["r"] = 3,
    ms = 4000,
    device = "mac",
): DeviceReviewEntry {
    return { device, entry: { t, c, r, k: 1, ivl: 1, li: 1, ms, dk: "S", f: PATH } };
}

const BASIC = [
    "#flashcards/S",
    "",
    "hola::hello",
    "<!--SR:!2026-12-10,4,250,id=aaa111,flag=2,extra7-->",
    "<!--anki:g1-->",
    "",
    "perro::dog",
    "<!--SR:!2026-12-11,3,230,id=bbb222-->",
    "<!--anki:g2-->",
    "",
].join("\n");

/** Anki with one note per guid of BASIC, each with one card (note 100 → card 1000, note 200 → card 2000). */
function ankiForBasic(): FakeAnki {
    const fake = new FakeAnki();
    fake.addFakeNote({ noteId: 100, fields: { "FS id": "g1" }, cards: [1000] });
    fake.addFakeNote({ noteId: 200, fields: { "FS id": "g2" }, cards: [2000] });
    fake.addFakeCard({
        cardId: 1000,
        note: 100,
        type: 2,
        queue: 2,
        due: 1005,
        interval: 5,
        factor: 2500,
        reps: 4,
    });
    fake.addFakeCard({
        cardId: 2000,
        note: 200,
        type: 2,
        queue: 2,
        due: 1002,
        interval: 3,
        factor: 2300,
        reps: 2,
    });
    return fake;
}

async function linkedBasic(
    fake: FakeAnki,
): Promise<{ client: AnkiConnect; linked: LinkedSegment[] }> {
    const client = new AnkiConnect("http://fake", fake.request);
    const cards = await cardsOf(BASIC);
    const { linked } = await linkSegments(client, cards, {
        g1: record("g1", 100),
        g2: record("g2", 200),
    });
    return { client, linked };
}

describe("cardOrd", () => {
    test("pins: a cloze with c1 and c3 has three segments; segment n is cloze n+1, so ords 0 and 2", async () => {
        const [card] = await cardsOf("#flashcards/S\n\n{{3;;a}} and {{1;;b}}\n");
        expect(card.kind).toBe("cloze");
        expect(card.clozeNumbers).toEqual([1, 3]);
        // The parser makes one card per number up to the highest (clozecraft's numCards = max seq): c2 is an empty card
        expect(card.srSegments).toBe(3);
        expect(cardOrd(card, 0)).toBe(0);
        expect(cardOrd(card, 1)).toBeNull();
        expect(cardOrd(card, 2)).toBe(2);
    });

    test("a reversed card's segment is its ord; a basic card has ord 0", async () => {
        const [reversed] = await cardsOf("#flashcards/S\n\nhola:::hello\n");
        expect(reversed.kind).toBe("reversed");
        expect([cardOrd(reversed, 0), cardOrd(reversed, 1), cardOrd(reversed, 2)]).toEqual([
            0,
            1,
            null,
        ]);
        const [basic] = await cardsOf("#flashcards/S\n\nhola::hello\n");
        expect([cardOrd(basic, 0), cardOrd(basic, 1)]).toEqual([0, null]);
    });
});

describe("linkSegments", () => {
    test("finds each segment's Anki card by ord; a segment with no Anki card is left out", async () => {
        const fake = new FakeAnki();
        fake.addFakeNote({ noteId: 300, fields: { "FS id": "gc" }, cards: [3002, 3000] });
        fake.addFakeCard({ cardId: 3000, note: 300, ord: 0 });
        fake.addFakeCard({ cardId: 3002, note: 300, ord: 2 });
        const cards = await cardsOf("#flashcards/S\n\n{{3;;a}} and {{1;;b}}\n<!--anki:gc-->\n");
        const client = new AnkiConnect("http://fake", fake.request);
        const { linked } = await linkSegments(client, cards, { gc: record("gc", 300) });
        expect(linked.map((l) => [l.segment, l.ankiCardId])).toEqual([
            [0, 3000],
            [2, 3002],
        ]);
    });
});

describe("linkSegments: a guid on two cards", () => {
    test("cards sharing one guid take no part: neither is linked, the others are", async () => {
        const fake = ankiForBasic();
        const client = new AnkiConnect("http://fake", fake.request);
        const cards = await cardsOf(
            BASIC.replace("<!--anki:g2-->", "<!--anki:g1-->"), // the second card is a copy of the first
        );
        const links = { g1: record("g1", 100), g2: record("g2", 200) };
        expect((await linkSegments(client, cards, links)).linked).toEqual([]);

        const [first, second] = cards;
        const other = { ...second, guid: "g2" };
        const { linked } = await linkSegments(client, [first, other], links);
        expect(linked.map((l) => l.card.guid)).toEqual(["g1", "g2"]);
    });
});

describe("sendReviews", () => {
    test("with a newer Anki review, the entry is dropped and not sent", async () => {
        const fake = ankiForBasic();
        fake.revlog.set(1000, [
            { id: 5000, ease: 3, ivl: 5, lastIvl: 2, factor: 2500, time: 1, type: 1 },
        ]);
        const { client, linked } = await linkedBasic(fake);
        const result = await sendReviews(client, [entry(4000, "aaa111")], linked, {
            lastSentReviewT: {},
        });
        expect(result).toMatchObject({ sent: 0, dropped: 1, lastT: { mac: 4000 } });
        expect(fake.answers).toEqual([]);
    });

    test("three entries are sent in time order and lastT is the last one, saved after each", async () => {
        const fake = ankiForBasic();
        const { client, linked } = await linkedBasic(fake);
        const saved: number[] = [];
        const result = await sendReviews(
            client,
            [entry(3000, "aaa111", 4), entry(1000, "aaa111", 1), entry(2000, "bbb222", 2)],
            linked,
            { lastSentReviewT: {}, onSent: (_device, t) => void saved.push(t) },
        );
        expect(result).toMatchObject({ sent: 3, dropped: 0, lastT: { mac: 3000 } });
        expect(fake.answers.map((a) => [a.cardId, a.ease])).toEqual([
            [1000, 1],
            [2000, 2],
            [1000, 4],
        ]);
        expect(saved).toEqual([1000, 2000, 3000]);
    });

    test("uses /api/v1 scheduling.predict then scheduling.answer, with elapsedMs from the entry", async () => {
        const fake = ankiForBasic();
        const { client, linked } = await linkedBasic(fake);
        await sendReviews(client, [entry(1000, "aaa111", 3, 6500)], linked, {
            lastSentReviewT: {},
        });
        expect(fake.rpcCalls.map((c) => c.method)).toEqual([
            "scheduling.predict",
            "scheduling.answer",
        ]);
        expect(fake.rpcCalls[1].params).toMatchObject({
            cardId: "1000",
            rating: "good",
            elapsedMs: 6500,
        });
        expect(fake.answers).toEqual([{ cardId: 1000, ease: 3, elapsedMs: 6500, via: "rpc" }]);
    });

    test("falls back to answerCards when /api/v1 is missing, and remembers it for the session", async () => {
        const fake = ankiForBasic();
        fake.rpc = false;
        const { client, linked } = await linkedBasic(fake);
        await sendReviews(client, [entry(1000, "aaa111", 2)], linked, { lastSentReviewT: {} });
        await sendReviews(client, [entry(2000, "bbb222", 4)], linked, {
            lastSentReviewT: { mac: 1000 },
        });
        expect(fake.answers.map((a) => [a.cardId, a.ease, a.via])).toEqual([
            [1000, 2, "legacy"],
            [2000, 4, "legacy"],
        ]);
        expect(client.rpcMissing).toBe(true);
        expect(fake.calls.filter((c) => c.action === "answerCards")).toHaveLength(2);
    });

    test("a lost RPC answer response cannot trigger a duplicate legacy answer", async () => {
        const fake = ankiForBasic();
        fake.nowMs = 9000;
        const { linked } = await linkedBasic(fake);
        const client = new AnkiConnect("http://fake", async (p) => {
            const response = await fake.request(p);
            if (
                p.url.endsWith("/api/v1") &&
                (JSON.parse(p.body) as { method?: string }).method === "scheduling.answer"
            )
                return { status: 502, text: "Lost upstream response" };
            return response;
        });
        const reviews = [entry(1000, "aaa111")];
        await expect(
            sendReviews(client, reviews, linked, { lastSentReviewT: {} }),
        ).rejects.toThrow();
        expect(fake.answers).toHaveLength(1);
        expect(client.rpcMissing).toBe(false);
        expect(fake.calls.filter((c) => c.action === "answerCards")).toHaveLength(0);
        // On the next pass the already recorded Anki review is seen before any answer is sent.
        expect(await sendReviews(client, reviews, linked, { lastSentReviewT: {} })).toMatchObject({
            sent: 0,
            dropped: 1,
        });
        expect(fake.answers).toHaveLength(1);
    });

    test("skips manual entries (rating 0), entries already sent, and cards that are not linked", async () => {
        const fake = ankiForBasic();
        const { client, linked } = await linkedBasic(fake);
        const result = await sendReviews(
            client,
            [
                entry(500, "aaa111"),
                entry(1500, "aaa111", 0),
                entry(1600, "zzz999"),
                entry(1700, "bbb222"),
            ],
            linked,
            { lastSentReviewT: { mac: 1000 } },
        );
        expect(result).toMatchObject({ sent: 1, dropped: 0, lastT: { mac: 1700 } });
        expect(fake.answers.map((a) => a.cardId)).toEqual([2000]);
    });

    test("imported Anki history is never replayed, including a legacy waiting answer", async () => {
        const fake = ankiForBasic();
        const { client, linked } = await linkedBasic(fake);
        const imported = entry(1000, "aaa111", 3, 4000, "anki-import");
        const waiting = [imported];
        const result = await sendReviews(
            client,
            [imported, entry(2000, "aaa111", 4, 4000, "anki-import"), entry(3000, "bbb222")],
            linked,
            { lastSentReviewT: {}, refusedReviews: waiting },
        );
        expect(result).toMatchObject({ sent: 1, dropped: 1, lastT: { mac: 3000 } });
        expect(waiting).toEqual([]);
        expect(fake.answers.map((a) => [a.cardId, a.ease])).toEqual([[2000, 3]]);
        expect(imported.entry.r).toBe(3);
    });

    test("an answer sent but not saved (a crash) is not sent again: Anki's review is newer", async () => {
        const fake = ankiForBasic();
        fake.nowMs = 9000;
        const { client, linked } = await linkedBasic(fake);
        await sendReviews(client, [entry(1000, "aaa111")], linked, { lastSentReviewT: {} });
        // lastSentReviewT was never saved: the next sync starts from 0 again
        const again = await sendReviews(client, [entry(1000, "aaa111")], linked, {
            lastSentReviewT: {},
        });
        expect(again).toMatchObject({ sent: 0, dropped: 1 });
        expect(fake.answers).toHaveLength(1);
    });

    test("a card Anki refuses (suspended) is listed and the others are still sent", async () => {
        const fake = ankiForBasic();
        fake.cards.get(1000).queue = -1;
        const { client, linked } = await linkedBasic(fake);
        const result = await sendReviews(
            client,
            [entry(1000, "aaa111"), entry(2000, "bbb222")],
            linked,
            { lastSentReviewT: {} },
        );
        expect(result.sent).toBe(1);
        expect(result.refused.map((r) => r.entry.t)).toEqual([1000]);
        expect(fake.answers.map((a) => a.cardId)).toEqual([2000]);
    });

    test("a refused entry is kept, retried on the next pass and sent once when Anki takes it", async () => {
        const fake = ankiForBasic();
        fake.cards.get(1000).queue = -1;
        const { client, linked } = await linkedBasic(fake);
        const waiting: { device: string; entry: ReviewLogEntry }[] = [];
        const first = await sendReviews(client, [entry(1000, "aaa111")], linked, {
            lastSentReviewT: {},
            refusedReviews: waiting,
        });
        expect(first).toMatchObject({ sent: 0, lastT: { mac: 1000 } });
        expect(waiting.map((r) => r.entry.t)).toEqual([1000]);

        // Still suspended: refused again, still waiting, and listed for the panel
        const second = await sendReviews(client, [entry(1000, "aaa111")], linked, {
            lastSentReviewT: first.lastT,
            refusedReviews: waiting,
        });
        expect(second.sent).toBe(0);
        expect(second.refused.map((r) => r.entry.t)).toEqual([1000]);
        expect(waiting).toHaveLength(1);
        expect(fake.answers).toEqual([]);

        // Unsuspended: sent on the next pass, and never again after that
        fake.cards.get(1000).queue = 2;
        const third = await sendReviews(client, [entry(1000, "aaa111")], linked, {
            lastSentReviewT: second.lastT,
            refusedReviews: waiting,
        });
        expect(third).toMatchObject({ sent: 1, refused: [] });
        expect(waiting).toEqual([]);
        const fourth = await sendReviews(client, [entry(1000, "aaa111")], linked, {
            lastSentReviewT: third.lastT,
            refusedReviews: waiting,
        });
        expect(fourth).toMatchObject({ sent: 0, dropped: 0 });
        expect(fake.answers.map((a) => [a.cardId, a.ease])).toEqual([[1000, 3]]);
    });

    test("a refused entry is dropped when Anki has a newer review of the card by then", async () => {
        const fake = ankiForBasic();
        fake.cards.get(1000).queue = -1;
        const { client, linked } = await linkedBasic(fake);
        const waiting: { device: string; entry: ReviewLogEntry }[] = [];
        const first = await sendReviews(client, [entry(1000, "aaa111")], linked, {
            lastSentReviewT: {},
            refusedReviews: waiting,
        });
        fake.cards.get(1000).queue = 2;
        fake.revlog.set(1000, [
            { id: 5000, ease: 3, ivl: 5, lastIvl: 2, factor: 2500, time: 1, type: 1 },
        ]);
        const second = await sendReviews(client, [entry(1000, "aaa111")], linked, {
            lastSentReviewT: first.lastT,
            refusedReviews: waiting,
        });
        expect(second).toMatchObject({ sent: 0, dropped: 1, refused: [] });
        expect(waiting).toEqual([]);
        expect(fake.answers).toEqual([]);
    });

    test("a refused entry whose card has no link record any more is dropped", async () => {
        const fake = ankiForBasic();
        fake.cards.get(1000).queue = -1;
        const { client, linked } = await linkedBasic(fake);
        const waiting: { device: string; entry: ReviewLogEntry }[] = [];
        const first = await sendReviews(client, [entry(1000, "aaa111")], linked, {
            lastSentReviewT: {},
            refusedReviews: waiting,
        });
        // The card is in the vault this pass, but its record is gone
        const second = await sendReviews(client, [], [], {
            lastSentReviewT: first.lastT,
            refusedReviews: waiting,
            cards: await cardsOf(BASIC),
            links: { g2: record("g2", 200) },
        });
        expect(second).toMatchObject({ sent: 0, unlinked: 1 });
        expect(waiting).toEqual([]);
    });

    test("removing a dropped retry does not skip the next one", async () => {
        const fake = ankiForBasic();
        const client = new AnkiConnect("http://fake", fake.request);
        const cards = await cardsOf(BASIC);
        const links = { g1: record("g1", 100) }; // g2 (bbb222) has no record any more
        const { linked } = await linkSegments(client, cards, links);
        const waiting = [
            { device: "mac", entry: entry(1000, "bbb222").entry },
            { device: "mac", entry: entry(1500, "aaa111").entry },
        ];
        const result = await sendReviews(client, [], linked, {
            lastSentReviewT: { mac: 2000 },
            refusedReviews: waiting,
            cards,
            links,
        });
        expect(result).toMatchObject({ sent: 1, unlinked: 1 });
        expect(fake.answers.map((a) => a.cardId)).toEqual([1000]);
        expect(waiting).toEqual([]);
    });

    test("a refused entry older than the card's relink is dropped, not sent", async () => {
        const fake = ankiForBasic();
        const client = new AnkiConnect("http://fake", fake.request);
        const cards = await cardsOf(BASIC);
        const links = { g1: record("g1", 100, 5000), g2: record("g2", 200, 5000) };
        const { linked } = await linkSegments(client, cards, links);
        const waiting = [{ device: "mac", entry: entry(1000, "aaa111").entry }];
        const result = await sendReviews(client, [], linked, {
            lastSentReviewT: { mac: 1000 },
            refusedReviews: waiting,
            cards,
            links,
        });
        expect(result).toMatchObject({ sent: 0, dropped: 1 });
        expect(fake.answers).toEqual([]);
        expect(waiting).toEqual([]);
    });

    test("a card missing from one pass keeps its waiting entry; it is sent when the card is back", async () => {
        const fake = ankiForBasic();
        const client = new AnkiConnect("http://fake", fake.request);
        const cards = await cardsOf(BASIC);
        const links = { g1: record("g1", 100), g2: record("g2", 200) };
        const waiting = [{ device: "mac", entry: entry(1000, "aaa111").entry }];
        const away = await sendReviews(client, [], [], {
            lastSentReviewT: { mac: 1000 },
            refusedReviews: waiting,
            cards,
            links,
        });
        expect(away).toMatchObject({ sent: 0, dropped: 0 });
        expect(waiting).toHaveLength(1);

        const { linked } = await linkSegments(client, cards, links);
        const back = await sendReviews(client, [], linked, {
            lastSentReviewT: { mac: 1000 },
            refusedReviews: waiting,
            cards,
            links,
        });
        expect(back.sent).toBe(1);
        expect(fake.answers.map((a) => a.cardId)).toEqual([1000]);
        expect(waiting).toEqual([]);
    });

    test("an answer on a card that shares its guid is queued, and sent once the copy is fixed", async () => {
        const fake = ankiForBasic();
        const client = new AnkiConnect("http://fake", fake.request);
        const links = { g1: record("g1", 100), g2: record("g2", 200) };
        const copied = await cardsOf(BASIC.replace("<!--anki:g2-->", "<!--anki:g1-->"));
        const none = (await linkSegments(client, copied, links)).linked;
        expect(none).toEqual([]);
        const waiting: { device: string; entry: ReviewLogEntry }[] = [];
        const first = await sendReviews(client, [entry(1000, "aaa111")], none, {
            lastSentReviewT: {},
            refusedReviews: waiting,
            cards: copied,
            links,
        });
        expect(first).toMatchObject({ sent: 0, lastT: { mac: 1000 } });
        expect(waiting.map((w) => w.entry.t)).toEqual([1000]);
        expect(fake.answers).toEqual([]);

        // The copy gets its own guid
        const fixed = await cardsOf(BASIC);
        const { linked } = await linkSegments(client, fixed, links);
        const second = await sendReviews(client, [entry(1000, "aaa111")], linked, {
            lastSentReviewT: first.lastT,
            refusedReviews: waiting,
            cards: fixed,
            links,
        });
        expect(second.sent).toBe(1);
        expect(waiting).toEqual([]);
        expect(fake.answers.map((a) => a.cardId)).toEqual([1000]);
    });

    test("every entry still waiting is reported with its reason: a shared guid, or a card missing this pass", async () => {
        const fake = ankiForBasic();
        const client = new AnkiConnect("http://fake", fake.request);
        const links = { g1: record("g1", 100), g2: record("g2", 200) };
        const copied = await cardsOf(BASIC.replace("<!--anki:g2-->", "<!--anki:g1-->"));
        const none = (await linkSegments(client, copied, links)).linked;
        const waiting: { device: string; entry: ReviewLogEntry }[] = [];
        const shared = await sendReviews(client, [entry(1000, "aaa111")], none, {
            lastSentReviewT: {},
            refusedReviews: waiting,
            cards: copied,
            links,
        });
        expect(shared.held.map((h) => [h.entry.t, h.reason])).toEqual([[1000, "shared-guid"]]);

        // The next pass holds it again, with nothing new to send
        const again = await sendReviews(client, [], none, {
            lastSentReviewT: shared.lastT,
            refusedReviews: waiting,
            cards: copied,
            links,
        });
        expect(again.held.map((h) => [h.entry.t, h.reason])).toEqual([[1000, "shared-guid"]]);

        // The card is not collected this pass at all
        const away = await sendReviews(client, [], [], {
            lastSentReviewT: shared.lastT,
            refusedReviews: waiting,
            cards: [],
            links,
            now: 5000,
        });
        expect(away.held.map((h) => [h.entry.t, h.reason])).toEqual([[1000, "card-missing"]]);
    });

    test("a true copy carries the original's id= token: its answers are held, not sent to either card", async () => {
        const fake = ankiForBasic();
        fake.addFakeNote({ noteId: 300, fields: { "FS id": "g3" }, cards: [3000] });
        fake.addFakeCard({ cardId: 3000, note: 300, type: 2, queue: 2, due: 1003, interval: 4 });
        const client = new AnkiConnect("http://fake", fake.request);
        const links = {
            g1: record("g1", 100),
            g2: record("g2", 200),
            g3: record("g3", 300),
        };
        const original = ["hola::hello", "<!--SR:!2026-12-10,4,250,id=aaa111,flag=2,extra7-->"];
        const copy = ["hola::hello copy", "<!--SR:!2026-12-10,4,250,id=aaa111-->"];
        for (const [first, second, firstGuid, secondGuid] of [
            [copy, original, "g3", "g1"],
            [original, copy, "g1", "g3"],
        ] as const) {
            const text = [
                "#flashcards/S",
                "",
                ...first,
                `<!--anki:${firstGuid}-->`,
                "",
                ...second,
                `<!--anki:${secondGuid}-->`,
                "",
            ].join("\n");
            const cards = await cardsOf(text);
            const { linked } = await linkSegments(client, cards, links);
            expect(linked.map((l) => l.ankiCardId).sort()).toEqual([1000, 3000]);
            const waiting: { device: string; entry: ReviewLogEntry }[] = [];
            const result = await sendReviews(client, [entry(1000, "aaa111")], linked, {
                lastSentReviewT: {},
                refusedReviews: waiting,
                cards,
                links,
            });
            expect(fake.answers).toEqual([]);
            expect(result).toMatchObject({ sent: 0, lastT: { mac: 1000 } });
            expect(waiting).toHaveLength(1);
            expect(result.held.map((h) => h.reason)).toEqual(["shared-id"]);
        }
    });

    test("after one card's id= is changed, answers given while the ids were the same are not sent to either card", async () => {
        const fake = ankiForBasic();
        fake.addFakeNote({ noteId: 300, fields: { "FS id": "g3" }, cards: [3000] });
        fake.addFakeCard({ cardId: 3000, note: 300, type: 2, queue: 2, due: 1003, interval: 4 });
        const client = new AnkiConnect("http://fake", fake.request);
        const links = { g1: record("g1", 100), g3: record("g3", 300) };
        const text = (copyId: string) =>
            [
                "#flashcards/S",
                "",
                "hola::hello",
                "<!--SR:!2026-12-10,4,250,id=aaa111-->",
                "<!--anki:g1-->",
                "",
                "hola::hello copy",
                `<!--SR:!2026-12-10,4,250,id=${copyId}-->`,
                "<!--anki:g3-->",
                "",
            ].join("\n");
        const waiting: { device: string; entry: ReviewLogEntry }[] = [];
        const same = await cardsOf(text("aaa111"));
        const first = await sendReviews(
            client,
            [entry(1000, "aaa111")],
            (await linkSegments(client, same, links)).linked,
            { lastSentReviewT: {}, refusedReviews: waiting, cards: same, links },
        );
        expect(first.sent).toBe(0);
        expect(waiting).toHaveLength(1);

        const fixed = await cardsOf(text("ccc333"));
        const second = await sendReviews(
            client,
            [entry(1000, "aaa111")],
            (await linkSegments(client, fixed, links)).linked,
            { lastSentReviewT: first.lastT, refusedReviews: waiting, cards: fixed, links },
        );
        // The review log only has the id: which of the two cards was answered is not known
        expect(second).toMatchObject({ sent: 0, ambiguous: 1 });
        expect(waiting).toEqual([]);
        expect(fake.answers).toEqual([]);
    });

    test.each([
        [false, 0, 1],
        [true, 1, 0],
    ])(
        "a 40-day-old waiting answer with no card, index ready %s: expired %s, kept %s",
        async (indexReady, expired, kept) => {
            const fake = ankiForBasic();
            const client = new AnkiConnect("http://fake", fake.request);
            const now = 100 * DAY;
            const waiting = [
                {
                    device: "mac",
                    entry: entry(now - 40 * DAY, "zzz999").entry,
                    missingSince: now - 40 * DAY,
                },
            ];
            const result = await sendReviews(client, [], [], {
                lastSentReviewT: { mac: now },
                refusedReviews: waiting,
                cards: [],
                links: {},
                now,
                indexReady,
            });
            expect(result.expired).toBe(expired);
            expect(waiting).toHaveLength(kept);
        },
    );

    test.each([
        ["31 days old with no card in the vault is dropped and counted", 31, "zzz999", 1, 0],
        ["29 days old with no card in the vault is kept", 29, "zzz999", 0, 1],
        ["31 days old but its card is in the vault is kept", 31, "aaa111", 0, 1],
    ])("a waiting answer: %s", async (_name, days, id, expired, kept) => {
        const fake = ankiForBasic();
        const client = new AnkiConnect("http://fake", fake.request);
        const cards = await cardsOf(BASIC);
        const links = { g1: record("g1", 100), g2: record("g2", 200) };
        const now = 100 * DAY;
        const waiting = [
            {
                device: "mac",
                entry: entry(now - days * DAY, id).entry,
                missingSince: now - days * DAY,
            },
        ];
        const result = await sendReviews(client, [], [], {
            lastSentReviewT: { mac: now },
            refusedReviews: waiting,
            cards,
            links,
            now,
            indexReady: true,
        });
        expect(result.expired).toBe(expired);
        expect(waiting).toHaveLength(kept);
        expect(fake.answers).toEqual([]);
    });

    test("a phone review that reaches the desktop after a later desktop sync is still sent", async () => {
        const fake = ankiForBasic();
        const { client, linked } = await linkedBasic(fake);
        const nine = Date.UTC(2026, 11, 14, 9, 0);
        const nineThirty = Date.UTC(2026, 11, 14, 9, 30);
        // 09:31: the desktop syncs its own 09:30 answer; the phone's 09:00 answer has not arrived yet
        const first = await sendReviews(
            client,
            [entry(nineThirty, "aaa111", 3, 4000, "mac")],
            linked,
            {
                lastSentReviewT: {},
            },
        );
        expect(first.lastT).toEqual({ mac: nineThirty });
        // 10:00: the phone's log has synced into the vault
        const second = await sendReviews(
            client,
            [entry(nineThirty, "aaa111", 3, 4000, "mac"), entry(nine, "bbb222", 4, 4000, "phone")],
            linked,
            { lastSentReviewT: first.lastT },
        );
        expect(second).toMatchObject({ sent: 1, lastT: { mac: nineThirty, phone: nine } });
        expect(fake.answers.map((a) => [a.cardId, a.ease])).toEqual([
            [1000, 3],
            [2000, 4],
        ]);
    });

    test("a card linked today sends none of its older history; an answer after linking is sent", async () => {
        const fake = ankiForBasic();
        const client = new AnkiConnect("http://fake", fake.request);
        const linkedAt = 50_000;
        const { linked } = await linkSegments(client, await cardsOf(BASIC), {
            g1: record("g1", 100, linkedAt),
            g2: record("g2", 200, linkedAt),
        });
        const old = Array.from({ length: 20 }, (_, at) => entry(1000 + at * 1000, "aaa111"));
        const result = await sendReviews(client, [...old, entry(60_000, "aaa111", 2)], linked, {
            lastSentReviewT: {},
        });
        expect(result.sent).toBe(1);
        expect(fake.answers.map((a) => [a.cardId, a.ease])).toEqual([[1000, 2]]);
    });
});

describe("pullSchedules", () => {
    test("SM-2 segments are built from a cardsInfo fixture", async () => {
        const fake = ankiForBasic();
        const { client, linked } = await linkedBasic(fake);
        const updates = await pullSchedules(client, linked, { scheduler: SchedulerKind.SM2 });
        expect(updates.map((u) => [u.segment, u.srSegment])).toEqual([
            [0, "!2026-12-19,5,250"],
            [0, "!2026-12-16,3,230"],
        ]);
    });

    test("FSRS segments take stability and difficulty from /api/v1 when Anki has them", async () => {
        const fake = ankiForBasic();
        Object.assign(fake.cards.get(1000), {
            lapses: 1,
            fsrsMemory: { difficulty: 6.5, stabilityDays: 12.25 },
        });
        fake.revlog.set(1000, [
            { id: 1_765_000_000_000, ease: 3, ivl: 5, lastIvl: 2, factor: 2500, time: 1, type: 1 },
        ]);
        const { client, linked } = await linkedBasic(fake);
        const [update] = await pullSchedules(client, [linked[0]], {
            scheduler: SchedulerKind.FSRS,
        });
        const due = globalDateProvider.today.clone().add(5, "days").toDate().toISOString();
        const last = new Date(1_765_000_000_000).toISOString();
        expect(update.srSegment).toBe(`!fsrs,${due},5,12.25,6.5,2,4,1,0,${last}`);
        expect(update.keepFields ?? []).toEqual([]);
    });

    test("FSRS without stability and difficulty from Anki keeps the old values", async () => {
        const fake = ankiForBasic();
        fake.rpc = false;
        const { client, linked } = await linkedBasic(fake);
        const [update] = await pullSchedules(client, [linked[0]], {
            scheduler: SchedulerKind.FSRS,
        });
        expect(update.srSegment).toMatch(/^!fsrs,/);
        expect(update.keepFields).toEqual(expect.arrayContaining([3, 4]));
    });

    test("a learning card due in minutes is due today; a new card gets no update", async () => {
        const fake = ankiForBasic();
        Object.assign(fake.cards.get(1000), {
            type: 1,
            queue: 1,
            due: 1_800_000_600,
            interval: 0,
            factor: 2500,
        });
        Object.assign(fake.cards.get(2000), { type: 0, queue: 0, due: 7 });
        const { client, linked } = await linkedBasic(fake);
        const updates = await pullSchedules(client, linked, { scheduler: SchedulerKind.SM2 });
        expect(updates.map((u) => [u.card.guid, u.srSegment])).toEqual([
            ["g1", "!2026-12-14,1,250"],
        ]);
    });
});

describe("pullSchedules: a card reset to new in Anki", () => {
    async function resetCard() {
        const fake = ankiForBasic();
        Object.assign(fake.cards.get(1000), { type: 0, queue: 0, due: 7, interval: 0, reps: 0 });
        return linkedBasic(fake);
    }

    test("pulled from Anki before, new in Anki now: its schedule is cleared to new", async () => {
        const { client, linked } = await resetCard();
        const updates = await pullSchedules(client, linked, {
            scheduler: SchedulerKind.SM2,
            previouslyPulled: new Set([1000]),
        });
        const cleared = updates.filter((u) => u.toNew === true);
        expect(cleared.map((u) => [u.card.guid, u.segment, u.srSegment])).toEqual([
            ["g1", 0, null],
        ]);
    });

    test("never pulled (a card just linked, with Obsidian history): left alone", async () => {
        const { client, linked } = await resetCard();
        const updates = await pullSchedules(client, linked, {
            scheduler: SchedulerKind.SM2,
            previouslyPulled: new Set([2000]),
        });
        expect(updates.map((u) => u.card.guid)).toEqual(["g2"]);
        const none = await pullSchedules(client, linked, { scheduler: SchedulerKind.SM2 });
        expect(none.map((u) => u.card.guid)).toEqual(["g2"]);
    });

    test("a cleared segment is written as a never-reviewed card is, keeping its id, suspend and flag", async () => {
        for (const [algorithm, placeholder] of [
            [SchedulerKind.SM2, "!2000-01-01,1,"],
            [SchedulerKind.FSRS, "!fsrs,-,0,0,0,0,0,0,0,-,"],
        ] as const) {
            const cards = await cardsOf(BASIC);
            const h = new FakeHost();
            h.texts.set(PATH, BASIC);
            const result = await applyScheduleUpdates(
                h,
                [{ card: cards[0], segment: 0, srSegment: null, toNew: true }],
                { settings: { ...settings, algorithm } },
            );
            expect(result.failed).toEqual([]);
            const comment = /<!--SR:(.*?)-->/.exec(h.texts.get(PATH) ?? "")?.[1] ?? "";
            const first = comment.split("!").filter((piece) => piece !== "")[0];
            expect(`!${first}`).toContain(placeholder.slice(0, -1));
            expect(first).toMatch(/,id=aaa111,flag=2,extra7$/);
            expect(first).not.toContain("2026-12-10");
        }
    });
});

describe("pullSchedules and syncStates: cards sharing an id= token", () => {
    test("Anki's schedule and state are not written over the cards that share it", async () => {
        const fake = ankiForBasic();
        fake.addFakeNote({ noteId: 300, fields: { "FS id": "g3" }, cards: [3000] });
        fake.addFakeCard({ cardId: 3000, note: 300, type: 2, queue: 2, due: 1003, interval: 4 });
        const client = new AnkiConnect("http://fake", fake.request);
        const text =
            BASIC + "hola::hello copy\n<!--SR:!2026-12-10,4,250,id=aaa111-->\n<!--anki:g3-->\n";
        const cards = await cardsOf(text);
        const { linked } = await linkSegments(client, cards, {
            g1: record("g1", 100),
            g2: record("g2", 200),
            g3: record("g3", 300),
        });
        expect(linked).toHaveLength(3);
        const pulled = await pullSchedules(client, linked, { scheduler: SchedulerKind.SM2 });
        expect(pulled.map((u) => u.card.guid)).toEqual(["g2"]);
        const states = await syncStates(client, linked, { cardStates: {} });
        expect(states.updates.map((u) => u.card.guid)).not.toContain("g1");
        expect(states.updates.map((u) => u.card.guid)).not.toContain("g3");
    });
});

describe("describeHeld", () => {
    test("one line per card with the count and the reason, and one summary for cards not found", async () => {
        const cards = await cardsOf(BASIC);
        const held = (
            t: number,
            c: string,
            reason: "shared-guid" | "shared-id" | "card-missing",
        ) => ({ device: "mac", entry: entry(t, c).entry, reason });
        const lines = describeHeld(
            [
                held(1, "aaa111", "shared-guid"),
                held(2, "aaa111", "shared-guid"),
                held(3, "bbb222", "shared-id"),
                held(4, "zzz999", "card-missing"),
                held(5, "yyy888", "card-missing"),
            ],
            cards,
        );
        expect(lines).toEqual([
            '2 answers waiting for Notes/a.md "hola": shares its Anki link with a copy',
            '1 answer waiting for Notes/a.md "perro": has the same card id as another card',
            "2 answers waiting for cards not found",
        ]);
    });

    test("a known card that is only off this pass's list says so", async () => {
        const cards = await cardsOf(BASIC);
        const lines = describeHeld(
            [{ device: "mac", entry: entry(1, "aaa111").entry, reason: "card-missing" }],
            cards,
        );
        expect(lines).toEqual([
            '1 answer waiting for Notes/a.md "hola": is not linked to an Anki card right now',
        ]);
    });
});

describe("no churn", () => {
    test("two pulls with the same Anki data: the second writes nothing", async () => {
        for (const scheduler of [SchedulerKind.SM2, SchedulerKind.FSRS]) {
            const fake = ankiForBasic();
            Object.assign(fake.cards.get(1000), {
                fsrsMemory: { difficulty: 6.123456789, stabilityDays: 12.987654321 },
            });
            fake.revlog.set(1000, [
                {
                    id: 1_765_000_000_123,
                    ease: 3,
                    ivl: 5,
                    lastIvl: 2,
                    factor: 2500,
                    time: 1,
                    type: 1,
                },
            ]);
            const h = new FakeHost();
            h.texts.set(PATH, BASIC);
            const sync = async () => {
                const { client, linked } = await linkedFrom(fake, h.texts.get(PATH) ?? "");
                const updates = await pullSchedules(client, linked, { scheduler });
                return applyScheduleUpdates(h, updates, { settings });
            };
            await sync();
            const afterFirst = h.texts.get(PATH);
            expect(afterFirst).not.toBe(BASIC);
            h.log.length = 0;
            const second = await sync();
            expect(second.failed).toEqual([]);
            expect(h.log).toEqual([]);
            expect(h.texts.get(PATH)).toBe(afterFirst);
        }
    });
});

async function linkedFrom(fake: FakeAnki, text: string) {
    const client = new AnkiConnect("http://fake", fake.request);
    const { linked } = await linkSegments(client, await cardsOf(text), {
        g1: record("g1", 100),
        g2: record("g2", 200),
    });
    return { client, linked };
}

describe("applyScheduleUpdates", () => {
    function host(text: string): FakeHost {
        const h = new FakeHost();
        h.texts.set(PATH, text);
        return h;
    }

    test("rewrites only the schedule of the segment; meta tokens and every other byte stay", async () => {
        const cards = await cardsOf(BASIC);
        const h = host(BASIC);
        const updates: ScheduleUpdate[] = [
            { card: cards[0], segment: 0, srSegment: "!2026-12-19,5,260" },
        ];
        const result = await applyScheduleUpdates(h, updates, { settings });
        expect(result.failed).toEqual([]);
        expect(h.texts.get(PATH)).toBe(
            BASIC.replace(
                "!2026-12-10,4,250,id=aaa111,flag=2,extra7",
                "!2026-12-19,5,260,id=aaa111,flag=2,extra7",
            ),
        );
    });

    test("keepFields keeps the old FSRS stability and difficulty", async () => {
        const text =
            "#flashcards/S\n\nq::a\n<!--SR:!fsrs,2026-12-01T00:00:00.000Z,3,7.5,4.25,2,3,0,0,-,id=ccc333-->\n";
        const cards = await cardsOf(text);
        const h = host(text);
        await applyScheduleUpdates(
            h,
            [
                {
                    card: cards[0],
                    segment: 0,
                    srSegment: "!fsrs,2026-12-20T00:00:00.000Z,9,9,5,2,4,0,0,-",
                    keepFields: [3, 4],
                },
            ],
            { settings },
        );
        expect(h.texts.get(PATH)).toContain(
            "<!--SR:!fsrs,2026-12-20T00:00:00.000Z,9,7.5,4.25,2,4,0,0,-,id=ccc333-->",
        );
    });

    test("a state-only update changes susp and flag and keeps the schedule", async () => {
        const cards = await cardsOf(BASIC);
        const h = host(BASIC);
        await applyScheduleUpdates(
            h,
            [{ card: cards[1], segment: 0, srSegment: null, meta: { suspended: true, flag: 4 } }],
            { settings },
        );
        expect(h.texts.get(PATH)).toBe(
            BASIC.replace("!2026-12-11,3,230,id=bbb222", "!2026-12-11,3,230,id=bbb222,susp,flag=4"),
        );
    });

    test("a card changed since it was collected is skipped and reported", async () => {
        const cards = await cardsOf(BASIC);
        const h = host(BASIC.replace("hola::hello", "hola::hi"));
        const before = h.texts.get(PATH);
        const result = await applyScheduleUpdates(
            h,
            [{ card: cards[0], segment: 0, srSegment: "!2026-12-19,5,260" }],
            { settings },
        );
        expect(result.failed.map((f) => f.error)).toEqual([CHANGED_SINCE_PLANNING]);
        expect(h.texts.get(PATH)).toBe(before);
    });

    test("a card with no SR comment gets one on the line after it, with placeholders before the segment", async () => {
        const text = "#flashcards/S\n\nhola:::hello\n<!--anki:g9-->\n";
        const cards = await cardsOf(text);
        const h = host(text);
        const result = await applyScheduleUpdates(
            h,
            [{ card: cards[0], segment: 1, srSegment: "!2026-12-19,5,250" }],
            { settings },
        );
        expect(result.failed).toEqual([]);
        expect(h.texts.get(PATH)).toBe(
            `#flashcards/S\n\nhola:::hello\n<!--SR:!2000-01-01,1,${settings.baseEase}!2026-12-19,5,250-->\n<!--anki:g9-->\n`,
        );
    });
});

describe("syncStates", () => {
    const links = { g1: record("g1", 100), g2: record("g2", 200) };
    async function linkedFrom(fake: FakeAnki, text: string) {
        const client = new AnkiConnect("http://fake", fake.request);
        const { linked } = await linkSegments(client, await cardsOf(text), links);
        return { client, linked };
    }
    const pushes = (fake: FakeAnki) =>
        fake.calls.filter((c) =>
            ["suspend", "unsuspend", "setSpecificValueOfCard"].includes(c.action),
        );
    // BASIC: g1 (card 1000) has flag=2 and is not suspended; g2 (card 2000) has neither
    const synced = {
        "g1:0": { susp: false, flag: 2 },
        "g2:0": { susp: false, flag: 0 },
    };

    test("only Obsidian changed: suspend and flag are pushed to Anki", async () => {
        const fake = ankiForBasic();
        fake.cards.get(1000).flags = 2;
        const text = BASIC.replace("id=bbb222", "id=bbb222,susp,flag=6");
        const { client, linked } = await linkedFrom(fake, text);
        const result = await syncStates(client, linked, { cardStates: synced });
        expect(fake.calls.filter((c) => c.action === "suspend").map((c) => c.params)).toEqual([
            { cards: [2000] },
        ]);
        expect(fake.cards.get(2000)).toMatchObject({ queue: -1, flags: 6 });
        expect(result).toMatchObject({ suspended: [2000], flagged: [2000], updates: [] });
        expect(result.cardStates).toEqual({
            "g1:0": { susp: false, flag: 2 },
            "g2:0": { susp: true, flag: 6 },
        });
    });

    test("only Anki changed: Anki's suspend and flag come back as meta updates", async () => {
        const fake = ankiForBasic();
        fake.cards.get(1000).flags = 2;
        Object.assign(fake.cards.get(2000), { queue: -1, flags: 5 });
        const { client, linked } = await linkedFrom(fake, BASIC);
        const result = await syncStates(client, linked, { cardStates: synced });
        expect(result.updates.map((u) => [u.card.guid, u.segment, u.srSegment, u.meta])).toEqual([
            ["g2", 0, null, { suspended: true, flag: 5 }],
        ]);
        expect(pushes(fake)).toEqual([]);
        expect(result.cardStates["g2:0"]).toEqual({ susp: true, flag: 5 });
    });

    test("answering another card in the same note does not undo an Anki suspend", async () => {
        const fake = ankiForBasic();
        fake.cards.get(1000).flags = 2;
        fake.cards.get(2000).queue = -1; // suspended in Anki after the last sync
        // Card g1 was answered in Obsidian since: its schedule changed, so the note file is newer than Anki
        const text = BASIC.replace("!2026-12-10,4,250", "!2026-12-20,9,250");
        const { client, linked } = await linkedFrom(fake, text);
        const result = await syncStates(client, linked, { cardStates: synced });
        expect(pushes(fake)).toEqual([]);
        expect(fake.cards.get(2000).queue).toBe(-1);
        expect(result.updates.map((u) => [u.card.guid, u.meta])).toEqual([
            ["g2", { suspended: true, flag: 0 }],
        ]);
    });

    test("both changed and differ: Anki wins", async () => {
        const fake = ankiForBasic();
        fake.cards.get(1000).flags = 4; // Anki: 2 → 4
        const text = BASIC.replace("flag=2", "flag=7"); // Obsidian: 2 → 7
        const { client, linked } = await linkedFrom(fake, text);
        const result = await syncStates(client, linked, { cardStates: synced });
        expect(pushes(fake)).toEqual([]);
        expect(result.updates.map((u) => [u.card.guid, u.meta])).toEqual([
            ["g1", { suspended: false, flag: 4 }],
        ]);
        expect(result.cardStates["g1:0"]).toEqual({ susp: false, flag: 4 });
    });

    test("both changed the same way: nothing to do, the new value is stored", async () => {
        const fake = ankiForBasic();
        Object.assign(fake.cards.get(1000), { flags: 2, queue: -1 });
        const text = BASIC.replace("id=aaa111", "id=aaa111,susp");
        const { client, linked } = await linkedFrom(fake, text);
        const result = await syncStates(client, linked, { cardStates: synced });
        expect(pushes(fake)).toEqual([]);
        expect(result.updates).toEqual([]);
        expect(result.cardStates["g1:0"]).toEqual({ susp: true, flag: 2 });
    });

    test("first sync (no stored state): the set side wins, so nothing the user set is lost", async () => {
        const fake = ankiForBasic();
        // g1: flag 2 in Obsidian, none in Anki → Obsidian's flag goes to Anki; Anki suspended g1 → it comes back
        fake.cards.get(1000).queue = -1;
        // g2: Anki flag 3, Obsidian suspended → both are kept, each on the other side
        fake.cards.get(2000).flags = 3;
        const text = BASIC.replace("id=bbb222", "id=bbb222,susp");
        const { client, linked } = await linkedFrom(fake, text);
        const result = await syncStates(client, linked, { cardStates: {} });
        expect(fake.cards.get(1000).flags).toBe(2);
        expect(fake.cards.get(2000).queue).toBe(-1);
        expect(result.updates.map((u) => [u.card.guid, u.meta])).toEqual([
            ["g1", { suspended: true, flag: 2 }],
            ["g2", { suspended: true, flag: 3 }],
        ]);
        expect(result.cardStates).toEqual({
            "g1:0": { susp: true, flag: 2 },
            "g2:0": { susp: true, flag: 3 },
        });
    });

    test("first sync with two different flags: Anki wins", async () => {
        const fake = ankiForBasic();
        fake.cards.get(1000).flags = 5;
        const { client, linked } = await linkedFrom(fake, BASIC);
        const result = await syncStates(client, linked, { cardStates: {} });
        expect(pushes(fake)).toEqual([]);
        expect(result.cardStates["g1:0"]).toEqual({ susp: false, flag: 5 });
    });

    test("an AnkiConnect without flags leaves the flag alone and stores Obsidian's", async () => {
        const fake = ankiForBasic();
        delete fake.cards.get(1000).flags;
        const { client, linked } = await linkedFrom(fake, BASIC);
        const result = await syncStates(client, linked, { cardStates: {} });
        expect(pushes(fake)).toEqual([]);
        expect(result.updates.filter((u) => u.card.guid === "g1")).toEqual([]);
        expect(result.cardStates["g1:0"]).toEqual({ susp: false, flag: 2 });
    });
});

describe("getReviewsOfCards", () => {
    // Real AnkiConnect (6, Anki 25.09) answers [] for card ids sent as strings, with no error: the history would look
    // empty, so an answer given in both places would be sent twice and FSRS would lose the last review
    test("is always called with numeric card ids, when sending and when pulling", async () => {
        const fake = ankiForBasic();
        const { client, linked } = await linkedBasic(fake);
        await sendReviews(client, [entry(1000, "aaa111"), entry(2000, "bbb222")], linked, {
            lastSentReviewT: {},
        });
        await pullSchedules(client, linked, { scheduler: SchedulerKind.FSRS });
        const calls = fake.calls.filter((call) => call.action === "getReviewsOfCards");
        expect(calls).toHaveLength(2);
        for (const call of calls) {
            const ids = call.params.cards as unknown[];
            expect(ids.length).toBeGreaterThan(0);
            for (const id of ids) expect(typeof id).toBe("number");
        }
    });
});

describe("sendReviews: ticked decks and the order of the answers", () => {
    test("a temporarily unselected deck retains its fresh answers after a later answer advances the watermark", async () => {
        const fake = ankiForBasic();
        const { client, linked } = await linkedBasic(fake);
        const cards = await cardsOf(BASIC);
        const links = { g1: record("g1", 100), g2: record("g2", 200) };
        const waiting: DeviceReviewEntry[] = [];
        const entries = [entry(1000, "aaa111"), entry(2000, "bbb222")];
        const first = await sendReviews(
            client,
            entries,
            linked.filter((l) => l.card.guid === "g2"),
            {
                lastSentReviewT: {},
                refusedReviews: waiting,
                cards: cards.filter((c) => c.guid === "g2"),
                links,
                indexReady: true,
            },
        );
        expect(first.sent).toBe(1);
        const next = await sendReviews(client, entries, linked, {
            lastSentReviewT: first.lastT,
            refusedReviews: waiting,
            cards,
            links,
            indexReady: true,
        });
        expect(next.sent).toBe(1);
        expect(fake.answers.map((a) => a.cardId)).toEqual([2000, 1000]);
    });

    test("a delayed phone answer is replayed before a newer desktop retry for the same card", async () => {
        const fake = ankiForBasic();
        const { client, linked } = await linkedBasic(fake);
        const waiting = [entry(2000, "aaa111", 4, 4000, "mac")];
        const result = await sendReviews(
            client,
            [entry(1000, "aaa111", 1, 4000, "phone")],
            linked,
            {
                lastSentReviewT: { mac: 2000 },
                refusedReviews: waiting,
            },
        );
        expect(result.sent).toBe(2);
        expect(fake.answers.map((a) => a.ease)).toEqual([1, 4]);
    });
});

describe("sendReviews: answers of cards that are never sent, and of copies", () => {
    test("skipIds: a card of a linked file that is not synced gets nothing queued", async () => {
        const fake = ankiForBasic();
        const client = new AnkiConnect("http://fake", fake.request);
        const waiting: { device: string; entry: ReviewLogEntry }[] = [];
        const result = await sendReviews(client, [entry(1000, "occ111")], [], {
            lastSentReviewT: {},
            refusedReviews: waiting,
            cards: await cardsOf(BASIC),
            links: { g1: record("g1", 100) },
            cardIds: {},
            skipIds: new Set(["occ111"]),
            indexReady: true,
        });
        expect(waiting).toEqual([]);
        expect(result).toMatchObject({ sent: 0, held: [] });
    });

    test("an entry that waited while its id was unique is sent to the original once a copy's id is fixed", async () => {
        const fake = ankiForBasic();
        fake.addFakeNote({ noteId: 300, fields: { "FS id": "g3" }, cards: [3000] });
        fake.addFakeCard({ cardId: 3000, note: 300, type: 2, queue: 2, due: 1003, interval: 4 });
        const client = new AnkiConnect("http://fake", fake.request);
        const links = { g1: record("g1", 100), g3: record("g3", 300) };
        const text = (copyId: string | null) =>
            [
                "#flashcards/S",
                "",
                "hola::hello",
                "<!--SR:!2026-12-10,4,250,id=aaa111-->",
                "<!--anki:g1-->",
                ...(copyId === null
                    ? []
                    : [
                          "",
                          "hola::hello copy",
                          `<!--SR:!2026-12-10,4,250,id=${copyId}-->`,
                          "<!--anki:g3-->",
                      ]),
                "",
            ].join("\n");
        const waiting = [{ device: "mac", entry: entry(1000, "aaa111").entry }];
        const run = async (copyId: string | null, lastT: Record<string, number>) => {
            const cards = await cardsOf(text(copyId));
            return sendReviews(client, [], (await linkSegments(client, cards, links)).linked, {
                lastSentReviewT: lastT,
                refusedReviews: waiting,
                cards,
                links,
            });
        };
        await run("aaa111", { mac: 1000 }); // the copy exists, the ids are the same
        expect(waiting).toHaveLength(1);
        const fixed = await run("ccc333", { mac: 1000 });
        expect(fixed).toMatchObject({ sent: 1, ambiguous: 0 });
        expect(fake.answers.map((a) => a.cardId)).toEqual([1000]);
    });

    test("waiting answers of a card whose link record is gone are dropped at once and counted", async () => {
        const fake = ankiForBasic();
        const client = new AnkiConnect("http://fake", fake.request);
        const waiting = [{ device: "mac", entry: entry(1000, "aaa111").entry }];
        const result = await sendReviews(client, [], [], {
            lastSentReviewT: { mac: 1000 },
            refusedReviews: waiting,
            cards: [],
            links: {},
            cardIds: { aaa111: "g1" },
            indexReady: true,
        });
        expect(result).toMatchObject({ unlinked: 1, expired: 0 });
        expect(waiting).toEqual([]);
    });

    test("a new answer for a card whose link record is gone is counted once and the watermark moves", async () => {
        const fake = ankiForBasic();
        const client = new AnkiConnect("http://fake", fake.request);
        const options = {
            refusedReviews: [] as { device: string; entry: ReviewLogEntry }[],
            cards: [] as LinkedCard[],
            links: {},
            cardIds: { aaa111: "g1" },
            indexReady: true,
        };
        const first = await sendReviews(client, [entry(1000, "aaa111")], [], {
            lastSentReviewT: {},
            ...options,
        });
        expect(first).toMatchObject({ sent: 0, unlinked: 1, lastT: { mac: 1000 } });
        const second = await sendReviews(client, [entry(1000, "aaa111")], [], {
            lastSentReviewT: first.lastT,
            ...options,
        });
        expect(second.unlinked).toBe(0);
    });
});
