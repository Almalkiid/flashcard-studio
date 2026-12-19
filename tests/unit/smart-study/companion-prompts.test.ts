import { Card } from "src/data/data-structures/card/flashcard";
import { CardType, type Question } from "src/data/data-structures/card/question";
import { Deck } from "src/data/decks/deck";
import { emptyAnswer, ExamSetup, pickExamQuestions, scoreExam } from "src/exam/exam";
import { collectExamCards } from "src/exam/exam-cards";
import { formatExamFile, parseExamFile } from "src/exam/exam-results-file";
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
function viewFor(
    companion: ReturnType<typeof readCompanion>,
    card: Card,
    exams: ReturnType<typeof parseExamFile>[] = [],
) {
    const cards = new Set([card]);
    return snapshot({
        cards,
        eligible: cards,
        companion,
        reviews: [],
        exams,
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
}
function scored(companion: ReturnType<typeof readCompanion>) {
    const question = {
        note: { filePath: "Stats.md" },
        questionText: { textHash: "local" },
    } as unknown as Question;
    const card = new Card({ question, front: "Local question", back: "Answer" });
    const view = viewFor(companion, card);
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

function localExam() {
    const question = {
        note: { filePath: "Stats.md" },
        questionType: CardType.MultiLineBasic,
        questionText: { textHash: "local" },
    } as unknown as Question;
    const card = new Card({
        question,
        cardIdx: 0,
        front: first.text,
        back: "- [ ] One\n- [x] Two\n- [ ] Three\n- [ ] Four",
    });
    card.meta.id = "local";
    const tree = Deck.emptyDeck;
    tree.newReviewItems.push(card);
    const setup: ExamSetup = {
        title: "Median",
        filter: "all",
        decks: [],
        passPercent: 75,
        minutes: null,
        count: 1,
        shuffleOptions: false,
    };
    const q = pickExamQuestions(collectExamCards(tree), setup, () => 0);
    const r = scoreExam(
        setup,
        q,
        [{ ...emptyAnswer(), chosen: [1], sure: true }],
        day - 5000,
        day,
        false,
    );
    const exams = [parseExamFile(formatExamFile(r))];
    expect(exams[0].items[0].right).toBe(true);
    return { card, exams };
}

test("a local exam and the same Test Prep question share one first attempt and exposure", () => {
    const { card, exams } = localExam();
    for (const options of [first.options, ["Four", "Two", "One", "Three"]]) {
        const checks = backup([{ ...copy, options }], [attempt("b", 2 * day)]);
        const topic = viewFor(checks, card, exams).topics.get("topic/Median");
        expect(topic).toMatchObject({
            priority: 1,
            checks: { attempts: 1, firstRight: 1, delayed: false },
        });
        expect(viewFor(checks, card).tested.has("local")).toBe(true);
    }
    const earlyMiss = backup([copy], [attempt("b", day / 2, false)]);
    expect(viewFor(earlyMiss, card, exams).topics.get("topic/Median").checks).toMatchObject({
        attempts: 1,
        firstRight: 0,
        confidentErrors: 1,
        delayed: false,
    });
});

test("different Test Prep options remain independent and another topic does not expose a card", () => {
    const { card, exams } = localExam();
    const later = [attempt("b", 2 * day)];
    const changed = backup([{ ...copy, options: ["Four", "Two", "One", "Five"] }], later);
    expect(viewFor(changed, card, exams).topics.get("topic/Median").checks).toMatchObject({
        attempts: 2,
        firstRight: 2,
        delayed: true,
    });
    for (const q of [
        { ...copy, topic: "Other" },
        { ...copy, options: undefined },
    ]) {
        expect(viewFor(backup([q], later), card).tested.has("local")).toBe(false);
    }
});
