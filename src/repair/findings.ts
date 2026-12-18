import type { Card } from "src/data/data-structures/card/flashcard";
import { showsBackOnly } from "src/data/data-structures/card/question";
import { parseMultipleChoice } from "src/data/data-structures/card/questions/multiple-choice";
import { TICKS_PER_DAY } from "src/data/formats";
import type { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import type { ExamItem, ExamResult } from "src/exam/exam";
import { placeKey } from "src/scheduling/custom-study";

export const REPAIR_WINDOW = 30 * TICKS_PER_DAY;
export const EXAM_LIMIT = 20;

export const categories = {
    conflict: "Different answers",
    confusion: "Repeated wrong answers",
    missed: "Difficult cards",
    duplicate: "Possible duplicates",
    split: "Long answers",
};
export type RepairKind = keyof typeof categories;

export interface Finding {
    kind: RepairKind;
    card: Card;
    other?: Card;
    evidence: string;
    suggestion: string;
}

/** Use literal case and punctuation. In formulas and code even a one-letter change may matter. */
function key(text: string): string {
    return text.trim().normalize("NFC");
}

function indexUnique(map: Map<string, Card | null>, value: string, card: Card): void {
    if (value !== "") map.set(value, map.has(value) ? null : card);
}

/** Shuffled option positions are not stable. The stored selection indexes the original options. */
function wrongTexts({ q, a, right }: ExamItem): string[] {
    if (right !== false) return [];
    if (q.kind === "typed") return [key(a.typed)];
    if (q.kind !== "choice" || !q.choice) return [];
    const wrong = new Set<string>();
    for (const i of a.chosen) {
        const option = q.choice.options[i];
        if (option && !option.correct) wrong.add(key(option.text));
    }
    return [...wrong];
}

/** Repeated exam mistakes require two different sittings on the same version of the card. */
function repeatedErrors(
    byKey: Map<string, Card | null>,
    exams: readonly ExamResult[],
): Map<Card, { wrong: string; count: number }> {
    const attempts = new Map<Card, Map<string, Set<number>>>();
    for (const { startedMs, items } of exams) {
        for (const item of items) {
            const { cardId, front, back } = item.q;
            const card = byKey.get(cardId);
            if (!card || card.front !== front || card.back !== back) continue;
            for (const wrong of wrongTexts(item)) {
                if (!wrong) continue;
                const responses = attempts.get(card) ?? new Map<string, Set<number>>();
                const sittings = responses.get(wrong) ?? new Set<number>();
                sittings.add(startedMs);
                responses.set(wrong, sittings);
                attempts.set(card, responses);
            }
        }
    }
    const repeated = new Map<Card, { wrong: string; count: number }>();
    for (const [card, answers] of attempts) {
        for (const [wrong, sittings] of answers) {
            if (sittings.size > (repeated.get(card)?.count ?? 1)) {
                repeated.set(card, { wrong, count: sittings.size });
            }
        }
    }
    return repeated;
}

function splitAdvice(card: Card): Finding | null {
    const answer = card.back.trim();
    const bullets = answer.match(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\S.*$/gm) ?? [];
    if (bullets.length < 3 && answer.length <= 280) return null;
    if (answer.includes("```") || parseMultipleChoice(answer)) return null;
    return {
        kind: "split",
        card,
        evidence:
            bullets.length >= 3
                ? `The answer includes ${bullets.length} list items.`
                : `The answer has ${answer.length} characters.`,
        suggestion:
            bullets.length >= 3
                ? "Try a separate question for each item. Keep the original list as a summary."
                : "Try keeping one fact on the back and moving the explanation into the note.",
    };
}

/**
 * Read-only suggestions. Work scales with the cards and history, even when a prompt occurs thousands of times.
 * Deck aliases share a Card object. Copied cards may share an id, so never attribute history to either copy.
 */
export function repairFindings(
    input: readonly Card[],
    reviews: readonly ReviewLogEntry[],
    exams: readonly ExamResult[],
    now: number,
): Finding[] {
    const cards = new Set(input);
    const byKey = new Map<string, Card | null>();
    const byAnswer = new Map<string, Card | null>();
    for (const card of cards) {
        if (card.meta.id) indexUnique(byKey, card.meta.id, card);
        // An exam taken before the first review will still have the place key.
        indexUnique(byKey, placeKey(card), card);
        if (!showsBackOnly(card.question.questionType)) indexUnique(byAnswer, key(card.back), card);
    }
    const misses = new Map<Card, number>();
    for (const { c, t, k, r } of reviews) {
        if (r !== 1 || k !== 1 || t < now - REPAIR_WINDOW || t > now) continue;
        const card = byKey.get(c);
        if (card) misses.set(card, (misses.get(card) ?? 0) + 1);
    }
    const mistakes = repeatedErrors(byKey, exams);
    const prompts = new Map<string, Map<string, Card>>();
    const groups: Record<RepairKind, Finding[]> = {
        conflict: [],
        confusion: [],
        missed: [],
        duplicate: [],
        split: [],
    };
    for (const card of cards) {
        const mistake = mistakes.get(card);
        const count = misses.get(card) ?? 0;
        if (mistake) {
            const other = byAnswer.get(mistake.wrong);
            const label =
                mistake.wrong.length > 100 ? mistake.wrong.slice(0, 99) + "…" : mistake.wrong;
            groups.confusion.push({
                kind: "confusion",
                card,
                other: other && other !== card ? other : undefined,
                evidence: `You answered “${label}” incorrectly in ${mistake.count} exams.`,
                suggestion: "Add a contrast question. What clue rules out this answer?",
            });
        } else if (card.meta.leech || count >= 2) {
            groups.missed.push({
                kind: "missed",
                card,
                evidence:
                    count >= 2
                        ? `Rated Again on ${count} reviews in 30 days.`
                        : "Marked as a leech.",
                suggestion:
                    "Add a cue that distinguishes this concept, or practise the prerequisite first.",
            });
        }

        // A cloze or mask can share its surrounding text with every sibling by design.
        if (showsBackOnly(card.question.questionType)) continue;
        const front = key(card.front);
        const back = key(card.back);
        if (!front || !back) continue;
        const variants = prompts.get(front) ?? new Map<string, Card>();
        const same = variants.get(back);
        if (same) {
            groups.duplicate.push({
                kind: "duplicate",
                card,
                other: same,
                evidence: "Both the prompt and the answer match.",
                suggestion:
                    "Check the two sources before retiring a copy. The cards may have different histories.",
            });
            continue;
        }
        const first = variants.values().next();
        if (first.done === false) {
            groups.conflict.push({
                kind: "conflict",
                card,
                other: first.value,
                evidence: "These cards ask the same question with different backs.",
                suggestion: "Compare the answers and add the missing context to each prompt.",
            });
        }
        variants.set(back, card);
        prompts.set(front, variants);
        const split = splitAdvice(card);
        if (split) groups.split.push(split);
    }
    return Object.values(groups).flat();
}
