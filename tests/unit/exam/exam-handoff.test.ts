import { emptyAnswer, ExamCardInput, ExamSetup, pickExamQuestions } from "src/exam/exam";
import { draftStatus, makeDraft } from "src/exam/exam-draft";
import { receiveExam, transferText } from "src/exam/exam-handoff";

const cards: ExamCardInput[] = [
    {
        id: "private-id",
        deck: "Units",
        sourcePath: "Private.md",
        front: "One plus one?",
        back: "2",
        isCloze: false,
        suspended: false,
    },
    {
        id: "second",
        deck: "Units",
        sourcePath: "Private.md",
        front: "Who?",
        back: "- [x] Board\n- [ ] CAE",
        isCloze: false,
        suspended: false,
    },
];
const setup: ExamSetup = {
    decks: [],
    count: 2,
    minutes: 5,
    notes: ["Private.md"],
    filter: "all",
    passPercent: 75,
    title: "Exam",
    aiCheck: true,
    aiProvider: "private-endpoint",
};
const questions = pickExamQuestions(cards, setup, () => 0);
const draft = makeDraft(
    {
        setup,
        questions,
        answers: questions.map((q) => ({
            ...emptyAnswer(),
            ...(q.kind === "choice" ? { chosen: [1] } : { typed: "two" }),
            flagged: true,
            sure: false,
        })),
        startedMs: 1000,
        current: 1,
    },
    4000,
);
const target = "mac-1a2b";
const serialized = transferText(draft, target);

describe("explicit exam transfers", () => {
    test("keeps question order, options, flags, answers and original deadline without sharing card text or AI consent", () => {
        expect(serialized).not.toMatch(
            /One plus one|Board|private-id|Private.md|private-endpoint|aiCheck/,
        );
        const restored = receiveExam(serialized, target, [...cards].reverse(), 360000);
        expect(restored.questions).toEqual(draft.questions);
        expect(restored.answers).toEqual(draft.answers);
        expect(restored.current).toBe(1);
        expect(restored.deadlineMs).toBe(draft.deadlineMs);
        expect(restored.setup.notes).toEqual(["Private.md"]);
        expect(restored.setup.aiCheck).toBe(false);
        expect(draftStatus(restored, 360000).timeUp).toBe(true);
    });
    test("rebuilds a deck scope and refuses to inherit an untrusted heading or provider", () => {
        const text = serialized
            .replace('"byNotes":true', '"byNotes":false')
            .replace(
                '"title":"Exam"',
                '"title":"![[private]]","aiCheck":true,"aiProvider":"openai"',
            );
        const copy = receiveExam(text, target, cards, 5000);
        expect(copy.setup).toMatchObject({
            title: "Transferred exam",
            decks: ["Units"],
            aiCheck: false,
        });
        expect(copy.setup.aiProvider).toBeUndefined();
    });
    test("rejects stale, ambiguous and unavailable references", () => {
        for (const other of [
            [],
            [...cards, cards[0]],
            cards.map((c) => ({ ...c, front: "different" })),
            cards.map((c) => ({ ...c, suspended: true })),
        ])
            expect(() => receiveExam(serialized, target, other, 5000)).toThrow();
    });
    test("rejects bad recipient, identifiers, order, choices, timing and schema", () => {
        expect(() => transferText(draft, "../vault")).toThrow();
        expect(() => receiveExam(serialized, "mac-3333", cards, 5000)).toThrow("another device");
        expect(() => receiveExam(serialized, target, cards, 3000)).toThrow();
        for (const text of [
            "{}",
            serialized.replace('"version":1', '"version":2'),
            serialized.replace('"current":1', '"current":2'),
            serialized.replace('"minutes":5', '"minutes":-1'),
            serialized.replace('"chosen":[1]', '"chosen":[0,1]'),
            serialized.replace('"chosen":[1]', '"chosen":[2]'),
            serialized.replace(/"order":\[\d,\d\]/, '"order":[0,0]'),
            serialized.replace('"ms":0', '"ms":-1'),
        ])
            expect(() => receiveExam(text, target, cards, 5000)).toThrow();
    });
});
