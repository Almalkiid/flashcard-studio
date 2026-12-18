import { clamp, computeDecayFactor, default_w as defaultWeights } from "ts-fsrs";

import type { StudioSettings } from "src/data/settings-model";
import { t } from "src/lang/translate";
import {
    DEFAULT_RELEARNING_STEPS,
    parseFsrsSteps,
    parseFsrsWeights,
} from "src/scheduling/fsrs/fsrs-settings";
import { fsrs7Interval } from "src/scheduling/fsrs7/calibration";
import type { Fsrs7Memory } from "src/scheduling/fsrs7/fsrs7-engine";
import { RETENTION_MAX_PERCENT, RETENTION_MIN_PERCENT } from "src/settings/validators";

/** An FSRS-6 stability or the two traces and difficulty needed to forecast an FSRS-7 card. */
export type WorkloadMemory = number | Fsrs7Memory;

/** Fewer FSRS cards than this say too little about a collection to estimate its workload. */
export const MIN_CARDS_FOR_WORKLOAD = 20;

/** How far from the chosen retention, in percentage points, the text compares. */
const COMPARE_POINTS = 5;

/**
 * The reviews a day these cards settle at: each card comes back once per interval, and the interval ts-fsrs gives a
 * card of stability S at retention r is S × (r^(1/decay) − 1) / factor, rounded and kept between a day and the
 * maximum interval. FSRS-7 uses its own two-trace interval solver and any local calibration.
 *
 * @param weights - The 21 FSRS parameters in use, or null for the defaults.
 * @returns null when there are too few cards, or retention or the maximum interval cannot be used.
 */
export function estimateDailyReviews(
    stabilities: readonly WorkloadMemory[],
    retention: number,
    weights: readonly number[] | null,
    maximumInterval: number,
    calibration?: number,
): number | null {
    if (
        stabilities.length < MIN_CARDS_FOR_WORKLOAD ||
        !(retention > 0 && retention < 1) ||
        !(maximumInterval >= 1)
    )
        return null;
    const { decay, factor } = computeDecayFactor(weights ?? defaultWeights);
    const modifier = (Math.pow(retention, 1 / decay) - 1) / factor;
    let perDay = 0;
    for (const stability of stabilities) {
        const days =
            typeof stability === "number"
                ? stability * modifier
                : fsrs7Interval(stability, retention, calibration);
        const interval = Math.min(maximumInterval, Math.max(1, Math.round(days)));
        perDay += 1 / interval;
    }
    return perDay;
}

/** The number of cards in words: "1 card", "20 cards", "1,500 cards". */
export function cardsText(count: number): string {
    return count === 1 ? t("HOME_ONE_CARD") : t("HOME_CARDS", { count: count.toLocaleString() });
}

/** The settings the estimate depends on. */
export type WorkloadSettings = Pick<
    StudioSettings,
    | "fsrsDesiredRetention"
    | "fsrsWeights"
    | "fsrsRelearningSteps"
    | "maximumInterval"
    | "fsrs7Calibration"
>;

/**
 * One line on what the chosen retention costs in reviews a day, and what 5 points less and more would cost.
 * Parameters are read as the scheduler reads them, so text that is not parameters means the defaults.
 *
 * @param stabilities - The memory of every FSRS card in use.
 * @returns null when there is nothing to estimate yet.
 */
export function workloadText(
    stabilities: readonly WorkloadMemory[],
    settings: WorkloadSettings,
): string | null {
    const relearningSteps =
        parseFsrsSteps(settings.fsrsRelearningSteps) ?? DEFAULT_RELEARNING_STEPS;
    const { weights } = parseFsrsWeights(settings.fsrsWeights, relearningSteps.length);
    const reviewsAt = (retention: number) =>
        estimateDailyReviews(
            stabilities,
            retention,
            weights,
            settings.maximumInterval,
            settings.fsrs7Calibration,
        );

    const now = reviewsAt(settings.fsrsDesiredRetention);
    if (now === null) return null;

    const percent = Math.round(settings.fsrsDesiredRetention * 100);
    const lower = clamp(percent - COMPARE_POINTS, RETENTION_MIN_PERCENT, RETENTION_MAX_PERCENT);
    const higher = clamp(percent + COMPARE_POINTS, RETENTION_MIN_PERCENT, RETENTION_MAX_PERCENT);
    const compared: number[] = [];
    if (lower < percent) compared.push(lower);
    if (higher > percent) compared.push(higher);

    const sentences = compared.flatMap((target) => {
        const reviews = reviewsAt(target / 100);
        if (reviews === null) return [];
        const rounded = Math.round(reviews);
        return [
            rounded === 0
                ? t("SETTINGS_WORKLOAD_AT_LESS", { target })
                : t("SETTINGS_WORKLOAD_AT_ABOUT", { target, count: rounded }),
        ];
    });
    const main = Math.round(now);
    const cards = cardsText(stabilities.length);
    const reviewsADay =
        main === 0
            ? t("SETTINGS_WORKLOAD_LESS", { cards })
            : main === 1
              ? t("SETTINGS_WORKLOAD_ONE", { cards })
              : t("SETTINGS_WORKLOAD_MANY", { count: main, cards });
    return [reviewsADay, ...sentences].join(" ");
}
