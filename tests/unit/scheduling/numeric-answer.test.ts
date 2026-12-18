import { emptyAnswer, ExamCardInput, ExamSetup, pickExamQuestions, scoreExam } from "src/exam/exam";
import { aiCheckIndexes } from "src/exam/exam-ai-check";
import { compareTypedAnswer, typedAnswerTarget } from "src/scheduling/typed-answer";

describe("opt-in numeric answers", () => {
    test.each([
        ["@num 0.5", "1/2"],
        ["@num 1/2", "5e-1"],
        ["@num -0.03", "−3E−2"],
        ["@num +.25", "0.25000"],
        ["@num 9.81 ± 0.02 m/s²", "9.79 m/s^2"],
        ["@num 9.81 ± 0.02 m/s²", "983cm/s²"],
        ["@num 9.81 +/- 0.02 m/s^2", "9.83m/s²"],
        ["@num 1 ± .1 m", "110 cm"],
        ["@num 36 km/h", "10m/s"],
        ["@num 20 %", "20.0%"],
        ["@num 0.75 kg", "750000 mg"],
        ["@num 1 h", "60min"],
        ["@num 0.00001 V", "1e-2 mV"],
        ["@num 3.14 ± 1/100", "3.15"],
    ])("%s accepts %s", (target, typed) => {
        expect(typedAnswerTarget(target)).toEqual(target);
        const result = compareTypedAnswer(typed, target, false);
        expect(result).toMatchObject({
            numeric: true,
            exact: true,
            typed: [{ kind: "ok", text: typed }],
        });
        expect(result.expected[0].text).toBe(target.slice(5));
    });

    test.each([
        ["@num 9.81 ± 0.02 m/s²", "9.83000000000000001 m/s²"],
        ["@num 1 m", "1 M"],
        ["@num 1 m", "1 s"],
        ["@num 1 m", "1"],
        ["@num 1", "1 m"],
        ["@num 1", "1/0"],
        ["@num 1", "1+0"],
        ["@num -3", "3"],
        ["@num 0", "1e-999"],
        ["@num 0", " "],
        ["@num 1", "1" + " ".repeat(120)],
        ["@num 1", "NaN"],
        ["@num 1", "1,0"],
        ["@num 1", "1 ± 0.1"],
        ["@num 20%", "20"],
        ["@num 1 J", "1 kJ"],
    ])("%s rejects %s", (target, typed) => {
        const result = compareTypedAnswer(typed, target, true);
        expect(result).toMatchObject({ numeric: true, exact: false });
        expect(result.expected).toEqual([{ kind: "missing", text: target.slice(5) }]);
        expect(result.typed).toEqual(typed.trim() === "" ? [] : [{ kind: "wrong", text: typed }]);
    });

    test.each([
        "@num",
        "@num 1/0",
        "@num Infinity",
        "@num 1e999",
        "@num 1 ± -1 m",
        "@num 2 kmh",
        "@num 3 ±",
        "@num 3+2",
        "@num 5; alert(1)",
        "@num " + "1".repeat(120),
    ])("invalid %s is left for self-marking", (target) =>
        expect(typedAnswerTarget(target)).toBeNull(),
    );

    test("ordinary short answers still use the original text comparison", () => {
        expect(compareTypedAnswer("1/2", "0.5", false).exact).toBe(false);
        expect(compareTypedAnswer("1 M", "1 m", false).exact).toBe(true);
        expect(typedAnswerTarget("@numbers")).toBe("@numbers");
    });

    test("exams use the same rules, with no AI fallback even on unit errors", () => {
        const setup: ExamSetup = {
            decks: [],
            count: 1,
            minutes: null,
            filter: "all",
            passPercent: 60,
            title: "Physics",
            aiCheck: true,
        };
        const cards: ExamCardInput[] = [
            {
                id: "q1",
                deck: "Physics",
                front: "Distance?",
                back: "@num 1 ± .1 m",
                isCloze: false,
                suspended: false,
            },
        ];
        const questions = pickExamQuestions(cards, setup, () => 0);
        expect(questions[0].kind).toBe("typed");
        const score = (typed: string) =>
            scoreExam(setup, questions, [{ ...emptyAnswer(), typed }], 0, 1000, false);
        expect(score("105 cm").items[0].right).toBe(true);
        expect(score("1 s").items[0].right).toBe(false);
        expect(aiCheckIndexes(score("1 s"))).toEqual([]);
    });
});
