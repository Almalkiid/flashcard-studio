import { t } from "src/lang/translate";
import { diffDays } from "src/stats/day-keys";

export interface Candidate {
    id: string;
    concept: string;
    sibling: string;
    state: "new" | "learning" | "review" | "future";
    /** Review allowance is already paid for a repeat on the same day. */
    paid: boolean;
    recall: number;
    overdueDays: number;
    seconds: number;
}

export interface Check {
    concept: string;
    item: string;
    at: number;
    right: boolean;
    sure?: boolean;
}

export interface Evidence {
    attempts: number;
    firstRight: number;
    unsure: number;
    confidentErrors: number;
    recentMiss: boolean;
    delayed: boolean;
}

export interface Topic {
    key: string;
    recallHits: number;
    reviews: number;
    checks: Evidence;
    needs: string[];
    related: string[];
    priority: number;
    advice: string;
}

export function emptyEvidence(): Evidence {
    return {
        attempts: 0,
        firstRight: 0,
        unsure: 0,
        confidentErrors: 0,
        recentMiss: false,
        delayed: false,
    };
}

/** One first attempt per distinct prompt. A later miss still invalidates apparent success.
 * Confidence is optional. Missing confidence never counts as a confident success. */
export function evidenceByConcept(checks: readonly Check[], now: number): Map<string, Evidence> {
    const topics = new Map<string, Evidence>();
    const seen = new Map<string, Set<string>>();
    // Only the earliest successes on two different prompts are needed for comparison.
    // A retry can demonstrate delayed recall without inflating first-attempt accuracy.
    const streakStart = new Map<string, Check[]>();
    for (const c of [...checks].sort((a, b) => a.at - b.at)) {
        if (!Number.isFinite(c.at) || c.at > now || c.at < 0) continue;
        const e = topics.get(c.concept) ?? emptyEvidence();
        topics.set(c.concept, e);
        const items = seen.get(c.concept) ?? new Set<string>();
        seen.set(c.concept, items);
        const fresh = !items.has(c.item);
        if (fresh) {
            items.add(c.item);
            e.attempts++;
            if (c.right) e.firstRight++;
            if (c.sure === false) e.unsure++;
            if (!c.right && c.sure === true) e.confidentErrors++;
        }
        if (!c.right || c.sure === false) {
            e.recentMiss = true;
            e.delayed = false;
            streakStart.delete(c.concept);
        } else if (c.sure === true) {
            const starts = streakStart.get(c.concept) ?? [];
            if (starts.length < 2 && !starts.some((s) => s.item === c.item)) {
                starts.push(c);
                streakStart.set(c.concept, starts);
            }
            if (starts.some((s) => s.item !== c.item && c.at - s.at >= 86400000)) {
                e.delayed = true;
                e.recentMiss = false;
            }
        }
    }
    return topics;
}

/** These are action priorities, never a percentage of mastery or a predicted exam score. */
export function assess(topic: Topic): void {
    const { reviews, recallHits, checks: e } = topic;
    if (e.recentMiss) {
        topic.priority = 4;
        topic.advice =
            e.confidentErrors > 0 ? t("SMART_PLAN_MISCONCEPTION") : t("SMART_PLAN_DIFFERENT");
    } else if (reviews >= 3 && recallHits / reviews < 0.8) {
        topic.priority = 3;
        topic.advice = t("SMART_PLAN_SOURCE");
    } else if (!e.attempts) {
        topic.priority = 2;
        topic.advice = t("SMART_PLAN_FIRST_TRY");
    } else if (!e.delayed) {
        topic.priority = 1;
        topic.advice = t("SMART_PLAN_LATER");
    } else {
        topic.priority = 0;
        topic.advice = t("SMART_PLAN_DELAYED");
    }
}

export interface Budget {
    today: string;
    exam: string;
    minutes: number;
    newLeft: number;
    reviewsLeft: number;
    burySiblings: boolean;
}

export function validDate(date: string): boolean {
    if (!/^\d{4}-\d\d-\d\d$/.test(date)) return false;
    const d = new Date(date + "T00:00:00Z");
    return Number.isFinite(d.valueOf()) && d.toISOString().slice(0, 10) === date;
}

/** Select a finite set, leaving the review engine responsible for order, repeats and all writes. */
export function planStudy(
    cards: readonly Candidate[],
    topics: ReadonlyMap<string, Topic>,
    budget: Budget,
) {
    const { today, exam, burySiblings } = budget;
    const days = validDate(exam) && exam >= today ? Math.max(1, diffDays(today, exam)) : null;
    const byPriority = (a: Candidate, b: Candidate) =>
        (topics.get(b.concept)?.priority ?? 0) - (topics.get(a.concept)?.priority ?? 0) ||
        a.recall - b.recall ||
        b.overdueDays - a.overdueDays ||
        a.id.localeCompare(b.id);
    const learning = cards.filter((c) => c.state === "learning").sort(byPriority);
    const due = cards.filter((c) => c.state === "review").sort(byPriority);
    const fresh = cards.filter((c) => c.state === "new").sort(byPriority);
    const pace = days === null ? 0 : Math.ceil(fresh.length / days);
    let seconds = 0;
    const selected: Candidate[] = [];
    const siblings = new Set<string>();
    let newCount = 0;
    let reviews = 0;
    let available = Math.max(0, Math.min(1440, Math.floor(budget.minutes))) * 60;
    function take(c: Candidate): void {
        if (burySiblings && siblings.has(c.sibling)) return;
        if (c.state === "review" && !c.paid && reviews >= budget.reviewsLeft) return;
        if (c.state === "new" && newCount >= budget.newLeft) return;
        if (!Number.isFinite(c.seconds) || c.seconds <= 0 || !(c.seconds <= available)) return;
        selected.push(c);
        available -= c.seconds;
        seconds += c.seconds;
        siblings.add(c.sibling);
        if (c.state === "new") newCount++;
        if (c.state === "review" && !c.paid) reviews++;
    }
    learning.forEach(take);
    // With a deadline, reserve at most half of the remaining time for first exposures while reviews are due.
    const reserve = due.length ? available / 2 : 0;
    let next = 0;
    while (next < fresh.length && newCount < pace && available - fresh[next].seconds >= reserve)
        take(fresh[next++]);
    due.forEach(take);
    const target = days === null ? Infinity : pace;
    while (next < fresh.length && newCount < target) take(fresh[next++]);
    return {
        ids: selected.map((c) => c.id),
        seconds,
        newCount,
        days,
        pace,
        leftDue: due.length + learning.length - (selected.length - newCount),
        newTotal: fresh.length,
        needsMoreTime: newCount < pace,
    };
}
