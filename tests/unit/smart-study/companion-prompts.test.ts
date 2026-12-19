import { Card } from "src/data/data-structures/card/flashcard";
import type { Question } from "src/data/data-structures/card/question";
import { DailyLimits } from "src/scheduling/daily-limits";
import { readCompanion } from "src/smart-study/companion";
import { snapshot } from "src/smart-study/snapshot";
import { makeDayKeyFn, MS_PER_DAY as day } from "src/stats/day-keys";

const first = {
    id: "a",
    topic: "Median",
    section: "A",
    unit: "1",
    text: "Median of 1, 2, 4?",
    options: ["One", "Two", "Three", "Four"],
    answer: 1,
    explanation: "Take the middle observation.",
};
const copy = { ...first, id: "b" };
const attempt = (id: string, at: number, right = true, sure = true) => ({
    id,
    at,
    right,
    sure,
    chosen: right ? 1 : 0,
});
function backup(questions: unknown[], attempts = [attempt("a", day), attempt("b", 2 * day)]) {
    return readCompanion(
        JSON.stringify({
            app: "test-prep-studio",
            version: 1,
            bank: { questions },
            progress: { version: 1, attempts },
        }),
    );
}
function scored(companion: ReturnType<typeof readCompanion>) {
    const question = {
        note: { filePath: "Stats.md" },
        questionText: { textHash: "local" },
    } as unknown as Question;
    const card = new Card({ question, front: "Local question", back: "Answer" });
    const cards = new Set([card]);
    const view = snapshot({
        cards,
        eligible: cards,
        companion,
        reviews: [],
        exams: [],
        now: 4 * day,
        sources: new Map([
            ["Stats.md", { concept: "Median", needs: [] as string[], links: [] as string[] }],
        ]),
        limits: new DailyLimits(
            { dailyLimitsEnabled: false, newCardsPerDay: 1, reviewsPerDay: 1 },
            { newDone: 0, reviewsDone: 0 },
        ),
        recall: () => 1,
        day: makeDayKeyFn(0),
    });
    return view.topics.get("topic/Median");
}
test("two Test Prep IDs for the same question cannot prove delayed recall", () => {
    const checks = backup([first, copy]);
    expect(checks).toHaveLength(2);
    expect(JSON.stringify(checks)).not.toMatch(/Median of|One|middle observation/);
    expect(scored(checks)).toMatchObject({
        priority: 1,
        checks: { attempts: 1, firstRight: 1, delayed: false },
    });
});
test("choice order and explanations do not make a fresh question. The earliest attempt still counts", () => {
    const changed = {
        ...copy,
        options: ["Four", "Two", "One", "Three"],
        explanation: "Another explanation.",
    };
    const checks = backup([changed, first], [attempt("b", 2 * day), attempt("a", day, false)]);
    expect(scored(checks).checks).toMatchObject({
        attempts: 1,
        firstRight: 0,
        confidentErrors: 1,
        delayed: false,
    });
});
test("a later uncertain answer on a copy still resets delayed recall", () => {
    const other = { ...first, id: "c", text: "Median of 0, 2, 4?" };
    const checks = backup(
        [first, copy, other],
        [attempt("a", day), attempt("c", 2 * day), attempt("b", 3 * day, true, false)],
    );
    expect(scored(checks.slice(0, 2)).checks.delayed).toBe(true);
    expect(scored(checks).checks).toMatchObject({
        attempts: 2,
        firstRight: 2,
        recentMiss: true,
        delayed: false,
    });
});
test("a different stem or set of choices remains distinct and topic matches stay exact", () => {
    for (const q of [
        { ...copy, text: "Median of 1, 2, 5?" },
        { ...copy, options: ["One", "Two", "Three", "Five"] },
    ]) {
        expect(scored(backup([first, q])).checks).toMatchObject({
            attempts: 2,
            firstRight: 2,
            delayed: true,
        });
    }
    const separate = backup([first, { ...copy, topic: "Other" }]);
    expect(scored(separate).checks).toMatchObject({ attempts: 1, delayed: false });
    expect(separate[1].item).toBe("bank/b");
});
test("older entries without readable question text retain independent IDs, and ambiguous IDs are rejected", () => {
    for (const q of [{}, { text: " " }, { text: first.text, options: [null] }]) {
        const questions = ["a", "b"].map((id) => ({ id, topic: first.topic, ...q }));
        expect(backup(questions).map((c) => c.item)).toEqual(["bank/a", "bank/b"]);
    }
    expect(() => backup([first, first])).toThrow("Ambiguous question id");
});
