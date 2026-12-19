import { State } from "ts-fsrs";

import { Card } from "src/data/data-structures/card/flashcard";
import type { Question } from "src/data/data-structures/card/question";
import type { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import type { ExamResult } from "src/exam/exam";
import { DailyLimits } from "src/scheduling/daily-limits";
import { FsrsState } from "src/scheduling/schedule/fsrs-state";
import { snapshot, StudyInput } from "src/smart-study/snapshot";
import { makeDayKeyFn, MS_PER_DAY as day } from "src/stats/day-keys";
import { setupStaticDateProvider20230906 } from "src/utils/clock";
import { moment } from "src/utils/moment-en";

const now = Date.parse("2023-09-06T00:00:00Z");
beforeAll(() => setupStaticDateProvider20230906());

function card(id: string, path: string, heading: string, offset?: number) {
    const question = {
        note: { filePath: path, file: { basename: path } },
        questionContext: heading ? [heading] : [],
        questionText: { textHash: id },
    } as unknown as Question;
    const c = new Card({ question, cardIdx: 0, front: "Question " + id, back: "Answer" });
    c.meta.id = id;
    if (offset !== undefined)
        c.scheduleInfo = new FsrsState(
            moment(now + offset * day),
            2,
            5,
            2,
            State.Review,
            4,
            0,
            0,
            moment(now - 3 * day),
        );
    return c;
}
function input(...cards: Card[]): StudyInput {
    return {
        cards: new Set(cards),
        eligible: new Set(cards),
        sources: new Map(),
        reviews: [],
        exams: [],
        companion: [],
        now,
        limits: new DailyLimits(
            { dailyLimitsEnabled: false, reviewsPerDay: 1, newCardsPerDay: 1 },
            { reviewsDone: 0, newDone: 0 },
        ),
        recall: () => 0.75,
        day: makeDayKeyFn(0),
    };
}
function event(t: number, r: 1 | 3): ReviewLogEntry {
    return { c: "a", t, r, ms: 12000, ivl: 3, li: 1, k: 1, dk: "Science", f: "a.md" };
}
test("one daily first review, manual, cram, old, unlinked and future entries excluded", () => {
    const data = input(card("a", "a.md", "Gravity", -1), card("b", "b.md", "Energy", 4));
    data.reviews = [
        event(now - 3, 3),
        event(now - 1000, 1),
        event(now - 2 * day, 3),
        event(now + 500, 3),
        event(now - 100 * day, 3),
        { ...event(now - 5, 3), k: 3 },
        { ...event(now - 100, 3), c: "missing" },
        { ...event(now - 50, 3), r: 0 },
    ];
    const view = snapshot(data);
    expect([...view.topics.values()][0]).toMatchObject({
        reviews: 2,
        recallHits: 1,
        title: "Gravity",
    });
    expect(view.candidates[0]).toMatchObject({ seconds: 12, overdueDays: 1, state: "review" });
    expect(view.candidates[1]).toMatchObject({ state: "future", seconds: 12 });
});
test("explicit properties group notes, respect prerequisite direction, distinguish ordinary links and tolerate cycles", () => {
    const data = input(
        card("a", "a", "Stats"),
        card("b", "b", "Stats"),
        card("c", "c", ""),
        card("d", "d", ""),
    );
    data.sources.set("a", { concept: "A", needs: ["B", "missing", "A"], links: ["b", "d", "a"] });
    data.sources.set("b", { concept: "B", needs: ["A"], links: [] });
    data.sources.set("c", { concept: "A", needs: [], links: [] });
    data.companion = [
        { concept: "A", item: "q1", at: now - 1, right: false, sure: true },
        { concept: "B", item: "q2", at: now + 1000, right: true },
    ];
    const view = snapshot(data);
    expect(view.matched).toBe(1);
    expect(view.topics.get("topic/A")).toMatchObject({
        priority: 4,
        needs: ["topic/B"],
        related: [JSON.stringify(["d"])],
    });
    expect(view.topics.get("topic/A").paths.size).toBe(2);
    expect(view.topics.get("topic/B").advice).toMatch(/Prerequisite/);
    expect(view.candidates[0].seconds).toBe(10);
});
test("ambiguous ids and duplicate heading names never collect another topic's evidence", () => {
    const data = input(card("a", "p", "Conflict"), card("a", "q", "Conflict"));
    data.companion = [{ concept: "Conflict", item: "bank/1", at: now, right: false }];
    expect(snapshot(data)).toMatchObject({ matched: 0, candidates: [], ambiguous: 2 });
});
test("eligible checks exclude changed questions and self ratings but remember exposure", () => {
    const data = input(
        card("a", "a", "Choice"),
        card("b", "a", "Choice"),
        card("c", "a", "Choice"),
        card("d", "a", "Choice"),
    );
    const items = ["a", "b", "c", "d"].map((id) => ({
        q: {
            cardId: id,
            front: "Question " + id,
            back: id === "c" ? "Changed" : "Answer",
            kind: id === "b" ? "self" : "typed",
        },
        a: { sure: false },
        right: id === "d" ? null : true,
    }));
    data.exams = [{ items, endedMs: now - day } as unknown as ExamResult];
    const view = snapshot(data);
    expect(view.tested).toEqual(new Set(["a", "b", "d"]));
    expect([...view.topics.values()][0].checks).toMatchObject({ attempts: 1, unsure: 1 });
});
