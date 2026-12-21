import { Notice } from "obsidian";

import { registerStudioCommands } from "src/commands/studio-commands";
import FlashcardStudioPlugin from "src/studio-plugin";

// What the mocked parts do on this run
const mockRun = {
    sync: () => Promise.resolve(),
    uiConstructor: () => undefined as void,
    layoutReady: null as null | (() => void),
    order: [] as string[],
    ankiSyncEnabled: false,
    ankiSyncMode: "ankiconnect",
    desktop: true,
    /** What the status bar dot was told, in order. */
    dot: [] as (string | null)[],
    /** The status listeners of the runners made, newest last. */
    statusListeners: [] as ((status: string) => void)[],
    /** When a runner's passes have ended. */
    idle: () => Promise.resolve(),
};

jest.mock("obsidian", () => ({
    Notice: jest.fn(),
    getLanguage: () => "en",
    get Platform() {
        return { isDesktopApp: mockRun.desktop };
    },
    Plugin: class {
        app = {
            vault: { on: jest.fn(), configDir: ".obsidian" },
            workspace: {
                onLayoutReady: (callback: () => void) => {
                    mockRun.layoutReady = callback;
                },
            },
        };
        registerMarkdownCodeBlockProcessor = jest.fn();
        registerEditorExtension = jest.fn();
        registerEvent = jest.fn();
        manifest = { id: "flashcard-studio", dir: ".obsidian/plugins/flashcard-studio" };
        registerInterval = jest.fn((id: number) => id);
        addCommand = jest.fn();
    },
}));
jest.mock("src/anki-sync/sync-runner", () => ({
    SyncRunner: jest.fn(() => ({
        start: jest.fn(() => mockRun.order.push("ankiSyncStart")),
        stop: jest.fn(() => mockRun.order.push("ankiSyncStop")),
        idle: () => mockRun.idle(),
        noteModified: jest.fn(),
        onStatus: (listener: (status: string) => void) => {
            mockRun.statusListeners.push(listener);
            return (): void => undefined;
        },
    })),
    ankiSyncRunsHere: (settings: { ankiSyncMode: string }) =>
        settings.ankiSyncMode === "ankiweb" || mockRun.desktop,
    sharedSyncLock: () => ({
        run: async <T>(job: () => Promise<T>): Promise<T> => {
            mockRun.order.push("lock");
            const result = await job();
            mockRun.order.push("unlock");
            return result;
        },
        idle: () => Promise.resolve(),
    }),
}));
jest.mock("src/ankiweb/obsidian-direct", () => ({
    obsidianAnkiWeb: () => ({
        account: {
            username: "me@example.com",
            hostKey: "k",
            endpoint: "https://sync.ankiweb.net/",
        },
        request: jest.fn(),
        beforePass: jest.fn(),
        afterPass: jest.fn(),
        close: jest.fn(() => {
            mockRun.order.push("ankiWebClose");
            return Promise.resolve();
        }),
    }),
}));
jest.mock("src/anki-sync/anki-connect", () => ({
    AnkiConnect: class {
        constructor(url: string) {
            mockRun.order.push(`client ${url}`);
        }
    },
    checkConnection: () => Promise.resolve({ status: "connected", profile: "User 2" }),
}));
jest.mock("src/anki-sync/sync-state", () => ({
    SyncStateStore: class {
        setLinkedProfile(): Promise<void> {
            mockRun.order.push("setLinkedProfile");
            return Promise.resolve();
        }
    },
}));
jest.mock("src/import-export/obsidian-vault-host", () => ({ ObsidianVaultHost: class {} }));
jest.mock("src/import-export/export-collector", () => ({ noteInLinkedDecks: jest.fn() }));
jest.mock("src/data/review-log/device-id", () => ({ getDeviceId: () => "test-device" }));
jest.mock("src/icons/studio-icon", () => ({ registerStudioIcon: jest.fn() }));
jest.mock("src/commands/answer-commands", () => ({
    addAnswerCommands: jest.fn(),
    removeAnswerCommands: jest.fn(),
}));
jest.mock("src/commands/studio-commands", () => ({
    registerStudioCommands: jest.fn(() => mockRun.order.push("commands")),
}));
jest.mock("src/data/stored-data", () => ({
    SettingsManager: class {
        constructor(public settings: unknown) {}
    },
    PluginDataManager: class {
        pluginData = {
            settings: {
                useCustomHotkeys: false,
                latexClozes: false,
                ankiSyncEnabled: mockRun.ankiSyncEnabled,
                ankiSyncMode: mockRun.ankiSyncMode,
                ankiConnectUrl: "http://127.0.0.1:8765",
            },
        };
        loadData = () => Promise.resolve();
        writeSettings = () => Promise.resolve();
    },
}));
jest.mock("src/data/data-hub", () => ({
    DataManager: class {
        constructor(
            public plugin: unknown,
            public pluginData: unknown,
            public settingsManager: unknown,
        ) {}
        loadData = () => mockRun.order.push("loadData");
        initVaultIndex = () => {
            mockRun.order.push("initVaultIndex");
            return Promise.resolve();
        };
        reloadSettings = () => {
            mockRun.order.push("reloadSettings");
            return Promise.resolve();
        };
        sync = () => {
            mockRun.order.push("sync");
            return mockRun.sync();
        };
    },
}));
jest.mock("src/note-review/next-note-review-handler", () => ({
    NextNoteReviewHandler: class {
        noteReviewQueue = {};
    },
}));
jest.mock("src/note-review/note-review-queue", () => ({ NoteReviewQueue: class {} }));
jest.mock("src/occlusion/occlusion-processors", () => ({ registerOcclusion: jest.fn() }));
jest.mock("src/onboarding/onboarding", () => ({
    showWelcomeOnFirstRun: jest.fn(() => Promise.resolve()),
}));
jest.mock("src/scheduling/reminders", () => ({
    ReminderManager: class {
        restartReviewReminders = jest.fn();
        stopReviewReminders = jest.fn();
    },
}));
jest.mock("src/math/cloze-macro", () => ({
    setClozeMathMacro: jest.fn(() => Promise.resolve()),
}));
jest.mock("src/settings/effect-host", () => ({
    reapplySettings: jest.fn(() => mockRun.order.push("effects")),
}));
jest.mock("src/ui/review-log-renderer", () => ({ renderReviewLog: jest.fn() }));
jest.mock("src/utils/markdown-render", () => ({ registerHoverLinkSource: jest.fn() }));
jest.mock("src/ui/studio-ui", () => ({
    UIManager: class {
        constructor() {
            mockRun.uiConstructor();
        }
        onLayoutReady = () => {
            mockRun.order.push("uiLayoutReady");
            return Promise.resolve();
        };
        onDataChanged = jest.fn();
        renderAnkiSync = (status: string | null) => mockRun.dot.push(status);
        destroy = jest.fn();
        offerExamResume = jest.fn(() => Promise.resolve());
    },
}));

function newPlugin(): FlashcardStudioPlugin {
    return new (
        FlashcardStudioPlugin as unknown as new (
            app: unknown,
            manifest: unknown,
        ) => FlashcardStudioPlugin
    )({}, {});
}

const tick = () => new Promise<void>((resolve) => window.setTimeout(resolve, 0));

const noticeTexts = (): string[] =>
    (Notice as unknown as jest.Mock<unknown, [string]>).mock.calls.map((call) => call[0]);

beforeEach(() => {
    mockRun.sync = () => Promise.resolve();
    mockRun.uiConstructor = () => undefined;
    mockRun.layoutReady = null;
    mockRun.order = [];
    mockRun.ankiSyncEnabled = false;
    mockRun.ankiSyncMode = "ankiconnect";
    mockRun.desktop = true;
    mockRun.dot = [];
    mockRun.statusListeners = [];
    mockRun.idle = () => Promise.resolve();
    (Notice as unknown as jest.Mock).mockClear();
    (registerStudioCommands as jest.Mock).mockClear();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe("starting up", () => {
    test("the commands exist before the vault is scanned, and the plugin is ready after it", async () => {
        const plugin = newPlugin();
        await plugin.onload();

        expect(registerStudioCommands).toHaveBeenCalledTimes(1);
        // The editor's extension list is registered once at start; the schedule comment setting fills or empties it
        expect(
            (plugin as unknown as { registerEditorExtension: jest.Mock }).registerEditorExtension,
        ).toHaveBeenCalledTimes(1);
        expect(plugin.isInitialized).toBe(false);

        mockRun.layoutReady?.();
        await tick();

        expect(plugin.isInitialized).toBe(true);
        expect(mockRun.order).toEqual([
            "commands",
            "loadData",
            "initVaultIndex",
            "uiLayoutReady",
            "sync",
        ]);
        expect(noticeTexts()).toEqual([]);
    });

    // The bug: a throw while scanning left a plugin with no commands and no message
    test("a vault scan that fails leaves the commands in place and tells the person", async () => {
        mockRun.sync = () => Promise.reject(new Error("disk on fire"));
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.layoutReady?.();
        await tick();

        expect(registerStudioCommands).toHaveBeenCalledTimes(1);
        expect(plugin.isInitialized).toBe(false);
        expect(noticeTexts()).toHaveLength(1);
        expect(noticeTexts()[0]).toContain("disk on fire");
    });

    test("an interface that fails to build leaves the commands in place and tells the person", async () => {
        mockRun.uiConstructor = () => {
            throw new Error("no ribbon");
        };
        const plugin = newPlugin();
        await plugin.onload();

        expect(registerStudioCommands).toHaveBeenCalledTimes(1);
        expect(mockRun.layoutReady).toBeNull();
        expect(noticeTexts()[0]).toContain("no ribbon");
    });

    test("a command used before the scan is done says that the plugin is not ready", async () => {
        const plugin = newPlugin();
        await plugin.onload();

        expect(plugin.ensureReady()).toBe(false);
        expect(noticeTexts()).toHaveLength(1);
    });
});

describe("unloading", () => {
    // The bug: onunload threw when the reminders had never been built, and skipped the rest
    test("does not throw when start-up never finished", async () => {
        const plugin = newPlugin();
        await plugin.onload();

        expect(() => plugin.onunload()).not.toThrow();
    });

    test("does not throw when the plugin never loaded at all", () => {
        expect(() => newPlugin().onunload()).not.toThrow();
    });

    test("a scan that finishes after the plugin was unloaded does not make it ready", async () => {
        let finish: () => void = () => undefined;
        mockRun.sync = () =>
            new Promise<void>((resolve) => {
                finish = resolve;
            });
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.layoutReady?.();
        await tick();
        plugin.onunload();
        finish();
        await tick();

        expect(plugin.isInitialized).toBe(false);
    });
});

describe("Anki sync", () => {
    test("starts once the vault is scanned when it is on, and stops on unload", async () => {
        mockRun.ankiSyncEnabled = true;
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.layoutReady?.();
        await tick();

        expect(mockRun.order.filter((step) => !step.startsWith("client")).slice(-2)).toEqual([
            "sync",
            "ankiSyncStart",
        ]);
        plugin.onunload();
        expect(mockRun.order[mockRun.order.length - 1]).toBe("ankiSyncStop");
    });

    test("does not start when it is off, or on a phone", async () => {
        for (const [enabled, desktop] of [
            [false, true],
            [true, false],
        ]) {
            mockRun.ankiSyncEnabled = enabled;
            mockRun.desktop = desktop;
            mockRun.order = [];
            const plugin = newPlugin();
            await plugin.onload();
            mockRun.layoutReady?.();
            await tick();
            expect(plugin.isInitialized).toBe(true);
            expect(mockRun.order).not.toContain("ankiSyncStart");
        }
    });

    test("with AnkiWeb it starts on a phone too, on the copy of the collection, and saves the copy on unload", async () => {
        mockRun.ankiSyncEnabled = true;
        mockRun.ankiSyncMode = "ankiweb";
        mockRun.desktop = false;
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.layoutReady?.();
        await tick();
        expect(mockRun.order).toContain("client ankiweb://local");
        expect(mockRun.order).toContain("ankiSyncStart");
        expect(plugin.ankiWebUsername()).toBe("me@example.com");
        plugin.onunload();
        await tick();
        expect(mockRun.order.slice(-2)).toEqual(["ankiSyncStop", "ankiWebClose"]);
    });

    test("a restart (as a reload of the settings does) talks to the address the settings hold now", async () => {
        mockRun.ankiSyncEnabled = true;
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.layoutReady?.();
        await tick();
        expect(mockRun.order).toContain("client http://127.0.0.1:8765");

        (
            plugin.dataManager.settingsManager.settings as unknown as { ankiConnectUrl: string }
        ).ankiConnectUrl = "http://127.0.0.1:8766";
        mockRun.order = [];
        plugin.restartAnkiSync();
        await tick();
        expect(mockRun.order).toEqual([
            "ankiSyncStop",
            "client http://127.0.0.1:8766",
            "ankiSyncStart",
        ]);
    });

    test("the status bar dot follows the running sync's status, and hides when the sync is turned off", async () => {
        mockRun.ankiSyncEnabled = true;
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.layoutReady?.();
        await tick();
        const first = mockRun.statusListeners[0];
        first("syncing");
        first("not-running");
        expect(mockRun.dot.slice(-2)).toEqual(["syncing", "not-running"]);

        (
            plugin.dataManager.settingsManager.settings as unknown as { ankiSyncEnabled: boolean }
        ).ankiSyncEnabled = false;
        plugin.restartAnkiSync();
        expect(mockRun.dot[mockRun.dot.length - 1]).toBeNull();
        // A runner that was replaced no longer moves the dot
        first("synced");
        expect(mockRun.dot[mockRun.dot.length - 1]).toBeNull();
    });

    test("restarting stops the old sync before the new one starts", async () => {
        mockRun.ankiSyncEnabled = true;
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.layoutReady?.();
        await tick();
        mockRun.order = [];

        plugin.restartAnkiSync();
        await tick();

        expect(mockRun.order.filter((step) => !step.startsWith("client"))).toEqual([
            "ankiSyncStop",
            "ankiSyncStart",
        ]);
    });

    test("no sync starts while the open profile is being linked, even one waiting after a restart", async () => {
        mockRun.ankiSyncEnabled = true;
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.layoutReady?.();
        await tick();
        // The first runner's pass is still running
        let passEnds = (): void => undefined;
        const pass = new Promise<void>((resolve) => (passEnds = resolve));
        mockRun.idle = () => pass;
        plugin.restartAnkiSync();
        mockRun.order = [];

        const linked = plugin.linkOpenAnkiProfile();
        await tick();
        passEnds();
        await expect(linked).resolves.toBe("User 2");
        await tick();

        expect(mockRun.order.filter((step) => !step.startsWith("client"))).toEqual([
            "ankiSyncStop",
            "lock",
            "setLinkedProfile",
            "unlock",
            "ankiSyncStart",
        ]);
    });
});

describe("settings changed on disk by another device", () => {
    test("they are read again, their effects redone and the vault scanned again, in that order", async () => {
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.layoutReady?.();
        await tick();
        mockRun.order = [];

        await plugin.onExternalSettingsChange();

        expect(mockRun.order).toEqual(["reloadSettings", "effects", "sync"]);
    });

    test("before the plugin is ready only the settings are read; their effects are redone once it is", async () => {
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.order = [];

        await plugin.onExternalSettingsChange();

        expect(mockRun.order).toEqual(["reloadSettings"]);

        mockRun.layoutReady?.();
        await tick();

        expect(plugin.isInitialized).toBe(true);
        expect(mockRun.order).toEqual([
            "reloadSettings",
            "loadData",
            "initVaultIndex",
            "uiLayoutReady",
            "sync",
            "effects",
            "sync",
        ]);
    });

    // The bug: a change read while the first scan ran was never applied, so the scheduler the scan had built (and the
    // start of day, the hotkeys) kept the old settings until a restart
    test("settings read while the first scan runs have their effects redone when it is done", async () => {
        let finish: () => void = () => undefined;
        mockRun.sync = () =>
            new Promise<void>((resolve) => {
                finish = resolve;
            });
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.layoutReady?.();
        await tick();
        mockRun.order = [];

        await plugin.onExternalSettingsChange();
        expect(mockRun.order).toEqual(["reloadSettings"]);
        mockRun.sync = () => Promise.resolve();
        finish();
        await tick();

        expect(plugin.isInitialized).toBe(true);
        expect(mockRun.order).toEqual(["reloadSettings", "effects", "sync"]);

        // A later change is applied at once, as usual
        mockRun.order = [];
        await plugin.onExternalSettingsChange();
        expect(mockRun.order).toEqual(["reloadSettings", "effects", "sync"]);
    });

    test("a failure to redo them when the plugin gets ready is logged, and the plugin is ready", async () => {
        const plugin = newPlugin();
        await plugin.onload();
        await plugin.onExternalSettingsChange();
        let syncs = 0;
        mockRun.sync = () =>
            ++syncs === 1 ? Promise.resolve() : Promise.reject(new Error("scan failed"));

        mockRun.layoutReady?.();
        await tick();

        expect(plugin.isInitialized).toBe(true);
        expect(console.error).toHaveBeenCalled();
        expect(noticeTexts()).toEqual([]);
    });

    test("a plugin that never loaded does nothing", async () => {
        await expect(newPlugin().onExternalSettingsChange()).resolves.toBeUndefined();
    });

    test("a failure is logged, not thrown into Obsidian", async () => {
        const plugin = newPlugin();
        await plugin.onload();
        mockRun.layoutReady?.();
        await tick();
        mockRun.sync = () => Promise.reject(new Error("scan failed"));

        await expect(plugin.onExternalSettingsChange()).resolves.toBeUndefined();
        expect(console.error).toHaveBeenCalled();
    });
});
