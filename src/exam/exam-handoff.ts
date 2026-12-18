import { ExamCardInput, ExamQuestion, pickExamQuestions } from "src/exam/exam";
import { ExamDraft, makeDraft } from "src/exam/exam-draft";
import { readAnswer, readSetup } from "src/exam/exam-results-file";
import { cyrb53 } from "src/utils/hash";

const HANDOFF = "flashcard-studio/exam";
export const MAX_TRANSFER_BYTES = 2_000_000;
const DEVICE = /^[a-z]+-[0-9a-z]{4}$/;

/** A change detector only. The recipient always supplies the actual card from their local index. */
function fingerprint(
    id: string,
    item: Pick<ExamQuestion, "deck" | "front" | "back" | "sourcePath">,
): string {
    return cyrb53(JSON.stringify([id, item.deck, item.sourcePath ?? "", item.front, item.back]));
}

/** Private transfer, not a deck export. Omit note paths, the questions, keys, AI consent and endpoint. */
export function transferText(draft: ExamDraft, target: string): string {
    if (!DEVICE.test(target)) throw new Error("Enter the device code shown on your other device.");
    const { count, minutes, filter, passPercent, title, shuffleOptions, notes } = draft.setup;
    return JSON.stringify({
        format: HANDOFF,
        version: 1,
        target,
        startedMs: draft.startedMs,
        savedMs: draft.savedMs,
        current: draft.current,
        setup: { count, minutes, filter, passPercent, title, shuffleOptions },
        byNotes: Boolean(notes?.length),
        questions: draft.questions.map((q) => ({
            fingerprint: fingerprint(q.cardId, q),
            order: q.order,
        })),
        // Whitelist response fields. New private draft metadata must never travel implicitly.
        answers: draft.answers.map(({ chosen, typed, selfRight, flagged, ms, sure }) => ({
            chosen,
            typed,
            selfRight,
            flagged,
            ms,
            sure,
        })),
    });
}

function check(valid: unknown): asserts valid {
    if (!valid) throw new Error("Invalid or incomplete exam transfer.");
}

function record(item: unknown): Record<string, unknown> {
    check(item !== null && typeof item === "object" && !Array.isArray(item));
    return item as Record<string, unknown>;
}

function integer(n: unknown, min: number, max: number): n is number {
    return typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
}

function indices(values: unknown, count: number): values is number[] {
    return (
        Array.isArray(values) &&
        values.length <= count &&
        new Set(values).size === values.length &&
        values.every((i: unknown) => integer(i, 0, count - 1))
    );
}

/**
 * Only resolve references to unchanged local cards. The receiving vault controls all rendered
 * Markdown, card ids and paths, even if someone hands us an edited file. Preserve the original clock.
 */
export function receiveExam(
    text: string,
    device: string,
    cards: ExamCardInput[],
    nowMs: number,
): ExamDraft {
    check(text.length <= MAX_TRANSFER_BYTES);
    const raw = record(JSON.parse(text));
    check(raw.format === HANDOFF && raw.version === 1 && typeof raw.byNotes === "boolean");
    if (raw.target !== device) throw new Error("This transfer belongs to another device.");
    const { startedMs, savedMs, current } = raw;
    check(integer(startedMs, 1, nowMs) && integer(savedMs, startedMs, nowMs));
    const setup = readSetup({
        ...record(raw.setup),
        decks: [],
        notes: [],
        aiCheck: false,
        aiProvider: undefined,
    });
    check(
        setup !== null &&
            integer(setup.count, 1, 500) &&
            (setup.minutes === null || integer(setup.minutes, 1, 600)) &&
            setup.passPercent >= 0 &&
            setup.passPercent <= 100,
    );
    // The exam result becomes a Markdown note. Don't copy links or markup into its heading.
    if (!/^[\p{L}\p{M}\p{N} .,:()/'’+_·-]{1,180}$/u.test(setup.title))
        setup.title = "Transferred exam";
    check(Array.isArray(raw.questions) && Array.isArray(raw.answers));
    const items: unknown[] = raw.questions;
    const responses: unknown[] = raw.answers;
    check(items.length > 0 && items.length <= setup.count && items.length === responses.length);
    check(integer(current, 0, items.length - 1));
    const index = new Map<string, ExamCardInput | null>();
    for (const card of cards) {
        const key = fingerprint(card.id, card);
        index.set(key, index.has(key) ? null : card);
    }
    const seen = new Set<string>();
    const questions = items.map((item) => {
        const ref = record(item);
        check(typeof ref.fingerprint === "string");
        const card = index.get(ref.fingerprint);
        if (!card)
            throw new Error(
                "A card is missing, ambiguous or changed. Sync your notes and try again.",
            );
        const [q] = pickExamQuestions([card], setup, () => 0);
        check(q && !seen.has(q.cardId));
        seen.add(q.cardId);
        const count = q.choice?.options.length ?? 0;
        check(indices(ref.order, count) && ref.order.length === count);
        return { ...q, order: ref.order };
    });
    const answers = responses.map((item, i) => {
        const a = readAnswer(item);
        const q = questions[i];
        check(a !== null && a.ms >= 0 && indices(a.chosen, q.choice?.options.length ?? 0));
        check(q.choice?.multiSelect || a.chosen.length <= 1);
        check(
            (q.kind === "typed" || a.typed === "") && (q.kind === "self" || a.selfRight === null),
        );
        return a;
    });
    // A retake stays scoped to the represented notes or decks.
    if (raw.byNotes) setup.notes = [...new Set(questions.map((q) => q.sourcePath ?? ""))];
    else setup.decks = [...new Set(questions.map((q) => q.deck))];
    return makeDraft({ setup, questions, answers, current, startedMs }, savedMs);
}
