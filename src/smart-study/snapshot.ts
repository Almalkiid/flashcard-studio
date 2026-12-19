import type { Card } from "src/data/data-structures/card/flashcard";
import { parseMultipleChoice } from "src/data/data-structures/card/questions/multiple-choice";
import type { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import type { ExamResult } from "src/exam/exam";
import { t } from "src/lang/translate";
import { cardKey, placeKey } from "src/scheduling/custom-study";
import type { DailyLimits } from "src/scheduling/daily-limits";
import { isReviewCard } from "src/scheduling/schedule/fsrs-state";
import type { CompanionCheck } from "src/smart-study/companion";
import {
    assess,
    Candidate,
    Check,
    emptyEvidence,
    evidenceByConcept,
    Topic,
} from "src/smart-study/plan";
import { choiceKey, cleanPrompt } from "src/smart-study/prompt";
import { DayKeyFn, MS_PER_DAY } from "src/stats/day-keys";

export interface Source {
    concept?: string;
    needs: string[];
    links: string[];
}
export interface StudyTopic extends Topic {
    paths: Set<string>;
    ids: Set<string>;
    title: string;
}

export interface StudyInput {
    cards: Set<Card>;
    eligible: Set<Card>;
    sources: Map<string, Source>;
    reviews: ReviewLogEntry[];
    exams: ExamResult[];
    companion: CompanionCheck[];
    now: number;
    limits: DailyLimits;
    recall: (card: Card) => number;
    day: DayKeyFn;
}

// Ambiguous identifiers are never resolved by whichever note happened to be scanned last.
function addUnique<T>(index: Map<string, T | null>, key: string, value: T): void {
    index.set(key, index.has(key) && index.get(key) !== value ? null : value);
}

// Compare the question shown to the learner within a concept. Keep case, punctuation,
// units and option text. Shuffling options or changing an explanation adds no new prompt.
export function promptKey({ front, back }: Pick<Card, "front" | "back">): string {
    const choice = parseMultipleChoice(back);
    return choice
        ? choiceKey(
              front,
              choice.options.map((o) => o.text),
              choice.lead,
              choice.multiSelect,
          )
        : JSON.stringify([cleanPrompt(front), cleanPrompt(back)]);
}

export function snapshot(input: StudyInput) {
    const { cards, eligible, sources, reviews, exams, now } = input;
    const topics = new Map<string, StudyTopic>();
    const byId = new Map<string, Card | null>();
    const grouped = new Map<Card, StudyTopic>();
    const byName = new Map<string, StudyTopic | null>();
    const byPath = new Map<string, Set<string>>();
    for (const card of cards) {
        const path = card.question.note.filePath;
        const headings = card.question.questionContext ?? [];
        const explicit = sources.get(path)?.concept;
        const title = explicit ?? ([...headings].pop() || card.question.note.file.basename);
        const key = explicit ? "topic/" + explicit : JSON.stringify([path, ...headings]);
        let topic = topics.get(key);
        if (!topic) {
            topic = {
                key,
                title,
                paths: new Set(),
                ids: new Set(),
                reviews: 0,
                recallHits: 0,
                checks: emptyEvidence(),
                needs: [],
                related: [],
                priority: 0,
                advice: "",
            };
            topics.set(key, topic);
        }
        addUnique(byName, title, topic);
        topic.paths.add(path);
        if (!byPath.has(path)) byPath.set(path, new Set());
        byPath.get(path).add(key);
        const id = cardKey(card);
        addUnique(byId, id, card);
        addUnique(byId, placeKey(card), card);
        grouped.set(card, topic);
        if (eligible.has(card)) topic.ids.add(id);
    }
    // Keep recall separate from quiz scores. Count only the first genuine review per card/study day.
    const first = new Map<string, ReviewLogEntry>();
    const speed = new Map<string, { ms: number; n: number }>();
    let timed = 0,
        total = 0;
    for (const e of reviews) {
        if (e.t < now - 30 * MS_PER_DAY || e.t > now || !e.r || e.k === 3 || e.k === 4) continue;
        const card = byId.get(e.c);
        if (!card) continue;
        const topic = grouped.get(card);
        if (e.ms >= 1000 && e.ms <= 120000) {
            const record = speed.get(topic.key) ?? { ms: 0, n: 0 };
            record.ms += e.ms;
            record.n++;
            speed.set(topic.key, record);
            total += e.ms;
            timed++;
        }
        if (e.k !== 1) continue;
        const key = e.c + "/" + input.day(e.t);
        if (!first.has(key) || first.get(key).t > e.t) first.set(key, e);
    }
    for (const e of first.values()) {
        const topic = grouped.get(byId.get(e.c));
        topic.reviews++;
        if (e.r !== 1) topic.recallHits++;
    }
    const checks: Check[] = [];
    const seenPrompts = new Map<StudyTopic, Set<string>>();
    function markSeen(topic: StudyTopic, prompt: string): void {
        if (!seenPrompts.has(topic)) seenPrompts.set(topic, new Set());
        seenPrompts.get(topic).add(prompt);
    }
    for (const exam of exams) {
        for (const { q, a, right } of exam.items) {
            const card = byId.get(q.cardId);
            if (!card || q.front !== card.front || q.back !== card.back) continue;
            const topic = grouped.get(card);
            const prompt = promptKey(card);
            markSeen(topic, prompt);
            if (right === null || q.kind === "self") continue;
            checks.push({
                concept: topic.key,
                item: "card/" + prompt,
                at: exam.endedMs,
                right,
                sure: a.sure,
            });
        }
    }
    let matched = 0;
    for (const check of input.companion) {
        const topic = byName.get(check.concept);
        if (!topic || check.at > now) continue;
        matched++;
        if (check.choiceKey) markSeen(topic, check.choiceKey);
        checks.push({
            ...check,
            concept: topic.key,
            item: check.choiceKey ? "card/" + check.choiceKey : check.item,
        });
    }
    // Copies share exposure, but their separate schedules and review histories are untouched.
    const tested = new Set<string>();
    for (const [card, topic] of grouped) {
        if (seenPrompts.get(topic)?.has(promptKey(card))) tested.add(cardKey(card));
    }
    const evidence = evidenceByConcept(checks, now);
    for (const topic of topics.values()) {
        topic.checks = evidence.get(topic.key) ?? emptyEvidence();
        assess(topic);
        const needs = new Set<string>();
        const related = new Set<string>();
        for (const path of topic.paths) {
            const source = sources.get(path);
            for (const label of source?.needs ?? []) {
                const key = byName.get(label)?.key;
                if (key && key !== topic.key) needs.add(key);
            }
            // A note link is contextual evidence only, never an inferred prerequisite.
            for (const link of source?.links ?? []) {
                const targets = byPath.get(link);
                if (targets?.size === 1) {
                    const [key] = targets;
                    if (key !== topic.key) related.add(key);
                }
            }
        }
        topic.needs = [...needs];
        topic.related = [...related].filter((key) => !needs.has(key));
    }
    // One hop only, so cycles are safe and unrelated graph order cannot change the plan.
    const boost = new Set<string>();
    for (const topic of topics.values()) {
        if (topic.priority >= 3)
            for (const key of topic.needs) if (!topics.get(key).checks.delayed) boost.add(key);
    }
    for (const key of boost) {
        const topic = topics.get(key);
        topic.priority += 2;
        topic.advice = t("SMART_PLAN_WEAK", { advice: topic.advice });
    }
    const candidates: Candidate[] = [];
    let ambiguous = 0;
    for (const card of eligible) {
        const id = cardKey(card);
        if (byId.get(id) !== card) {
            ambiguous++;
            continue;
        }
        const topic = grouped.get(card);
        if (!topic) continue;
        const timing = speed.get(topic.key);
        const mean = timing?.n >= 3 ? timing.ms / timing.n : timed ? total / timed : 10000;
        candidates.push({
            id,
            concept: topic.key,
            sibling: card.question.questionText.textHash,
            state: card.isNew
                ? "new"
                : !card.isDue
                  ? "future"
                  : isReviewCard(card.scheduleInfo)
                    ? "review"
                    : "learning",
            paid: input.limits.countedToday(card.meta.id),
            recall: card.isNew ? 1 : input.recall(card),
            overdueDays: card.isNew
                ? 0
                : Math.max(0, (now - card.scheduleInfo.dueDateAsUnix) / MS_PER_DAY),
            seconds: Math.max(2, Math.ceil(mean / 1000)),
        });
    }
    return { topics, candidates, tested, matched, ambiguous, timed };
}
