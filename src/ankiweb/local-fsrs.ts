/**
 * FSRS as Anki runs it when a card is answered: the memory state (stability, difficulty) after each rating, and the
 * interval that state gives at the desired retention. Written from the FSRS model's published formulas (FSRS-6, with
 * FSRS-4.5 and FSRS-5 parameters filled in the way the FSRS library does), in 32-bit floats as Anki computes them.
 */

const f = Math.fround;

const S_MIN = 0.001;
const S_MAX = 36500;
const D_MIN = 1;
const D_MAX = 10;
const INIT_S_MAX = 100;
const FSRS5_DEFAULT_DECAY = 0.5;

/** FSRS-6's default parameters, used when a preset has none. */
export const FSRS6_DEFAULT_PARAMS = [
    0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
    0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
].map(f);

export interface MemoryState {
    stability: number;
    difficulty: number;
}

export interface FsrsItemState {
    memory: MemoryState;
    /** In days, not rounded. */
    interval: number;
}

export type FsrsNextStates = Record<"again" | "hard" | "good" | "easy", FsrsItemState>;

const clamp = (value: number, low: number, high: number): number =>
    Math.min(Math.max(value, low), high);
const exp = (x: number) => f(Math.exp(x));
const ln = (x: number) => f(Math.log(x));
const pow = (x: number, y: number) => f(Math.pow(x, y));

/** The decay Anki records on a card for a preset's parameters. */
export function decayOf(params: number[]): number {
    if (params.length === 0) return FSRS6_DEFAULT_PARAMS[20];
    return params.length < 21 ? FSRS5_DEFAULT_DECAY : f(params[20]);
}

/**
 * A preset's parameters as 21 FSRS-6 parameters, kept within the model's bounds. Null when they cannot be used (a
 * count FSRS never had, or a value that is not a number).
 */
export function fullParams(params: number[]): number[] | null {
    let w: number[];
    if (params.length === 0) w = [...FSRS6_DEFAULT_PARAMS];
    else if (params.length === 17) {
        w = params.map(f);
        w[4] = f(w[5] * 2 + w[4]);
        w[5] = f(ln(f(w[5] * 3 + 1)) / 3);
        w[6] = f(w[6] + 0.5);
        w.push(0, 0, 0, FSRS5_DEFAULT_DECAY);
    } else if (params.length === 19) w = [...params.map(f), 0, FSRS5_DEFAULT_DECAY];
    else if (params.length === 21) w = params.map(f);
    else return null;
    if (w.some((value) => !Number.isFinite(value))) return null;
    // One relearning step, no short-term floor: the bounds the FSRS library applies when Anki schedules
    const bounds: [number, number][] = [
        [S_MIN, INIT_S_MAX],
        [S_MIN, INIT_S_MAX],
        [S_MIN, INIT_S_MAX],
        [S_MIN, INIT_S_MAX],
        [D_MIN, D_MAX],
        [0.001, 4],
        [0.001, 4],
        [0.001, 0.75],
        [0, 4.5],
        [0, 0.8],
        [0.001, 3.5],
        [0.001, 5],
        [0.001, 0.25],
        [0.001, 0.9],
        [0, 4],
        [0, 1],
        [1, 6],
        [0, 2],
        [0, 2],
        [0, 0.8],
        [0.1, 0.8],
    ];
    return w.map((value, index) => f(clamp(value, f(bounds[index][0]), f(bounds[index][1]))));
}

function curveFactor(w: number[]): number {
    const decay = f(-w[20]);
    return f(exp(f(ln(f(0.9)) / decay)) - 1);
}

function retrievability(w: number[], days: number, stability: number): number {
    return pow(f(f(f(days / stability) * curveFactor(w)) + 1), f(-w[20]));
}

/** Days until recall falls to `desiredRetention`, for a stability. */
export function intervalFor(w: number[], stability: number, desiredRetention: number): number {
    const decay = f(-w[20]);
    return f(f(stability / curveFactor(w)) * f(pow(f(desiredRetention), f(1 / decay)) - 1));
}

const initStability = (w: number[], rating: number) => w[Math.min(Math.max(rating - 1, 0), 3)];
const initDifficulty = (w: number[], rating: number) =>
    f(f(w[4] - exp(f(w[5] * (rating - 1)))) + 1);

function step(
    w: number[],
    days: number,
    rating: number,
    state: MemoryState,
    nth: number,
): MemoryState {
    const lastS = clamp(state.stability, S_MIN, S_MAX);
    const lastD = clamp(state.difficulty, D_MIN, D_MAX);
    const r = retrievability(w, days, lastS);

    let newS: number;
    if (days === 0) {
        const sinc = f(exp(f(w[17] * f(f(rating - 3) + w[18]))) * pow(lastS, f(-w[19])));
        newS = f(lastS * (rating >= 2 ? Math.max(sinc, 1) : sinc));
    } else if (rating === 1) {
        const failed = f(
            f(f(w[11] * pow(lastD, f(-w[12]))) * f(pow(f(lastS + 1), w[13]) - 1)) *
                exp(f(f(1 - r) * w[14])),
        );
        newS = Math.min(failed, f(lastS / exp(f(w[17] * w[18]))));
    } else {
        const hardPenalty = rating === 2 ? w[15] : 1;
        const easyBonus = rating === 4 ? w[16] : 1;
        let grow = f(exp(w[8]) * f(11 - lastD));
        grow = f(grow * pow(lastS, f(-w[9])));
        grow = f(grow * f(exp(f(f(1 - r) * w[10])) - 1));
        grow = f(f(grow * hardPenalty) * easyBonus);
        newS = f(lastS * f(grow + 1));
    }

    const deltaD = f(f(-w[6]) * (rating - 3));
    const damped = f(f(f(10 - lastD) * deltaD) / 9);
    const nextD = f(lastD + damped);
    let newD = clamp(f(f(w[7] * f(initDifficulty(w, 4) - nextD)) + nextD), D_MIN, D_MAX);

    if (nth === 0 && state.stability === 0) {
        newS = initStability(w, rating);
        newD = clamp(initDifficulty(w, rating), D_MIN, D_MAX);
    }
    return { stability: clamp(newS, S_MIN, S_MAX), difficulty: newD };
}

/**
 * The memory state and interval after each rating, from the card's memory state (null for a card never reviewed)
 * and the whole days since its last review.
 */
export function fsrsNextStates(
    w: number[],
    memory: MemoryState | null,
    desiredRetention: number,
    daysElapsed: number,
): FsrsNextStates | null {
    const current = memory ?? { stability: 0, difficulty: 0 };
    const nth = memory ? 1 : 0;
    const states = [1, 2, 3, 4].map((rating) => {
        const next = step(w, daysElapsed, rating, current, nth);
        return { memory: next, interval: intervalFor(w, next.stability, desiredRetention) };
    });
    if (
        states.some(
            ({ memory: m }) => !Number.isFinite(m.stability) || !Number.isFinite(m.difficulty),
        )
    )
        return null;
    const [again, hard, good, easy] = states;
    return { again, hard, good, easy };
}

/** A 32-bit float written the way Anki writes it to JSON: its shortest form, after rounding to `places`. */
export function roundedForJson(value: number, places: number): number {
    const factor = 10 ** places;
    const rounded = f(Math.round(f(f(value) * factor)) / factor);
    for (let digits = 1; digits <= 9; digits++) {
        const candidate = Number(rounded.toPrecision(digits));
        if (f(candidate) === rounded) return candidate;
    }
    return rounded;
}
