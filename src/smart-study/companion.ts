import type { Check } from "src/smart-study/plan";

type Row = Record<string, unknown>;
function row(value: unknown): Row {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("Invalid record");
    return value as Row;
}
function rows(value: unknown): Row[] {
    if (!Array.isArray(value) || value.length > 100000) throw new Error("Invalid list");
    return value.map(row);
}
function label(value: unknown): string {
    if (typeof value !== "string" || !value.trim() || value.length > 512)
        throw new Error("Invalid topic or identifier");
    return value.trim();
}

// Test Prep v1 stores the prompt and its options separately. Compare those locally, ignoring
// the answer key, explanation and choice order. Incomplete legacy records keep their own IDs.
function promptOf(q: Row, topic: string): string | null {
    if (typeof q.text !== "string" || !q.text.trim()) return null;
    const options: unknown = q.options === undefined ? [] : q.options;
    if (
        !Array.isArray(options) ||
        !options.every((s: unknown): s is string => typeof s === "string" && !!s.trim())
    )
        return null;
    const clean = (s: string) => s.trim().replace(/\r\n?/g, "\n").normalize("NFC");
    return JSON.stringify([topic, clean(q.text), options.map(clean).sort()]);
}

/** Return only identifiers and responses. Never send, render or persist the question bank. */
export function readCompanion(text: string): Check[] {
    if (text.length > 25000000) throw new Error("Backup is too large");
    const file = row(JSON.parse(text));
    const out: Check[] = [];
    const add = (topic: unknown, id: unknown, at: unknown, right: unknown, sure?: unknown) => {
        if (
            typeof at !== "number" ||
            !Number.isSafeInteger(at) ||
            at < 0 ||
            at > 8640000000000000 ||
            typeof right !== "boolean" ||
            (sure !== undefined && typeof sure !== "boolean") ||
            out.length >= 100000
        )
            throw new Error("Invalid response");
        out.push({
            concept: label(topic),
            item: "bank/" + label(id),
            at,
            right,
            sure: typeof sure === "boolean" ? sure : undefined,
        });
    };
    if (file.format === "study-studio-progress" && file.schemaVersion === 1) {
        const study = row(file.study);
        for (const r of rows(study.results)) add(r.topic, r.questionId, r.at, r.right, r.sure);
        for (const exam of rows(study.exams ?? [])) {
            for (const r of rows(exam.answers)) add(r.topic, r.id, exam.at, r.right);
        }
    } else if (file.app === "test-prep-studio" && file.version === 1) {
        const questions = new Map<string, { topic: string; item: string }>();
        const firstIds = new Map<string, string>();
        for (const q of rows(row(file.bank).questions)) {
            const id = label(q.id);
            if (questions.has(id)) throw new Error("Ambiguous question id");
            const topic = label(q.topic);
            const prompt = promptOf(q, topic);
            const item = prompt === null ? id : (firstIds.get(prompt) ?? id);
            if (prompt !== null) firstIds.set(prompt, item);
            questions.set(id, { topic, item });
        }
        for (const a of rows(row(file.progress).attempts)) {
            const q = questions.get(label(a.id));
            if (q) add(q.topic, q.item, a.at, a.right, a.sure);
        }
    } else throw new Error("Unsupported backup");
    return out;
}
