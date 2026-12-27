import { formatMetaTokens, generateCardId, hasPersistentMeta } from "src/data/card-meta";
import { IDataStoreAlgorithm } from "src/data/data-store/store";
import type { Card } from "src/data/data-structures/card/flashcard";
import type { Question } from "src/data/data-structures/card/question";
import { SCHEDULE_COMMENT_PREFIX, SCHEDULE_COMMENT_SUFFIX } from "src/data/formats";
import {
    type KeptSegment,
    keptSegments,
    readBinding,
    segmentsBetween,
} from "src/data/segment-binding";
import { StudioSettings } from "src/data/settings-model";
import { FSRS_EMPTY_SCHEDULE_COMMENT } from "src/scheduling/schedule/fsrs-state";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import { Sm2State } from "src/scheduling/schedule/sm2-state";

/** Writes the schedule comment of a question: one segment per card, back to back, each starting with `!`. */
export class Sm2NoteStore implements IDataStoreAlgorithm {
    constructor(private readonly settings: StudioSettings) {}

    questionFormatScheduleAsHtmlComment(question: Question): string {
        if (question.codeCards && !this.isNumbered(question))
            return (
                SCHEDULE_COMMENT_PREFIX + this.placedSegments(question) + SCHEDULE_COMMENT_SUFFIX
            );
        const segments = question.cards.map((card) => this.formatCardSchedule(card)).join("");
        const kept = this.keptSegments(question)
            .map(({ segment }) => "!" + segment)
            .join("");
        return SCHEDULE_COMMENT_PREFIX + segments + kept + SCHEDULE_COMMENT_SUFFIX;
    }

    private isNumbered(question: Question): boolean {
        return question.cards.some((card) => card.meta.cardNumber !== undefined);
    }

    /** One segment for each place up to the last: the card's, the history kept for a number no cloze has, or none. */
    private placedSegments(question: Question): string {
        const byPlace = new Map(
            question.cards.map((card) => [card.cardIdx, this.formatCardSchedule(card)]),
        );
        for (const { number, segment } of this.keptSegments(question))
            byPlace.set(number - 1, "!" + segment);
        const last = Math.max(...byPlace.keys());
        return Array.from(
            { length: last + 1 },
            (_unused, place) => byPlace.get(place) ?? this.placeholder(),
        ).join("");
    }

    /** For cards bound to card numbers, the segments of the numbers no card uses any more, kept as they were. */
    keptSegments(question: Question): KeptSegment[] {
        if (question.keepRemovedHistory === false || question.cards.length === 0) return [];
        const numbers = question.cards
            .map((card) => card.meta.cardNumber)
            .filter((k): k is number => k !== undefined);
        const { codeCards } = question;
        if (numbers.length === 0 && !codeCards) return [];
        const { original } = question.questionText;
        if (numbers.length === 0) {
            const places = question.cards.map((card) => card.cardIdx);
            return segmentsBetween(original, places, codeCards.numbered);
        }
        if (codeCards && readBinding(original).kind === "unnumbered") {
            // An image cloze block came to a question reviewed without one: its comment gets card numbers now
            const places = numbers.map((k) => k - 1);
            return segmentsBetween(original, places, codeCards.numbered).map(
                ({ number, segment }) => ({ number, segment: `${segment},c=${number}` }),
            );
        }
        return keptSegments(original, numbers);
    }

    /** The segment of one card: its schedule, or a placeholder that keeps its place, then its metadata tokens. */
    formatCardSchedule(card: Card): string {
        if (card.scheduleInfo !== null) {
            if (!card.meta.id) card.meta.id = generateCardId();
            return card.scheduleInfo.formatScheduleAsComment() + formatMetaTokens(card.meta);
        }

        // A card not reviewed yet keeps its place with a placeholder, and only gets an id once it has something to store
        if (hasPersistentMeta(card.meta) && !card.meta.id) card.meta.id = generateCardId();
        return this.placeholder() + formatMetaTokens(card.meta);
    }

    private placeholder(): string {
        return this.settings.algorithm === SchedulerKind.FSRS
            ? FSRS_EMPTY_SCHEDULE_COMMENT
            : `!${Sm2State.dummyDueDateForNewCard},${Sm2State.initialInterval},${this.settings.baseEase}`;
    }
}
