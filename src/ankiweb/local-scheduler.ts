/**
 * Schedules an answer to a card of the local copy of the AnkiWeb collection the way Anki's own scheduler (v3, SM-2
 * mode) does: learning and relearning steps, graduating intervals, ease, the hard/good/easy multipliers, interval fuzz
 * and leeches. Written from Anki's documented behaviour and checked against Anki itself in the AnkiWeb tests; no code
 * of Anki's is copied. FSRS collections are not scheduled here yet.
 *
 * Everything here is pure: the caller reads the card and its deck options, and writes back the card and revlog row.
 */

const DAY_SECS = 86_400;
const INITIAL_EASE = 2.5;
const MINIMUM_EASE = 1.3;
const EASE_AGAIN_DELTA = -0.2;
const EASE_HARD_DELTA = -0.15;
const EASE_EASY_DELTA = 0.15;

/** Card types and queues, as Anki stores them. */
export const CARD_TYPE = { new: 0, learn: 1, review: 2, relearn: 3 } as const;
export const CARD_QUEUE = { suspended: -1, new: 0, learn: 1, review: 2, dayLearn: 3 } as const;
/** Revlog kinds. */
export const REVLOG_KIND = { learning: 0, review: 1, relearning: 2 } as const;

export type Rating = 1 | 2 | 3 | 4;

/** The deck options (preset) a card is scheduled with. Steps are in minutes, intervals in days. */
export interface DeckOptions {
    learnSteps: number[];
    relearnSteps: number[];
    initialEase: number;
    easyMultiplier: number;
    hardMultiplier: number;
    lapseMultiplier: number;
    intervalMultiplier: number;
    maximumReviewInterval: number;
    minimumLapseInterval: number;
    graduatingIntervalGood: number;
    graduatingIntervalEasy: number;
    leechSuspends: boolean;
    leechThreshold: number;
    capAnswerTimeSecs: number;
}

/** Anki's defaults for a new preset. */
export const DEFAULT_DECK_OPTIONS: DeckOptions = {
    learnSteps: [1, 10],
    relearnSteps: [10],
    initialEase: 2.5,
    easyMultiplier: 1.3,
    hardMultiplier: 1.2,
    lapseMultiplier: 0,
    intervalMultiplier: 1,
    maximumReviewInterval: 36500,
    minimumLapseInterval: 1,
    graduatingIntervalGood: 1,
    graduatingIntervalEasy: 4,
    leechSuspends: false,
    leechThreshold: 8,
    capAnswerTimeSecs: 60,
};

// Reading deck options
// --------------------------------------------------------------------

interface RawField {
    field: number;
    wire: number;
    value: number | Uint8Array;
}

/** All top-level fields of a protobuf message, fixed32 values kept as their bytes. */
function readFields(bytes: Uint8Array): RawField[] {
    const fields: RawField[] = [];
    let offset = 0;
    const varint = (): number | null => {
        let result = 0;
        let scale = 1;
        while (offset < bytes.length) {
            const byte = bytes[offset++];
            result += (byte & 0x7f) * scale;
            if ((byte & 0x80) === 0) return result;
            scale *= 128;
        }
        return null;
    };
    while (offset < bytes.length) {
        const tag = varint();
        if (tag === null) break;
        const field = Math.floor(tag / 8);
        const wire = tag % 8;
        if (wire === 0) {
            const value = varint();
            if (value === null) break;
            fields.push({ field, wire, value });
        } else if (wire === 2) {
            const length = varint();
            if (length === null || offset + length > bytes.length) break;
            fields.push({ field, wire, value: bytes.subarray(offset, offset + length) });
            offset += length;
        } else if (wire === 5) {
            if (offset + 4 > bytes.length) break;
            fields.push({ field, wire, value: bytes.subarray(offset, offset + 4) });
            offset += 4;
        } else if (wire === 1) {
            offset += 8;
        } else break;
    }
    return fields;
}

const float32 = (bytes: Uint8Array): number =>
    new DataView(bytes.buffer, bytes.byteOffset, 4).getFloat32(0, true);
/** Floats rounded to 6 significant digits, as Anki shows them (0.1 and not 0.10000000149). */
const tidy = (value: number): number => Number(value.toPrecision(6));

function floatsOf(fields: RawField[], field: number): number[] {
    const out: number[] = [];
    for (const item of fields) {
        if (item.field !== field || typeof item.value === "number") continue;
        if (item.wire === 5) out.push(tidy(float32(item.value)));
        else
            for (let at = 0; at + 4 <= item.value.length; at += 4)
                out.push(tidy(float32(item.value.subarray(at, at + 4))));
    }
    return out;
}

const floatOf = (fields: RawField[], field: number): number => floatsOf(fields, field)[0] ?? 0;
function uintOf(fields: RawField[], field: number): number {
    const found = fields.find((item) => item.field === field && typeof item.value === "number");
    return found === undefined ? 0 : (found.value as number);
}

/**
 * The options of a preset from the `config` column of Anki's `deck_config` table. Protobuf leaves out zero values,
 * so a missing field is 0, as Anki reads it.
 */
export function deckOptionsFromProto(config: Uint8Array): DeckOptions {
    const fields = readFields(config);
    return {
        learnSteps: floatsOf(fields, 1),
        relearnSteps: floatsOf(fields, 2),
        initialEase: floatOf(fields, 11),
        easyMultiplier: floatOf(fields, 12),
        hardMultiplier: floatOf(fields, 13),
        lapseMultiplier: floatOf(fields, 14),
        intervalMultiplier: floatOf(fields, 15),
        maximumReviewInterval: uintOf(fields, 16),
        minimumLapseInterval: uintOf(fields, 17),
        graduatingIntervalGood: uintOf(fields, 18),
        graduatingIntervalEasy: uintOf(fields, 19),
        leechSuspends: uintOf(fields, 21) === 0,
        leechThreshold: uintOf(fields, 22),
        capAnswerTimeSecs: uintOf(fields, 24),
    };
}

/** The preset id of a normal deck from the `kind` column of Anki's `decks` table, or null for a filtered deck. */
export function deckConfigIdOfDeckKind(kind: Uint8Array): number | null {
    const top = readFields(kind);
    const normal = top.find((item) => item.field === 1 && typeof item.value !== "number");
    if (normal === undefined) return null;
    return uintOf(readFields(normal.value as Uint8Array), 1) || 1;
}

const numberOr = (value: unknown, fallback: number): number =>
    typeof value === "number" && Number.isFinite(value) ? value : fallback;
const numbersOr = (value: unknown, fallback: number[]): number[] =>
    Array.isArray(value) && value.every((item) => typeof item === "number") ? value : fallback;

/** The options of a preset in Anki's legacy JSON form (as the sync sends it). */
export function deckOptionsFromJson(json: Record<string, unknown>): DeckOptions {
    const part = (key: string): Record<string, unknown> =>
        typeof json[key] === "object" && json[key] !== null
            ? (json[key] as Record<string, unknown>)
            : {};
    const fresh = part("new");
    const rev = part("rev");
    const lapse = part("lapse");
    const ints = numbersOr(fresh.ints, []);
    const [good, easy] = ints.length >= 2 ? ints : [1, 4];
    const d = DEFAULT_DECK_OPTIONS;
    return {
        learnSteps: numbersOr(fresh.delays, d.learnSteps),
        relearnSteps: numbersOr(lapse.delays, d.relearnSteps),
        initialEase: numberOr(fresh.initialFactor, d.initialEase * 1000) / 1000,
        easyMultiplier: numberOr(rev.ease4, d.easyMultiplier),
        hardMultiplier: numberOr(rev.hardFactor, d.hardMultiplier),
        lapseMultiplier: numberOr(lapse.mult, d.lapseMultiplier),
        intervalMultiplier: numberOr(rev.ivlFct, d.intervalMultiplier),
        maximumReviewInterval: numberOr(rev.maxIvl, d.maximumReviewInterval),
        minimumLapseInterval: numberOr(lapse.minInt, d.minimumLapseInterval),
        graduatingIntervalGood: good,
        graduatingIntervalEasy: easy,
        // Legacy JSON: 0 suspends, 1 tags only (the default)
        leechSuspends: numberOr(lapse.leechAction, 1) === 0,
        leechThreshold: numberOr(lapse.leechFails, d.leechThreshold),
        capAnswerTimeSecs: numberOr(json.maxTaken, d.capAnswerTimeSecs),
    };
}

// The day
// --------------------------------------------------------------------

export interface DayTiming {
    /** Anki's day number of today. */
    daysElapsed: number;
    /** When the next day starts, in seconds. */
    nextDayAt: number;
}

export interface TimingInput {
    /** The collection's creation time (`col.crt`), in seconds. */
    crtSecs: number;
    nowSecs: number;
    /** The hour the day starts at (`rollover` config), or null for the v1 scheduler. */
    rolloverHour: number | null;
    /** Minutes west of UTC when the collection was made (`creationOffset` config), if known. */
    creationOffset: number | null;
    /** Minutes west of UTC now (as `Date.getTimezoneOffset()`). */
    currentOffset: number;
}

const localDay = (secs: number, minutesWest: number): number =>
    Math.floor((secs - minutesWest * 60) / DAY_SECS);
/** The time, in seconds, at which the local day of `secs` reaches `hour`. */
const rolloverOf = (secs: number, minutesWest: number, hour: number): number =>
    localDay(secs, minutesWest) * DAY_SECS + hour * 3600 + minutesWest * 60;

/** Today's day number and the start of the next day, as Anki counts them. */
export function dayTiming(input: TimingInput): DayTiming {
    const { crtSecs, nowSecs, currentOffset } = input;
    if (input.rolloverHour === null) {
        const days = Math.floor((nowSecs - crtSecs) / DAY_SECS);
        return { daysElapsed: days, nextDayAt: crtSecs + (days + 1) * DAY_SECS };
    }
    const hour = Math.min(23, Math.max(0, input.rolloverHour));
    const rolloverToday = rolloverOf(nowSecs, currentOffset, hour);
    if (input.creationOffset === null) {
        const crtAtRollover = rolloverOf(crtSecs, currentOffset, hour);
        const days = Math.trunc((nowSecs - crtAtRollover) / DAY_SECS);
        const next = rolloverToday < nowSecs ? rolloverToday + DAY_SECS : rolloverToday;
        return { daysElapsed: Math.max(0, days), nextDayAt: next };
    }
    const passed = rolloverToday <= nowSecs;
    const days =
        localDay(nowSecs, currentOffset) -
        localDay(crtSecs, input.creationOffset) -
        (passed ? 0 : 1);
    return {
        daysElapsed: Math.max(0, days),
        nextDayAt: passed ? rolloverToday + DAY_SECS : rolloverToday,
    };
}

// States
// --------------------------------------------------------------------

interface LearnState {
    remaining: number;
    scheduledSecs: number;
}
interface ReviewState {
    scheduledDays: number;
    elapsedDays: number;
    ease: number;
    lapses: number;
    leeched: boolean;
}
type CardState =
    | { kind: "new"; position: number }
    | ({ kind: "learn" } & LearnState)
    | ({ kind: "review" } & ReviewState)
    | { kind: "relearn"; learn: LearnState; review: ReviewState };

/** Anki's learning (or relearning) steps, in minutes. */
class Steps {
    constructor(private readonly minutes: number[]) {}

    get length(): number {
        return this.minutes.length;
    }

    private secsAt(index: number): number | undefined {
        const step = this.minutes[index];
        return step === undefined ? undefined : Math.trunc(step * 60);
    }

    /** The index of the current step from Anki's `left` (old collections add today's count × 1000). */
    private index(remaining: number): number {
        const total = this.minutes.length;
        return Math.min(Math.max(0, total - (remaining % 1000)), Math.max(0, total - 1));
    }

    again(): number | undefined {
        return this.secsAt(0);
    }

    hard(remaining: number): number | undefined {
        const index = this.index(remaining);
        const current = this.secsAt(index) ?? this.secsAt(0);
        if (current === undefined) return undefined;
        if (index !== 0) return current;
        const next = this.secsAt(1);
        const secs =
            next !== undefined
                ? Math.trunc((current + next) / 2)
                : Math.min(Math.trunc((current * 3) / 2), current + DAY_SECS);
        return secs > DAY_SECS ? Math.round(secs / DAY_SECS) * DAY_SECS : secs;
    }

    good(remaining: number): number | undefined {
        return this.secsAt(this.index(remaining) + 1);
    }

    current(remaining: number): number {
        return this.secsAt(this.index(remaining)) ?? 0;
    }

    remainingForGood(remaining: number): number {
        return Math.max(0, this.minutes.length - (this.index(remaining) + 1));
    }
}

interface Context {
    options: DeckOptions;
    steps: Steps;
    relearnSteps: Steps;
    /** In [0, 1): where in the fuzz range an interval lands; null for no fuzz. */
    fuzz: number | null;
}

function minMax(ctx: Context, minimum: number): [number, number] {
    const maximum = Math.max(1, ctx.options.maximumReviewInterval);
    return [Math.min(Math.max(minimum, 1), maximum), maximum];
}

/** How far around an interval of `days` the fuzz may move it. */
function fuzzDelta(days: number): number {
    if (days < 2.5) return 0;
    const ranges: [number, number, number][] = [
        [2.5, 7, 0.15],
        [7, 20, 0.1],
        [20, Infinity, 0.05],
    ];
    return ranges.reduce(
        (delta, [start, end, factor]) => delta + factor * Math.max(0, Math.min(days, end) - start),
        1,
    );
}

/** Anki's interval fuzz: a whole number of days near `days`, within [minimum, maximum]. */
export function fuzzedInterval(
    days: number,
    minimum: number,
    maximum: number,
    fuzz: number | null,
): number {
    const min = Math.min(minimum, maximum);
    if (fuzz === null) return Math.min(Math.max(Math.round(days), min), maximum);
    const clamped = Math.min(Math.max(days, min), maximum);
    const delta = fuzzDelta(clamped);
    const clampDay = (value: number) => Math.min(Math.max(value, min), maximum);
    const lower = clampDay(Math.round(clamped - delta));
    let upper = clampDay(Math.round(clamped + delta));
    if (upper === lower && upper > 2 && upper < maximum) upper = lower + 1;
    return Math.floor(lower + fuzz * (1 + upper - lower));
}

function reviewFuzz(ctx: Context, days: number, minimum: number, maximum: number): number {
    return fuzzedInterval(days, minimum, maximum, ctx.fuzz);
}

function constrainPassing(ctx: Context, days: number, minimum: number): number {
    const [min, max] = minMax(ctx, minimum);
    return reviewFuzz(ctx, days * ctx.options.intervalMultiplier, min, max);
}

function leechThresholdMet(lapses: number, threshold: number): boolean {
    if (threshold <= 0) return false;
    const half = Math.max(1, Math.ceil(threshold / 2));
    return lapses >= threshold && (lapses - threshold) % half === 0;
}

function graduate(ctx: Context, days: number): CardState {
    const [min, max] = minMax(ctx, 1);
    return {
        kind: "review",
        scheduledDays: reviewFuzz(ctx, days, min, max),
        elapsedDays: 0,
        ease: ctx.options.initialEase,
        lapses: 0,
        leeched: false,
    };
}

function answerLearning(state: LearnState, rating: Rating, ctx: Context): CardState {
    const { steps, options } = ctx;
    if (rating === 1) {
        const delay = steps.again();
        return delay === undefined
            ? graduate(ctx, Math.max(1, Math.round(options.graduatingIntervalGood)))
            : { kind: "learn", remaining: steps.length, scheduledSecs: delay };
    }
    if (rating === 2) {
        const delay = steps.hard(state.remaining);
        return delay === undefined
            ? graduate(ctx, Math.max(1, Math.round(options.graduatingIntervalGood)))
            : { kind: "learn", remaining: state.remaining, scheduledSecs: delay };
    }
    if (rating === 3) {
        const delay = steps.good(state.remaining);
        return delay === undefined
            ? graduate(ctx, Math.max(1, Math.round(options.graduatingIntervalGood)))
            : {
                  kind: "learn",
                  remaining: steps.remainingForGood(state.remaining),
                  scheduledSecs: delay,
              };
    }
    return graduate(ctx, options.graduatingIntervalEasy);
}

function answerReview(state: ReviewState, rating: Rating, ctx: Context): CardState {
    const { options } = ctx;
    if (rating === 1) {
        const lapses = state.lapses + 1;
        const [min, max] = minMax(ctx, options.minimumLapseInterval);
        const days = reviewFuzz(
            ctx,
            Math.max(state.scheduledDays, 1) * options.lapseMultiplier,
            min,
            max,
        );
        const review: ReviewState = {
            scheduledDays: Math.max(1, Math.round(days)),
            elapsedDays: 0,
            ease: Math.max(MINIMUM_EASE, state.ease + EASE_AGAIN_DELTA),
            lapses,
            leeched: leechThresholdMet(lapses, options.leechThreshold),
        };
        const delay = ctx.relearnSteps.again();
        return delay === undefined
            ? { kind: "review", ...review }
            : {
                  kind: "relearn",
                  learn: { remaining: ctx.relearnSteps.length, scheduledSecs: delay },
                  review,
              };
    }
    // Answers in a normal deck are never early: Anki counts a card shown before its day as due today.
    const current = Math.max(state.scheduledDays, 1);
    const late = Math.max(0, state.elapsedDays - state.scheduledDays);
    const hardFactor = options.hardMultiplier;
    const hard = constrainPassing(
        ctx,
        current * hardFactor,
        hardFactor <= 1 ? 0 : state.scheduledDays + 1,
    );
    const passed = (scheduledDays: number, ease: number): CardState => ({
        kind: "review",
        ...state,
        scheduledDays,
        elapsedDays: 0,
        ease,
        leeched: false,
    });
    if (rating === 2) return passed(hard, Math.max(MINIMUM_EASE, state.ease + EASE_HARD_DELTA));
    const good = constrainPassing(
        ctx,
        (current + late / 2) * state.ease,
        hardFactor <= 1 ? state.scheduledDays + 1 : hard + 1,
    );
    if (rating === 3) return passed(good, state.ease);
    const easy = constrainPassing(
        ctx,
        (current + late) * state.ease * options.easyMultiplier,
        good + 1,
    );
    return passed(easy, state.ease + EASE_EASY_DELTA);
}

function answerRelearning(
    state: { learn: LearnState; review: ReviewState },
    rating: Rating,
    ctx: Context,
): CardState {
    const steps = ctx.relearnSteps;
    const review: ReviewState = { ...state.review, elapsedDays: 0, leeched: false };
    const back: CardState = { kind: "review", ...state.review, leeched: false };
    if (rating === 1) {
        const delay = steps.again();
        if (delay === undefined) return back;
        const [min, max] = minMax(ctx, ctx.options.minimumLapseInterval);
        const days = reviewFuzz(
            ctx,
            Math.max(state.review.scheduledDays, 1) * ctx.options.lapseMultiplier,
            min,
            max,
        );
        return {
            kind: "relearn",
            learn: { remaining: steps.length, scheduledSecs: delay },
            review: { ...review, scheduledDays: Math.max(1, Math.round(days)) },
        };
    }
    if (rating === 2) {
        const delay = steps.hard(state.learn.remaining);
        return delay === undefined
            ? back
            : {
                  kind: "relearn",
                  learn: { remaining: state.learn.remaining, scheduledSecs: delay },
                  review,
              };
    }
    if (rating === 3) {
        const delay = steps.good(state.learn.remaining);
        return delay === undefined
            ? back
            : {
                  kind: "relearn",
                  learn: {
                      remaining: steps.remainingForGood(state.learn.remaining),
                      scheduledSecs: delay,
                  },
                  review,
              };
    }
    return { kind: "review", ...review, scheduledDays: state.review.scheduledDays + 1 };
}

function nextState(current: CardState, rating: Rating, ctx: Context): CardState {
    switch (current.kind) {
        case "new":
            return answerLearning({ remaining: ctx.steps.length, scheduledSecs: 0 }, rating, ctx);
        case "learn":
            return answerLearning(current, rating, ctx);
        case "review":
            return answerReview(current, rating, ctx);
        case "relearn":
            return answerRelearning(current, rating, ctx);
    }
}

type Interval = { secs: number } | { days: number };

function intervalOf(state: CardState): Interval {
    switch (state.kind) {
        case "new":
            return { secs: 0 };
        case "learn":
            return { secs: state.scheduledSecs };
        case "review":
            return { days: state.scheduledDays };
        case "relearn":
            return { secs: state.learn.scheduledSecs };
    }
}

/** A delay that reaches past the end of today counts in days. */
function asDays(interval: Interval, secsUntilRollover: number): Interval {
    if ("days" in interval || interval.secs < secsUntilRollover) return interval;
    return { days: Math.floor((interval.secs - secsUntilRollover) / DAY_SECS) + 1 };
}

const revlogInterval = (interval: Interval): number =>
    "days" in interval ? interval.days : 0 - interval.secs || 0;

// Answering
// --------------------------------------------------------------------

/** The scheduling columns of a card row. */
export interface SchedulingFields {
    id: number;
    type: number;
    queue: number;
    due: number;
    ivl: number;
    factor: number;
    reps: number;
    lapses: number;
    left: number;
    data: string;
}

export interface AnswerInput {
    card: SchedulingFields;
    options: DeckOptions;
    rating: Rating;
    timing: DayTiming;
    nowMs: number;
    /** How long the answer took. */
    takenMs: number;
    /** In [0, 1): the fuzz of an interval, or null for none. Defaults to one drawn from the card id and its reps. */
    fuzz?: number | null;
}

export interface RevlogRow {
    id: number;
    cid: number;
    ease: number;
    ivl: number;
    lastIvl: number;
    factor: number;
    time: number;
    type: number;
}

export interface AnswerResult {
    card: SchedulingFields;
    revlog: RevlogRow;
    /** The answer made the card a leech: tag its note `leech`. */
    leeched: boolean;
}

/** A stable number in [0, 1) from a card id and its reps, so a repeated answer fuzzes the same way. */
export function fuzzOf(cardId: number, reps: number): number {
    let seed = ((Math.floor(cardId) + reps) % 4294967296) >>> 0;
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function stateOfCard(card: SchedulingFields, options: DeckOptions, today: number): CardState {
    const ease = card.factor > 0 ? card.factor / 1000 : options.initialEase || INITIAL_EASE;
    const steps = new Steps(options.learnSteps);
    const relearn = new Steps(options.relearnSteps);
    switch (card.type) {
        case CARD_TYPE.new:
            return { kind: "new", position: Math.max(0, card.due) };
        case CARD_TYPE.learn:
            return {
                kind: "learn",
                remaining: card.left,
                scheduledSecs: steps.current(card.left),
            };
        case CARD_TYPE.review: {
            const due = Math.min(card.due, today);
            return {
                kind: "review",
                scheduledDays: card.ivl,
                elapsedDays: Math.max(0, card.ivl - (due - today)),
                ease,
                lapses: card.lapses,
                leeched: false,
            };
        }
        default:
            return {
                kind: "relearn",
                learn: { remaining: card.left, scheduledSecs: relearn.current(card.left) },
                review: {
                    scheduledDays: card.ivl,
                    elapsedDays: card.ivl,
                    ease,
                    lapses: card.lapses,
                    leeched: false,
                },
            };
    }
}

const REVLOG_KIND_OF = {
    new: REVLOG_KIND.learning,
    learn: REVLOG_KIND.learning,
    review: REVLOG_KIND.review,
    relearn: REVLOG_KIND.relearning,
} as const;

/** The learning delay with Anki's learning fuzz: up to a quarter more, at most five minutes. */
function fuzzedLearningSecs(secs: number, fuzz: number | null): number {
    if (fuzz === null) return secs;
    const upper = secs + Math.min(Math.floor(secs * 0.25), 300);
    return upper <= secs ? secs : secs + Math.floor(fuzz * (upper - secs));
}

/** Answers one card: its new scheduling columns and the revlog row, as Anki would write them. */
export function answerCard(input: AnswerInput): AnswerResult {
    const { card, options, rating, timing } = input;
    const nowSecs = Math.floor(input.nowMs / 1000);
    const fuzz = input.fuzz === undefined ? fuzzOf(card.id, card.reps) : input.fuzz;
    const ctx: Context = {
        options,
        steps: new Steps(options.learnSteps),
        relearnSteps: new Steps(options.relearnSteps),
        fuzz,
    };
    const today = timing.daysElapsed;
    const current = stateOfCard(card, options, today);
    const next = nextState(current, rating, ctx);
    const untilRollover = Math.max(0, timing.nextDayAt - nowSecs);

    let data: Record<string, unknown> = {};
    try {
        const parsed = JSON.parse(card.data || "{}") as unknown;
        if (typeof parsed === "object" && parsed !== null) data = parsed as Record<string, unknown>;
    } catch {
        // Damaged card data: start again
    }
    if (current.kind === "new") data.pos = current.position;
    data.lrt = nowSecs;

    const out: SchedulingFields = { ...card, reps: card.reps + 1 };
    const placeLearning = (secs: number) => {
        const interval = asDays({ secs }, untilRollover);
        if ("days" in interval) {
            out.queue = CARD_QUEUE.dayLearn;
            out.due = today + interval.days;
        } else {
            out.queue = CARD_QUEUE.learn;
            out.due = nowSecs + fuzzedLearningSecs(secs, fuzz);
        }
    };
    let revlogFactor = 0;
    let leeched = false;
    if (next.kind === "learn") {
        out.type = CARD_TYPE.learn;
        out.left = next.remaining;
        placeLearning(next.scheduledSecs);
    } else if (next.kind === "review") {
        out.type = CARD_TYPE.review;
        out.queue = CARD_QUEUE.review;
        out.ivl = next.scheduledDays;
        out.due = today + next.scheduledDays;
        out.factor = Math.round(next.ease * 1000);
        out.lapses = next.lapses;
        out.left = 0;
        revlogFactor = next.ease;
        leeched = next.leeched;
    } else if (next.kind === "relearn") {
        out.type = CARD_TYPE.relearn;
        out.ivl = next.review.scheduledDays;
        out.left = next.learn.remaining;
        out.lapses = next.review.lapses;
        out.factor = Math.round(next.review.ease * 1000);
        placeLearning(next.learn.scheduledSecs);
        revlogFactor = next.review.ease;
        leeched = next.review.leeched;
    }
    if (leeched && options.leechSuspends) out.queue = CARD_QUEUE.suspended;
    out.data = JSON.stringify(data);

    const cap = options.capAnswerTimeSecs > 0 ? options.capAnswerTimeSecs * 1000 : Infinity;
    return {
        card: out,
        leeched,
        revlog: {
            id: Math.floor(input.nowMs),
            cid: card.id,
            ease: rating,
            ivl: revlogInterval(asDays(intervalOf(next), untilRollover)),
            lastIvl: revlogInterval(asDays(intervalOf(current), untilRollover)),
            factor: Math.round(revlogFactor * 1000),
            time: Math.max(0, Math.min(Math.round(input.takenMs), cap)),
            type: REVLOG_KIND_OF[current.kind],
        },
    };
}
