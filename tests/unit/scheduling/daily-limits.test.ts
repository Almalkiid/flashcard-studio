import { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import { countToday, DailyLimits, monthsCovering } from "src/scheduling/daily-limits";

const base = { c: "a", ivl: 1, li: 0, ms: 1, dk: "", f: "" };
const DAY_START = new Date(2026, 9, 1, 4).getTime(); // the day starts at 04:00 on 1 October

function entry(overrides: Partial<ReviewLogEntry>): ReviewLogEntry {
    return { ...base, t: DAY_START, r: 3, k: 1, ...overrides };
}

describe("countToday", () => {
    test("counts new cards and reviews since the start of the day", () => {
        const entries = [
            entry({ t: DAY_START - 1, k: 0, n: 1 }), // yesterday
            entry({ t: DAY_START + 1, k: 0, n: 1 }), // new today
            entry({ t: DAY_START + 2, r: 1, k: 0 }), // a learning step, not a new card
            entry({ t: DAY_START + 3, c: "b", k: 1 }), // review
            entry({ t: DAY_START + 4, r: 0, k: 4 }), // manual reset, ignored
            entry({ t: DAY_START + 5, k: 3 }), // cram, ignored
            entry({ t: DAY_START + 6, k: 2 }), // relearning step, not counted as a review
        ];
        expect(countToday(entries, DAY_START)).toMatchObject({ newDone: 1, reviewsDone: 1 });
    });

    test("a card answered as a review twice today counts once (D2 #4)", () => {
        const entries = [
            entry({ t: DAY_START + 9, c: "x", r: 1, k: 1 }),
            entry({ t: DAY_START + 5, c: "x", r: 1, k: 1 }), // the logs of two devices need not be in order
            entry({ t: DAY_START + 7, c: "y", k: 1 }),
        ];
        const counts = countToday(entries, DAY_START);
        expect(counts).toMatchObject({ newDone: 0, reviewsDone: 2 });
        expect([...counts.reviewed]).toEqual([
            ["x", DAY_START + 5],
            ["y", DAY_START + 7],
        ]);
    });
    test("a review answer to a card introduced earlier today is a learning step, in whatever order the logs come", () => {
        const entries = [
            entry({ t: DAY_START + 5, c: "x", k: 1 }), // the repeat of x, from another device's log
            entry({ t: DAY_START + 1, c: "x", r: 1, k: 0, n: 1 }), // x is introduced and answered Again
            entry({ t: DAY_START + 2, c: "z", k: 1 }), // z is reviewed, then reset and introduced again
            entry({ t: DAY_START + 4, c: "z", k: 0, n: 1 }),
            entry({ t: DAY_START + 6, c: "z", k: 1 }),
        ];
        const counts = countToday(entries, DAY_START);
        expect(counts).toMatchObject({ newDone: 2, reviewsDone: 1 });
        expect([...counts.introduced]).toEqual([
            ["x", DAY_START + 1],
            ["z", DAY_START + 4],
        ]);
        expect([...counts.reviewed]).toEqual([["z", DAY_START + 2]]);
    });
});

describe("monthsCovering", () => {
    test("a day that starts in the previous month covers both months", () => {
        expect(
            monthsCovering(new Date(2026, 8, 30, 4).getTime(), new Date(2026, 9, 1, 2).getTime()),
        ).toEqual(["2026-09", "2026-10"]);
    });

    test("a day well inside one month covers one month", () => {
        const midMonth = new Date(2026, 9, 15, 4).getTime();
        expect(monthsCovering(midMonth, midMonth + 3600e3)).toEqual(["2026-10"]);
    });

    test("a day within a day of the start or the end of a month also covers the month next to it", () => {
        expect(monthsCovering(DAY_START, DAY_START + 3600e3)).toEqual(["2026-09", "2026-10"]);
        const lastDay = new Date(2026, 9, 31, 12).getTime();
        expect(monthsCovering(lastDay, lastDay + 3600e3)).toEqual(["2026-10", "2026-11"]);
    });

    test("a day that is the second to last of a month still reaches a writer 26 hours ahead", () => {
        const secondToLast = new Date(2026, 9, 30, 12).getTime();
        expect(monthsCovering(secondToLast, secondToLast + 3600e3)).toEqual(["2026-10", "2026-11"]);
    });
});

describe("DailyLimits", () => {
    test("remaining allowance goes down with record and back up with unrecord", () => {
        const limits = new DailyLimits(
            { dailyLimitsEnabled: true, newCardsPerDay: 2, reviewsPerDay: 1 },
            { newDone: 1, reviewsDone: 0 },
        );
        expect(limits.remainingNew()).toBe(1);
        expect(limits.remainingReviews()).toBe(1);

        const newAnswer = entry({ k: 0, n: 1 });
        const review = entry({ c: "b", k: 1 });
        limits.record(newAnswer);
        limits.record(review);
        expect(limits.remainingNew()).toBe(0);
        expect(limits.remainingReviews()).toBe(0);

        limits.unrecord(newAnswer);
        limits.unrecord(review);
        expect(limits.remainingNew()).toBe(1);
        expect(limits.remainingReviews()).toBe(1);
    });

    test("a card already counted as a review today does not spend the allowance again (D2 #4)", () => {
        const limits = new DailyLimits(
            { dailyLimitsEnabled: true, newCardsPerDay: 0, reviewsPerDay: 2 },
            { newDone: 0, reviewsDone: 0 },
        );
        const first = entry({ t: DAY_START + 1, c: "x", r: 1 });
        const again = entry({ t: DAY_START + 2, c: "x", r: 1 });
        expect(limits.countedToday("x")).toBe(false);
        limits.record(first);
        limits.record(again);
        expect(limits.remainingReviews()).toBe(1);
        expect(limits.countedToday("x")).toBe(true);

        // Undoing the repeat gives nothing back; undoing the first answer does
        limits.unrecord(again);
        expect(limits.remainingReviews()).toBe(1);
        limits.unrecord(first);
        expect(limits.remainingReviews()).toBe(2);
        expect(limits.countedToday("x")).toBe(false);
    });

    test("a card introduced today spends no review when it is answered again (D2 #4)", () => {
        const limits = new DailyLimits(
            { dailyLimitsEnabled: true, newCardsPerDay: 5, reviewsPerDay: 1 },
            { newDone: 0, reviewsDone: 0 },
        );
        // An SM-2 new card answered Again: its schedule is a review one, due today
        const introduced = entry({ t: DAY_START + 1, c: "x", r: 1, k: 0, n: 1 });
        const repeat = entry({ t: DAY_START + 2, c: "x", k: 1 });
        expect(limits.countedToday("x")).toBe(false);
        limits.record(introduced);
        expect(limits.countedToday("x")).toBe(true);
        limits.record(repeat);
        expect(limits.remainingReviews()).toBe(1);

        // Undoing the repeat gives nothing back; undoing the introduction forgets the card
        limits.unrecord(repeat);
        expect(limits.remainingReviews()).toBe(1);
        expect(limits.countedToday("x")).toBe(true);
        limits.unrecord(introduced);
        expect(limits.remainingNew()).toBe(5);
        expect(limits.countedToday("x")).toBe(false);

        // A later session reads the same from the log
        const fromLog = new DailyLimits(
            { dailyLimitsEnabled: true, newCardsPerDay: 5, reviewsPerDay: 1 },
            countToday([introduced, repeat], DAY_START),
        );
        expect(fromLog.countedToday("x")).toBe(true);
        expect(fromLog.remainingNew()).toBe(4);
        expect(fromLog.remainingReviews()).toBe(1);
    });

    test("cards counted earlier today, from the log, are known", () => {
        const counted = entry({ t: DAY_START + 1, c: "x" });
        const limits = new DailyLimits(
            { dailyLimitsEnabled: true, newCardsPerDay: 0, reviewsPerDay: 2 },
            countToday([counted], DAY_START),
        );
        expect(limits.remainingReviews()).toBe(1);
        limits.record(entry({ t: DAY_START + 2, c: "x" }));
        expect(limits.remainingReviews()).toBe(1);
        // An answer from an earlier session is undone by its time
        limits.unrecord(counted);
        expect(limits.remainingReviews()).toBe(2);
    });

    test("answers without a card id are each counted", () => {
        const limits = new DailyLimits(
            { dailyLimitsEnabled: true, newCardsPerDay: 0, reviewsPerDay: 3 },
            { newDone: 0, reviewsDone: 0 },
        );
        const one = entry({ c: "" });
        limits.record(one);
        limits.record(entry({ c: "" }));
        expect(limits.remainingReviews()).toBe(1);
        expect(limits.countedToday(null)).toBe(false);
        limits.unrecord(one);
        expect(limits.remainingReviews()).toBe(2);
    });

    test("remaining allowance never goes below zero", () => {
        const limits = new DailyLimits(
            { dailyLimitsEnabled: true, newCardsPerDay: 1, reviewsPerDay: 1 },
            { newDone: 5, reviewsDone: 5 },
        );
        expect(limits.remainingNew()).toBe(0);
        expect(limits.remainingReviews()).toBe(0);
    });

    test("disabled limits are unlimited", () => {
        const limits = new DailyLimits(
            { dailyLimitsEnabled: false, newCardsPerDay: 0, reviewsPerDay: 0 },
            { newDone: 5, reviewsDone: 5 },
        );
        expect(limits.remainingNew()).toBe(Infinity);
        expect(limits.remainingReviews()).toBe(Infinity);
    });
});
