import { Card } from "src/data/data-structures/card/flashcard";
import type { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import { cloneDefaultSettings, upgradeSettings } from "src/data/settings-model";
import { CardDueDateHistogram } from "src/scheduling/due-histogram";
import { FsrsScheduler } from "src/scheduling/fsrs/fsrs-scheduler";
import { calibrationOf, fsrs7Interval, modelRetention } from "src/scheduling/fsrs7/calibration";
import { calibrateFsrs7 } from "src/scheduling/fsrs7/fit-calibration";
import { Fsrs7Engine } from "src/scheduling/fsrs7/fsrs7-engine";
import { Fsrs7Scheduler } from "src/scheduling/fsrs7/fsrs7-scheduler";
import { createCardRisk } from "src/scheduling/review/review-order";
import { FsrsState } from "src/scheduling/schedule/fsrs-state";
import { ReviewResponse } from "src/scheduling/schedule/review-item";
import { freshInstallSettings, resetSettingsInPlace } from "src/settings/fresh-defaults";
import { estimateDailyReviews } from "src/settings/workload";
import { retrievability } from "src/stats/cards";
import { toStatsCard } from "src/ui/statistics-view/stats-data";
import { moment } from "src/utils/moment-en";
import { CommentParser } from "src/utils/schedule-comment";

const DAY = 86_400_000;
const START = Date.UTC(2025, 2, 1);

/** Each card has a first answer and one opportunity to test recall, five days later. */
function reviews(trainingMisses = 20, laterMisses = 20, cards = 500): ReviewLogEntry[] {
    const entries: ReviewLogEntry[] = [];
    for (let i = 0; i < cards; i++) {
        const t = START + i * 60000;
        const first: ReviewLogEntry = {
            c: "card-" + i,
            t,
            r: 3,
            k: 0,
            n: 1,
            dk: "Stats",
            f: "study.md",
            ms: 1000,
            ivl: 5,
            li: 0,
        };
        entries.push(first);
        const misses = i < 400 ? trainingMisses : laterMisses;
        entries.push({
            ...first,
            t: t + 5 * DAY,
            k: 1,
            li: 5,
            n: undefined,
            r: i % 100 < misses ? 1 : 3,
        });
    }
    return entries;
}

describe("FSRS-7 calibration", () => {
    test("the latest fifth can veto the proposal but cannot change the fit", async () => {
        const stable = await calibrateFsrs7(reviews().reverse());
        const shifted = await calibrateFsrs7(reviews(20, 5));
        expect(stable).toMatchObject({
            status: "tested",
            training: 400,
            heldOut: 100,
            candidate: 1.15,
            recommended: true,
        });
        expect(shifted).toMatchObject({ status: "tested", candidate: 1.15, recommended: false });
        expect(await calibrateFsrs7(reviews(), 1.15)).toMatchObject({
            status: "tested",
            candidate: 1.15,
            recommended: false,
        });
    });

    test("the base prediction used to measure later log loss is made before each answer", async () => {
        const result = await calibrateFsrs7(reviews(5, 5));
        if (result?.status !== "tested") throw new Error("Expected a validation result");
        const engine = new Fsrs7Engine(cloneDefaultSettings());
        const first = engine.replay([{ t: START, rating: 3 }]);
        const p = engine.recall(first.memory, 5);
        expect(result.defaultLoss).toBeCloseTo(-0.95 * Math.log(p) - 0.05 * Math.log1p(-p), 10);
        expect(result.candidate).toBe(0.85);
        expect(result.recommended).toBe(true);
    });

    test("small, uniform or simultaneous samples cannot change scheduling", async () => {
        expect(await calibrateFsrs7(reviews(20, 20, 399))).toEqual({
            status: "sparse",
            count: 399,
        });
        expect(await calibrateFsrs7(reviews(20, 0))).toMatchObject({ status: "unbalanced" });
        const simultaneous = reviews().map((entry) => ({
            ...entry,
            t: entry.k === 0 ? START : START + 5 * DAY,
        }));
        expect(await calibrateFsrs7(simultaneous)).toMatchObject({ status: "unbalanced" });
    });

    test("a learning step contributes memory, not a test case; ignored and incomplete answers are excluded", async () => {
        const [initial, later] = reviews();
        const entries: ReviewLogEntry[] = [
            initial,
            { ...initial, t: START + 600000 },
            { ...later, k: 3 },
            { ...later, c: "missing" },
            { ...later, r: 0, k: 4, s: 10 },
            later,
        ];
        expect(await calibrateFsrs7(entries)).toEqual({ status: "sparse", count: 1 });
        expect(
            await calibrateFsrs7([...entries, { ...later, t: START + 6 * DAY, k: 4, r: 0, s: 0 }]),
        ).toEqual({ status: "sparse", count: 0 });
    });

    test("an optimizer closed mid-replay stops without a result", async () => {
        const keepRunning = jest.fn(() => Promise.resolve(false));
        expect(await calibrateFsrs7(reviews(20, 20, 1100), 1, keepRunning)).toBeNull();
        expect(keepRunning).toHaveBeenCalledTimes(1);
    });

    test("stored factors are opt-in, bounded, reversible and ignored when invalid", () => {
        const settings = freshInstallSettings();
        expect(settings.fsrs7Calibration).toBeUndefined();
        settings.fsrs7Calibration = 1.1;
        upgradeSettings(settings);
        expect(settings.fsrs7Calibration).toBe(1.1);
        expect(resetSettingsInPlace(settings)).toEqual(["fsrs7Calibration"]);
        expect(settings.fsrs7Calibration).toBeUndefined();
        for (const invalid of [0, 1, 1.153, Infinity, NaN, -5]) {
            settings.fsrs7Calibration = invalid;
            expect(calibrationOf(invalid)).toBe(1);
            upgradeSettings(settings);
            expect(settings.fsrs7Calibration).toBeUndefined();
        }
    });

    test("the fitted curve changes intervals, not the base traces or learning steps", () => {
        const makeEngine = (factor: number) =>
            new Fsrs7Engine({ ...cloneDefaultSettings(), fsrs7Calibration: factor });
        const answer = (engine: Fsrs7Engine) =>
            engine.answers(engine.newCard(new Date(START)), new Date(START), "card");
        const defaultAnswers = answer(makeEngine(1));
        const sooner = answer(makeEngine(1.15));
        const later = answer(makeEngine(0.85));
        expect(sooner[3].due).toEqual(defaultAnswers[3].due);
        expect(sooner[4].intervalDays).toBeLessThan(defaultAnswers[4].intervalDays);
        expect(later[4].intervalDays).toBeGreaterThan(defaultAnswers[4].intervalDays);
        expect(later[4].memory).toEqual(defaultAnswers[4].memory);
        const mixed = [
            ...Array.from({ length: 10 }, () => 10),
            ...Array.from({ length: 10 }, () => sooner[4].memory),
        ];
        expect(estimateDailyReviews(mixed, 0.9, null, 36500, 1.15)).toBeCloseTo(
            1 + 10 / sooner[4].intervalDays,
            8,
        );
        expect(estimateDailyReviews(mixed, 0.9, null, 36500, 0.85)).toBeCloseTo(
            1 + 10 / later[4].intervalDays,
            8,
        );
        expect(modelRetention(0.9, 1.15) ** 1.15).toBeCloseTo(0.9, 10);
    });

    test("a shorter local forecast preserves the base model’s 90% interval", () => {
        const memory = { stability: 10, stabilityFast: 3, difficulty: 5 };
        const engine = new Fsrs7Engine({ ...freshInstallSettings(), fsrs7Calibration: 1.15 });
        const forecast = fsrs7Interval(memory, 0.9, 1.15);
        expect(forecast).toBeCloseTo(8.8230982, 6);
        expect(engine.recall(memory, forecast)).toBeCloseTo(0.9, 9);
        expect(engine.s90(memory)).toBeCloseTo(12.24498374, 6);
    });

    test.each([0.85, 1.15])(
        "answers and replay preserve FSRS-6 stability and the f7 token at exponent %p",
        (factor) => {
            const settings = {
                ...freshInstallSettings(),
                fsrsEnableFuzz: false,
                fsrsLoadBalance: false,
            };
            const scheduler = new Fsrs7Scheduler({ ...settings, fsrs7Calibration: factor });
            const answer = (s: Fsrs7Scheduler) =>
                s.scheduleNew(
                    ReviewResponse.Easy,
                    moment(START),
                    new CardDueDateHistogram(),
                    "card.md",
                );
            const baseline = answer(new Fsrs7Scheduler(settings));
            const adjusted = answer(scheduler);
            expect(adjusted.interval).not.toEqual(baseline.interval);
            const saved = adjusted.formatScheduleAsComment();
            const restored = CommentParser.parseMultiScheduleComment(saved)[0] as FsrsState;
            expect(restored.stability).toEqual(baseline.stability);
            // Hold the first due date fixed when comparing the next FSRS-6 answer.
            const fsrs6 = new FsrsScheduler({ ...settings, fsrsVersion: 6 });
            const nextGood = (card: FsrsState) =>
                fsrs6.schedule(
                    card,
                    ReviewResponse.Good,
                    restored.dueDate.clone(),
                    new CardDueDateHistogram(),
                ).interval;
            const control = CommentParser.parseMultiScheduleComment(saved)[0] as FsrsState;
            control.stability = baseline.stability;
            expect(nextGood(restored)).toEqual(nextGood(control));
            expect(restored.fsrs7).toEqual(baseline.fsrs7);
            expect(saved.split(",f7=")[1]).toEqual(
                baseline.formatScheduleAsComment().split(",f7=")[1],
            );
            const replayed = scheduler.fromHistory(baseline, [{ t: START, rating: 4 }]);
            expect(replayed.formatScheduleAsComment()).toEqual(baseline.formatScheduleAsComment());
        },
    );

    test.each([1, 0.85, 1.15])(
        "statistics, risk order and the engine agree at exponent %p",
        (factor) => {
            const settings = { ...freshInstallSettings(), fsrs7Calibration: factor };
            const engine = new Fsrs7Engine(settings);
            const memory = engine.replay([
                { t: START, rating: 3 },
                { t: START + DAY, rating: 1 },
            ]).memory;
            const s90 = engine.s90(memory);
            const scheduleInfo = new FsrsState(
                moment(START + 5 * DAY),
                5,
                memory.difficulty,
                s90,
                2,
                2,
                1,
                0,
                moment(START + DAY),
                { stability: memory.stability, stabilityFast: memory.stabilityFast },
            );
            const card = new Card({ front: "question", back: "answer", scheduleInfo });
            const stats = toStatsCard(card, ["Stats"], "2025-03-02", factor);
            for (const days of [0.2, 1, 15]) {
                const now = START + DAY + days * DAY;
                expect(retrievability(stats, now, [])).toBeCloseTo(engine.recall(memory, days), 10);
                expect(createCardRisk(settings, now)(card)).toBeCloseTo(
                    engine.recall(memory, days),
                    10,
                );
            }
            expect(s90).toBeCloseTo(fsrs7Interval(memory, 0.9), 6);
            expect(engine.recall(memory, s90)).toBeCloseTo(0.9 ** factor, 6);
            expect(engine.recall(memory, fsrs7Interval(memory, 0.9, factor))).toBeCloseTo(0.9, 6);
        },
    );
});
