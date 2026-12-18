import { FSRS7_DEFAULT_WEIGHTS, FSRS7_MODEL_BOUNDS, FSRS7Algorithm } from "ts-fsrs-6/models/fsrs-7";

import type { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import { calibrationOf, CALIBRATIONS } from "src/scheduling/fsrs7/calibration";
import type { Fsrs7Memory } from "src/scheduling/fsrs7/fsrs7-engine";
import { fsrs7Histories } from "src/scheduling/fsrs7/fsrs7-history";

export const MIN_CALIBRATION_REVIEWS = 400;
const DAY_MS = 86_400_000;

// Policy safeguards. The last fifth is for evaluation only. Never split simultaneous answers.
const MIN_TEST = 80;
const MIN_CARDS = 20;
const MIN_GAIN = 0.001;

interface Prediction {
    time: number;
    id: string;
    recall: number;
    passed: boolean;
}

export type CalibrationResult =
    | { status: "sparse" | "unbalanced"; count: number }
    | {
          status: "tested";
          training: number;
          heldOut: number;
          current: number;
          candidate: number;
          currentLoss: number;
          candidateLoss: number;
          defaultLoss: number;
          observed: number;
          currentMean: number;
          candidateMean: number;
          recommended: boolean;
      };

function loss(rows: readonly Prediction[], factor: number): number {
    let total = 0;
    for (const row of rows) {
        const p = Math.max(1e-7, Math.min(1 - 1e-7, row.recall ** factor));
        total -= row.passed ? Math.log(p) : Math.log1p(-p);
    }
    return total / rows.length;
}

function varied(rows: readonly Prediction[]): boolean {
    const misses = rows.filter((row) => !row.passed).length;
    return (
        misses >= 5 && rows.length - misses >= 5 && new Set(rows.map((r) => r.id)).size >= MIN_CARDS
    );
}

/**
 * Rebuild the two traces from each complete history. Predict before incorporating that answer,
 * using every intervening learning step, but only score answers at least 12 hours apart. This
 * avoids fitting long-term scheduling to repeated prompts in one learning session.
 *
 * The proposal is chosen once using earlier answers. It must beat the active setting and the
 * unadjusted model on later answers. The holdout measures historical predictions, not the
 * effect of actually changing intervals. No scheduling data is written here.
 */
export async function calibrateFsrs7(
    entries: readonly ReviewLogEntry[],
    active?: number,
    keepRunning?: () => Promise<boolean>,
): Promise<CalibrationResult | null> {
    const model = new FSRS7Algorithm(FSRS7_DEFAULT_WEIGHTS, FSRS7_MODEL_BOUNDS);
    const rows: Prediction[] = [];
    let processed = 0;
    for (const [id, history] of fsrs7Histories(entries)) {
        let memory: Fsrs7Memory | null = null;
        let previous = 0;
        for (const answer of history) {
            if (++processed % 2048 === 0 && keepRunning && !(await keepRunning())) return null;
            const days = memory === null ? 0 : (answer.t - previous) / DAY_MS;
            if (memory && days >= 0.5) {
                rows.push({
                    time: answer.t,
                    id,
                    recall: model.curve(days, memory).retrievability,
                    passed: answer.rating !== 1,
                });
            }
            memory = model.next_state(memory, days, answer.rating);
            previous = answer.t;
        }
    }
    const count = rows.length;
    if (count < MIN_CALIBRATION_REVIEWS) return { status: "sparse", count };
    rows.sort((a, b) => a.time - b.time);
    let split = Math.floor(count * 0.8);
    while (split && rows[split - 1].time === rows[split].time) split--;
    const train = rows.slice(0, split);
    const test = rows.slice(split);
    if (
        train.length < MIN_CALIBRATION_REVIEWS - MIN_TEST ||
        test.length < MIN_TEST ||
        !varied(train) ||
        !varied(test)
    )
        return { status: "unbalanced", count };

    const current = calibrationOf(active);
    let candidate = current;
    let best = loss(train, current);
    for (const factor of CALIBRATIONS) {
        const score = loss(train, factor);
        if (score < best) {
            candidate = factor;
            best = score;
        }
    }
    const currentLoss = loss(test, current);
    const candidateLoss = loss(test, candidate);
    const defaultLoss = loss(test, 1);
    return {
        status: "tested",
        training: train.length,
        heldOut: test.length,
        current,
        candidate,
        currentLoss,
        candidateLoss,
        defaultLoss,
        observed: test.filter((row) => row.passed).length / test.length,
        currentMean: test.reduce((sum, row) => sum + row.recall ** current, 0) / test.length,
        candidateMean: test.reduce((sum, row) => sum + row.recall ** candidate, 0) / test.length,
        recommended:
            currentLoss - candidateLoss >= MIN_GAIN &&
            (candidate === 1 || defaultLoss - candidateLoss >= MIN_GAIN),
    };
}
