/**
 * @jest-environment node
 *
 * The parts of the local scheduler that local-scheduler-anki.test.ts (against Anki itself) does not reach: the day
 * count across days and time zones, the fuzz, and the legacy JSON defaults.
 */
import {
    answerCard,
    dayTiming,
    deckOptionsFromJson,
    DEFAULT_DECK_OPTIONS,
    fuzzedInterval,
    fuzzOf,
} from "src/ankiweb/local-scheduler";

const HOUR = 3600;
const DAY = 86_400;
/** 2026-01-01T00:00:00Z */
const JAN_1 = 1_767_225_600;

describe("dayTiming", () => {
    it("starts the day at the rollover hour, in local time", () => {
        // Made at 05:00 UTC+3 on 1 January; the day starts at 04:00 local (01:00 UTC)
        const base = {
            crtSecs: JAN_1 + 2 * HOUR,
            rolloverHour: 4,
            creationOffset: -180,
            currentOffset: -180,
        };
        expect(dayTiming({ ...base, nowSecs: JAN_1 + 2 * DAY + 0.5 * HOUR })).toEqual({
            daysElapsed: 1,
            nextDayAt: JAN_1 + 2 * DAY + HOUR,
        });
        expect(dayTiming({ ...base, nowSecs: JAN_1 + 2 * DAY + HOUR })).toEqual({
            daysElapsed: 2,
            nextDayAt: JAN_1 + 3 * DAY + HOUR,
        });
    });

    it("counts days from the creation day in the creation time zone", () => {
        // Made in UTC on 1 January at 10:00, used now in UTC-8
        const timing = dayTiming({
            crtSecs: JAN_1 + 10 * HOUR,
            nowSecs: JAN_1 + 10 * DAY + 20 * HOUR,
            rolloverHour: 4,
            creationOffset: 0,
            currentOffset: 480,
        });
        // 11 January 12:00 local, past 04:00: day 10
        expect(timing).toEqual({ daysElapsed: 10, nextDayAt: JAN_1 + 11 * DAY + 12 * HOUR });
    });

    it("falls back to the older counts without a creation offset or rollover", () => {
        expect(
            dayTiming({
                crtSecs: JAN_1 + 4 * HOUR,
                nowSecs: JAN_1 + 3 * DAY + 5 * HOUR,
                rolloverHour: 4,
                creationOffset: null,
                currentOffset: 0,
            }),
        ).toEqual({ daysElapsed: 3, nextDayAt: JAN_1 + 4 * DAY + 4 * HOUR });
        expect(
            dayTiming({
                crtSecs: JAN_1,
                nowSecs: JAN_1 + 3 * DAY + 5 * HOUR,
                rolloverHour: null,
                creationOffset: null,
                currentOffset: 0,
            }),
        ).toEqual({ daysElapsed: 3, nextDayAt: JAN_1 + 4 * DAY });
    });
});

describe("fuzz", () => {
    it("keeps short intervals as they are and spreads longer ones within Anki's ranges", () => {
        expect(fuzzedInterval(2, 1, 36500, 0)).toBe(2);
        expect(fuzzedInterval(2, 1, 36500, 0.99)).toBe(2);
        // 10 days: ±(1 + 0.15 × 4.5 + 0.1 × 3) = ±1.975, so 8 to 12
        expect(fuzzedInterval(10, 1, 36500, 0)).toBe(8);
        expect(fuzzedInterval(10, 1, 36500, 0.999)).toBe(12);
        // 100 days: ±(1 + 0.675 + 1.3 + 4) = ±6.975, so 93 to 107
        expect(fuzzedInterval(100, 1, 36500, 0)).toBe(93);
        expect(fuzzedInterval(100, 1, 36500, 0.999)).toBe(107);
        // Never under the minimum or over the maximum
        expect(fuzzedInterval(100, 1, 95, 0.999)).toBe(95);
        expect(fuzzedInterval(10, 11, 36500, 0)).toBe(11);
    });

    it("draws the same fuzz for the same card and reps", () => {
        const values = Array.from({ length: 200 }, (_, reps) => fuzzOf(1_700_000_000_000, reps));
        for (const value of values) {
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThan(1);
        }
        expect(fuzzOf(1_700_000_000_000, 3)).toBe(values[3]);
        expect(new Set(values).size).toBeGreaterThan(190);
    });

    it("fuzzes a learning delay by at most a quarter, and five minutes", () => {
        const timing = { daysElapsed: 100, nextDayAt: 2_000_000_000 };
        const card = {
            id: 1,
            type: 0,
            queue: 0,
            due: 1,
            ivl: 0,
            factor: 0,
            reps: 0,
            lapses: 0,
            left: 0,
            data: "",
        };
        const nowMs = 1_900_000_000_000;
        const at = (fuzz: number, steps: number[]) =>
            answerCard({
                card,
                options: { ...DEFAULT_DECK_OPTIONS, learnSteps: steps },
                rating: 1,
                timing,
                nowMs,
                takenMs: 0,
                fuzz,
            }).card.due -
            nowMs / 1000;
        expect(at(0, [10])).toBe(600);
        expect(at(0.999, [10])).toBe(749);
        expect(at(0.999, [60])).toBe(3899);
    });
});

describe("answerCard", () => {
    it("keeps the card's data and adds where a new card stood and when it was answered", () => {
        const result = answerCard({
            card: {
                id: 5,
                type: 0,
                queue: 0,
                due: 42,
                ivl: 0,
                factor: 0,
                reps: 0,
                lapses: 0,
                left: 0,
                data: '{"cd":{"x":1}}',
            },
            options: DEFAULT_DECK_OPTIONS,
            rating: 3,
            timing: { daysElapsed: 3, nextDayAt: 1_900_100_000 },
            nowMs: 1_900_000_000_500,
            takenMs: 120_000,
            fuzz: null,
        });
        expect(JSON.parse(result.card.data)).toEqual({ cd: { x: 1 }, pos: 42, lrt: 1_900_000_000 });
        // Anki caps the time taken at the preset's limit (60 s by default)
        expect(result.revlog.time).toBe(60_000);
        expect(result.revlog.id).toBe(1_900_000_000_500);
    });
});

describe("deckOptionsFromJson", () => {
    it("uses Anki's defaults for what a preset leaves out", () => {
        expect(deckOptionsFromJson({})).toEqual({ ...DEFAULT_DECK_OPTIONS, leechSuspends: false });
        expect(
            deckOptionsFromJson({
                new: { delays: [3], ints: [2, 5], initialFactor: 2100 },
                lapse: { leechAction: 0, leechFails: 4 },
                maxTaken: 30,
            }),
        ).toMatchObject({
            learnSteps: [3],
            graduatingIntervalGood: 2,
            graduatingIntervalEasy: 5,
            initialEase: 2.1,
            leechSuspends: true,
            leechThreshold: 4,
            capAnswerTimeSecs: 30,
        });
    });
});
