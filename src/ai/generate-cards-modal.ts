import "src/ai/generate-cards.css";
import { getAllTags, Modal, Notice, requestUrl, setIcon, TFile } from "obsidian";

import {
    AiError,
    aiProviderLabel,
    AiSettings,
    aiSetupProblem,
    aiUsesInsecureHttp,
    requestAiReply,
} from "src/ai/ai-provider";
import {
    appendProblem,
    buildGenerationPrompt,
    capCards,
    CardCheck,
    checkCard,
    formatGeneratedCards,
    freeFlashcardsNotePath,
    GeneratedCard,
    GeneratedKind,
    insertFlashcardsSection,
    linesToOptions,
    newFlashcardsNoteText,
    optionsToLines,
    parseGeneratedCards,
} from "src/ai/card-generation";
import type { PdfRange } from "src/ai/open-pdf-study";
import { SettingsUtil, StudioSettings } from "src/data/settings-model";
import { IBaseLocale } from "src/lang/en-strings";
import { t } from "src/lang/translate";
import type FlashcardStudioPlugin from "src/studio-plugin";
import { markFocusVisible } from "src/ui/focus-visible";

const MIN_COUNT = 1;
const MAX_COUNT = 50;
const DEFAULT_COUNT = 10;
/** How long to wait for Obsidian to read a note again after cards were written to it. */
const INDEX_WAIT_MS = 4000;
const KINDS: GeneratedKind[] = ["basic", "reversed", "cloze", "choice"];
const KIND_LABEL: Record<GeneratedKind, keyof IBaseLocale> = {
    basic: "AI_KIND_BASIC",
    reversed: "AI_KIND_REVERSED",
    cloze: "AI_KIND_CLOZE",
    choice: "AI_KIND_CHOICE",
};

type Step = "form" | "loading" | "preview";
type Destination = "append" | "new";

/** One generated card in the preview, with the text the person may have edited. */
interface PreviewRow {
    kind: GeneratedKind;
    selected: boolean;
    /** Unticked by the check, not by the person: it is ticked again when an edit fixes the card. */
    autoOff: boolean;
    front: string;
    back: string;
    options: string;
    explanation: string;
    /** What checking the text as it is now says: the card, and why it cannot be added, if it cannot. */
    check: CardCheck;
    hintEl: HTMLElement | null;
}

/** What the person has in the row's fields, as a card that is checked before it can be added. */
function checkRow(row: PreviewRow, settings: StudioSettings): CardCheck {
    return checkCard(
        {
            kind: row.kind,
            front: row.front,
            back: row.back,
            options: linesToOptions(row.options),
            explanation: row.explanation,
        },
        settings,
    );
}

function countWords(text: string): number {
    return text.split(/\s+/).filter((word) => word !== "").length;
}

/**
 * "Generate cards with AI": asks a provider for cards from the note (or the selection), shows them for approval and
 * editing, and writes the ones the person keeps in the note's own syntax.
 *
 * The API key is read from Obsidian's secret storage when Generate is pressed and lives only in that call.
 */
export class GenerateCardsModal extends Modal {
    private readonly plugin: FlashcardStudioPlugin;
    private readonly file: TFile;
    private sourceText: string;
    private shownProvider: AiSettings;
    private readonly fromSelection: boolean;

    private step: Step = "form";
    private count = DEFAULT_COUNT;
    private readonly kinds = new Set<GeneratedKind>(["basic"]);
    private instructions = "";
    private destination: Destination = "append";
    private error: { message: string; settings: boolean } | null = null;
    private rows: PreviewRow[] = [];
    /** Things to know about the reply: more cards than asked for, or cut off at the length limit. */
    private previewNotes: string[] = [];
    /** Bumped when a request is abandoned (Cancel, close), so its late reply is ignored. */
    private run = 0;
    private writing = false;

    private addButton: HTMLButtonElement | null = null;
    private selectedCountEl: HTMLElement | null = null;

    constructor(
        plugin: FlashcardStudioPlugin,
        file: TFile,
        sourceText: string,
        fromSelection: boolean,
        private readonly pdf?: PdfRange,
    ) {
        super(plugin.app);
        this.plugin = plugin;
        this.file = file;
        this.sourceText = sourceText;
        this.fromSelection = fromSelection;
        if (pdf) this.destination = "new";
        this.modalEl.addClass("fs-ai-modal", "fs-studio");
        this.contentEl.addClass("fs-ai");
        this.setTitle(t("AI_GENERATE_CMD"));
    }

    onOpen(): void {
        this.render();
    }

    onClose(): void {
        this.run++;
        this.contentEl.empty();
    }

    private get settings(): StudioSettings {
        return this.plugin.dataManager.data.settings;
    }

    private render(): void {
        this.contentEl.empty();
        // A short window scrolls the dialog; a new step, or an error at the top, starts in view
        this.modalEl.scrollTop = 0;
        this.addButton = null;
        this.selectedCountEl = null;
        if (this.step === "form") this.renderForm();
        else if (this.step === "loading") this.renderLoading();
        else this.renderPreview();
    }

    // MARK: form

    private providerLabel(): string {
        return aiProviderLabel(this.aiSettings());
    }

    private renderForm(): void {
        const form = this.contentEl.createDiv({ cls: "fs-ai-form" });

        // First, so nothing (the buttons that stay at the bottom on a short window) can cover it
        if (this.error !== null) this.renderError(form);

        this.shownProvider = this.aiSettings();
        const source = form.createDiv({ cls: "fs-ai-source fs-card" });
        const sourceText = source.createDiv({ cls: "fs-ai-source-text" });
        sourceText.createDiv({ cls: "fs-label", text: t("AI_SOURCE") });
        const line = sourceText.createDiv({ cls: "fs-ai-source-line" });
        line.createSpan({
            cls: "fs-ai-source-name",
            text: this.pdf
                ? `PDF · ${this.pdf.first}–${this.pdf.last}`
                : this.fromSelection
                  ? t("AI_SOURCE_SELECTION")
                  : t("AI_SOURCE_NOTE"),
        });
        const wordCount = line.createSpan({
            cls: "fs-ai-source-words",
            text: t("AI_WORDS", { count: countWords(this.sourceText) }),
        });
        const sent = source.createDiv({ cls: "fs-pill fs-ai-sent" });
        setIcon(sent.createSpan({ cls: "fs-ai-sent-icon" }), "send");
        const model = this.settings.aiModel.trim();
        sent.createSpan({
            text: `${t("AI_SENT_TO", { provider: this.providerLabel() })}${model === "" ? "" : ` · ${model}`}`,
        });

        if (this.pdf) {
            const excerpt = form.createEl("label", { cls: "fs-ai-field" });
            excerpt.createSpan({
                text: "Check the extracted text, especially formulas and columns. Generate sends this text and your instructions. The PDF file stays on your device.",
            });
            const input = excerpt.createEl("textarea", {
                cls: "fs-ai-input",
                attr: { rows: "7", dir: "auto" },
            });
            input.value = this.sourceText;
            input.addEventListener("input", () => {
                this.sourceText = input.value;
                wordCount.setText(t("AI_WORDS", { count: countWords(input.value) }));
            });
            if (aiUsesInsecureHttp(this.shownProvider))
                form.createDiv({ cls: "fs-ai-error", text: t("AI_WARN_INSECURE_URL") });
        }
        this.renderCountField(form);
        this.renderKindsField(form);

        const instructions = form.createDiv({ cls: "fs-ai-field" });
        const instructionsId = "fs-ai-instructions";
        instructions.createEl("label", {
            cls: "fs-label",
            text: t("AI_INSTRUCTIONS"),
            attr: { for: instructionsId },
        });
        const instructionsInput = instructions.createEl("textarea", {
            cls: "fs-ai-input fs-ai-instructions",
            attr: {
                id: instructionsId,
                rows: "2",
                placeholder: t("AI_INSTRUCTIONS_PLACEHOLDER"),
            },
        });
        instructionsInput.value = this.instructions;
        instructionsInput.addEventListener("input", () => {
            this.instructions = instructionsInput.value;
        });

        if (this.pdf) {
            form.createDiv({
                text: "Approved cards will go into a new note beside the PDF, with a link to the first selected page.",
            });
        } else this.renderDestinationField(form);

        const actions = form.createDiv({ cls: "fs-ai-actions" });
        actions
            .createEl("button", { cls: "fs-ai-ghost", text: t("AI_CANCEL") })
            .addEventListener("click", () => this.close());
        const generate = actions.createEl("button", { cls: "fs-primary-button fs-ai-generate" });
        setIcon(generate.createSpan({ cls: "fs-ai-button-icon" }), "sparkles");
        generate.createSpan({ text: t("AI_GENERATE") });
        generate.addEventListener("click", () => void this.generate());
    }

    private renderCountField(form: HTMLElement): void {
        const field = form.createDiv({ cls: "fs-ai-field" });
        const id = "fs-ai-count";
        field.createEl("label", { cls: "fs-label", text: t("AI_COUNT"), attr: { for: id } });
        const stepper = field.createDiv({ cls: "fs-ai-stepper" });
        const minus = stepper.createEl("button", {
            cls: "fs-ai-step",
            attr: { "aria-label": t("AI_FEWER"), type: "button" },
        });
        setIcon(minus, "minus");
        const input = stepper.createEl("input", {
            cls: "fs-ai-count",
            attr: {
                id,
                type: "number",
                min: String(MIN_COUNT),
                max: String(MAX_COUNT),
                inputmode: "numeric",
            },
        });
        input.value = String(this.count);
        const plus = stepper.createEl("button", {
            cls: "fs-ai-step",
            attr: { "aria-label": t("AI_MORE"), type: "button" },
        });
        setIcon(plus, "plus");

        const set = (value: number) => {
            this.count = Math.min(
                MAX_COUNT,
                Math.max(MIN_COUNT, Math.round(value) || DEFAULT_COUNT),
            );
            input.value = String(this.count);
        };
        minus.addEventListener("click", () => set(this.count - 1));
        plus.addEventListener("click", () => set(this.count + 1));
        input.addEventListener("change", () => set(Number(input.value)));
    }

    private renderKindsField(form: HTMLElement): void {
        const field = form.createDiv({ cls: "fs-ai-field" });
        field.createDiv({ cls: "fs-label", text: t("AI_KINDS") });
        const chips = field.createDiv({ cls: "fs-ai-chips", attr: { role: "group" } });
        for (const kind of KINDS) {
            const chip = chips.createEl("label", { cls: `fs-ai-chip is-${kind}` });
            const box = chip.createEl("input", { attr: { type: "checkbox", "data-kind": kind } });
            box.checked = this.kinds.has(kind);
            chip.toggleClass("is-checked", box.checked);
            markFocusVisible(chip, box);
            setIcon(chip.createSpan({ cls: "fs-ai-chip-tick" }), "check");
            chip.createSpan({ cls: "fs-ai-chip-text", text: t(KIND_LABEL[kind]) });
            box.addEventListener("change", () => {
                if (box.checked) {
                    this.kinds.add(kind);
                } else if (this.kinds.size > 1) {
                    this.kinds.delete(kind);
                } else {
                    // At least one kind has to stay on
                    box.checked = true;
                }
                chip.toggleClass("is-checked", box.checked);
            });
        }
    }

    private renderDestinationField(form: HTMLElement): void {
        const field = form.createDiv({ cls: "fs-ai-field" });
        field.createDiv({ cls: "fs-label", text: t("AI_DESTINATION") });
        const group = field.createDiv({ cls: "fs-ai-segments", attr: { role: "radiogroup" } });
        const options: [Destination, keyof IBaseLocale, keyof IBaseLocale][] = [
            ["append", "AI_DEST_APPEND", "AI_DEST_APPEND_DESC"],
            ["new", "AI_DEST_NEW", "AI_DEST_NEW_DESC"],
        ];
        const segments: [HTMLElement, HTMLInputElement][] = [];
        for (const [value, title, description] of options) {
            const segment = group.createEl("label", { cls: "fs-ai-segment" });
            const radio = segment.createEl("input", {
                attr: { type: "radio", name: "fs-ai-destination", value },
            });
            radio.checked = this.destination === value;
            segment.toggleClass("is-checked", radio.checked);
            markFocusVisible(segment, radio);
            segments.push([segment, radio]);
            const text = segment.createDiv({ cls: "fs-ai-segment-text" });
            text.createSpan({ cls: "fs-ai-segment-title", text: t(title) });
            text.createSpan({ cls: "fs-ai-segment-desc", text: t(description) });
            radio.addEventListener("change", () => {
                if (radio.checked) this.destination = value;
                // Choosing one unchecks the other without a change event of its own
                for (const [other, otherRadio] of segments) {
                    other.toggleClass("is-checked", otherRadio.checked);
                }
            });
        }
    }

    private renderError(parent: HTMLElement): void {
        const error = this.error;
        if (error === null) return;
        const box = parent.createDiv({ cls: "fs-ai-error", attr: { role: "alert" } });
        setIcon(box.createSpan({ cls: "fs-ai-error-icon" }), "triangle-alert");
        const body = box.createDiv({ cls: "fs-ai-error-body" });
        body.createDiv({ cls: "fs-ai-error-text", text: error.message });
        if (error.settings) {
            body.createEl("button", {
                cls: "fs-ai-error-button",
                text: t("AI_OPEN_SETTINGS"),
            }).addEventListener("click", () => this.openSettings());
        }
    }

    private openSettings(): void {
        const app = this.app as unknown as {
            setting?: { open: () => void; openTabById: (id: string) => void };
        };
        this.close();
        app.setting?.open();
        app.setting?.openTabById(this.plugin.manifest.id);
    }

    // MARK: generating

    /** The API key, or "" when none is set. It is never kept in a field, a log or a message. */
    private readKey(): string {
        const id = this.settings.aiKeySecret;
        if (id === "") return "";
        try {
            // A secret pasted with a newline must not turn into a confusing network error
            return (this.app.secretStorage.getSecret(id) ?? "").trim();
        } catch {
            return "";
        }
    }

    private aiSettings(): AiSettings {
        const { aiProvider, aiModel, aiBaseUrl } = this.settings;
        return { provider: aiProvider, model: aiModel, baseUrl: aiBaseUrl };
    }

    private async generate(): Promise<void> {
        const ai = this.aiSettings();
        if (
            ai.provider !== this.shownProvider.provider ||
            ai.baseUrl !== this.shownProvider.baseUrl ||
            ai.model !== this.shownProvider.model
        ) {
            this.error = {
                message: "The AI settings changed. Check the destination before sending.",
                settings: false,
            };
            this.render();
            return;
        }
        const key = this.readKey();

        const problem = aiSetupProblem(ai, key);
        if (problem !== null) {
            const message = {
                "no-key": "AI_ERR_NO_KEY",
                "no-model": "AI_ERR_NO_MODEL",
                "no-base-url": "AI_ERR_NO_BASE_URL",
                "bad-base-url": "AI_ERR_BAD_BASE_URL",
            } as const;
            this.error = { message: t(message[problem]), settings: true };
            this.render();
            return;
        }
        // The text still goes: the person may know the server, but should be told it travels unencrypted
        if (aiUsesInsecureHttp(ai)) new Notice(t("AI_WARN_INSECURE_URL"));
        if (countWords(this.sourceText) === 0) {
            this.error = { message: t("AI_ERR_EMPTY_SOURCE"), settings: false };
            this.render();
            return;
        }

        const prompt = buildGenerationPrompt({
            count: this.count,
            kinds: KINDS.filter((kind) => this.kinds.has(kind)),
            instructions: this.instructions,
            sourceText: this.sourceText,
            noteTitle: this.pdf ? "PDF excerpt" : this.file.basename,
        });

        this.error = null;
        this.step = "loading";
        this.render();
        const run = ++this.run;

        try {
            const reply = await requestAiReply(ai, key, prompt, (request) => requestUrl(request));
            const all = parseGeneratedCards(reply.text);
            if (run !== this.run) return;
            // A model may write more cards than asked for, and a reply may stop at the length limit: say so
            const { cards, extra } = capCards(all, this.count);
            this.previewNotes = [
                ...(extra > 0
                    ? [t("AI_PREVIEW_EXTRA", { total: all.length, count: this.count })]
                    : []),
                ...(reply.truncated ? [t("AI_PREVIEW_CUT")] : []),
            ];
            const settings = this.settings;
            this.rows = cards.map((card) => {
                const row: PreviewRow = {
                    kind: card.kind,
                    selected: true,
                    autoOff: false,
                    front: card.front,
                    back: card.back,
                    options: optionsToLines(card.options ?? []),
                    explanation: card.explanation ?? "",
                    check: { card: null, problem: null },
                    hintEl: null,
                };
                // A card that cannot be written as it is starts unticked, with the reason shown
                row.check = checkRow(row, settings);
                row.autoOff = row.check.problem !== null;
                row.selected = !row.autoOff;
                return row;
            });
            this.step = "preview";
        } catch (error) {
            if (run !== this.run) return;
            this.error = {
                message: error instanceof AiError ? error.message : t("AI_ERR_SHAPE"),
                settings:
                    error instanceof AiError && (error.kind === "no-key" || error.kind === "auth"),
            };
            this.step = "form";
        }
        this.render();
    }

    private renderLoading(): void {
        const box = this.contentEl.createDiv({ cls: "fs-ai-loading", attr: { role: "status" } });
        box.createDiv({ cls: "fs-ai-spinner", attr: { "aria-hidden": "true" } });
        box.createDiv({ cls: "fs-ai-loading-title", text: t("AI_GENERATING") });
        box.createDiv({ cls: "fs-ai-loading-desc", text: t("AI_GENERATING_DESC") });
        box.createEl("button", { cls: "fs-ai-ghost", text: t("AI_CANCEL") }).addEventListener(
            "click",
            () => {
                this.run++;
                this.step = "form";
                this.render();
            },
        );
    }

    // MARK: preview

    private renderPreview(): void {
        const preview = this.contentEl.createDiv({ cls: "fs-ai-preview" });
        if (this.error !== null) this.renderError(preview);

        const head = preview.createDiv({ cls: "fs-ai-preview-head" });
        const titles = head.createDiv();
        titles.createDiv({ cls: "fs-ai-preview-title", text: t("AI_PREVIEW_TITLE") });
        titles.createDiv({ cls: "fs-ai-preview-hint", text: t("AI_PREVIEW_HINT") });
        this.selectedCountEl = head.createDiv({ cls: "fs-pill fs-ai-selected" });

        for (const note of this.previewNotes) {
            preview.createDiv({ cls: "fs-ai-note", text: note, attr: { role: "note" } });
        }

        const list = preview.createDiv({ cls: "fs-ai-list" });
        for (const row of this.rows) this.renderRow(list, row);

        const actions = preview.createDiv({ cls: "fs-ai-actions" });
        actions
            .createEl("button", { cls: "fs-ai-ghost", text: t("AI_BACK") })
            .addEventListener("click", () => {
                this.error = null;
                this.step = "form";
                this.render();
            });
        this.addButton = actions.createEl("button", { cls: "fs-primary-button fs-ai-add" });
        this.addButton.addEventListener("click", () => void this.addCards());
        this.refreshFooter();
    }

    private renderRow(list: HTMLElement, row: PreviewRow): void {
        const el = list.createEl("article", { cls: `fs-ai-row fs-card is-${row.kind}` });

        const head = el.createDiv({ cls: "fs-ai-row-head" });
        const check = head.createEl("label", { cls: "fs-ai-check" });
        const box = check.createEl("input", { attr: { type: "checkbox" } });
        box.checked = row.selected;
        setIcon(check.createSpan({ cls: "fs-ai-check-box" }), "check");
        head.createSpan({
            cls: `fs-ai-kind is-${row.kind}`,
            text: t(KIND_LABEL[row.kind]),
        });

        const fields: [
            keyof Pick<PreviewRow, "front" | "back" | "options" | "explanation">,
            keyof IBaseLocale,
        ][] =
            row.kind === "cloze"
                ? [["front", "AI_FIELD_CLOZE"]]
                : row.kind === "choice"
                  ? [
                        ["front", "AI_FIELD_QUESTION"],
                        ["options", "AI_FIELD_OPTIONS"],
                        ["explanation", "AI_FIELD_EXPLANATION"],
                    ]
                  : [
                        ["front", "AI_FIELD_FRONT"],
                        ["back", "AI_FIELD_BACK"],
                    ];
        for (const [field, label] of fields) {
            const wrap = el.createEl("label", { cls: "fs-ai-edit" });
            wrap.createSpan({ cls: "fs-ai-edit-label", text: t(label) });
            const area = wrap.createEl("textarea", {
                cls: `fs-ai-input fs-ai-edit-${field}`,
                attr: { rows: String(Math.min(6, Math.max(1, row[field].split("\n").length))) },
            });
            area.value = row[field];
            area.addEventListener("input", () => {
                row[field] = area.value;
                // Checked again on every edit, so the row always says what would happen
                row.check = checkRow(row, this.settings);
                this.refreshRow(el, row, box);
                this.refreshFooter();
            });
        }

        row.hintEl = el.createDiv({ cls: "fs-ai-row-hint", attr: { role: "alert" } });
        box.addEventListener("change", () => {
            row.selected = box.checked;
            this.refreshRow(el, row, box);
            this.refreshFooter();
        });
        this.refreshRow(el, row, box);
    }

    /** Shows what the last check of the row found: unticked and locked while it cannot be added. */
    private refreshRow(el: HTMLElement, row: PreviewRow, box: HTMLInputElement): void {
        const { problem } = row.check;
        if (problem !== null && row.selected) {
            row.selected = false;
            row.autoOff = true;
        } else if (problem === null && row.autoOff) {
            row.selected = true;
            row.autoOff = false;
        }
        box.checked = row.selected;
        box.disabled = problem !== null;
        el.toggleClass("is-off", !row.selected);
        el.toggleClass("is-invalid", problem !== null);
        row.hintEl?.setText(problem ?? "");
        row.hintEl?.toggleClass("is-visible", problem !== null);
    }

    /** The cards that are ticked and can be written, with their place in the list. */
    private readyCards(): { card: GeneratedCard; position: number }[] {
        const ready: { card: GeneratedCard; position: number }[] = [];
        this.rows.forEach((row, position) => {
            const { card, problem } = row.check;
            if (row.selected && card !== null && problem === null) ready.push({ card, position });
        });
        return ready;
    }

    private refreshFooter(): void {
        const ready = this.readyCards().length;
        this.selectedCountEl?.setText(
            t("AI_SELECTED_COUNT", {
                selected: this.rows.filter((row) => row.selected).length,
                total: this.rows.length,
            }),
        );
        const button = this.addButton;
        if (button === null) return;
        button.setText(
            ready === 0
                ? t("AI_ADD_NONE")
                : ready === 1
                  ? t("AI_ADD_ONE_CARD")
                  : t("AI_ADD_CARDS", { count: ready }),
        );
        button.disabled = ready === 0 || this.writing;
    }

    // MARK: writing

    private hasFlashcardTag(): boolean {
        const cache = this.app.metadataCache.getFileCache(this.file);
        const tags = cache === null ? [] : (getAllTags(cache) ?? []);
        return tags.some((tag) => SettingsUtil.isFlashcardTag(this.settings, tag));
    }

    /**
     * The tag that makes the cards findable: the first flashcard tag, for a note that has none, unless folders are
     * decks (then the folder already is the deck).
     */
    private tagToAdd(): string | null {
        const settings = this.settings;
        if (settings.convertFoldersToDecks) return null;
        const tag = settings.flashcardTags.find((candidate) => candidate.startsWith("#")) ?? null;
        if (tag === null) return null;
        if (this.destination === "append" && this.hasFlashcardTag()) return null;
        return tag;
    }

    private async addCards(): Promise<void> {
        const ready = this.readyCards();
        const cards = ready.map((entry) => entry.card);
        if (cards.length === 0 || this.writing) return;

        // The last look before writing: the whole block must read back as exactly these cards, in order
        const settings = this.settings;
        const unsafe = appendProblem(cards, settings);
        if (unsafe !== null) {
            this.error = {
                message: t("AI_ERR_BLOCK", {
                    number: ready[unsafe.index].position + 1,
                    reason: unsafe.message,
                }),
                settings: false,
            };
            this.render();
            return;
        }

        this.writing = true;
        this.refreshFooter();
        const body = formatGeneratedCards(cards, settings);
        const tag = this.tagToAdd();
        let watch: { indexed: Promise<void>; cancel: () => void } | null = null;
        try {
            if (!this.pdf && this.destination === "append") {
                watch = this.watchIndex(this.file.path, body);
                let placed = true;
                await this.app.vault.process(this.file, (data) => {
                    const inserted = insertFlashcardsSection(data, body, tag, settings);
                    placed = inserted !== null;
                    return inserted ?? data;
                });
                if (!placed) {
                    watch.cancel();
                    this.writing = false;
                    this.error = { message: t("AI_ERR_NO_SAFE_PLACE"), settings: false };
                    this.render();
                    return;
                }
            } else {
                const parent = this.file.parent;
                const folder = parent === null || parent.path === "/" ? "" : parent.path;
                const path = freeFlashcardsNotePath(
                    folder,
                    this.file.basename,
                    (candidate) => this.app.vault.getAbstractFileByPath(candidate) !== null,
                );
                watch = this.watchIndex(path, body);
                let content = newFlashcardsNoteText(body, tag);
                if (this.pdf) {
                    const { first, last } = this.pdf;
                    const link = this.app.fileManager
                        .generateMarkdownLink(this.file, path, `#page=${first}`)
                        .replace(/^!/, "");
                    content = `---\nsource: ${JSON.stringify(link)}\npages: "${first}–${last}"\n---\n\n${content}`;
                }
                await this.app.vault.create(path, content);
            }
        } catch {
            watch?.cancel();
            this.writing = false;
            this.error = { message: t("AI_ERR_WRITE"), settings: false };
            this.render();
            return;
        }

        new Notice(cards.length === 1 ? t("AI_ADDED_ONE") : t("AI_ADDED", { count: cards.length }));
        this.close();
        // The plugin finds cards through Obsidian's metadata cache: read the vault only once the cache has the note,
        // with its new tag, or the new cards would be missed until the next sync.
        await watch.indexed;
        if (!this.plugin.isInitialized) return;
        try {
            await this.plugin.dataManager.sync();
        } catch {
            // The dialog is gone by now, so there is nobody to show an error in: a notice is what is left
            new Notice(t("AI_ERR_SYNC"));
        }
    }

    /**
     * Resolves when Obsidian has read the note at `path` again with the new cards in it, or after a few seconds.
     * Started before the write, so the event cannot be missed.
     */
    private watchIndex(
        path: string,
        cardsText: string,
    ): { indexed: Promise<void>; cancel: () => void } {
        let finish: () => void = () => undefined;
        const indexed = new Promise<void>((resolve) => {
            const metadataCache = this.app.metadataCache;
            const ref = metadataCache.on("changed", (changed, data) => {
                // The note may have Windows line endings, the cards were written with plain ones
                if (changed.path === path && data.replace(/\r\n/g, "\n").includes(cardsText))
                    finish();
            });
            const timer = window.setTimeout(() => finish(), INDEX_WAIT_MS);
            finish = () => {
                window.clearTimeout(timer);
                metadataCache.offref(ref);
                resolve();
            };
        });
        return { indexed, cancel: () => finish() };
    }
}
