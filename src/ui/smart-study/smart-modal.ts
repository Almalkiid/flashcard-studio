import "src/ui/smart-study/smart.css";
import { Modal, Notice } from "obsidian";

import { type ExamStart, pickExamQuestions } from "src/exam/exam";
import { collectExamCards } from "src/exam/exam-cards";
import { readExamResults } from "src/exam/exam-store";
import { t } from "src/lang/translate";
import { openRepair } from "src/repair/repair-modal";
import { allowanceFor, cardKey, isAvailable } from "src/scheduling/custom-study";
import { countToday, DailyLimits } from "src/scheduling/daily-limits";
import { FlashcardReviewMode } from "src/scheduling/review/review-mode";
import { createCardRisk } from "src/scheduling/review/review-order";
import { ReviewItemState } from "src/scheduling/schedule/review-item";
import { readCompanion } from "src/smart-study/companion";
import { Check, planStudy, validDate } from "src/smart-study/plan";
import { snapshot, Source, StudyTopic } from "src/smart-study/snapshot";
import type FlashcardStudioPlugin from "src/studio-plugin";
import { currentDayKeyFn } from "src/ui/statistics-view/stats-data";
import { globalDateProvider } from "src/utils/clock";

interface Actions {
    review(ids: string[]): Promise<void>;
    exam(start: ExamStart): Promise<void>;
}
const storageKey = "fs-smart-study-v1";

function strings(value: unknown): string[] {
    const parts: unknown[] = Array.isArray(value) ? value : [value];
    return parts
        .filter((v): v is string => typeof v === "string" && !!v.trim())
        .map((v) => v.trim());
}

export function openSmartStudy(plugin: FlashcardStudioPlugin, actions?: Actions): void {
    new SmartStudyModal(
        plugin,
        actions ?? {
            review: (ids) =>
                plugin.uiManager.openDeckContainer(FlashcardReviewMode.Review, undefined, {
                    type: "smart",
                    ids,
                }),
            exam: (start) => plugin.uiManager.startExam(start),
        },
    ).open();
}

function button(parent: HTMLElement, label: string, run: () => void, primary = false) {
    const item = parent.createEl("button", {
        text: label,
        cls: primary ? "mod-cta" : "",
        attr: { type: "button" },
    });
    item.addEventListener("click", run);
    return item;
}

export class SmartStudyModal extends Modal {
    private closed = false;
    constructor(
        private plugin: FlashcardStudioPlugin,
        private actions: Actions,
    ) {
        super(plugin.app);
    }
    onClose(): void {
        this.closed = true;
        this.contentEl.empty();
    }
    async onOpen(): Promise<void> {
        this.modalEl.addClass("fs-smart-modal");
        this.setTitle(t("SMART_STUDY"));
        const root = this.contentEl;
        root.setText("Reading cards and recent results…");
        try {
            const data = this.plugin.dataManager;
            await data.sync();
            const [reviews, exams] = await Promise.all([
                data.reviewLog.readAll(),
                readExamResults(this.app, 50),
            ]);
            if (this.closed) return;
            const now = globalDateProvider.nowMs;
            const today = globalDateProvider.today.format("YYYY-MM-DD");
            const settings = data.settingsManager.settings;
            const limits = new DailyLimits(
                settings,
                countToday(reviews, globalDateProvider.studyDayStartMs),
                allowanceFor(data.data.limitOverride, today),
            );
            const tree = data.vaultIndex.reviewableRoot;
            const cards = new Set(tree.getFlattenedReviewItemArray(ReviewItemState.AnyItem, true));
            const eligible = new Set(
                [...cards].filter(
                    (c) =>
                        isAvailable(c, today) && !data.vaultIndex.buriedCards.includes(c.question),
                ),
            );
            const sources = new Map<string, Source>();
            const cache = this.app.metadataCache;
            for (const card of cards) {
                const path = card.question.note.filePath;
                if (sources.has(path)) continue;
                const fm = cache.getCache(path)?.frontmatter;
                sources.set(path, {
                    concept: strings(fm?.["fs-concept"])[0],
                    needs: strings(fm?.["fs-prerequisites"]),
                    links: Object.keys(cache.resolvedLinks[path] ?? {}).slice(0, 100),
                });
            }
            const model = {
                cards,
                eligible,
                sources,
                reviews,
                exams,
                limits,
                now,
                recall: createCardRisk(settings, now),
                day: currentDayKeyFn(),
            };
            let companion: Check[] = [];
            let view = snapshot({ ...model, companion });
            const saved = this.app.loadLocalStorage(storageKey) as {
                minutes?: number;
                exam?: string;
                deck?: string;
            } | null;
            root.empty();
            const fields = root.createDiv({ cls: "fs-smart-fields" });
            const scope = fields.createEl("label", { text: "Deck" }).createEl("select");
            scope.createEl("option", { text: "All decks", value: "" });
            const decks = new Map(
                tree.toDeckArray().map((d) => [d.getTopicPath().path.join("/"), d]),
            );
            for (const path of decks.keys())
                if (path) scope.createEl("option", { text: path, value: path });
            scope.value = saved?.deck && decks.has(saved.deck) ? saved.deck : "";
            const minutes = fields
                .createEl("label", { text: "Minutes" })
                .createEl("input", { attr: { type: "number", min: "1", max: "1440", step: "1" } });
            minutes.value = String(Number.isInteger(saved?.minutes) ? saved.minutes : 20);
            const date = fields
                .createEl("label", { text: "Exam date (optional)" })
                .createEl("input", { attr: { type: "date", min: today } });
            if (typeof saved?.exam === "string" && validDate(saved.exam) && saved.exam >= today)
                date.value = saved.exam;
            const panel = root.createDiv({
                cls: "fs-smart-summary",
                attr: { "aria-live": "polite" },
            });
            const tools = root.createDiv({ cls: "fs-smart-tools" });
            button(tools, t("SMART_REPAIR"), () => {
                this.close();
                openRepair(this.plugin);
            });
            const file = tools.createEl("input", {
                attr: {
                    type: "file",
                    accept: ".json",
                    "aria-label": "Open companion progress backup",
                },
            });
            file.hidden = true;
            button(tools, "Use Studio backup…", () => file.click());
            const forget = button(tools, "Clear backup", () => {
                companion = [];
                file.value = "";
                view = snapshot({ ...model, companion });
                draw();
            });
            const message = root.createDiv({ cls: "fs-smart-muted" });
            const conceptHeader = root.createDiv({ cls: "fs-smart-tools" });
            conceptHeader.createEl("h3", { text: "Concepts" });
            const search = conceptHeader.createEl("input", {
                attr: {
                    type: "search",
                    placeholder: "Find a concept",
                    "aria-label": "Find a concept",
                },
            });
            const list = root.createDiv({ cls: "fs-smart-list" });
            const more = root.createEl("details");
            more.createEl("summary", { text: "How this plan works" });
            more.createEl("p", {
                text: "Recall uses the first review per card per study day in the last 30 days. Checks count distinct, answered prompts across the last 50 exams and any selected backup. Self-marked questions are excluded. These are practice signals, not predicted exam scores.",
            });
            more.createEl("p", {
                text: "Headings group cards within each note. Set fs-concept and fs-prerequisites in note properties for named links. Related notes use existing Obsidian links. Backups from the companion apps match exact, unambiguous concept names across the vault. They stay in memory for this window only.",
            });
            let pageSize = 20;
            let included = new Set<string>();
            let topics: StudyTopic[] = [];
            const startExam = (topic: StudyTopic) => {
                const setup: ExamStart["setup"] = {
                    title:
                        "Check · " +
                        topic.title.replace(/[^\p{L}\p{M}\p{N} .,:()'’+_·-]/gu, " ").slice(0, 150),
                    count: 10,
                    minutes: null,
                    decks: [] as string[],
                    filter: "all" as const,
                    passPercent: settings.examPassPercent,
                };
                const pool = collectExamCards(tree).filter(
                    (c) => included.has(c.id) && topic.ids.has(c.id),
                );
                const scored = pickExamQuestions(
                    pool,
                    { ...setup, count: pool.length },
                    Math.random,
                ).filter((q) => q.kind !== "self");
                const fresh = scored.filter((q) => !view.tested.has(q.cardId));
                const questions = (fresh.length ? fresh : scored).slice(0, setup.count);
                if (!questions.length) {
                    new Notice("This concept has no eligible exam questions.");
                    return;
                }
                setup.count = questions.length;
                // A later retake in the regular setup must not default to the entire vault.
                setup.notes = [...new Set(questions.map((q) => q.sourcePath).filter(Boolean))];
                this.close();
                void this.actions
                    .exam({ questions, setup })
                    .catch(() => new Notice("Could not open the exam."));
            };
            const drawList = () => {
                list.empty();
                const term = search.value.toLowerCase().trim();
                const filtered = topics.filter(
                    (topic) =>
                        !term ||
                        topic.title.toLowerCase().includes(term) ||
                        [...topic.paths].some((p) => p.toLowerCase().includes(term)),
                );
                if (!filtered.length) list.createEl("p", { text: "No matching concepts." });
                for (const topic of filtered.slice(0, pageSize)) {
                    const details = list.createEl("details");
                    const summary = details.createEl("summary");
                    const e = topic.checks;
                    summary.createEl("strong", { text: topic.title });
                    summary.createSpan({
                        text: topic.advice,
                        cls: topic.priority >= 3 ? "fs-smart-alert" : "fs-smart-muted",
                    });
                    const metrics = details.createDiv({ cls: "fs-smart-metrics" });
                    const recall = topic.reviews ? topic.recallHits + "/" + topic.reviews : "—";
                    const checks = e.attempts ? e.firstRight + "/" + e.attempts : "—";
                    for (const [key, val] of [
                        ["Recall", recall],
                        ["First checks", checks],
                        ["Unsure", e.unsure],
                        ["Confident misses", e.confidentErrors],
                    ]) {
                        const metric = metrics.createDiv();
                        metric.createDiv({ text: key.toString(), cls: "fs-smart-muted" });
                        metric.createEl("strong", { text: String(val) });
                    }
                    const actions = details.createDiv({ cls: "fs-smart-tools" });
                    button(actions, "Check concept", () => startExam(topic));
                    for (const path of [...topic.paths].slice(0, 5)) {
                        button(actions, path, () => {
                            const source = this.app.vault.getFileByPath(path);
                            if (!source) {
                                new Notice("Source note moved. Reopen this window.");
                                return;
                            }
                            this.close();
                            void this.app.workspace.getLeaf("tab").openFile(source);
                        });
                    }
                    for (const [name, links] of [
                        ["Prerequisites", topic.needs],
                        ["Related notes", topic.related],
                    ] as const) {
                        if (!links.length) continue;
                        const group = details.createDiv({ cls: "fs-smart-tools" });
                        group.createSpan({ text: name });
                        for (const key of links.slice(0, 10)) {
                            const other = view.topics.get(key);
                            button(group, other.title, () => {
                                if (!topics.includes(other)) {
                                    scope.value = "";
                                    new Notice("Showing all decks to find this concept.");
                                }
                                search.value = other.title;
                                pageSize = 20;
                                draw(false);
                            });
                        }
                    }
                }
                if (filtered.length > pageSize)
                    button(list, "Show more", () => {
                        pageSize += 20;
                        drawList();
                    });
            };
            const draw = (remember = true) => {
                const deck = decks.get(scope.value) ?? tree;
                const chosen = new Set(
                    deck.getFlattenedReviewItemArray(ReviewItemState.AnyItem, true),
                );
                included = new Set([...chosen].map((card) => cardKey(card)));
                const items = view.candidates.filter((c) => included.has(c.id));
                included = new Set(items.map((c) => c.id));
                topics = [...new Set(items.map((c) => view.topics.get(c.concept)))].sort(
                    (a, b) => b.priority - a.priority || a.title.localeCompare(b.title),
                );
                drawList();
                forget.hidden = !companion.length;
                message.setText(
                    [
                        companion.length
                            ? view.matched +
                              " of " +
                              companion.length +
                              " backup responses matched across the vault."
                            : "",
                        view.ambiguous ? view.ambiguous + " ambiguous cards skipped." : "",
                        scope.value
                            ? "Concept evidence includes other decks sharing the same concept."
                            : "",
                    ]
                        .filter(Boolean)
                        .join(" "),
                );
                panel.empty();
                const duration = minutes.valueAsNumber;
                if (
                    !Number.isInteger(duration) ||
                    duration < 1 ||
                    duration > 1440 ||
                    !date.validity.valid ||
                    (date.value && (!validDate(date.value) || date.value < today))
                ) {
                    panel.setText("Choose 1–1,440 whole minutes and a date from today onward.");
                    return;
                }
                const budget = {
                    minutes: duration,
                    exam: date.value,
                    today,
                    newLeft: limits.remainingNew(),
                    reviewsLeft: limits.remainingReviews(),
                    burySiblings: settings.burySiblingCards,
                };
                const plan = planStudy(items, view.topics, budget);
                const row = panel.createDiv({ cls: "fs-smart-tools" });
                row.createEl("strong", {
                    text:
                        plan.ids.length -
                        plan.newCount +
                        " due · " +
                        plan.newCount +
                        " new · ~" +
                        Math.ceil(plan.seconds / 60) +
                        " min",
                });
                const start = button(
                    row,
                    "Start review",
                    () => {
                        this.close();
                        void this.actions
                            .review(plan.ids)
                            .catch(() => new Notice("Could not open the review."));
                    },
                    true,
                );
                start.disabled = !plan.ids.length;
                if (plan.days !== null)
                    panel.createDiv({
                        text:
                            plan.newTotal +
                            " unseen · Aim for " +
                            plan.pace +
                            " new per day before the exam.",
                    });
                if (plan.needsMoreTime)
                    panel.createDiv({
                        cls: "fs-smart-alert",
                        text: "The plan falls short of today’s pace. Check your time, daily limits and sibling settings.",
                    });
                if (plan.leftDue)
                    panel.createDiv({
                        text:
                            plan.leftDue + " due outside this session. Their dates stay unchanged.",
                    });
                panel.createDiv({
                    cls: "fs-smart-muted",
                    text:
                        (view.timed
                            ? "Estimated from recent answer times."
                            : "Estimated at 10 seconds per answer.") +
                        " Learning repeats may add time. Reviews update the schedule.",
                });
                if (remember)
                    this.app.saveLocalStorage(storageKey, {
                        minutes: duration,
                        exam: date.value,
                        deck: scope.value,
                    });
            };
            file.addEventListener("change", () => {
                const selected = file.files?.[0];
                if (!selected) return;
                if (selected.size > 25000000) {
                    new Notice("Choose a backup up to 25 megabytes.");
                    return;
                }
                void selected
                    .text()
                    .then((text) => {
                        if (this.closed || file.files?.[0] !== selected) return;
                        const checks = readCompanion(text);
                        if (!checks.length) {
                            new Notice("This backup has no completed responses.");
                            return;
                        }
                        companion = checks;
                        view = snapshot({ ...model, companion });
                        draw();
                    })
                    .catch(
                        () =>
                            new Notice(
                                "Could not read this backup. Choose a valid version 1 JSON backup.",
                            ),
                    );
            });
            search.addEventListener("input", () => {
                pageSize = 20;
                drawList();
            });
            for (const field of [minutes, date, scope])
                field.addEventListener("input", () => draw());
            draw();
        } catch (error) {
            if (!this.closed)
                root.setText("Could not prepare a plan. Check the vault and reopen this window.");
            console.error("Flashcard Studio: could not prepare study plan", error);
        }
    }
}
