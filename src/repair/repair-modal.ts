import "src/repair/repair.css";
import { Modal, Notice } from "obsidian";

import type { Card } from "src/data/data-structures/card/flashcard";
import { showsBackOnly } from "src/data/data-structures/card/question";
import { readExamResults } from "src/exam/exam-store";
import { t } from "src/lang/translate";
import {
    categories,
    EXAM_LIMIT,
    type Finding,
    REPAIR_WINDOW,
    repairFindings,
} from "src/repair/findings";
import { monthsCovering } from "src/scheduling/daily-limits";
import { ReviewItemState } from "src/scheduling/schedule/review-item";
import { suspendedCardText } from "src/scheduling/suspended-cards";
import type FlashcardStudioPlugin from "src/studio-plugin";
import { openQuestionInNote } from "src/ui/open-question";

const PAGE_SIZE = 12;

/** No writes or provider calls. A repair starts by opening the relevant source at its question. */
export function openRepair(plugin: FlashcardStudioPlugin): void {
    if (plugin.ensureReady()) new RepairModal(plugin).open();
}

function excerpt(text: string): string {
    return text.length > 220 ? text.slice(0, 219) + "…" : text;
}

export class RepairModal extends Modal {
    private closed = false;

    constructor(private readonly plugin: FlashcardStudioPlugin) {
        super(plugin.app);
    }

    async onOpen(): Promise<void> {
        this.setTitle(t("SMART_REPAIR"));
        const root = this.contentEl;
        root.textContent = t("STUDY_HELP_CHECKING");
        const { dataManager } = this.plugin;
        const now = Date.now();
        try {
            await dataManager.sync();
            if (this.closed) return;
            const [reviews, exams] = await Promise.allSettled([
                dataManager.reviewLog.readMonths(monthsCovering(now - REPAIR_WINDOW, now)),
                readExamResults(this.app, EXAM_LIMIT),
            ]);
            if (this.closed) return;
            const cards = dataManager.vaultIndex.reviewableRoot.getFlattenedReviewItemArray(
                ReviewItemState.AnyItem,
                true,
            );
            root.empty();
            if (reviews.status === "rejected" || exams.status === "rejected") {
                root.createEl("p", {
                    text: t("STUDY_HELP_HISTORY"),
                });
            }
            this.showFindings(
                repairFindings(
                    cards,
                    reviews.status === "fulfilled" ? reviews.value : [],
                    exams.status === "fulfilled" ? exams.value : [],
                    now,
                ),
            );
        } catch {
            if (!this.closed) root.textContent = t("STUDY_HELP_RETRY");
        }
    }

    onClose(): void {
        this.closed = true;
        this.contentEl.empty();
    }

    private showFindings(findings: Finding[]): void {
        const root = this.contentEl;
        root.createEl("p", {
            cls: "fs-repair-summary",
            text: t("STUDY_HELP_SUMMARY", { limit: EXAM_LIMIT }),
        });
        if (!findings.length) {
            root.createEl("p", { text: t("STUDY_HELP_EMPTY") });
            return;
        }
        const bar = root.createDiv({ cls: "fs-repair-bar" });
        const select = bar.createEl("select", {
            cls: "dropdown",
            attr: { "aria-label": t("STUDY_HELP_FILTER") },
        });
        select.createEl("option", {
            text: t("STUDY_HELP_ALL", { count: findings.length }),
            attr: { value: "" },
        });
        for (const [kind, label] of Object.entries(categories)) {
            const count = findings.filter((f) => f.kind === kind).length;
            if (count)
                select.createEl("option", {
                    text: `${t(label)} (${count})`,
                    attr: { value: kind },
                });
        }
        const prev = bar.createEl("button", { text: t("PREVIOUS") });
        const next = bar.createEl("button", { text: t("NEXT") });
        const page = bar.createSpan({ attr: { "aria-live": "polite" } });
        const rows = root.createDiv({ cls: "fs-repair-rows" });
        let start = 0;
        let shown = findings;
        const render = () => {
            const end = Math.min(shown.length, start + PAGE_SIZE);
            prev.disabled = start === 0;
            next.disabled = end >= shown.length;
            page.textContent = t("STUDY_HELP_PAGE", {
                first: start + 1,
                last: end,
                total: shown.length,
            });
            rows.empty();
            for (const finding of shown.slice(start, end)) this.renderRow(rows, finding);
            rows.scrollTop = 0;
        };
        select.addEventListener("change", () => {
            start = 0;
            shown = select.value ? findings.filter((f) => f.kind === select.value) : findings;
            render();
        });
        prev.addEventListener("click", () => {
            start -= PAGE_SIZE;
            render();
        });
        next.addEventListener("click", () => {
            start += PAGE_SIZE;
            render();
        });
        render();
    }

    private renderRow(container: HTMLElement, finding: Finding): void {
        const row = container.createEl("section", { cls: "fs-repair-row" });
        row.createEl("strong", { text: excerpt(suspendedCardText(finding.card)) });
        row.createDiv({ text: finding.evidence });
        row.createDiv({ cls: "fs-repair-summary", text: finding.suggestion });
        const details = row.createEl("details");
        details.createEl("summary", {
            text: finding.other ? t("STUDY_HELP_COMPARE") : t("STUDY_HELP_REVIEW"),
        });
        this.source(details, finding.card);
        if (finding.other) this.source(details, finding.other);
    }

    private source(parent: HTMLElement, card: Card): void {
        const { question } = card;
        const source = parent.createDiv({ cls: "fs-repair-source" });
        const prompt = suspendedCardText(card);
        const preview = showsBackOnly(question.questionType) ? prompt : `${prompt} → ${card.back}`;
        source.createDiv({ text: excerpt(preview) });
        const location = `${question.note.filePath} · ${question.lineNo + 1}`;
        source.createDiv({ cls: "fs-repair-summary", text: location });
        const button = source.createEl("button", { text: t("SUSPENDED_OPEN_NOTE") });
        button.setAttribute("aria-label", `${t("SUSPENDED_OPEN_NOTE")} · ${location}`);
        button.addEventListener("click", () => {
            this.close();
            void openQuestionInNote(this.app, question)
                .catch(() => false)
                .then((found) => {
                    if (!found) new Notice(t("STUDY_HELP_OPEN_ERROR"));
                });
        });
    }
}
