import { Card } from "src/data/data-structures/card/flashcard";
import { CardType, type Question } from "src/data/data-structures/card/question";
import { parseMultipleChoice } from "src/data/data-structures/card/questions/multiple-choice";
import type { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import { emptyAnswer, type ExamItem, type ExamResult } from "src/exam/exam";
import { REPAIR_WINDOW, repairFindings } from "src/repair/findings";
import { placeKey } from "src/scheduling/custom-study";

function card(id: string, front: string, back: string, questionType = CardType.SingleLineBasic) {
    const question = {
        questionType,
        note: { filePath: id + ".md" },
        questionText: { textHash: "hash" },
    } as unknown as Question;
    const result = new Card({ question, front, back, cardIdx: 0 });
    result.meta.id = id;
    return result;
}

function review(
    c: string,
    t = 1,
    k: ReviewLogEntry["k"] = 1,
    r: ReviewLogEntry["r"] = 1,
): ReviewLogEntry {
    return { c, t, k, r, ivl: 1, li: 1, ms: 5000, dk: "", f: "" };
}

function sitting(startedMs: number, item: ExamItem): ExamResult {
    return { startedMs, items: [item] } as ExamResult;
}

function answer(c: Card, typed = "Mode"): ExamItem {
    return {
        q: {
            cardId: c.meta.id,
            deck: "Stats",
            kind: "typed",
            front: c.front,
            back: c.back,
            choice: null,
            order: [],
        },
        a: { ...emptyAnswer(), typed },
        right: false,
    };
}

describe("repair suggestions", () => {
    test("groups deck aliases, matches Unicode and compares each distinct answer with the first once", () => {
        const original = card("a", "Café", "Coffee");
        const copy = card("b", "Cafe\u0301 ", "Coffee");
        const other = card("c", "Café", "Shop");
        const different = card("d", "CAFÉ", "Coffee");
        const cards = [original, copy, other, different, original, copy];
        expect(repairFindings(cards, [], [], 0)).toMatchObject([
            { kind: "conflict", card: other, other: original },
            { kind: "duplicate", card: copy, other: original },
        ]);
    });

    test("does not compare cloze siblings, masks, empty prompts, code lists or multiple choice options as long answers", () => {
        const cards = [
            card("a", "…", "A", CardType.Cloze),
            card("b", "…", "B", CardType.Cloze),
            card("c", "…", "B", CardType.ImageOcclusion),
            card("d", "", "B"),
            card("e", "Pick", "- [x] A\n- [ ] B\n- [ ] C"),
            card("f", "Code", "```\n- a\n- b\n- c\n```"),
        ];
        expect(repairFindings(cards, [], [], 0)).toEqual([]);
    });

    test("suggests separate prompts for a list and preserving a summary without editing anything", () => {
        const list = card("a", "Plan", "1. Scope\n2. Timeline\n3. Budget");
        const long = card("b", "Describe", "x".repeat(281));
        const before = JSON.stringify([list, long]);
        expect(repairFindings([list, long], [], [], 0)).toMatchObject([
            { kind: "split", evidence: "The answer includes 3 list items." },
            { kind: "split", evidence: "The answer has 281 characters." },
        ]);
        expect(JSON.stringify([list, long])).toBe(before);
    });

    test("counts only review misses over the past month, includes marked leeches, excludes ambiguous ids", () => {
        const x = card("x", "A", "Different");
        const leech = card("y", "B", "Next");
        leech.meta.leech = leech.meta.suspended = true;
        const copy1 = card("dup", "C", "Word");
        const copy2 = card("dup", "D", "Item");
        const reviews = [
            review("x", -1),
            review("x", REPAIR_WINDOW + 1),
            review("x", 10, 0),
            review("x", 10, 2),
            review("x", 10, 3),
            review("x", 10, 1, 2),
            review("x", 0),
            review("dup"),
            review("dup", 2),
        ];
        const cards = [x, leech, copy1, copy2];
        expect(repairFindings(cards, reviews, [], REPAIR_WINDOW)).toMatchObject([
            { kind: "missed", card: leech },
        ]);
        expect(
            repairFindings(cards, [...reviews, review("x")], [], REPAIR_WINDOW)[0].evidence,
        ).toContain("2 reviews");
    });

    test("links a repeated wrong answer to the unique other card that teaches it, even after acquiring an id", () => {
        const mean = card("m", "Average?", "Mean");
        const mode = card("o", "Most frequent?", "Mode");
        const first = answer(mean);
        first.q.cardId = placeKey(mean);
        const exams = [sitting(1, first), sitting(2, answer(mean, " Mode "))];
        expect(repairFindings([mean, mode], [], exams, 3)).toMatchObject([
            {
                kind: "confusion",
                card: mean,
                other: mode,
                evidence: "You answered “Mode” incorrectly in 2 exams.",
            },
        ]);
        expect(
            repairFindings([mean, mode, card("b", "Other?", "Mode")], [], exams, 3)[0].other,
        ).toBeUndefined();
    });

    test("ignores changed cards, empty or accepted answers, duplicate exam copies and self grading", () => {
        const mean = card("m", "Average?", "Mean");
        const item = answer(mean);
        const altered = answer(mean);
        altered.q.back = "New";
        const self = answer(mean);
        self.q.kind = "self";
        const exams = [
            sitting(1, item),
            sitting(1, item),
            sitting(2, altered),
            sitting(3, self),
            sitting(4, { ...item, right: true }),
            sitting(5, answer(mean, "")),
            sitting(6, answer(mean, "")),
        ];
        expect(repairFindings([mean], [], exams, 6)).toEqual([]);
    });

    test("compares wrong options across shuffled exams and ignores correct options, invalid indices and repeated clicks", () => {
        const c = card("x", "States of water", "- [x] Gas\n- [x] Solid\n- [ ] Metal");
        const item = answer(c);
        item.q.kind = "choice";
        item.q.choice = parseMultipleChoice(c.back);
        item.q.order = [2, 1, 0];
        item.a.chosen = [1, 2, 2, 77];
        const exam1 = sitting(1, item);
        expect(repairFindings([c], [], [exam1], 1)).toEqual([]);
        const exam2 = sitting(2, { ...item, q: { ...item.q, order: [0, 1, 2] } });
        expect(repairFindings([c], [], [exam1, exam2], 2)[0].evidence).toContain("Metal");
    });
});
