// The order of these stylesheets is the order of the cascade: where two rules are equally specific, the later wins.
import "src/ui/design/studio-tokens.css";
import "src/ai/generate-cards.css";
import "src/ui/obsidian-ui-components/modals/welcome-modal.css";
import "src/ui/global.css";
import "src/exam/exam.css";
import "src/settings/settings.css";
import "src/ui/obsidian-ui-components/item-views/review-tab.css";
import "src/ui/obsidian-ui-components/content-container/desktop/desktop-shell.css";
import "src/ui/obsidian-ui-components/content-container/desktop/desktop-home.css";
import "src/occlusion/occlusion.css";
import { Extension } from "@codemirror/state";
import { getAllTags, getLanguage, Notice, Platform, Plugin } from "obsidian";

import { AnkiConnect, checkConnection } from "src/anki-sync/anki-connect";
import {
    ankiSyncRunsHere,
    sharedSyncLock,
    SyncRunner,
    type SyncRunnerHost,
} from "src/anki-sync/sync-runner";
import { SyncStateStore } from "src/anki-sync/sync-state";
import { type AnkiWebDirect, profileFor } from "src/ankiweb/direct-sync";
import { obsidianAnkiWeb } from "src/ankiweb/obsidian-direct";
import { addAnswerCommands, removeAnswerCommands } from "src/commands/answer-commands";
import { registerStudioCommands } from "src/commands/studio-commands";
import { DataManager } from "src/data/data-hub";
import { getDeviceId } from "src/data/review-log/device-id";
import { PluginDataManager, SettingsManager } from "src/data/stored-data";
import { setScheduleCommentHider } from "src/editor/schedule-comment-hider";
import { registerStudioIcon } from "src/icons/studio-icon";
import { noteInLinkedDecks } from "src/import-export/export-collector";
import { ObsidianVaultHost } from "src/import-export/obsidian-vault-host";
import { setLocale, t } from "src/lang/translate";
import { setClozeMathMacro } from "src/math/cloze-macro";
import { NextNoteReviewHandler } from "src/note-review/next-note-review-handler";
import { NoteReviewQueue } from "src/note-review/note-review-queue";
import { registerOcclusion } from "src/occlusion/occlusion-processors";
import { showWelcomeOnFirstRun } from "src/onboarding/onboarding";
import { ReminderManager } from "src/scheduling/reminders";
import { reapplySettings } from "src/settings/effect-host";
import { renderReviewLog } from "src/ui/review-log-renderer";
import { ankiStatusText } from "src/ui/status-bar-model";
import { UIManager } from "src/ui/studio-ui";
import { registerHoverLinkSource } from "src/utils/markdown-render";
import { TextDirection } from "src/utils/text";

/** How long the first scan of the vault may take before the person is told it is still going. */
const SLOW_SCAN_MS = 20000;

function reasonOf(error: unknown): string {
    return error instanceof Error ? error.message : "unknown error";
}

/** The part, or an error that says why it is not there yet. */
function needed<T>(part: T | null, problem: string): T {
    if (part === null) throw new Error(`Flashcard Studio: ${problem}`);
    return part;
}

/**
 * Flashcard Studio. Loading happens in two steps. `onload` registers everything Obsidian needs to know about at once
 * (commands, views, the ribbon icon, the settings tab), so these exist whatever happens next. Once the workspace is
 * ready, `scanVault` reads the notes; the plugin counts as initialized, and its commands start to work, when that is
 * done. A failure in either step is shown to the person instead of leaving a plugin that does nothing.
 */
export default class FlashcardStudioPlugin extends Plugin {
    /** True once the vault has been scanned and the plugin is ready to use. The end-to-end tests wait for it. */
    public isInitialized = false;

    private _dataManager: DataManager | null = null;
    private _uiManager: UIManager | null = null;
    private _nextNoteReviewHandler: NextNoteReviewHandler | null = null;
    private _reminderManager: ReminderManager | null = null;
    /** The two-way Anki sync, while it is on (desktop app only). */
    private ankiSync: SyncRunner | null = null;
    private ankiWeb: AnkiWebDirect | null = null;
    private unloaded = false;
    /** Set when data.json was read again before the plugin was ready: the effects are redone once it is. */
    private settingsReloadedBeforeReady = false;
    /** The editor extensions registered with Obsidian; changed in place, then `workspace.updateOptions()`. */
    private readonly editorExtensions: Extension[] = [];

    get dataManager(): DataManager {
        return needed(this._dataManager, "data is not loaded yet.");
    }

    get uiManager(): UIManager {
        return needed(this._uiManager, "the interface is not ready.");
    }

    get nextNoteReviewHandler(): NextNoteReviewHandler {
        return needed(this._nextNoteReviewHandler, "the note review is not ready.");
    }

    get reminderManager(): ReminderManager {
        return needed(this._reminderManager, "reminders are not ready.");
    }

    public isUiManagerLoaded = (): boolean => this._uiManager !== null;

    public isDataManagerLoaded = (): boolean => this._dataManager !== null;

    /** Whether the plugin is ready; if not, tells the person so. For commands and buttons that need the scan. */
    public ensureReady(): boolean {
        if (!this.isInitialized) new Notice(t("STUDIO_NOT_READY"));
        return this.isInitialized;
    }

    async onload(): Promise<void> {
        try {
            await this.registerEverything();
        } catch (error) {
            console.error("Flashcard Studio: could not start", error);
            new Notice(t("STUDIO_START_FAILED", { reason: reasonOf(error) }));
            return;
        }
        this.app.workspace.onLayoutReady(() => void this.scanVault());
    }

    onunload(): void {
        this.unloaded = true;
        void setClozeMathMacro(false);
        this._reminderManager?.stopReviewReminders();
        const runner = this.ankiSync;
        runner?.stop();
        // The copy of the AnkiWeb collection is saved once a pass still running has ended
        const direct = this.ankiWeb;
        if (direct) void (runner?.idle() ?? Promise.resolve()).then(() => direct.close());
        this._uiManager?.destroy();
    }

    /** Everything that does not need the vault: data, commands, views, ribbon, settings tab, note processors. */
    private async registerEverything(): Promise<void> {
        setLocale(getLanguage());
        registerStudioIcon();

        const pluginData = new PluginDataManager(this);
        await pluginData.loadData();
        const settingsManager = new SettingsManager(pluginData.pluginData.settings, (settings) =>
            pluginData.writeSettings(settings),
        );
        this._dataManager = new DataManager(this, pluginData, settingsManager);

        // Commands first: they are the way in, and they check for themselves that the plugin is ready when they run
        if (settingsManager.settings.useCustomHotkeys) this.addCustomHotkeys();
        registerStudioCommands(this);

        // The note review pane can be restored by Obsidian at any moment, so its handler exists from the start
        this._nextNoteReviewHandler = new NextNoteReviewHandler(
            this.app,
            settingsManager.settings,
            new NoteReviewQueue(),
        );
        this._uiManager = new UIManager(this, settingsManager);

        // Review log files render as a readable table instead of raw JSON lines
        this.registerMarkdownCodeBlockProcessor("srlog", (source, el) =>
            renderReviewLog(source, el),
        );
        // Live Preview hides schedule comments off the line being edited; the setting fills or empties this list
        setScheduleCommentHider(
            this.editorExtensions,
            settingsManager.settings.hideScheduleCommentsWhileEditing,
        );
        this.registerEditorExtension(this.editorExtensions);
        // Image occlusion: its cards, the block in a note, and the command that adds one
        registerOcclusion(this);
        // Links in cards show a page preview on hover, as in reading view; Page preview settings can turn it off
        registerHoverLinkSource(this);
    }

    /** Reads the vault and makes the plugin ready. Runs once the workspace has been laid out. */
    private async scanVault(): Promise<void> {
        if (this._dataManager === null || this._uiManager === null) return;
        const slow = window.setTimeout(() => new Notice(t("STUDIO_SCAN_SLOW")), SLOW_SCAN_MS);
        try {
            const [data, ui] = [this.dataManager, this.uiManager];
            // Teach MathJax the \cloze macro, if clozes in LaTeX math are on
            void setClozeMathMacro(data.settingsManager.settings.latexClozes);
            data.loadData();
            await data.initVaultIndex(this.nextNoteReviewHandler.noteReviewQueue, () => {
                ui.onDataChanged();
                return Promise.resolve();
            });
            await ui.onLayoutReady();
            await data.sync();
            if (this.unloaded) return;
            this._reminderManager = new ReminderManager(this, ui, data);
            this.isInitialized = true;
            this._reminderManager.restartReviewReminders();
            // A change to a note with linked cards starts the Anki sync a moment later
            this.registerEvent(
                this.app.vault.on("modify", (file) => this.ankiSync?.noteModified(file.path)),
            );
            this.restartAnkiSync();
        } catch (error) {
            console.error("Flashcard Studio: could not read the notes", error);
            new Notice(t("STUDIO_SCAN_FAILED", { reason: reasonOf(error) }));
            return;
        } finally {
            window.clearTimeout(slow);
        }

        // Settings read from disk during the start-up may have come after the scan set things up from the old ones
        if (this.settingsReloadedBeforeReady) {
            this.settingsReloadedBeforeReady = false;
            await this.redoSettingsEffects();
        }

        try {
            await showWelcomeOnFirstRun(this);
            // An exam that was started and not finished is offered for resuming, as the clock is still running
            await this.uiManager.offerExamResume();
        } catch (error) {
            console.error("Flashcard Studio: could not show the start-up dialogs", error);
        }
    }

    /**
     * Obsidian calls this when data.json was changed by a sync service or another program. The settings are read
     * again into the object everything shares, their effects are redone (scheduler, reminders, MathJax macro, parser
     * flags) and the vault is scanned again, as the cards depend on them. Before the plugin is ready only the reading
     * is done, and the rest once it is: the start-up may already have set up the scheduler, the start of day and the
     * hotkeys from the old settings.
     */
    async onExternalSettingsChange(): Promise<void> {
        if (this._dataManager === null) return;
        try {
            await this._dataManager.reloadSettings();
        } catch (error) {
            console.error("Flashcard Studio: could not apply the settings changed on disk", error);
            return;
        }
        if (this.isInitialized) await this.redoSettingsEffects();
        else this.settingsReloadedBeforeReady = true;
    }

    /** Redoes the effects of the settings that were read again, then brings the decks up to date with them. */
    private async redoSettingsEffects(): Promise<void> {
        try {
            reapplySettings(this);
            await this.dataManager.sync();
        } catch (error) {
            console.error("Flashcard Studio: could not apply the settings changed on disk", error);
        }
    }

    /**
     * Stops the Anki sync and starts it again from the current settings, once the plugin is ready, when sync is turned
     * on: through AnkiConnect on the desktop app, or with AnkiWeb directly on any device. The settings' effects call
     * this when the switch, the way of syncing, the address or the linked decks change.
     */
    public restartAnkiSync(): void {
        const old = this.ankiSync;
        old?.stop();
        this.ankiSync = null;
        this._uiManager?.renderAnkiSync(null);
        if (!this.isInitialized || this.unloaded) return;
        const data = this.dataManager;
        const settings = data.settingsManager.settings;
        if (!settings.ankiSyncEnabled || !ankiSyncRunsHere(settings)) return;
        const direct = settings.ankiSyncMode === "ankiweb" ? this.ankiWebDirect() : null;
        const vault = new ObsidianVaultHost(this.app);
        const runner = new SyncRunner({
            // An old runner's pass, also one of this plugin before it was loaded again, never overlaps a new one's
            lock: sharedSyncLock(),
            client: direct
                ? new AnkiConnect("ankiweb://local", direct.request)
                : new AnkiConnect(settings.ankiConnectUrl),
            settings: () => data.settingsManager.settings,
            store: direct ? this.ankiWebSyncStore(direct) : this.ankiSyncStore(),
            vault,
            // The decks as the notes are now (the scan reads only what changed)
            deckRoot: async () => {
                await data.sync();
                return data.vaultIndex.reviewableRoot;
            },
            indexReady: () => this.isInitialized && data.isVaultIndexLoaded(),
            vaultPaths: () => this.app.vault.getFiles().map((file) => file.path),
            linkedNotePaths: () => {
                const current = data.settingsManager.settings;
                return this.app.vault
                    .getMarkdownFiles()
                    .filter((file) =>
                        noteInLinkedDecks(
                            {
                                path: file.path,
                                getAllTagsFromCache: () =>
                                    getAllTags(this.app.metadataCache.getFileCache(file)) ?? [],
                            },
                            current,
                            current.ankiLinkedDecks,
                        ),
                    )
                    .map((file) => file.path);
            },
            reviewLog: () => data.reviewLog,
            notesWritten: (paths) => vault.waitForIndexing(paths),
            clozesTurnedOn: async () => {
                await data.settingsManager.save();
                new Notice(t("ANKI_IMPORT_CLOZE_PATTERN_ADDED"));
            },
            registerInterval: (id) => this.registerInterval(id),
            ...(direct && {
                // AnkiWeb's changes come into this device's copy before the pass, and the pass's go out after it
                beforePass: () => direct.beforePass(),
                afterPass: () => direct.afterPass(),
            }),
        });
        this.ankiSync = runner;
        runner.onStatus((status) => {
            if (this.ankiSync === runner) this._uiManager?.renderAnkiSync(status);
        });
        // One sync at a time: the new runner starts once the old one's pass has ended
        void (old?.idle() ?? Promise.resolve()).then(() => {
            if (this.ankiSync === runner) runner.start();
        });
    }

    /** The Anki sync while it is on (desktop app only), for the settings and the sync panel. */
    public get ankiSyncRunner(): SyncRunner | null {
        return this.ankiSync;
    }

    /** Direct sync with AnkiWeb, made the first time it is needed and kept until the plugin unloads. */
    private ankiWebDirect(): AnkiWebDirect {
        this.ankiWeb ??= obsidianAnkiWeb(
            this.app,
            this.pluginFolder(),
            getDeviceId(this.app),
            this.manifest.version,
            Platform.isMobile ? "obsidian-mobile" : "obsidian-desktop",
        );
        return this.ankiWeb;
    }

    /**
     * The sync memory for AnkiWeb: kept under the account's own profile name, which is the profile it is linked to,
     * so the profile linked for AnkiConnect is left as it is.
     */
    private ankiWebSyncStore(direct: AnkiWebDirect): SyncRunnerHost["store"] {
        const store = this.ankiSyncStore();
        return {
            load: (profile) => store.load(profile),
            save: (state) => store.save(state),
            linkedProfile: () =>
                Promise.resolve(direct.account ? profileFor(direct.account.username) : null),
            setLinkedProfile: () => Promise.resolve(),
        };
    }

    /** The AnkiWeb account this device signed in to, or null. */
    public ankiWebUsername(): string | null {
        return this.ankiWebDirect().account?.username ?? null;
    }

    /**
     * Signs in to AnkiWeb (the password is sent this once and not kept), then starts the sync again. Rejects with
     * AnkiWeb's words when the sign-in fails.
     */
    public async signInToAnkiWeb(username: string, password: string): Promise<string> {
        const direct = this.ankiWebDirect();
        return this.withAnkiSyncStopped(
            async () => (await direct.signIn(username, password)).username,
        );
    }

    /** Signs out of AnkiWeb and deletes this device's copy of the collection. */
    public signOutOfAnkiWeb(): Promise<void> {
        const direct = this.ankiWebDirect();
        return this.withAnkiSyncStopped(() => direct.signOut());
    }

    /** Runs `job` with no pass running or waiting to start, then starts the sync again whatever happened. */
    private async withAnkiSyncStopped<T>(job: () => Promise<T>): Promise<T> {
        const runner = this.ankiSync;
        runner?.stop();
        this.ankiSync = null;
        try {
            await runner?.idle();
            return await sharedSyncLock().run(job);
        } finally {
            this.restartAnkiSync();
        }
    }

    private pluginFolder(): string {
        return this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
    }

    /** This device's Anki sync memory, beside the plugin. */
    private ankiSyncStore(): SyncStateStore {
        return new SyncStateStore(
            this.app.vault.adapter,
            this.pluginFolder(),
            getDeviceId(this.app),
        );
    }

    /** Opens the "Sync with Anki" panel, or says that the sync is off. */
    public async openAnkiSyncPanel(): Promise<void> {
        const runner = this.ankiSync;
        if (runner === null) {
            new Notice(t("ANKI_SYNC_OFF"));
            return;
        }
        const { AnkiSyncPanel } = await import("src/ui/anki-sync-panel");
        new AnkiSyncPanel(this.app, runner).open();
    }

    /** Runs an Anki sync now and says how it went, or that the sync is off. */
    public async ankiSyncNow(): Promise<void> {
        const runner = this.ankiSync;
        if (runner === null) {
            new Notice(t("ANKI_SYNC_OFF"));
            return;
        }
        const report = await runner.syncNow();
        const status = runner.status ?? "error";
        new Notice(
            status === "synced"
                ? t("ANKI_SYNC_DONE", { pushed: report.pushed, pulled: report.pulled })
                : ankiStatusText(status),
        );
    }

    /** The Anki profile this device syncs with, or null before the first sync. */
    public ankiLinkedProfile(): Promise<string | null> {
        return this.ankiSyncStore().linkedProfile();
    }

    /** What Anki at the address in the settings says, in words, for the settings while the sync is off. */
    public async checkAnkiConnection(): Promise<string> {
        const url = this.dataManager.settingsManager.settings.ankiConnectUrl;
        const { status, profile } = await checkConnection(new AnkiConnect(url));
        if (typeof status === "object") return status.error;
        if (status !== "connected") return ankiStatusText(status);
        return profile ? t("ANKI_STATUS_CONNECTED") : ankiStatusText("no-profile");
    }

    /**
     * Links this device to the profile open in Anki, then starts the sync again: its cards go to that profile from
     * the next sync. Rejects with words for the user when Anki has no profile open.
     */
    public async linkOpenAnkiProfile(): Promise<string> {
        const url = this.dataManager.settingsManager.settings.ankiConnectUrl;
        const { status, profile } = await checkConnection(new AnkiConnect(url));
        if (typeof status === "object") throw new Error(status.error);
        if (status !== "connected") throw new Error(ankiStatusText(status));
        if (!profile) throw new Error(ankiStatusText("no-profile"));
        // No pass may run while the link changes: not this runner's, nor one waiting to start after a restart
        await this.withAnkiSyncStopped(() => this.ankiSyncStore().setLinkedProfile(profile));
        return profile;
    }

    public addCustomHotkeys(): void {
        addAnswerCommands(this);
    }

    public removeCustomHotkeys(): void {
        removeAnswerCommands(this);
    }

    /** Turns schedule comment hiding on or off in every open editor. */
    public setScheduleCommentHiding(on: boolean): void {
        setScheduleCommentHider(this.editorExtensions, on);
        this.app.workspace.updateOptions();
    }

    /** The text direction Obsidian is set to, for notes that do not say. */
    public getObsidianRtlSetting(): TextDirection {
        return activeDocument.body.hasClass("mod-rtl") ? TextDirection.Rtl : TextDirection.Ltr;
    }
}
