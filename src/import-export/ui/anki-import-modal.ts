import "src/import-export/ui/anki-modals.css";
import {
    ButtonComponent,
    DropdownComponent,
    htmlToMarkdown,
    Modal,
    Notice,
    Setting,
} from "obsidian";

import { parserOptionsFromSettings } from "src/cards/parse";
import { CURLY_CLOZE_PATTERN, saveCurlyClozePattern } from "src/import-export/anki-cloze";
import {
    ImportContext,
    importNotes,
    ImportOptions,
    ImportPhase,
    ImportResult,
    MediaSource,
    NO_MEDIA,
} from "src/import-export/anki-importer";
import { openAnkiPackage } from "src/import-export/anki-package-reader";
import { MigrationSummary } from "src/import-export/anki-progress";
import { AnkiImportError, AnkiNote } from "src/import-export/anki-types";
import { BasicStyle } from "src/import-export/card-builder";
import { joinPath } from "src/import-export/deck-note";
import { countOf, summariseImport } from "src/import-export/format-result";
import { IMPORTABLE_EXTENSIONS, ObsidianVaultHost } from "src/import-export/obsidian-vault-host";
import { heldLabel, HeldNote, heldNotes, settleHeld } from "src/import-export/settle-held";
import { loadSql } from "src/import-export/sql-loader";
import { parseTextFile, textFileToNotes } from "src/import-export/text-file-parser";
import { showResultView } from "src/import-export/ui/result-view";
import { IBaseLocale } from "src/lang/en-strings";
import { t } from "src/lang/translate";
import FlashcardStudioPlugin from "src/studio-plugin";

const DEFAULT_TARGET_FOLDER = "Flashcards/Imported";

const PHASE_MESSAGES: Record<ImportPhase, keyof IBaseLocale> = {
    scanning: "ANKI_IMPORT_PHASE_SCANNING",
    media: "ANKI_IMPORT_PHASE_MEDIA",
    converting: "ANKI_IMPORT_PHASE_CONVERTING",
    writing: "ANKI_IMPORT_PHASE_WRITING",
};

function extensionOf(name: string): string {
    return name.split(".").pop()?.toLowerCase() ?? "";
}

function baseNameOf(name: string): string {
    const file = name.split("/").pop() ?? name;
    const dot = file.lastIndexOf(".");
    return dot > 0 ? file.slice(0, dot) : file;
}

class ObsidianImportHost extends ObsidianVaultHost {
    constructor(private readonly plugin: FlashcardStudioPlugin) {
        super(plugin.app);
    }

    async getExportSource() {
        const { dataManager } = this.plugin;
        return {
            root: await dataManager.readOnlyDeck(),
            settings: dataManager.settingsManager.settings,
        };
    }
}

/**
 * The dialog of the "Import Anki deck" command: choose an Anki package or a text file, where the cards go and how
 * to write them, and watch the import.
 */
export class AnkiImportModal extends Modal {
    private readonly host: ObsidianImportHost;
    private chosenFile: File | null = null;
    private vaultFile = "";
    private targetFolder = DEFAULT_TARGET_FOLDER;
    private basicStyle: BasicStyle = "multi";
    private keepTags = true;
    private includeProgress = false;
    private progressSetting: Setting | null = null;
    private previewModal: ProgressPreview | null = null;
    private running = false;
    private closed = false;

    private fileInput: HTMLInputElement | null = null;
    private fileNameEl: HTMLElement | null = null;
    private vaultDropdown: DropdownComponent | null = null;
    private importButton: ButtonComponent | null = null;
    private statusEl: HTMLElement | null = null;

    constructor(private readonly plugin: FlashcardStudioPlugin) {
        super(plugin.app);
        this.host = new ObsidianImportHost(plugin);
    }

    onOpen(): void {
        const { contentEl } = this;
        this.modalEl.addClass("fs-anki-modal");
        this.setTitle(t("ANKI_IMPORT_TITLE"));
        contentEl.createEl("p", { text: t("ANKI_IMPORT_DESC"), cls: "fs-anki-intro" });

        const fileSetting = new Setting(contentEl)
            .setName(t("ANKI_IMPORT_FILE"))
            .setDesc(t("ANKI_IMPORT_FILE_DESC"));
        this.fileNameEl = fileSetting.descEl.createSpan({
            cls: "fs-anki-file-name",
            text: t("ANKI_IMPORT_NO_FILE"),
        });
        const accept = IMPORTABLE_EXTENSIONS.map((extension) => `.${extension}`).join(",");
        const input = fileSetting.controlEl.createEl("input", {
            type: "file",
            cls: "fs-anki-hidden-input",
            attr: { accept },
        });
        input.addEventListener("change", () => this.onFileChosen(input.files?.[0] ?? null));
        this.fileInput = input;
        fileSetting.addButton((button) =>
            button.setButtonText(t("ANKI_IMPORT_CHOOSE_FILE")).onClick(() => input.click()),
        );

        new Setting(contentEl)
            .setName(t("ANKI_IMPORT_VAULT_FILE"))
            .setDesc(t("ANKI_IMPORT_VAULT_FILE_DESC"))
            .addDropdown((dropdown) => {
                this.vaultDropdown = dropdown;
                dropdown.addOption("", t("ANKI_IMPORT_VAULT_FILE_NONE"));
                dropdown.onChange((value) => this.onVaultFileChosen(value));
            });
        void this.fillVaultFiles();

        new Setting(contentEl)
            .setName(t("ANKI_IMPORT_TARGET_FOLDER"))
            .setDesc(t("ANKI_IMPORT_TARGET_FOLDER_DESC"))
            .addText((text) =>
                text
                    .setPlaceholder(DEFAULT_TARGET_FOLDER)
                    .setValue(this.targetFolder)
                    .onChange((value) => (this.targetFolder = value.trim())),
            );

        new Setting(contentEl)
            .setName(t("ANKI_IMPORT_BASIC_STYLE"))
            .setDesc(t("ANKI_IMPORT_BASIC_STYLE_DESC"))
            .addDropdown((dropdown) =>
                dropdown
                    .addOption("multi", t("ANKI_IMPORT_STYLE_MULTI"))
                    .addOption("single", t("ANKI_IMPORT_STYLE_SINGLE"))
                    .setValue(this.basicStyle)
                    .onChange((value) => (this.basicStyle = value as BasicStyle)),
            );

        new Setting(contentEl)
            .setName(t("ANKI_IMPORT_KEEP_TAGS"))
            .setDesc(t("ANKI_IMPORT_KEEP_TAGS_DESC"))
            .addToggle((toggle) =>
                toggle.setValue(this.keepTags).onChange((value) => (this.keepTags = value)),
            );

        this.progressSetting = new Setting(contentEl)
            .setName(t("ANKI_PROGRESS_IMPORT"))
            .setDesc(t("ANKI_PROGRESS_IMPORT_DESC"))
            .addToggle((toggle) =>
                toggle.setValue(false).onChange((value) => {
                    this.includeProgress = value;
                    this.refreshButton();
                }),
            );
        this.progressSetting.settingEl.hide();

        this.statusEl = contentEl.createDiv({
            cls: "fs-anki-status",
            attr: { "aria-live": "polite" },
        });

        const buttons = contentEl.createDiv({ cls: "fs-anki-buttons" });
        new ButtonComponent(buttons).setButtonText(t("CANCEL")).onClick(() => this.close());
        this.importButton = new ButtonComponent(buttons)
            .setButtonText(t("ANKI_IMPORT_BUTTON"))
            .setCta()
            .setDisabled(true)
            .onClick(() => void this.run());
    }

    onClose(): void {
        this.closed = true;
        this.previewModal?.close();
        this.contentEl.empty();
    }

    /**
     * The dialog shows what happened. A message on top of it would cover its buttons, so a notice is only for the
     * user who closed the dialog while the work went on.
     */
    private tell(message: string): void {
        if (this.closed) new Notice(message, 10000);
    }

    private async fillVaultFiles(): Promise<void> {
        const files = await this.host.findImportableFiles();
        // The dialog may have been closed while the vault was being read
        if (this.vaultDropdown === null || !this.modalEl.isConnected) return;
        for (const file of files) this.vaultDropdown.addOption(file, file);
    }

    private onFileChosen(file: File | null): void {
        this.chosenFile = file;
        if (file !== null) {
            this.vaultFile = "";
            this.vaultDropdown?.setValue("");
        }
        this.fileNameEl?.setText(file?.name ?? t("ANKI_IMPORT_NO_FILE"));
        this.refreshButton();
    }

    private onVaultFileChosen(path: string): void {
        this.vaultFile = path;
        if (path !== "") {
            this.chosenFile = null;
            if (this.fileInput !== null) this.fileInput.value = "";
            this.fileNameEl?.setText(t("ANKI_IMPORT_NO_FILE"));
        }
        this.refreshButton();
    }

    private refreshButton(): void {
        const isPackage = ["apkg", "colpkg"].includes(
            extensionOf(this.chosenFile?.name ?? this.vaultFile),
        );
        this.progressSetting?.settingEl.toggle(isPackage);
        this.importButton?.setButtonText(
            isPackage && this.includeProgress
                ? t("ANKI_PROGRESS_PREVIEW")
                : t("ANKI_IMPORT_BUTTON"),
        );
        this.importButton?.setDisabled(
            this.running || (this.chosenFile === null && this.vaultFile === ""),
        );
    }

    private showStatus(message: string, isError = false): void {
        if (this.statusEl === null) return;
        this.statusEl.setText(message);
        this.statusEl.toggleClass("fs-anki-error", isError);
    }

    private progressText(phase: ImportPhase, done: number, total: number): string {
        return t(PHASE_MESSAGES[phase], { done, total });
    }

    /** The bytes and name of the file to import, from the device or from the vault. */
    private async readChosenFile(): Promise<{ bytes: Uint8Array; name: string }> {
        if (this.chosenFile !== null) {
            return {
                bytes: new Uint8Array(await this.chosenFile.arrayBuffer()),
                name: this.chosenFile.name,
            };
        }
        if (this.vaultFile !== "") {
            return { bytes: await this.host.readBinary(this.vaultFile), name: this.vaultFile };
        }
        throw new AnkiImportError(t("ANKI_IMPORT_ERR_NO_FILE"), "empty");
    }

    /** The choices for the held notes of an import: each writes line 2 of its note, and nothing is moved. */
    private showHeld(parent: HTMLElement, notes: HeldNote[]): void {
        if (notes.length === 0) return;
        parent.createEl("h4", { text: t("ANKI_IMPORT_HELD_TITLE") });
        parent.createEl("p", { text: t("ANKI_IMPORT_HELD_DESC"), cls: "fs-anki-intro" });
        for (const note of notes) {
            const box = parent.createDiv({ cls: "fs-anki-held" });
            box.createEl("p", { text: `${note.path}: ${note.decks.join(", ")}` });
            const message = box.createDiv({ attr: { "aria-live": "polite" } });
            const row = box.createDiv({ cls: "fs-anki-buttons" });
            const buttons: ButtonComponent[] = [];
            for (const option of note.options) {
                const button = new ButtonComponent(row)
                    .setButtonText(heldLabel(option.choice))
                    .setDisabled(option.disabled !== undefined)
                    .onClick(() => {
                        for (const each of buttons) each.setDisabled(true);
                        settleHeld(this.host, note, option.choice).then(
                            () => message.setText(t("ANKI_IMPORT_HELD_DONE")),
                            (error: unknown) => {
                                for (const each of buttons)
                                    each.setDisabled(
                                        note.options.some((o) => o.disabled !== undefined),
                                    );
                                message.setText(
                                    t("ANKI_IMPORT_HELD_FAILED", {
                                        error:
                                            error instanceof Error
                                                ? error.message
                                                : JSON.stringify(error),
                                    }),
                                );
                                message.addClass("fs-anki-error");
                            },
                        );
                    });
                buttons.push(button);
            }
            if (note.options.some((option) => option.disabled !== undefined))
                message.setText(t("ANKI_PANEL_NO_TAG_LINE"));
        }
    }

    private async run(): Promise<void> {
        if (this.running) return;
        this.running = true;
        this.refreshButton();
        try {
            const withProgress = this.includeProgress;
            const { bytes, name } = await this.readChosenFile();
            this.showStatus(t("ANKI_IMPORT_PHASE_READING"));
            // Lets the message show before the work that blocks the screen for a moment
            await new Promise<void>((resolve) => window.setTimeout(resolve, 0));

            let notes: AnkiNote[];
            let media: MediaSource = NO_MEDIA;
            let plainText = false;
            if (["apkg", "colpkg"].includes(extensionOf(name))) {
                const pack = await openAnkiPackage(bytes, await loadSql(), withProgress);
                notes = pack.notes;
                media = pack;
            } else {
                const file = parseTextFile(new TextDecoder().decode(bytes));
                notes = textFileToNotes(file, baseNameOf(name));
                plainText = !file.html;
            }
            if (notes.length === 0) throw new AnkiImportError(t("ANKI_IMPORT_ERR_EMPTY"), "empty");

            const settingsManager = this.plugin.dataManager.settingsManager;
            const settings = settingsManager.settings;
            const options: ImportOptions = {
                // Slashes at the ends are not part of the folder's name; `/` alone is the vault's root folder
                targetFolder: joinPath(this.targetFolder || DEFAULT_TARGET_FOLDER),
                basicStyle: this.basicStyle,
                keepTags: this.keepTags,
                plainText,
            };
            let clozePatternAdded = false;
            const context: ImportContext = {
                host: this.host,
                htmlToMarkdown,
                flashcardTag: settings.flashcardTags[0] ?? "#flashcards",
                separators: {
                    singleLine: settings.singleLineCardSeparator,
                    singleLineReversed: settings.singleLineReversedCardSeparator,
                    multiLine: settings.multilineCardSeparator,
                    multiLineReversed: settings.multilineReversedCardSeparator,
                },
                parserOptions: parserOptionsFromSettings({
                    ...settings,
                    clozePatterns: [...settings.clozePatterns, CURLY_CLOZE_PATTERN],
                }),
                markers: {
                    start: settings.multilineCardStartMarker ?? "",
                    end: settings.multilineCardEndMarker,
                },
                beforeClozeWrite: async () => {
                    clozePatternAdded = await saveCurlyClozePattern(settingsManager);
                },
                onProgress: (phase, done, total) =>
                    this.showStatus(this.progressText(phase, done, total)),
            };
            if (withProgress && media !== NO_MEDIA) {
                options.migration = {
                    preview: true,
                    scheduler: settings.algorithm,
                    logFolder: settings.reviewLogFolder,
                    foldersAsDecks: settings.convertFoldersToDecks,
                };
                const preview = await importNotes(notes, media, options, context);
                if (this.closed) return;
                const approved = await new Promise<boolean>((resolve) => {
                    this.previewModal = new ProgressPreview(
                        this,
                        preview,
                        name,
                        options.targetFolder,
                        resolve,
                    );
                    this.previewModal.open();
                });
                this.previewModal = null;
                if (!approved || this.closed) {
                    this.showStatus("");
                    return;
                }
                options.migration.preview = false;
            }
            const result = await importNotes(notes, media, options, context);

            // The decks come from tags, which Obsidian reads a moment after a note is created
            await this.host.waitForIndexing(result.notePaths);
            if (this.plugin.isInitialized) await this.plugin.dataManager.sync();

            const summary = summariseImport(result, options.targetFolder, clozePatternAdded);
            if (result.migration)
                summary.details.unshift(...progressReport(result.migration, true));
            this.tell([summary.headline, ...summary.details.slice(0, 1)].join(" "));
            const toSettle = await heldNotes(
                this.host,
                result.held,
                settings.flashcardTags[0] ?? "#flashcards",
            );
            showResultView(this, summary, (parent) => this.showHeld(parent, toSettle));
        } catch (error) {
            const message =
                error instanceof AnkiImportError
                    ? error.message
                    : t("ANKI_IMPORT_ERR_FAILED", {
                          detail: error instanceof Error ? error.message : JSON.stringify(error),
                      });
            this.showStatus(message, true);
            this.tell(message);
        } finally {
            this.running = false;
            this.refreshButton();
        }
    }
}

function progressReport(summary: MigrationSummary, verified: boolean): string[] {
    const { schedules, reviews, estimated, suspended, unsupported, omittedRows } = summary;
    const lines = [
        t(verified ? "ANKI_PROGRESS_VERIFIED" : "ANKI_PROGRESS_READY", {
            schedules,
            reviews,
            suspended,
        }),
    ];
    if (estimated)
        lines.push(
            t("ANKI_PROGRESS_ESTIMATED", {
                cards: countOf(estimated, "ANKI_UNIT_CARDS"),
            }),
        );
    if (unsupported)
        lines.push(
            t("ANKI_PROGRESS_IMPORT_UNSUPPORTED", {
                cards: countOf(unsupported, "ANKI_UNIT_CARDS"),
            }),
        );
    if (omittedRows) lines.push(t("ANKI_PROGRESS_IMPORT_OMITTED", { count: omittedRows }));
    return lines;
}

class ProgressPreview extends Modal {
    private approved = false;

    constructor(
        parent: AnkiImportModal,
        private result: ImportResult,
        private name: string,
        private folder: string,
        private resolve: (approved: boolean) => void,
    ) {
        super(parent.app);
    }

    onOpen(): void {
        this.modalEl.addClass("fs-anki-modal");
        this.setTitle(t("ANKI_PROGRESS_TITLE"));
        this.contentEl.createEl("p", {
            text: this.name + " → " + (this.folder || "/"),
            cls: "fs-anki-result-headline",
        });
        if (this.result.resumingHistory === true) {
            this.contentEl.createEl("p", {
                text: t("ANKI_PROGRESS_RESUME"),
                cls: "fs-anki-intro",
            });
        }
        const list = this.contentEl.createEl("ul", { cls: "fs-anki-result-details" });
        for (const line of [
            t("ANKI_PROGRESS_NOTES", {
                notes: countOf(this.result.cards, "ANKI_UNIT_NOTES"),
                decks: countOf(this.result.decks, "ANKI_UNIT_DECKS"),
            }),
            ...progressReport(this.result.migration, false),
            ...summariseImport({ ...this.result, cards: 0, hasClozes: false }, this.folder, false)
                .details,
        ])
            list.createEl("li", { text: line });
        this.contentEl.createEl("p", {
            text: t("ANKI_PROGRESS_BACKUP"),
            cls: "fs-anki-intro",
        });
        const buttons = this.contentEl.createDiv({ cls: "fs-anki-buttons" });
        new ButtonComponent(buttons).setButtonText(t("CANCEL")).onClick(() => this.close());
        new ButtonComponent(buttons)
            .setButtonText(t("ANKI_IMPORT_BUTTON"))
            .setCta()
            .onClick(() => {
                this.approved = true;
                this.close();
            });
    }

    onClose(): void {
        this.resolve(this.approved);
        this.contentEl.empty();
    }
}
