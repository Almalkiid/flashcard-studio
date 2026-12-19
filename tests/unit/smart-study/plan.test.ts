import { emptyAnswer } from "src/exam/exam";
import { readAnswer } from "src/exam/exam-results-file";
import { readCompanion } from "src/smart-study/companion";
import {
    assess,
    Budget,
    Candidate,
    Check,
    emptyEvidence,
    evidenceByConcept,
    planStudy,
    Topic,
    validDate,
} from "src/smart-study/plan";

const day = 86400000;
const budget: Budget = {
    minutes: 1,
    today: "2028-02-28",
    exam: "",
    reviewsLeft: 3,
    newLeft: 2,
    burySiblings: false,
};
const card = (id: string, props: Partial<Candidate> = {}): Candidate => ({
    id,
    concept: id,
    sibling: id,
    state: "review",
    seconds: 10,
    paid: false,
    recall: 0.7,
    overdueDays: 0,
    ...props,
});
const topic = (key: string, priority = 0): Topic => ({
    key,
    priority,
    advice: "",
    reviews: 0,
    recallHits: 0,
    checks: emptyEvidence(),
    needs: [],
    related: [],
});
const check = (item: string, at: number, props: Partial<Check> = {}): Check => ({
    item,
    concept: "Physics",
    at,
    right: true,
    sure: true,
    ...props,
});
const result = (...checks: Check[]) => evidenceByConcept(checks, 5 * day).get("Physics");

describe("evidence independent from review intervals", () => {
    test("confidence survives draft and result parsing, including the old absence", () => {
        expect(readAnswer(emptyAnswer())).toStrictEqual(emptyAnswer());
        for (const sure of [false, true])
            expect(readAnswer({ ...emptyAnswer(), sure })?.sure).toBe(sure);
        expect(readAnswer({ ...emptyAnswer(), sure: "no" })).toBeNull();
    });
    test("retries do not pad first-attempt accuracy, a later miss resets evidence", () => {
        expect(result(check("x", day), check("x", 0))?.delayed).toBe(false);
        expect(result(check("x", day), check("y", 0))?.delayed).toBe(true);
        expect(result(check("x", 0), check("y", 0), check("x", day))).toMatchObject({
            attempts: 2,
            firstRight: 2,
            delayed: true,
        });
        expect(result(check("x", 0), check("y", day - 1), check("x", day))?.delayed).toBe(false);
        expect(
            result(check("x", day), check("y", 0), check("y", day * 2, { right: false })),
        ).toMatchObject({ firstRight: 2, attempts: 2, recentMiss: true, delayed: false });
        expect(result(check("a", -1), check("b", 6 * day))).toBeUndefined();
    });
    test("uncertain and wrong answers must be followed by distinct successful delayed checks", () => {
        const missed = check("x", 0, { right: false });
        const unsure = check("y", day, { sure: false });
        expect(result(missed, unsure, check("z", day * 2, { sure: undefined }))).toMatchObject({
            confidentErrors: 1,
            recentMiss: true,
            unsure: 1,
            delayed: false,
        });
        expect(result(missed, unsure, check("z", day * 2), check("w", day * 3))).toMatchObject({
            delayed: true,
            recentMiss: false,
        });
    });
    test("recommendations distinguish weak recall, no evidence, tentative and delayed success", () => {
        const t = topic("x");
        assess(t);
        expect(t.priority).toBe(2);
        t.reviews = 3;
        assess(t);
        expect(t.priority).toBe(3);
        t.checks = result(check("a", 0, { right: false }));
        assess(t);
        expect(t.advice).toMatch(/misconception/);
        t.checks = result(check("a", 0, { sure: false }));
        assess(t);
        expect(t.priority).toBe(4);
        t.recallHits = 3;
        t.checks = result(check("b", 0));
        assess(t);
        expect(t.priority).toBe(1);
        t.checks = result(check("b", 0), check("c", 2 * day));
        assess(t);
        expect(t.priority).toBe(0);
    });
});

describe("study plan", () => {
    test("learning is free against the daily cap, future cards stay out, repeats paid today remain eligible", () => {
        const list = [
            card("a"),
            card("b", { paid: true }),
            card("c", { state: "learning" }),
            card("d", { state: "future" }),
            card("e", { state: "new" }),
        ];
        expect(planStudy(list, new Map(), { ...budget, reviewsLeft: 0, newLeft: 0 })).toMatchObject(
            { ids: ["c", "b"], seconds: 20, leftDue: 1 },
        );
    });
    test("selects lower recall within a priority, breaking ties by lateness, and respects time and siblings", () => {
        const list = [
            card("b"),
            card("a", { sibling: "b", recall: 0.1 }),
            card("c", { recall: 0.5 }),
            card("d", { recall: 0.5, overdueDays: 1 }),
            card("z", { seconds: 36 }),
        ];
        const topics = new Map([["z", topic("z", 4)]]);
        expect(
            planStudy(list, topics, { ...budget, burySiblings: true, reviewsLeft: 10 }).ids,
        ).toEqual(["z", "a", "d"]);
        expect(planStudy(list.slice(0, 2), topics, { ...budget, burySiblings: true }).ids).toEqual([
            "a",
        ]);
    });
    test("calendar pacing rebalances after missed days and highlights an impossible pace", () => {
        const fresh = Array.from({ length: 6 }, (_, i) => card(String(i), { state: "new" }));
        const plan = planStudy([...fresh, card("due")], new Map(), {
            ...budget,
            exam: "2028-03-01",
        });
        expect(plan).toMatchObject({
            days: 2,
            newCount: 2,
            pace: 3,
            needsMoreTime: true,
            seconds: 30,
        });
        expect(
            planStudy(fresh, new Map(), { ...budget, today: "2028-03-01", exam: "2028-03-01" })
                .pace,
        ).toBe(6);
        expect(validDate("2027-02-29")).toBe(false);
        expect(validDate("2028-02-29")).toBe(true);
        expect(validDate("")).toBe(false);
    });
    test("no deadline prioritises reviews and uses remaining time for new cards", () => {
        const list = [
            card("a", { seconds: 50 }),
            card("0", { state: "new" }),
            card("2", { state: "new" }),
        ];
        expect(planStudy(list, new Map(), budget).ids).toEqual(["a", "0"]);
        expect(planStudy(list, new Map(), { ...budget, minutes: 0 }).ids).toEqual([]);
    });
});
describe("private companion imports", () => {
    test("reads Study Studio rounds and exams without assuming an unrated answer was confident", () => {
        const entries = readCompanion(
            JSON.stringify({
                format: "study-studio-progress",
                schemaVersion: 1,
                study: {
                    results: [
                        { topic: "Physics", questionId: "a", at: 1, sure: false, right: true },
                    ],
                    exams: [{ at: 30, answers: [{ topic: "Stats", id: "b", right: false }] }],
                },
            }),
        );
        expect(entries).toEqual([
            check("bank/a", 1, { sure: false }),
            check("bank/b", 30, { right: false, concept: "Stats", sure: undefined }),
        ]);
    });
    test("uses only matched Test Prep Studio ids, omitting the original text and choices", () => {
        const source = {
            app: "test-prep-studio",
            version: 1,
            bank: { questions: [{ id: "a", topic: "Physics", text: "private" }] },
            progress: {
                attempts: [{ id: "a", at: 100, right: false, sure: true }, { id: "missing" }],
            },
        };
        expect(readCompanion(JSON.stringify(source))).toStrictEqual([
            check("bank/a", 100, { right: false }),
        ]);
        source.bank.questions.push(source.bank.questions[0]);
        expect(() => readCompanion(JSON.stringify(source))).toThrow();
    });
    test.each([
        "{}",
        "null",
        "[]",
        "bad",
        ...[null, { results: [{}] }, { results: [{ at: 0, right: true, topic: 1 }] }].map((study) =>
            JSON.stringify({ format: "study-studio-progress", schemaVersion: 1, study }),
        ),
    ])("invalid backup %# fails closed", (text) => expect(() => readCompanion(text)).toThrow());
});
