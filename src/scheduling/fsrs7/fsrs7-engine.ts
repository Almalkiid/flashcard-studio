import {
    dateChrono,
    defineScheduler,
    schedulerDesiredRetentionMiddleware,
    schedulerFuzzingMiddleware,
    schedulerLearningStepsMiddleware,
    schedulerMaximumIntervalMiddleware,
    schedulerMonotonicIntervalMiddleware,
    schedulerScheduledDaysMiddleware,
    schedulerStatsMiddleware,
} from "ts-fsrs-6";
import { FSRS7_DEFAULT_WEIGHTS, FSRS7Model } from "ts-fsrs-6/models/fsrs-7";

import type { StudioSettings } from "src/data/settings-model";
import {
    DEFAULT_LEARNING_STEPS,
    DEFAULT_RELEARNING_STEPS,
    parseFsrsSteps,
} from "src/scheduling/fsrs/fsrs-settings";
import { calibrationOf, modelRetention } from "src/scheduling/fsrs7/calibration";

/** FSRS-7's memory of a card: a slow and a fast trace, and the difficulty. */
export interface Fsrs7Memory {
    stability: number;
    stabilityFast: number;
    difficulty: number;
}

/** A card as FSRS-7 schedules it. `state` is 0 new, 1 learning, 2 review, 3 relearning, as in FSRS-6. */
export interface Fsrs7Card {
    due: Date;
    /** Whole days for a review card; 0 while in a learning step. */
    intervalDays: number;
    state: 0 | 1 | 2 | 3;
    memory: Fsrs7Memory;
    reps: number;
    lapses: number;
    /** The index of the next learning step. */
    learningStep: number;
    lastReview: Date | null;
}

export type Fsrs7Grade = 1 | 2 | 3 | 4;

/** The card as ts-fsrs 6 reads and writes it (the fields this plugin uses). */
interface LibraryCard {
    stability: number;
    stabilityFast: number;
    difficulty: number;
    state: number;
    scheduleStatus: "new" | "learning" | "review";
    dueAt: Date;
    lastReviewAt: Date | null;
    cardId: string;
    reps: number;
    lapses: number;
    scheduledDays: number;
    learningStep: number;
}

const DAY_MS = 86_400_000;
const GRADES: readonly Fsrs7Grade[] = [1, 2, 3, 4];

// The standard scheduling policies, as ts-fsrs's own DefaultScheduler stacks them
const definition = defineScheduler({ model: FSRS7Model, chrono: dateChrono }).use(
    schedulerDesiredRetentionMiddleware,
    schedulerFuzzingMiddleware,
    schedulerStatsMiddleware,
    schedulerScheduledDaysMiddleware,
    schedulerLearningStepsMiddleware,
    schedulerMaximumIntervalMiddleware,
    schedulerMonotonicIntervalMiddleware,
);

type Scheduler = ReturnType<typeof definition.create>;

/**
 * FSRS-7 (ts-fsrs 6) with the plugin's settings: default FSRS-7 weights (custom weights are FSRS-6 weights), the
 * user's retention, learning steps (kept, not overridden by the model), maximum interval and fuzz. Time between
 * answers is exact; a review interval is whole days (at least one), like FSRS-6. Fuzz is seeded from the card, so a button shows the interval its answer applies.
 */
export class Fsrs7Engine {
    private readonly scheduler: Scheduler;
    private readonly calibration: number;

    constructor(settings: StudioSettings) {
        this.calibration = calibrationOf(settings.fsrs7Calibration);
        const relearningSteps =
            parseFsrsSteps(settings.fsrsRelearningSteps) ?? DEFAULT_RELEARNING_STEPS.slice();
        this.scheduler = definition.create({
            config: {
                weights: FSRS7_DEFAULT_WEIGHTS,
                // Exact elapsed time, so same-day answers count their hours (Anki); review intervals are
                // rounded to whole days below
                fractionalDays: true,
                enableShortTerm: true,
                numRelearningSteps: relearningSteps.length,
                desiredRetention: modelRetention(settings.fsrsDesiredRetention, this.calibration),
                learningSteps:
                    parseFsrsSteps(settings.fsrsLearningSteps) ?? DEFAULT_LEARNING_STEPS.slice(),
                relearningSteps,
                allowModelOverride: false,
                enableFuzz: settings.fsrsEnableFuzz,
                maximumInterval: settings.maximumInterval,
            },
        } as Parameters<typeof definition.create>[0]);
    }

    /** A card never reviewed, due now. */
    newCard(now: Date): Fsrs7Card {
        return Fsrs7Engine.fromLibrary(this.scheduler.newCard({ now }) as unknown as LibraryCard);
    }

    /**
     * The card each grade gives, answered at `now`.
     *
     * @param seed - Stable for the card between showing the buttons and answering (the fuzz is drawn from it).
     */
    answers(card: Fsrs7Card, now: Date, seed: string): Record<Fsrs7Grade, Fsrs7Card> {
        const input = this.toLibrary(card, seed, now);
        const result = {} as Record<Fsrs7Grade, Fsrs7Card>;
        for (const grade of GRADES) {
            const reviewed = this.scheduler.review({ card: input, grade, now } as never) as {
                card: LibraryCard;
            };
            result[grade] = Fsrs7Engine.fromLibrary(reviewed.card, now);
        }
        return result;
    }

    /** The card after these answers, in time order, from a new card; null for none. */
    replay(answers: readonly { t: number; rating: Fsrs7Grade }[]): Fsrs7Card | null {
        if (answers.length === 0) return null;
        let card = this.newCard(new Date(answers[0].t));
        for (const answer of answers) {
            card = this.answers(card, new Date(answer.t), "replay")[answer.rating];
        }
        return card;
    }

    /**
     * FSRS-6 reads this field as model stability. Keep the base curve's 90% interval
     * portable even when this vault uses a calibrated target to choose due dates.
     */
    s90(memory: Fsrs7Memory): number {
        return this.scheduler.model.nextInterval(memory, 0.9);
    }

    /** The probability of recall `days` after the review. */
    recall(memory: Fsrs7Memory, days: number): number {
        return this.scheduler.model.forgettingCurve(memory, days) ** this.calibration;
    }

    private toLibrary(card: Fsrs7Card, seed: string, now: Date): LibraryCard {
        const blank = this.scheduler.newCard({ now }) as unknown as LibraryCard;
        return {
            ...blank,
            ...card.memory,
            state: card.state,
            scheduleStatus: card.state === 0 ? "new" : card.state === 2 ? "review" : "learning",
            // ts-fsrs 6 rejects a date at the epoch itself (a hand-edited 1970-01-01)
            dueAt: card.due.valueOf() > 0 ? card.due : now,
            // A last review after the answer (a clock that was ahead) counts as no time passed
            lastReviewAt:
                card.lastReview === null
                    ? // A reviewed card always has one; a hand-edited comment may not: no time passed
                      card.state === 0
                        ? null
                        : now
                    : card.lastReview.valueOf() <= 0 || card.lastReview.valueOf() > now.valueOf()
                      ? now
                      : card.lastReview,
            cardId: seed,
            // ts-fsrs 6 rejects negative counts that FSRS-6 accepted (a hand-edited comment)
            reps: Math.max(0, Math.trunc(card.reps)),
            lapses: Math.max(0, Math.trunc(card.lapses)),
            scheduledDays: Math.max(0, card.intervalDays),
            learningStep: Math.max(0, Math.trunc(card.learningStep)),
        };
    }

    private static fromLibrary(card: LibraryCard, answeredAt?: Date): Fsrs7Card {
        const state = card.state as Fsrs7Card["state"];
        const intervalDays = state === 2 ? Math.max(1, Math.round(card.scheduledDays)) : 0;
        // A review card is due whole days after the answer, as with FSRS-6; a learning step keeps its exact time
        const due =
            state === 2 && answeredAt
                ? new Date(answeredAt.valueOf() + intervalDays * DAY_MS)
                : new Date(card.dueAt);
        return {
            due,
            intervalDays,
            state,
            memory: {
                stability: card.stability,
                stabilityFast: card.stabilityFast,
                difficulty: card.difficulty,
            },
            reps: card.reps,
            lapses: card.lapses,
            learningStep: card.learningStep,
            lastReview: card.lastReviewAt ? new Date(card.lastReviewAt) : null,
        };
    }
}
