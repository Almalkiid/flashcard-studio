import { Card } from "src/data/data-structures/card/flashcard";
import { CardType, type Question } from "src/data/data-structures/card/question";
import { Deck } from "src/data/decks/deck";
import { emptyAnswer, ExamSetup, pickExamQuestions, scoreExam } from "src/exam/exam";
import { collectExamCards } from "src/exam/exam-cards";
import { formatExamFile, parseExamFile } from "src/exam/exam-results-file";
import { DailyLimits } from "src/scheduling/daily-limits";
import { promptKey, snapshot } from "src/smart-study/snapshot";
import { makeDayKeyFn, MS_PER_DAY as day } from "src/stats/day-keys";

function copy(id: string, front = "Median of 1, 2, 4?") {
    const question = {
        note: { filePath: id + ".md" },
        questionType: CardType.SingleLineBasic,
        questionText: { textHash: front },
    } as unknown as Question;
    const card = new Card({ question, cardIdx: 0, front, back: "2" });
    card.meta.id = id;
    return card;
}

test("copies cannot inflate first attempts or prove delayed recall, and a later miss still reopens the concept", () => {
    const a = copy("a"),
        b = copy("b"),
        c = copy("c", "Median of 1, 2, 3?"),
        other = copy("other");
    const deck = Deck.emptyDeck;
    deck.newReviewItems.push(a, b, c, other);
    const cards = new Set(deck.newReviewItems);
    const pool = collectExamCards(deck);
    const exam = (card: Card, end: number, typed = "2", sure = true) => {
        const setup: ExamSetup = {
            title: "Check",
            filter: "all",
            notes: [card.question.note.filePath],
            decks: [],
            count: 1,
            minutes: null,
            passPercent: 75,
        };
        const q = pickExamQuestions(pool, setup, () => 0);
        const result = scoreExam(
            setup,
            q,
            [{ ...emptyAnswer(), typed, sure }],
            end - 5000,
            end,
            false,
        );
        return parseExamFile(formatExamFile(result));
    };
    const exams = [exam(b, 2 * day), exam(a, day)];
    const view = () =>
        snapshot({
            cards,
            eligible: cards,
            exams,
            sources: new Map(
                [...cards].map((card) => [
                    card.question.note.filePath,
                    {
                        concept: card === other ? "Elsewhere" : "Median",
                        needs: [] as string[],
                        links: [] as string[],
                    },
                ]),
            ),
            reviews: [],
            companion: [],
            now: 5 * day,
            day: makeDayKeyFn(0),
            recall: () => 1,
            limits: new DailyLimits(
                { dailyLimitsEnabled: false, newCardsPerDay: 1, reviewsPerDay: 1 },
                { reviewsDone: 0, newDone: 0 },
            ),
        });
    const evidence = () => view().topics.get("topic/Median").checks;
    expect(evidence()).toMatchObject({ attempts: 1, firstRight: 1, delayed: false });
    expect(view().topics.get("topic/Elsewhere").checks.attempts).toBe(0);
    exams.push(exam(c, 3 * day));
    expect(evidence()).toMatchObject({ attempts: 2, delayed: true });
    exams.push(exam(b, 4 * day, "3"));
    expect(evidence()).toMatchObject({
        attempts: 2,
        firstRight: 2,
        delayed: false,
        recentMiss: true,
    });
    exams.splice(0, exams.length, exam(b, 2 * day), exam(a, day, "3"));
    expect(evidence()).toMatchObject({
        attempts: 1,
        firstRight: 0,
        confidentErrors: 1,
        delayed: false,
    });
    exams.splice(0, exams.length, exam(a, day, "2", false));
    expect(evidence()).toMatchObject({ attempts: 1, unsure: 1 });
    expect(view().tested).toEqual(new Set(["a", "b"]));
});

test("prompt matching preserves option sets, case, units and math while ignoring a choice shuffle and its explanation", () => {
    const key = (front: string, back: string) => promptKey({ front, back });
    const original = key("Which?", "- [x] A\n- [ ] B\nExplanation: rule");
    expect(key("Which?", "- [ ] B\n- [x] A")).toBe(original);
    expect(key("Which?", "- [x] A\n- [ ] C")).not.toBe(original);
    expect(key("Which?", "Assume x > 0\n- [x] A\n- [ ] B")).not.toBe(original);
    expect(key("1 m", "100 cm")).not.toBe(key("1 M", "100 cm"));
    expect(key("$a+b$", "2")).not.toBe(key("$a-b$", "2"));
    expect(key("Café", "Yes")).toBe(key("Cafe\u0301", "Yes"));
});
