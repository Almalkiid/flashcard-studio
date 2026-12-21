import { Editor, MarkdownFileInfo, Notice, TFile } from "obsidian";

import { openGenerateCards } from "src/ai/open-generate-cards";
import { ankiSyncRunsHere } from "src/anki-sync/sync-runner";
import { unburyAllInText, unsuspendAllInText } from "src/data/card-meta";
import { t } from "src/lang/translate";
import { createSampleDeck, showWelcome } from "src/onboarding/onboarding";
import { FlashcardReviewMode } from "src/scheduling/review/review-mode";
import type FlashcardStudioPlugin from "src/studio-plugin";
import { NOTE_RATINGS } from "src/ui/note-ratings";
import {
    FlashcardEditModal,
    SAVE_EDIT_COMMAND_ID,
} from "src/ui/obsidian-ui-components/modals/card-edit-modal";
import { KeptHistoryModal } from "src/ui/obsidian-ui-components/modals/kept-history-modal";
import { SuspendedCardsModal } from "src/ui/obsidian-ui-components/modals/suspended-cards-modal";
import { exportRevlogCsv, openCustomStudy, openPostpone } from "src/ui/scheduling-commands";
import { UIState } from "src/ui/ui-state";

/**
 * Registers every command except the answer hotkeys. They are all registered when the plugin loads, before the vault
 * has been scanned: each one checks that the plugin is ready when it runs, and says so when it is not.
 */
export function registerStudioCommands(plugin: FlashcardStudioPlugin): void {
    const ui = () => plugin.uiManager;

    /** A command that does something once the plugin is ready. */
    const action = (id: string, name: string, run: () => unknown, icon?: string): void => {
        plugin.addCommand({
            id,
            name,
            icon,
            callback: () => {
                if (plugin.ensureReady()) void run();
            },
        });
    };

    /** The markdown note being edited, or null. */
    const activeNote = (): TFile | null => {
        const file = plugin.app.workspace.getActiveFile();
        return file !== null && file.extension === "md" ? file : null;
    };

    /** A command on the active note: listed only while a markdown note is open and the plugin is ready. */
    const noteAction = (
        id: string,
        name: string,
        run: (note: TFile) => unknown,
        icon?: string,
    ): void => {
        plugin.addCommand({
            id,
            name,
            icon,
            checkCallback: (checking: boolean) => {
                const note = activeNote();
                if (note === null || !plugin.isInitialized) return false;
                if (!checking) void run(note);
                return true;
            },
        });
    };

    /** A command on the card being studied: listed only while one is on screen. */
    const cardAction = (id: string, name: string, run: () => unknown): void => {
        plugin.addCommand({
            id,
            name,
            checkCallback: (checking: boolean) => {
                const studying =
                    plugin.isInitialized &&
                    ui().contentManager !== null &&
                    (ui().uiState === UIState.CardFront || ui().uiState === UIState.CardBack);
                if (studying && !checking) void run();
                return studying;
            },
        });
    };

    // Notes
    action("open-note-for-review", t("OPEN_NOTE_FOR_REVIEW"), async () => {
        const data = plugin.dataManager;
        if (data.syncLock) return;
        await data.sync();
        await plugin.nextNoteReviewHandler.reviewNextNoteModal();
    });
    for (const rating of NOTE_RATINGS) {
        const label = rating.label(plugin.dataManager.settingsManager.settings);
        noteAction(
            `note-review-${rating.id}`,
            t("REVIEW_NOTE_DIFFICULTY_CMD", { difficulty: label }),
            (note) => plugin.dataManager.saveNoteReviewResponse(note, rating.response),
        );
    }
    action("open-note-queue", t("OPEN_REVIEW_QUEUE_VIEW"), () =>
        ui().sidebarManager.openReviewQueueView(),
    );

    // Flashcards
    action("review-flashcards", t("REVIEW_ALL_CARDS"), () =>
        ui().openDeckContainer(FlashcardReviewMode.Review),
    );
    action("cram-flashcards", t("CRAM_ALL_CARDS"), () =>
        ui().openDeckContainer(FlashcardReviewMode.Cram),
    );
    noteAction("review-flashcards-in-note", t("REVIEW_CARDS_IN_NOTE"), (note) =>
        ui().openDeckContainer(FlashcardReviewMode.Review, note),
    );
    noteAction("cram-flashcards-in-note", t("CRAM_CARDS_IN_NOTE"), (note) =>
        ui().openDeckContainer(FlashcardReviewMode.Cram, note),
    );

    // Saves the card editor. It has no hotkey of its own: Ctrl/Cmd+Enter always saves, and a hotkey set here as well
    // is for people whose Ctrl/Cmd+Enter is taken by another plugin
    FlashcardEditModal.saveCommandId = plugin.addCommand({
        id: SAVE_EDIT_COMMAND_ID,
        name: t("EDIT_SAVE_CMD"),
        checkCallback: (checking: boolean) => FlashcardEditModal.saveOpenEditor(checking),
    }).id;

    // Onboarding
    plugin.addCommand({
        id: "show-welcome",
        name: t("SHOW_WELCOME"),
        callback: () => void showWelcome(plugin),
    });
    plugin.addCommand({
        id: "create-sample-deck",
        name: t("CREATE_SAMPLE_DECK"),
        callback: () => void createSampleDeck(plugin),
    });

    // The card being studied
    cardAction("undo-last-answer", t("UNDO_LAST_ANSWER"), () =>
        ui().contentManager?._undoLastAnswer(),
    );
    cardAction("suspend-current-card", t("SUSPEND_CARD"), () =>
        ui().contentManager?.cardActions.suspend(),
    );
    cardAction("bury-current-card", t("BURY_CARD"), () => ui().contentManager?.cardActions.bury());
    cardAction("card-info", t("VIEW_CARD_INFO"), () => ui().contentManager?._showCardInfo());

    // The active note: the cards in it, put back in play atomically
    const rewriteNote = (
        id: string,
        name: string,
        rewrite: (text: string) => string,
        done: string,
    ): void =>
        noteAction(id, name, async (note) => {
            await plugin.app.vault.process(note, rewrite);
            new Notice(done);
            await plugin.dataManager.sync();
        });
    rewriteNote(
        "unsuspend-cards-in-note",
        t("UNSUSPEND_NOTE_CARDS"),
        unsuspendAllInText,
        t("CARDS_UNSUSPENDED"),
    );
    rewriteNote(
        "unbury-cards-in-note",
        t("UNBURY_NOTE_CARDS"),
        unburyAllInText,
        t("CARDS_UNBURIED"),
    );
    action("show-suspended-cards", t("SHOW_SUSPENDED_CARDS"), () =>
        new SuspendedCardsModal(plugin).open(),
    );
    action("remove-kept-history", t("REMOVE_KEPT_HISTORY"), () =>
        new KeptHistoryModal(plugin).open(),
    );

    // Views, scheduling and exams
    action("open-statistics", t("OPEN_STATISTICS"), () => ui().openStatisticsView());
    action(
        "smart-study",
        t("SMART_STUDY"),
        async () => {
            const { openSmartStudy } = await import("src/ui/smart-study/smart-modal");
            openSmartStudy(plugin);
        },
        "compass",
    );
    action("fs-repair", t("SMART_REPAIR"), async () => {
        const { openRepair } = await import("src/repair/repair-modal");
        openRepair(plugin);
    });
    action("fs-exam-handoff", t("SMART_HANDOFF"), async () => {
        const { openExamHandoff } = await import("src/exam/exam-handoff-modal");
        await openExamHandoff(plugin);
    });
    action("fs-share-deck", t("SMART_SHARE"), async () => {
        const { openDeckPacks } = await import("src/sharing/deck-pack-modal");
        await openDeckPacks(plugin);
    });
    plugin.addCommand({
        id: "generate-cards-from-pdf",
        name: t("SMART_PDF"),
        checkCallback: (checking) => {
            const file = plugin.app.workspace.getActiveFile();
            if (file?.extension.toLowerCase() !== "pdf" || !plugin.isInitialized) return false;
            if (!checking)
                void import("src/ai/open-pdf-study").then(({ openPdfStudy }) =>
                    openPdfStudy(plugin, file),
                );
            return true;
        },
    });
    action("custom-study", t("CUSTOM_STUDY"), () => openCustomStudy(plugin));
    action("postpone-due-reviews", t("POSTPONE_REVIEWS"), () => openPostpone(plugin));
    action("export-revlog-csv", t("EXPORT_REVLOG_CSV"), () => exportRevlogCsv(plugin));
    action("fs-take-exam", t("DESKTOP_TAKE_EXAM"), () => ui().openExamSetup(), "clipboard-check");
    noteAction(
        "fs-take-exam-from-note",
        t("EXAM_FROM_NOTE_CMD"),
        (note) => ui().openExamFromNote(note),
        "clipboard-check",
    );

    // Anki import and export. The dialogs are loaded when a command runs, so that none of their code (nor sql.js and
    // ankipack behind them) is evaluated while the plugin starts.
    plugin.addCommand({
        id: "import-anki-deck",
        name: t("ANKI_IMPORT_CMD"),
        callback: async () => {
            const { AnkiImportModal } = await import("src/import-export/ui/anki-import-modal");
            new AnkiImportModal(plugin).open();
        },
    });
    plugin.addCommand({
        id: "export-anki",
        name: t("ANKI_EXPORT_CMD"),
        callback: async () => {
            if (!plugin.ensureReady()) return;
            // The decks listed are the ones of the last sync, so make sure they are up to date
            await plugin.dataManager.sync();
            const { AnkiExportModal } = await import("src/import-export/ui/anki-export-modal");
            new AnkiExportModal(plugin).open();
        },
    });
    // Through AnkiConnect the two-way Anki sync runs only on the desktop app; with AnkiWeb, everywhere
    plugin.addCommand({
        id: "anki-sync-now",
        name: t("ANKI_SYNC_NOW_CMD"),
        checkCallback: (checking: boolean) => {
            if (!plugin.isInitialized) return false;
            if (!ankiSyncRunsHere(plugin.dataManager.settingsManager.settings)) return false;
            if (!checking) void plugin.ankiSyncNow();
            return true;
        },
    });

    registerAiCommands(plugin);
}

/**
 * "Generate cards with AI", in the command palette and in the editor's context menu. The dialog is loaded when it is
 * used, so none of its code runs while the plugin starts, and nothing is sent anywhere until it is used.
 */
function registerAiCommands(plugin: FlashcardStudioPlugin): void {
    const open = async (editor: Editor, info: MarkdownFileInfo): Promise<void> => {
        const file = info.file;
        if (file === null) return;
        const fromSelection = editor.somethingSelected();
        await openGenerateCards(
            plugin,
            file,
            fromSelection ? editor.getSelection() : editor.getValue(),
            fromSelection,
        );
    };

    plugin.addCommand({
        id: "fs-generate-cards-ai",
        name: t("AI_GENERATE_CMD"),
        icon: "sparkles",
        editorCallback: (editor: Editor, info: MarkdownFileInfo) => {
            void open(editor, info);
        },
    });

    plugin.registerEvent(
        plugin.app.workspace.on("editor-menu", (menu, editor, info) => {
            menu.addItem((item) =>
                item
                    .setTitle(t("AI_GENERATE_CMD"))
                    .setIcon("sparkles")
                    .onClick(() => void open(editor, info)),
            );
        }),
    );
}
