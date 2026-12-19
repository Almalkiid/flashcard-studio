import { isBuried } from "src/data/card-meta";
import { Card } from "src/data/data-structures/card/flashcard";
import type { Question } from "src/data/data-structures/card/question";
import { Deck } from "src/data/decks/deck";
import { TICKS_PER_DAY } from "src/data/formats";
import { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import { LimitOverride } from "src/data/stored-data";
import { ExtraAllowance, monthsCovering } from "src/scheduling/daily-limits";
import { FlashcardReviewMode } from "src/scheduling/review/review-mode";

/**
 * What a custom study session shows, like the options of Anki's Custom Study.
 *
 * - `forgotten`: cards answered Again in the last `days` days (1 is today), or since `sinceMs` when it is set (the
 *   start of a session, for "Review mistakes"). Cram, nothing is rescheduled.
 * - `ahead`: cards that fall due within the next `days` days. Reviewed like any review, so FSRS reschedules them.
 * - `preview`: the first `count` new cards. Cram, so they stay new.
 * - `filter`: cards picked by deck, state, flag colour or leech mark. Cram.
 * - `cards`: exactly the listed cards, by {@link cardKey} ("Study the ones I missed" after an exam). Cram.
 */
export type CustomStudySpec =
    | { type: "forgotten"; days: number; sinceMs?: number }
    | { type: "ahead"; days: number }
    | { type: "preview"; count: number }
    | {
          type: "filter";
          /** Deck or tag paths such as `CIA/Part1`; a card matches when it is in any of them or their subdecks. Empty for all. */
          decks: string[];
          state: "all" | "new" | "due";
          /** 1 to 7 for a flag colour, 0 for any card. */
          flag: number;
          leechOnly: boolean;
          /** The most cards to study; 0 for no limit. */
          count: number;
      }
    | { type: "cards"; ids: string[] }
    | { type: "smart"; ids: string[] };

/**
 * What the predicates need to know about the moment the session starts.
 */
export interface CustomStudyContext {
    nowMs: number;
    /** Today after the day boundary, `YYYY-MM-DD`. */
    todayYmd: string;
    /** Ids of the cards answered Again in the period, from the review log. Only needed for `forgotten`. */
    forgottenIds: ReadonlySet<string>;
}

/**
 * Where a card is written: its note, its text and which card of that text it is. It does not change when the card gets
 * an id, but it does when the card's text is edited or the note is moved.
 */
export function placeKey(card: Card): string {
    const question = card.question;
    return `${question.note?.filePath ?? ""}|${question.questionText?.textHash ?? ""}|${card.cardIdx ?? 0}`;
}

/**
 * A card's id, or, for a card that has none yet (a card gets its id when its first schedule is written), where it is
 * written. Stable while the session it names lasts; a list made earlier is also matched by {@link placeKey}.
 */
export function cardKey(card: Card): string {
    return card.meta.id !== null ? card.meta.id : placeKey(card);
}

export function customStudyMode(spec: CustomStudySpec): FlashcardReviewMode {
    return spec.type === "ahead" || spec.type === "smart"
        ? FlashcardReviewMode.Review
        : FlashcardReviewMode.Cram;
}

// #region -> Predicates

export function isForgotten(card: Card, forgottenIds: ReadonlySet<string>): boolean {
    return card.meta.id !== null && forgottenIds.has(card.meta.id);
}

/**
 * Whether a card that has been reviewed before falls due within `days` days of now (overdue cards included).
 */
export function isDueWithin(card: Card, days: number, nowMs: number): boolean {
    return !card.isNew && card.scheduleInfo.dueDateAsUnix <= nowMs + days * TICKS_PER_DAY;
}

/**
 * Whether a card is in a deck (or tag path) or one of its subdecks.
 */
export function isInDeck(card: Card, deckPath: string): boolean {
    const wanted = deckPath.split("/").filter((part) => part.length > 0);
    return (card.question?.topicPathList?.list ?? []).some(
        (topicPath) =>
            topicPath.path.length >= wanted.length &&
            wanted.every((part, index) => topicPath.path[index] === part),
    );
}

/**
 * Suspended cards and cards buried until a later day are never part of a session.
 */
export function isAvailable(card: Card, todayYmd: string): boolean {
    return !card.meta.suspended && !isBuried(card.meta, todayYmd);
}

/**
 * The cards a session picks, before any limit on their number. `preview` and `filter` sessions apply their limit in
 * {@link buildCustomStudyTree}.
 */
export function customStudyPredicate(
    spec: CustomStudySpec,
    context: CustomStudyContext,
): (card: Card) => boolean {
    const available = (card: Card) => isAvailable(card, context.todayYmd);
    switch (spec.type) {
        case "forgotten":
            return (card) => available(card) && isForgotten(card, context.forgottenIds);
        case "ahead":
            return (card) => available(card) && isDueWithin(card, spec.days, context.nowMs);
        case "preview":
            return (card) => available(card) && card.isNew;
        case "smart": {
            // Only cards still eligible when the session opens. Never bring a future card forward.
            const wanted = new Set(spec.ids);
            return (card) =>
                available(card) && (card.isDue || card.isNew) && wanted.has(cardKey(card));
        }
        case "cards": {
            // Chosen by name, so a card buried until tomorrow is still studied; only a suspended card is not
            // By its id or by its place: a card that was listed without an id has one by now if it was answered since
            const wanted = new Set(spec.ids);
            return (card) =>
                !card.meta.suspended && (wanted.has(cardKey(card)) || wanted.has(placeKey(card)));
        }
        case "filter":
            return (card) => {
                if (!available(card)) return false;
                if (spec.state === "new" && !card.isNew) return false;
                if (spec.state === "due" && !card.isDue) return false;
                if (spec.flag > 0 && card.meta.flag !== spec.flag) return false;
                if (spec.leechOnly && !card.meta.leech) return false;
                return spec.decks.length === 0 || spec.decks.some((deck) => isInDeck(card, deck));
            };
    }
}

/**
 * The cards of a tree that a `cards` session would show for these ids, each once (a card in several decks counts once).
 * Fewer than the ids means some cards were edited, moved or deleted since the list was made.
 */
export function chosenCardsIn(tree: Deck, ids: string[]): Card[] {
    if (ids.length === 0) return [];
    const predicate = customStudyPredicate(
        { type: "cards", ids },
        { nowMs: 0, todayYmd: "", forgottenIds: new Set<string>() },
    );
    const found = new Set<Card>();
    for (const deck of tree.toDeckArray()) {
        for (const item of [...deck.newReviewItems, ...deck.dueReviewItems]) {
            if (item instanceof Card && predicate(item)) found.add(item);
        }
    }
    return [...found];
}

/**
 * Keeps only the first `limit` cards a predicate accepts, in the order the deck hierarchy is walked. A card that sits in
 * several decks counts once. A limit of 0 or less keeps everything.
 */
export function limitCards(
    predicate: (card: Card) => boolean,
    limit: number,
): (card: Card) => boolean {
    if (limit <= 0) return predicate;
    const accepted = new Set<Card>();
    return (card) => {
        if (accepted.has(card)) return true;
        if (accepted.size >= limit || !predicate(card)) return false;
        accepted.add(card);
        return true;
    };
}

function cardLimit(spec: CustomStudySpec): number {
    if (spec.type === "preview" || spec.type === "filter") return spec.count;
    return 0;
}

// A smart plan normally selects just one side of a question. Keep track of the other
// eligible sides without putting them in the review queue or retaining the source deck.
const omittedSiblings = new WeakMap<Deck, WeakSet<Question>>();

export function hasOmittedSmartSibling(tree: Deck, question: Question): boolean {
    return omittedSiblings.get(tree)?.has(question) ?? false;
}

/**
 * The deck hierarchy a custom study session is served from: a copy of the full tree that only holds the chosen cards, in
 * the same decks. The review session takes it in place of the normal queue.
 */
export function buildCustomStudyTree(
    fullTree: Deck,
    spec: CustomStudySpec,
    context: CustomStudyContext,
): Deck {
    const predicate = limitCards(customStudyPredicate(spec, context), cardLimit(spec));
    if (spec.type !== "smart") return fullTree.copyWithReviewItemFilter(predicate);

    const omitted = new WeakSet<Question>();
    const tree = fullTree.copyWithReviewItemFilter((card) => {
        if (predicate(card)) return true;
        if (
            card.question.cards.length > 1 &&
            isAvailable(card, context.todayYmd) &&
            (card.isDue || card.isNew)
        ) {
            omitted.add(card.question);
        }
        return false;
    });
    omittedSiblings.set(tree, omitted);
    return tree;
}

// #endregion

// #region -> Review log

/**
 * The review log months (`YYYY-MM`) that can hold an answer from `startMs` to `endMs`, so a "last N days" question
 * reads every log file that can. The same rule as for today's limits (`monthsCovering`), which has the reasons.
 */
export const monthsBetween = monthsCovering;

/**
 * The ids of the cards answered Again at or after `sinceMs`, from any device.
 */
export function forgottenCardIds(entries: ReviewLogEntry[], sinceMs: number): Set<string> {
    const ids = new Set<string>();
    for (const entry of entries) {
        if (entry.t >= sinceMs && entry.r === 1 && entry.c !== "") ids.add(entry.c);
    }
    return ids;
}

// #endregion

// #region -> Today's limits

/**
 * The extra allowance that counts today: the override when it was set today, nothing when it is from an earlier day.
 */
export function allowanceFor(
    override: LimitOverride | undefined,
    todayYmd: string,
): ExtraAllowance {
    if (!override || override.date !== todayYmd) return { extraNew: 0, extraReviews: 0 };
    return {
        extraNew: Math.max(0, override.extraNew),
        extraReviews: Math.max(0, override.extraReviews),
    };
}

/**
 * Adds to today's extra new cards or reviews. A new day starts again from nothing.
 */
export function increaseAllowance(
    override: LimitOverride | undefined,
    todayYmd: string,
    kind: "new" | "reviews",
    count: number,
): LimitOverride {
    const current = allowanceFor(override, todayYmd);
    return {
        date: todayYmd,
        extraNew: current.extraNew + (kind === "new" ? count : 0),
        extraReviews: current.extraReviews + (kind === "reviews" ? count : 0),
    };
}

// #endregion
