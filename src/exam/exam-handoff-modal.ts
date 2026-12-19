import { Modal, Notice, TFile } from "obsidian";

import { getDeviceId } from "src/data/review-log/device-id";
import { collectExamCards } from "src/exam/exam-cards";
import { draftKey, draftStatus, ExamDraft, startFromDraft } from "src/exam/exam-draft";
import { acceptExamDraft, unfinishedExams } from "src/exam/exam-draft-store";
import { MAX_TRANSFER_BYTES, receiveExam, transferText } from "src/exam/exam-handoff";
import { hasExamResult } from "src/exam/exam-store";
import { t } from "src/lang/translate";
import { createExchangeFile, exchangeButton } from "src/sharing/files";
import type FlashcardStudioPlugin from "src/studio-plugin";

const SUFFIX = ".fs-exam.json";

class ExamHandoffModal extends Modal {
    constructor(
        private readonly plugin: FlashcardStudioPlugin,
        private readonly drafts: ExamDraft[],
    ) {
        super(plugin.app);
    }

    onOpen(): void {
        this.setTitle(t("SMART_HANDOFF"));
        const { contentEl, app } = this;
        contentEl.classList.add("fs-exam-field");
        const device = getDeviceId(app);
        contentEl.createEl("p", {
            text: t("STUDY_SHARE_DEVICE", { device }),
        });
        const files = app.vault
            .getFiles()
            .filter((file) => file.name.endsWith(`-${device}${SUFFIX}`))
            .sort((a, b) => b.name.localeCompare(a.name));
        contentEl.createEl("h3", { text: t("STUDY_SHARE_RECEIVE") });
        if (!files.length) contentEl.createEl("p", { text: t("STUDY_SHARE_EMPTY") });
        else {
            const selection = contentEl.createEl("select", {
                attr: { "aria-label": t("STUDY_SHARE_FILE") },
            });
            for (const file of files) selection.createEl("option", { text: file.path });
            exchangeButton(contentEl, t("STUDY_SHARE_PREVIEW"), () =>
                this.preview(files[selection.selectedIndex], device),
            );
        }
        contentEl.createEl("h3", { text: t("STUDY_SHARE_SEND") });
        if (!this.drafts.length) {
            contentEl.createEl("p", {
                text: t("STUDY_SHARE_FIRST"),
            });
            return;
        }
        contentEl.createEl("p", {
            text: t("STUDY_SHARE_PRIVATE"),
        });
        const selection = contentEl.createEl("select", {
            attr: { "aria-label": t("STUDY_SHARE_PAUSED") },
        });
        for (const draft of this.drafts)
            selection.createEl("option", {
                text: `${draft.setup.title} · ${new Date(draft.savedMs).toLocaleString()}`,
            });
        const target = contentEl.createEl("input", {
            attr: {
                placeholder: t("STUDY_SHARE_OTHER"),
                "aria-label": t("STUDY_SHARE_OTHER"),
                type: "text",
                autocapitalize: "none",
            },
        });
        exchangeButton(contentEl, t("STUDY_SHARE_SAVE"), async () => {
            const draft = this.drafts[selection.selectedIndex];
            const recipient = target.value.trim().toLowerCase();
            if (recipient === device) throw new Error(t("STUDY_SHARE_ENTER"));
            const fresh = (await unfinishedExams(this.plugin)).find((d) => d.id === draft.id);
            if (!fresh || draftKey(fresh) !== draftKey(draft))
                throw new Error(t("STUDY_SHARE_CHANGED"));
            const text = transferText(fresh, recipient);
            if (new Blob([text]).size > MAX_TRANSFER_BYTES) throw new Error(t("STUDY_SHARE_LARGE"));
            const path = `Flashcard Studio/Transfers/${fresh.startedMs}-${fresh.savedMs}-${recipient}${SUFFIX}`;
            await createExchangeFile(app.vault, path, text);
            this.close();
            new Notice(t("STUDY_SHARE_SAVED", { path }));
        });
    }

    private async preview(file: TFile, device: string): Promise<void> {
        if (file.stat.size > MAX_TRANSFER_BYTES) throw new Error(t("STUDY_SHARE_LARGE"));
        const text = await this.app.vault.read(file);
        const { plugin, contentEl } = this;
        const read = () =>
            receiveExam(
                text,
                device,
                collectExamCards(plugin.dataManager.vaultIndex.reviewableRoot),
                Date.now(),
            );
        const draft = read();
        const status = draftStatus(draft, Date.now());
        contentEl.empty();
        contentEl.createEl("h3", { text: draft.setup.title });
        contentEl.createEl("p", {
            text: t("STUDY_SHARE_STATUS", {
                answered: status.answered,
                total: status.total,
                date: new Date(draft.savedMs).toLocaleString(),
            }),
        });
        contentEl.createEl("p", {
            text:
                draft.deadlineMs === null
                    ? t("STUDY_SHARE_UNTIMED")
                    : t("STUDY_SHARE_DEADLINE", {
                          date: new Date(draft.deadlineMs).toLocaleString(),
                      }),
        });
        contentEl.createEl("p", {
            text: t("STUDY_SHARE_COPY"),
        });
        exchangeButton(
            contentEl,
            status.timeUp ? t("STUDY_SHARE_RESULTS") : t("STUDY_SHARE_RESUME"),
            async () => {
                await plugin.dataManager.sync();
                if (await hasExamResult(this.app, draft.startedMs))
                    throw new Error(t("STUDY_SHARE_SUBMITTED"));
                if ((await this.app.vault.read(file)) !== text)
                    throw new Error(t("STUDY_SHARE_STALE"));
                if (
                    this.app.vault
                        .getFiles()
                        .some(
                            (f) =>
                                f.name.startsWith(`${draft.startedMs}-`) &&
                                f.name.endsWith(`-${device}${SUFFIX}`) &&
                                Number(f.name.split("-")[1]) > draft.savedMs,
                        )
                )
                    throw new Error(t("STUDY_SHARE_NEWER"));
                const copy = read();
                await acceptExamDraft(plugin, copy);
                this.close();
                await plugin.uiManager.startExam(startFromDraft(copy));
            },
        );
    }
}

export async function openExamHandoff(plugin: FlashcardStudioPlugin): Promise<void> {
    try {
        await plugin.dataManager.sync();
        new ExamHandoffModal(plugin, await unfinishedExams(plugin)).open();
    } catch {
        new Notice(t("STUDY_SHARE_LOAD"));
    }
}
