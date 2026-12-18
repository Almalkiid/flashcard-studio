import { Modal, Notice, TFile } from "obsidian";

import { getDeviceId } from "src/data/review-log/device-id";
import { collectExamCards } from "src/exam/exam-cards";
import { draftKey, draftStatus, ExamDraft, startFromDraft } from "src/exam/exam-draft";
import { acceptExamDraft, unfinishedExams } from "src/exam/exam-draft-store";
import { MAX_TRANSFER_BYTES, receiveExam, transferText } from "src/exam/exam-handoff";
import { hasExamResult } from "src/exam/exam-store";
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
        this.setTitle("Transfer an unfinished exam");
        const { contentEl, app } = this;
        contentEl.classList.add("fs-exam-field");
        const device = getDeviceId(app);
        contentEl.createEl("p", {
            text: `This device’s code is ${device}. Wait for your vault to sync before resuming. The exam clock keeps running.`,
        });
        const files = app.vault
            .getFiles()
            .filter((file) => file.name.endsWith(`-${device}${SUFFIX}`))
            .sort((a, b) => b.name.localeCompare(a.name));
        contentEl.createEl("h3", { text: "Receive here" });
        if (!files.length) contentEl.createEl("p", { text: "No transfers for this device yet." });
        else {
            const selection = contentEl.createEl("select", {
                attr: { "aria-label": "Transfer file" },
            });
            for (const file of files) selection.createEl("option", { text: file.path });
            exchangeButton(contentEl, "Preview transfer", () =>
                this.preview(files[selection.selectedIndex], device),
            );
        }
        contentEl.createEl("h3", { text: "Send a copy" });
        if (!this.drafts.length) {
            contentEl.createEl("p", {
                text: "Close an unfinished exam first to save its progress.",
            });
            return;
        }
        contentEl.createEl("p", {
            text: "Use only a private vault. The transfer includes the title, choices and typed answers in plain text. The code routes it but does not encrypt it. Continue on just one device and remove the file after transfer.",
        });
        const selection = contentEl.createEl("select", { attr: { "aria-label": "Paused exam" } });
        for (const draft of this.drafts)
            selection.createEl("option", {
                text: `${draft.setup.title} · ${new Date(draft.savedMs).toLocaleString()}`,
            });
        const target = contentEl.createEl("input", {
            attr: {
                placeholder: "Other device code",
                "aria-label": "Other device code",
                type: "text",
                autocapitalize: "none",
            },
        });
        exchangeButton(contentEl, "Save transfer in vault", async () => {
            const draft = this.drafts[selection.selectedIndex];
            const recipient = target.value.trim().toLowerCase();
            if (recipient === device) throw new Error("Enter your other device’s code.");
            const fresh = (await unfinishedExams(this.plugin)).find((d) => d.id === draft.id);
            if (!fresh || draftKey(fresh) !== draftKey(draft))
                throw new Error("This attempt changed. Reopen the transfer dialog.");
            const text = transferText(fresh, recipient);
            if (new Blob([text]).size > MAX_TRANSFER_BYTES)
                throw new Error("This transfer exceeds 2 MB.");
            const path = `Flashcard Studio/Transfers/${fresh.startedMs}-${fresh.savedMs}-${recipient}${SUFFIX}`;
            await createExchangeFile(app.vault, path, text);
            this.close();
            new Notice(`Saved ${path}. Run the same command on your other device after syncing.`);
        });
    }

    private async preview(file: TFile, device: string): Promise<void> {
        if (file.stat.size > MAX_TRANSFER_BYTES) throw new Error("This transfer exceeds 2 MB.");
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
            text: `${status.answered} of ${status.total} answered · Saved ${new Date(draft.savedMs).toLocaleString()}`,
        });
        contentEl.createEl("p", {
            text:
                draft.deadlineMs === null
                    ? "No time limit"
                    : `Deadline ${new Date(draft.deadlineMs).toLocaleString()}`,
        });
        contentEl.createEl("p", {
            text: "This creates a local copy with AI grading off. The original stays on the other device. Do not submit both copies.",
        });
        exchangeButton(
            contentEl,
            status.timeUp ? "Import and see results" : "Import and resume",
            async () => {
                await plugin.dataManager.sync();
                if (await hasExamResult(this.app, draft.startedMs))
                    throw new Error("This exam has already been submitted.");
                if ((await this.app.vault.read(file)) !== text)
                    throw new Error("The transfer has changed. Preview it again.");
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
                    throw new Error("A newer transfer is available. Open the latest one.");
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
        new Notice("Could not load your notes and saved exams.");
    }
}
