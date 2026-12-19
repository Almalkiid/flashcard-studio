import { DEFAULT_DATA } from "src/data/stored-data";
import { cardKey } from "src/scheduling/custom-study";
import { FlashcardReviewMode } from "src/scheduling/review/review-mode";
import { ReviewResponse } from "src/scheduling/schedule/review-item";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import { UndoResult } from "src/scheduling/undo-history";
import { ReviewQueueLoader } from "src/ui/session-queue";
import { globalDateProvider } from "src/utils/clock";

import { clockAt, DEFAULT_CLOCK } from "../fsrs/clock-at";
import { Session } from "./session";

const reversed = "#flashcards Paris:::France\n";

beforeEach(() => clockAt(DEFAULT_CLOCK));

// A plan picked only the first side. Use the normal loader so the session sees a filtered
// original tree and a separate working copy, just as it does after opening Smart study.
async function start(c: Session) {
    const plugin = {
        dataManager: {
            sync: jest.fn(),
            data: { settings: c.settings },
            reviewLog: {
                append: c.log.append.bind(c.log),
                remove: c.log.remove.bind(c.log),
                readAll: () => c.log.entries,
                readMonths: () => c.log.entries,
            },
        },
    };
    const index = {
        buriedCards: c.buriedCards,
        dueDateFlashcardHistogram: c.histogram,
        sessionTree: () => c.remaining.clone(),
    };
    return new ReviewQueueLoader(
        plugin as never,
        index as never,
        null,
        FlashcardReviewMode.Review,
        { type: "smart", ids: [cardKey(c.queue()[0])] },
    ).loadReviewQueue();
}

test.each([
    [SchedulerKind.SM2, 6],
    [SchedulerKind.FSRS, 6],
    [SchedulerKind.FSRS, 7],
] as const)(
    "a smart answer buries the omitted reverse in later sessions (%s, %i)",
    async (algorithm, fsrsVersion) => {
        const c = await Session.open(reversed, {
            algorithm,
            settings: { burySiblingCards: true, fsrsVersion },
        });
        expect(c.queueFronts()).toEqual(["Paris", "France"]);
        const plan = await start(c);
        expect(plan.currentCard.front).toBe("Paris");
        expect(c.buriedCards.list).toEqual([]);
        await plan.processReview(ReviewResponse.Easy);
        expect(c.log.entries).toHaveLength(1);
        expect(plan.hasCurrentCard).toBe(false);
        await c.reopen();
        expect(c.queueFronts()).toEqual([]);
        c.buriedCards.clear();
        await c.reopen();
        expect(c.queueFronts().map((front) => front.trim())).toEqual(["France"]);
    },
);

test("the answered card can finish its learning step, and undo restores only the planned side", async () => {
    const c = await Session.open(reversed, {
        settings: { burySiblingCards: true, fsrsVersion: 7 },
    });
    const plan = await start(c);
    const selected = plan.currentCard;
    await plan.processReview(ReviewResponse.Good);
    expect(c.buriedCards.list).toHaveLength(1);
    expect(plan.hasPendingCards).toBe(true);
    expect(plan.learnAhead(20 * 60_000)).toBe(true);
    expect(plan.currentCard).toBe(selected);
    await plan.processReview(ReviewResponse.Easy);
    expect(await plan.undoLastAnswer()).toBe(UndoResult.Requeued);
    expect(c.buriedCards.list).toHaveLength(1);
    expect(await plan.undoLastAnswer()).toBe(UndoResult.Requeued);
    expect(c.buriedCards.list).toEqual([]);
    expect(plan.currentCard).toBe(selected);
    plan.skipCurrentCard();
    expect(plan.hasCurrentCard).toBe(false);
    await c.reopen();
    expect(c.queueFronts()).toEqual(["Paris", "France"]);
});

test.each([
    ["single card", "#flashcards A::a\n", true],
    ["burial disabled", reversed, false],
    [
        "future sibling",
        "#flashcards Paris:::France <!--SR:!2023-09-01,2,270!2023-10-01,20,270-->\n",
        true,
    ],
    [
        "suspended sibling",
        "#flashcards Paris:::France <!--SR:!2023-09-01,2,270!2023-09-01,2,270,susp-->\n",
        true,
    ],
] as const)("no unnecessary burial for %s", async (_name, text, burySiblingCards) => {
    const c = await Session.open(text, { settings: { burySiblingCards } });
    const plan = await start(c);
    await plan.processReview(ReviewResponse.Easy);
    expect(c.log.entries).toHaveLength(1);
    expect(c.buriedCards.list).toEqual([]);
});

test("neither a reset on an unseen card nor skipping it buries the other side", async () => {
    const c = await Session.open(reversed, { settings: { burySiblingCards: true } });
    const plan = await start(c);
    await plan.processReview(ReviewResponse.Reset);
    plan.skipCurrentCard();
    expect(c.log.entries).toEqual([]);
    expect(c.buriedCards.list).toEqual([]);
});

test.each([
    [SchedulerKind.SM2, 6],
    [SchedulerKind.FSRS, 6],
    [SchedulerKind.FSRS, 7],
] as const)(
    "reopening shows the repeat once due, but never its reverse (%s, %i)",
    async (algorithm, fsrsVersion) => {
        const c = await Session.open(reversed, {
            algorithm,
            settings: { burySiblingCards: true, fsrsVersion },
        });
        const plan = await start(c);
        const first = plan.currentCard;
        await plan.processReview(ReviewResponse.Again);
        const persisted = [...c.buriedCards.list];
        const reopened = await Session.open(c.text, {
            algorithm,
            settings: { burySiblingCards: true, fsrsVersion },
        });
        reopened.buriedCards.list.push(...persisted);
        await reopened.reopen();
        if (algorithm === SchedulerKind.FSRS) expect(reopened.queueFronts()).toEqual([]);
        clockAt("2023-09-06T00:20:00.000Z");
        await reopened.reopen();
        expect(reopened.queueFronts()).toEqual(["Paris"]);
        expect(reopened.reviewSession.currentCard.meta.id).toBe(first.meta.id);
        const resumed = await start(reopened);
        await resumed.processReview(ReviewResponse.Easy);
        await reopened.reopen();
        expect(reopened.queueFronts()).toEqual([]);
        expect(await resumed.undoLastAnswer()).toBe(UndoResult.Requeued);
        await reopened.reopen();
        expect(reopened.queueFronts()).toEqual(["Paris"]);
    },
);

test("a step across the configured study-day boundary needs no exception", async () => {
    clockAt("2023-09-06T03:59:00.000Z");
    globalDateProvider.setDayBoundary({ hour: 4, minute: 0, second: 0 });
    const c = await Session.open(reversed, {
        settings: { burySiblingCards: true, fsrsVersion: 7 },
    });
    const plan = await start(c);
    const question = plan.currentQuestion;
    await plan.processReview(ReviewResponse.Good);
    expect(plan.nextPendingDueUnix).toBeGreaterThan(Date.parse("2023-09-06T04:00:00Z"));
    expect(c.buriedCards.list).toEqual([question.questionText.textHash]);
});

test("ordinary review still writes a plain hash, and a whole-question burial supersedes a repeat", async () => {
    const c = await Session.open(reversed, {
        settings: { burySiblingCards: true, fsrsVersion: 7 },
    });
    const question = c.reviewSession.currentQuestion;
    await c.reviewSession.processReview(ReviewResponse.Good);
    expect(c.buriedCards.list).toEqual([question.questionText.textHash]);
    expect(await c.reviewSession.undoLastAnswer()).toBe(UndoResult.Requeued);
    const plan = await start(c);
    const first = plan.currentCard;
    await plan.processReview(ReviewResponse.Good);
    clockAt("2023-09-06T00:20:00.000Z");
    expect(c.buriedCards.includes(question, first)).toBe(false);
    c.buriedCards.add(question);
    expect(c.buriedCards.list).toEqual([question.questionText.textHash]);
    expect(c.buriedCards.includes(question, first)).toBe(true);
    c.buriedCards.clear();
    expect(c.buriedCards.includes(question, first)).toBe(false);
});

function atBoundary(iso: string, hour: number) {
    clockAt(iso);
    globalDateProvider.setDayBoundary({ hour, minute: 0, second: 0 });
}

test.each([
    [0, "2023-09-05T23:59:00Z", "2023-09-06T00:00:01Z", true],
    [4, "2023-09-06T03:59:00Z", "2023-09-06T04:00:01Z", true],
    [4, "2023-09-06T03:59:00Z", "2023-09-06T04:00:01Z", false],
] as const)(
    "answering after the %i:00 boundary buries the reverse for the new day (%s to %s, smart=%s)",
    async (hour, before, after, smart) => {
        atBoundary(before, hour);
        const c = await Session.open(reversed, {
            settings: { burySiblingCards: true, fsrsVersion: 7 },
        });
        const state = { ...DEFAULT_DATA, buryDate: "2023-09-05", buryList: c.buriedCards.list };
        state.buryList.push("yesterday");
        await c.buriedCards.clearIfNewDay(state);
        const session = smart ? await start(c) : c.reviewSession;
        atBoundary(after, hour);
        await session.processReview(ReviewResponse.Easy);
        expect(state.buryDate).toBe("2023-09-06");
        expect(state.buryList).toHaveLength(1);
        expect(state.buryList).not.toContain("yesterday");
        // The next sync must not discard the burial that was just saved.
        await c.buriedCards.clearIfNewDay(state);
        await c.reopen();
        expect(c.queueFronts()).toEqual([]);
        expect(await session.undoLastAnswer()).toBe(UndoResult.Requeued);
        expect(state.buryList).toEqual([]);
        await c.reopen();
        expect(c.queueFronts()).toEqual(["Paris", "France"]);
    },
);

test("a pending smart answer from yesterday does not count as an existing burial for today's undo", async () => {
    atBoundary("2023-09-06T03:58:00Z", 4);
    const c = await Session.open(reversed, {
        settings: { burySiblingCards: true, fsrsVersion: 7 },
    });
    const state = { ...DEFAULT_DATA, buryDate: "2023-09-05", buryList: c.buriedCards.list };
    await c.buriedCards.clearIfNewDay(state);
    const plan = await start(c);
    await plan.processReview(ReviewResponse.Again);
    expect(state.buryList).toHaveLength(1);
    atBoundary("2023-09-06T04:01:00Z", 4);
    plan.refreshCurrentDeck();
    expect(plan.currentCard.front).toBe("Paris");
    await plan.processReview(ReviewResponse.Easy);
    await c.buriedCards.clearIfNewDay(state);
    expect(state.buryList).toHaveLength(1);
    expect(await plan.undoLastAnswer()).toBe(UndoResult.Requeued);
    expect(state.buryList).toEqual([]);
});
