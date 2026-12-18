import { App, ButtonComponent, Modal, Setting } from "obsidian";
import { default_w as defaultWeights } from "ts-fsrs";

import { t } from "src/lang/translate";
import { parseFsrsSteps, parseFsrsWeights } from "src/scheduling/fsrs/fsrs-settings";
import { calibrationOf } from "src/scheduling/fsrs7/calibration";
import {
    calibrateFsrs7,
    CalibrationResult,
    MIN_CALIBRATION_REVIEWS,
} from "src/scheduling/fsrs7/fit-calibration";
import { FitMetrics } from "src/scheduling/optimizer/evaluate";
import {
    MIN_REVIEWS_TO_OPTIMIZE,
    optimizeParameters,
    OptimizeResult,
} from "src/scheduling/optimizer/optimize";
import { buildCardHistories, countTrainingReviews } from "src/scheduling/optimizer/training-set";
import type FlashcardStudioPlugin from "src/studio-plugin";
import { DateUtil } from "src/utils/clock";

/**
 * The optimizer is one synchronous call, so a message is shown and given a moment to be painted before it starts.
 */
function letScreenPaint(): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, 60));
}

function percentChange(current: number, optimized: number): string {
    if (current === 0) return "";
    const change = ((optimized - current) / current) * 100;
    return `${change > 0 ? "+" : ""}${change.toFixed(1)}%`;
}

/**
 * Fits the FSRS parameters to the review log, shows how much better they predict than the current ones, and applies
 * them when asked.
 */
export class FsrsOptimizerModal extends Modal {
    private deck = "";
    private running = false;
    // A run that finds the dialog closed after a wait stops: the optimizer would block the app for nothing
    private closed = false;

    /**
     * @param apply - Stores the new weights; called when the user presses Apply.
     */
    constructor(
        app: App,
        private plugin: FlashcardStudioPlugin,
        private apply: (weights: number[]) => Promise<void>,
        private applyCalibration?: (factor: number) => Promise<void>,
    ) {
        super(app);
    }

    onOpen(): void {
        this.closed = false;
        this.modalEl.addClass("fs-optimizer-modal");
        this.setTitle(t("OPTIMIZER_TITLE"));
        this.renderForm();
    }

    onClose(): void {
        this.closed = true;
        this.contentEl.empty();
    }

    private renderForm(): void {
        const { contentEl } = this;
        contentEl.empty();

        if (this.applyCalibration && this.plugin.dataManager.data.settings.fsrsVersion === 7)
            this.renderCalibrationForm();
        new Setting(contentEl)
            .setName(t("OPTIMIZER_DECK_FILTER"))
            .setDesc(t("OPTIMIZER_DECK_FILTER_DESC"))
            .addText((text) =>
                text.setValue(this.deck).onChange((value) => {
                    this.deck = value.trim();
                }),
            );
        new Setting(contentEl).addButton((button) =>
            button
                .setButtonText(t("FSRS_OPTIMIZE"))
                .setCta()
                .setClass("fs-optimizer-run")
                .onClick(() => void this.run()),
        );
    }

    private renderCalibrationForm(): void {
        const { contentEl } = this;
        const current = calibrationOf(this.plugin.dataManager.data.settings.fsrs7Calibration);
        contentEl.createEl("h3", { text: "FSRS-7 recall calibration" });
        contentEl.createEl("p", {
            text:
                "Fit one correction across all decks using at least " +
                MIN_CALIBRATION_REVIEWS +
                " reviews at least 12 hours apart per card. The most recent 20% test the result. This runs on your device.",
        });
        const row = new Setting(contentEl)
            .setName(
                current === 1
                    ? "Default recall curve"
                    : "Personal recall exponent " + current.toFixed(2),
            )
            .addButton((button) =>
                button
                    .setButtonText("Check my recall")
                    .setCta()
                    .setClass("fs-calibration-run")
                    .onClick(() => void this.runCalibration(current)),
            );
        if (current !== 1) {
            row.addButton((button) =>
                button
                    .setButtonText("Reset calibration")
                    .setClass("fs-calibration-reset")
                    .onClick(() => this.saveCalibration(button, 1)),
            );
        }
        contentEl.createEl("h3", { text: "FSRS-6 parameters" });
        contentEl.createEl("p", {
            text: "The optimizer below only affects cards using FSRS-6.",
        });
    }

    private async saveCalibration(button: ButtonComponent, factor: number): Promise<void> {
        if (this.closed || !this.applyCalibration) return;
        button.setDisabled(true);
        await this.applyCalibration(factor);
        this.close();
    }

    private async runCalibration(current: number): Promise<void> {
        if (this.running) return;
        this.running = true;
        try {
            this.showMessage(t("OPTIMIZER_LOADING"));
            const entries = await this.plugin.dataManager.reviewLog.readAll();
            if (this.closed) return;
            this.showMessage("Checking FSRS-7 recall against later reviews…");
            await letScreenPaint();
            if (this.closed) return;
            const result = await calibrateFsrs7(entries, current, async () => {
                await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
                return !this.closed;
            });
            if (result && !this.closed) this.renderCalibration(result);
        } catch (error) {
            if (this.closed) return;
            this.showMessage(
                t("OPTIMIZER_ERROR", {
                    reason: error instanceof Error ? error.message : String(error),
                }),
                "fs-optimizer-error",
            );
            this.addCloseButton();
        } finally {
            this.running = false;
        }
    }

    private renderCalibration(result: CalibrationResult): void {
        if (result.status !== "tested") {
            this.showMessage(
                result.status === "sparse"
                    ? "Found " +
                          result.count +
                          " of " +
                          MIN_CALIBRATION_REVIEWS +
                          " required reviews at least 12 hours after the preceding answer. Keep reviewing and try again later."
                    : "The earlier and later reviews need more distinct cards, dates, correct answers or misses for a reliable comparison.",
                "fs-optimizer-too-few",
            );
            this.addCloseButton();
            return;
        }
        this.showMessage(
            "Fitted on " +
                result.training +
                " earlier reviews. Tested on " +
                result.heldOut +
                " later reviews.",
            "fs-optimizer-summary",
        );
        const { contentEl } = this;
        const percent = (value: number) => (100 * value).toFixed(1) + "%";
        contentEl.createEl("p", {
            text:
                "On the later reviews, you remembered " +
                percent(result.observed) +
                ". The current curve predicted " +
                percent(result.currentMean) +
                " on average and the proposed curve predicted " +
                percent(result.candidateMean) +
                ".",
        });
        contentEl.createEl("p", {
            text:
                t("OPTIMIZER_LOG_LOSS") +
                " (lower is better) · " +
                t("OPTIMIZER_CURRENT") +
                " " +
                result.currentLoss.toFixed(4) +
                " · Proposed " +
                result.candidateLoss.toFixed(4) +
                " · Default " +
                result.defaultLoss.toFixed(4),
        });
        if (!result.recommended) {
            contentEl.createEl("p", {
                text: "No clear improvement on later reviews. Your settings stay unchanged.",
            });
            this.addCloseButton();
            return;
        }
        const change = result.candidate > result.current ? "shorter" : "longer";
        contentEl.createEl("p", {
            text:
                "Changing the recall exponent from " +
                result.current.toFixed(2) +
                " to " +
                result.candidate.toFixed(2) +
                " generally gives " +
                change +
                " intervals for future FSRS-7 reviews in every deck. Existing due dates stay unchanged.",
        });
        new Setting(contentEl)
            .addButton((button) =>
                button
                    .setButtonText(t("OPTIMIZER_APPLY"))
                    .setCta()
                    .setClass("fs-calibration-apply")
                    .onClick(() => this.saveCalibration(button, result.candidate)),
            )
            .addButton(this.cancelButton);
    }

    private showMessage(text: string, cls = "fs-optimizer-message"): void {
        this.contentEl.empty();
        this.contentEl.createEl("p", { cls, text });
    }

    private async run(): Promise<void> {
        if (this.running) return;
        this.running = true;
        try {
            const { dataManager } = this.plugin;
            const { settings } = dataManager.data;
            this.showMessage(t("OPTIMIZER_LOADING"));
            const entries = await dataManager.reviewLog.readAll();
            if (this.closed) return;
            const boundary = DateUtil.strToDayBoundary(settings.startOfDay);
            const histories = buildCardHistories(entries, {
                dayStartOffsetMs: boundary
                    ? (boundary.hour * 60 + boundary.minute) * 60000 + boundary.second * 1000
                    : 0,
                deck: this.deck,
            });

            const reviews = countTrainingReviews(histories);
            if (reviews < MIN_REVIEWS_TO_OPTIMIZE) {
                this.showMessage(
                    t("OPTIMIZER_TOO_FEW", { min: MIN_REVIEWS_TO_OPTIMIZE, count: reviews }),
                    "fs-optimizer-too-few",
                );
                this.addCloseButton();
                return;
            }

            const relearningSteps = parseFsrsSteps(settings.fsrsRelearningSteps) ?? ["10m"];
            const current = parseFsrsWeights(settings.fsrsWeights, relearningSteps.length).weights;

            this.showMessage(t("OPTIMIZER_RUNNING"), "fs-optimizer-running");
            await letScreenPaint();
            if (this.closed) return;
            const result = optimizeParameters(
                histories,
                current ?? defaultWeights,
                relearningSteps.length,
            );
            this.renderResult(result);
        } catch (error) {
            console.error("Flashcard Studio: optimizing the FSRS parameters failed", error);
            this.showMessage(
                t("OPTIMIZER_ERROR", {
                    reason: error instanceof Error ? error.message : String(error),
                }),
                "fs-optimizer-error",
            );
            this.addCloseButton();
        } finally {
            this.running = false;
        }
    }

    private cancelButton = (button: ButtonComponent) =>
        button.setButtonText(t("CANCEL")).onClick(() => this.close());

    private addCloseButton(): void {
        new Setting(this.contentEl).addButton(this.cancelButton);
    }

    private renderResult(result: OptimizeResult): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("p", {
            cls: "fs-optimizer-summary",
            text: t("OPTIMIZER_SUMMARY", {
                reviews: result.reviewsUsed,
                cards: result.cardCount,
                seconds: (result.elapsedMs / 1000).toFixed(1),
            }),
        });

        const table = contentEl.createEl("table", { cls: "fs-optimizer-result" });
        const head = table.createEl("thead").createEl("tr");
        head.createEl("th");
        head.createEl("th", { text: t("OPTIMIZER_CURRENT") });
        head.createEl("th", { text: t("OPTIMIZER_OPTIMIZED") });
        const body = table.createEl("tbody");
        const addRow = (label: string, current: number, optimized: number, decimals: number) => {
            const row = body.createEl("tr");
            row.createEl("td", { text: label });
            row.createEl("td", { text: current.toFixed(decimals) });
            row.createEl("td", {
                text: `${optimized.toFixed(decimals)} (${percentChange(current, optimized)})`,
            });
        };
        const asPercent = (metrics: FitMetrics) => metrics.rmse * 100;
        addRow(t("OPTIMIZER_LOG_LOSS"), result.current.logLoss, result.optimized.logLoss, 4);
        addRow(
            t("OPTIMIZER_RMSE") + " %",
            asPercent(result.current),
            asPercent(result.optimized),
            2,
        );
        contentEl.createEl("p", { cls: "fs-optimizer-note", text: t("OPTIMIZER_LOWER_IS_BETTER") });

        const better = result.optimized.logLoss < result.current.logLoss;
        contentEl.createEl("p", {
            cls: better ? "fs-optimizer-better" : "fs-optimizer-not-better",
            text: better ? t("OPTIMIZER_BETTER") : t("OPTIMIZER_NOT_BETTER"),
        });

        new Setting(contentEl)
            .addButton((button) =>
                button
                    .setButtonText(t("OPTIMIZER_APPLY"))
                    .setCta()
                    .setClass("fs-optimizer-apply")
                    .setDisabled(!better)
                    .onClick(async () => {
                        button.setDisabled(true);
                        await this.apply(result.weights);
                        this.close();
                    }),
            )
            .addButton(this.cancelButton);
    }
}
