import { loadPdfJs, Modal, TFile } from "obsidian";

import { t } from "src/lang/translate";
import type FlashcardStudioPlugin from "src/studio-plugin";

// The public Obsidian API loads PDF.js on demand. We only need the text layer.
interface PdfPage {
    getTextContent(): Promise<{ items: { str?: string; hasEOL?: boolean }[] }>;
    cleanup(): void;
}
export interface PdfDocument {
    numPages: number;
    getPage(page: number): Promise<PdfPage>;
}
interface PdfLoader {
    getDocument(options: { data: Uint8Array; isEvalSupported: false }): {
        promise: Promise<PdfDocument>;
        destroy(): Promise<void>;
    };
}

export interface PdfRange {
    first: number;
    last: number;
}

const PAGE_LIMIT = 10;
const CHARACTER_LIMIT = 50000;
const MAX_FILE_BYTES = 100 * 1024 * 1024;

function validRange({ first, last }: PdfRange): boolean {
    return (
        Number.isSafeInteger(first) &&
        Number.isSafeInteger(last) &&
        first > 0 &&
        last >= first &&
        last - first < PAGE_LIMIT
    );
}

/** Extract contiguous physical pages only. Do not silently clip a chapter or send an incomplete range. */
export async function readPdfPages(
    pdf: PdfDocument,
    range: PdfRange,
    cancelled: () => boolean,
): Promise<string> {
    if (!validRange(range) || range.last > pdf.numPages) {
        throw new RangeError(
            `Choose up to ${PAGE_LIMIT} consecutive pages within pages 1–${pdf.numPages}.`,
        );
    }
    const pages: string[] = [];
    let used = 0;
    for (let n = range.first; n <= range.last; n++) {
        if (cancelled()) return "";
        const page = await pdf.getPage(n);
        try {
            if (cancelled()) return "";
            const content = await page.getTextContent();
            const text = content.items
                .filter((item) => typeof item.str === "string")
                .map((item) => item.str + (item.hasEOL ? "\n" : " "))
                .join("")
                .trim();
            if (!text)
                throw new RangeError(
                    `Page ${n} has no readable text. Choose a different range or run OCR first.`,
                );
            used += text.length;
            if (used > CHARACTER_LIMIT) throw new RangeError("Too much text. Choose fewer pages.");
            pages.push(`[Page ${n}]\n${text}`);
        } finally {
            page.cleanup();
        }
    }
    return pages.join("\n\n");
}

class PdfStudyModal extends Modal {
    private closed = false;

    constructor(
        private readonly plugin: FlashcardStudioPlugin,
        private readonly file: TFile,
    ) {
        super(plugin.app);
    }

    onOpen(): void {
        this.setTitle(t("SMART_PDF"));
        this.modalEl.addClass("fs-ai-modal", "fs-studio");
        const form = this.contentEl.createDiv({ cls: "fs-ai-form" });
        form.createDiv({ text: this.file.name });
        if (this.file.stat.size > MAX_FILE_BYTES) {
            form.createDiv({ text: "This PDF exceeds 100 MB. Extract a smaller chapter first." });
            return;
        }
        form.createDiv({
            text: `Choose up to ${PAGE_LIMIT} consecutive pages, counting the cover as page 1. Text is extracted on this device. Review it before sending anything to AI.`,
        });
        const pages = form.createDiv({ cls: "fs-tutor-controls" });
        const pageInput = (name: string) => {
            const label = pages.createEl("label", { cls: "fs-ai-field" });
            label.createSpan({ text: name });
            return label.createEl("input", {
                attr: { type: "number", min: "1", value: "1", step: "1" },
            });
        };
        const first = pageInput("First page");
        const last = pageInput("Last page");
        first.addEventListener("change", () => {
            if (last.valueAsNumber < first.valueAsNumber) last.value = first.value;
        });
        const status = form.createDiv({ attr: { role: "status" } });
        const actions = form.createDiv({ cls: "fs-ai-actions" });
        actions
            .createEl("button", { cls: "fs-ai-ghost", text: t("AI_CANCEL") })
            .addEventListener("click", () => this.close());
        const next = actions.createEl("button", { cls: "fs-primary-button", text: "Preview text" });
        next.addEventListener("click", () => {
            if (next.disabled || this.closed) return;
            const range = { first: first.valueAsNumber, last: last.valueAsNumber };
            if (!validRange(range)) {
                status.setText(
                    `Choose 1–${PAGE_LIMIT} consecutive pages, starting from page 1 or higher.`,
                );
                return;
            }
            next.disabled = first.disabled = last.disabled = true;
            status.setText("Reading pages…");
            void this.preview(range).then((error) => {
                if (this.closed) return;
                status.setText(error);
                next.disabled = first.disabled = last.disabled = false;
            });
        });
    }

    private async preview(range: PdfRange): Promise<string> {
        try {
            const pdfjs = (await loadPdfJs()) as PdfLoader;
            if (this.closed) return "";
            const data = new Uint8Array(await this.app.vault.readBinary(this.file));
            if (this.closed) return "";
            const task = pdfjs.getDocument({ data, isEvalSupported: false });
            let text: string;
            try {
                text = await readPdfPages(await task.promise, range, () => this.closed);
            } finally {
                await task.destroy();
            }
            if (this.closed) return "";
            const { GenerateCardsModal } = await import("src/ai/generate-cards-modal");
            if (this.closed || !this.plugin.isInitialized) return "";
            this.close();
            new GenerateCardsModal(this.plugin, this.file, text, true, range).open();
            return "";
        } catch (error) {
            return error instanceof RangeError
                ? error.message
                : "Could not read this PDF. Check that it opens and is not password protected.";
        }
    }

    onClose(): void {
        this.closed = true;
        this.contentEl.empty();
    }
}

export function openPdfStudy(plugin: FlashcardStudioPlugin, file: TFile): void {
    if (file.extension.toLowerCase() === "pdf") new PdfStudyModal(plugin, file).open();
}
