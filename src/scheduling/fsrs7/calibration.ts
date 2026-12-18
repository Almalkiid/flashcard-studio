import { FSRS7_DEFAULT_WEIGHTS, FSRS7_MODEL_BOUNDS, FSRS7Algorithm } from "ts-fsrs-6/models/fsrs-7";

import type { Fsrs7Memory } from "src/scheduling/fsrs7/fsrs7-engine";

/**
 * A single local calibration of the default FSRS-7 curve. Only these modest adjustments are
 * offered. The raw memory traces and the model's updates remain compatible with other readers.
 */
export const CALIBRATIONS = [1, 0.95, 1.05, 0.9, 1.1, 0.85, 1.15] as const;

export function calibrationOf(value?: number): number {
    return CALIBRATIONS.find((candidate) => candidate === value) ?? 1;
}

/** A calibrated probability p^a reaches the user's target r when the model predicts r^(1/a). */
export function modelRetention(target: number, factor?: number): number {
    return target ** (1 / calibrationOf(factor));
}

const model = new FSRS7Algorithm(FSRS7_DEFAULT_WEIGHTS, FSRS7_MODEL_BOUNDS);

/** The unfuzzed target interval used in workload estimates, before daily caps and steps. */
export function fsrs7Interval(memory: Fsrs7Memory, retention: number, factor?: number): number {
    return model.next_interval(memory, modelRetention(retention, factor));
}

export function fsrs7Recall(memory: Fsrs7Memory, elapsedDays: number, factor?: number): number {
    return model.curve(elapsedDays, memory).retrievability ** calibrationOf(factor);
}
