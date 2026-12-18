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

/** Read only the topic, attempt and confidence fields from the companions' version-one backups.
 * Never send, render or persist their question banks. */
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
        const topics = new Map<string, string>();
        for (const q of rows(row(file.bank).questions)) {
            const id = label(q.id);
            if (topics.has(id)) throw new Error("Ambiguous question id");
            topics.set(id, label(q.topic));
        }
        for (const a of rows(row(file.progress).attempts)) {
            const id = label(a.id);
            if (topics.has(id)) add(topics.get(id), id, a.at, a.right, a.sure);
        }
    } else throw new Error("Unsupported backup");
    return out;
}
