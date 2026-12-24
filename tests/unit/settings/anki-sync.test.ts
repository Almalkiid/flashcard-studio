import {
    Notice,
    Platform,
    Setting,
    SettingDefinition,
    SettingDefinitionItem,
    SettingGroup,
} from "obsidian";

import type { RunnerStatus } from "src/anki-sync/sync-runner";
import { ankiSyncGroup } from "src/settings/definitions/anki-sync";
import { coveredKeys } from "src/settings/definitions/helpers";
import type FlashcardStudioPlugin from "src/studio-plugin";

import { fakeContext } from "../helpers/fake-settings-context";

jest.mock("src/settings/settings.css", () => ({}));

/** Obsidian's element helpers, as far as these rows use them. */
interface Info {
    cls?: string;
    text?: string;
    type?: string;
}
function make(parent: HTMLElement, tag: string, info: Info = {}): HTMLElement {
    const el = document.createElement(tag);
    if (info.cls) el.className = info.cls;
    if (info.text !== undefined) el.textContent = info.text;
    if (info.type !== undefined) el.setAttribute("type", info.type);
    parent.appendChild(el);
    return el;
}
beforeAll(() => {
    Object.assign(HTMLElement.prototype, {
        createEl(this: HTMLElement, tag: string, info?: Info) {
            return make(this, tag, info);
        },
        createDiv(this: HTMLElement, info?: Info) {
            return make(this, "div", info);
        },
        createSpan(this: HTMLElement, info?: Info) {
            return make(this, "span", info);
        },
        empty(this: HTMLElement) {
            this.replaceChildren();
        },
        appendText(this: HTMLElement, text: string) {
            this.appendChild(document.createTextNode(text));
        },
    });
});

const platform = Platform as { isDesktopApp: boolean };
afterEach(() => {
    platform.isDesktopApp = true;
});

type Predicate = boolean | (() => boolean) | undefined;
const truth = (value: Predicate) => (typeof value === "function" ? value() : (value ?? true));

function rows(items: SettingDefinitionItem[]): SettingDefinition[] {
    return items.flatMap((item) =>
        "items" in item && item.items !== undefined
            ? (item.items as SettingDefinition[])
            : [item as SettingDefinition],
    );
}
const row = (items: SettingDefinitionItem[], name: string): SettingDefinition => {
    const found = rows(items).find((item) => item.name === name);
    if (found === undefined) throw new Error("No row " + name);
    return found;
};
const shown = (items: SettingDefinitionItem[]) =>
    rows(items)
        .filter((item) => truth(item.visible))
        .map((item) => item.name);

/** A row's Setting, standing in for Obsidian's: its description, its control element and its buttons. */
function fakeSetting() {
    const buttons: { text: string; click: () => unknown; disabled: boolean }[] = [];
    const setting = {
        desc: "",
        controlEl: document.createElement("div"),
        setDesc(desc: string) {
            setting.desc = desc;
            return setting;
        },
        addButton(make: (button: unknown) => unknown) {
            const entry = { text: "", click: (): unknown => undefined, disabled: false };
            const button = {
                setButtonText(text: string) {
                    entry.text = text;
                    return button;
                },
                setDisabled(disabled: boolean) {
                    entry.disabled = disabled;
                    return button;
                },
                onClick(fn: () => unknown) {
                    entry.click = fn;
                    return button;
                },
            };
            make(button);
            buttons.push(entry);
            return setting;
        },
    };
    return { setting, buttons };
}

function render(definition: SettingDefinition, setting: ReturnType<typeof fakeSetting>["setting"]) {
    const render = (definition as { render: (s: Setting, g: SettingGroup) => void | (() => void) })
        .render;
    return render(setting as unknown as Setting, {} as SettingGroup);
}

/** A runner double: its status, and the status listeners it was given. */
function fakeRunner(status: RunnerStatus | null) {
    const listeners = new Set<(status: RunnerStatus) => void>();
    const runner = {
        status,
        listeners,
        onStatus(listener: (status: RunnerStatus) => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        set(next: RunnerStatus) {
            runner.status = next;
            for (const listener of listeners) listener(next);
        },
    };
    return runner;
}

function build(plugin: Partial<Record<string, unknown>> = {}) {
    const built = fakeContext(undefined, { plugin: plugin as unknown as FlashcardStudioPlugin });
    return { ...built, items: ankiSyncGroup(built.ctx) };
}

describe("Anki sync settings", () => {
    test("on the desktop app: switch, address, status, profile and decks; the stored keys are on screen", () => {
        const { items } = build();
        expect(shown(items)).toEqual([
            "Sync with Anki",
            "AnkiConnect address",
            "AnkiConnect API key",
            "Automatic AnkiWeb sync",
            "Anki reviews in statistics",
            "Reset cloud sync tracking",
            "Status",
            "Anki profile",
            "Decks to sync",
        ]);
        expect([...coveredKeys(items)].sort()).toEqual([
            "ankiAutoCloudSync",
            "ankiConnectUrl",
            "ankiKeySecret",
            "ankiLinkedDecks",
            "ankiReviewHistory",
            "ankiSyncEnabled",
        ]);
    });

    test("on a phone: one line that says it runs on the desktop app", () => {
        platform.isDesktopApp = false;
        expect(shown(build().items)).toEqual(["Anki sync runs on the desktop app"]);
    });

    test("the address must be a web address", () => {
        const validate = (
            row(build().items, "AnkiConnect address").control as {
                validate: (value: string) => string | undefined;
            }
        ).validate;
        expect(validate("127.0.0.1:8765")).toBe("Start with http:// or https://.");
        expect(validate("http://127.0.0.1:8766")).toBeUndefined();
    });

    test("status while the sync is on: the runner's status in words, kept up to date until the row goes", () => {
        const runner = fakeRunner("syncing");
        const { items } = build({ ankiSyncRunner: runner });
        const { setting } = fakeSetting();
        const cleanup = render(row(items, "Status"), setting);
        expect(setting.desc).toMatch(/Syncing/);
        runner.set("not-running");
        expect(setting.desc).toMatch(/Anki not open/);
        runner.set("not-ankiconnect");
        expect(setting.desc).toMatch(/Something else is using this address/);
        if (typeof cleanup === "function") cleanup();
        expect(runner.listeners.size).toBe(0);
    });

    test("status while the sync is off: a button asks Anki once", async () => {
        const checkAnkiConnection = jest.fn(() => Promise.resolve("Connected"));
        const { items } = build({ ankiSyncRunner: null, checkAnkiConnection });
        const { setting, buttons } = fakeSetting();
        render(row(items, "Status"), setting);
        expect(setting.desc).toBe("Anki sync is off.");
        await buttons[0].click();
        expect(checkAnkiConnection).toHaveBeenCalledTimes(1);
        expect(setting.desc).toBe("Connected");
    });

    test("profile: shows the linked one; 'Use the open profile' asks, then links the open one", async () => {
        const linkOpenAnkiProfile = jest.fn(() => Promise.resolve("User 2"));
        let linked: string | null = "User 1";
        const ankiLinkedProfile = () => Promise.resolve(linked);
        const { items, mocks } = build({ ankiLinkedProfile, linkOpenAnkiProfile });
        const { setting, buttons } = fakeSetting();
        render(row(items, "Anki profile"), setting);
        await Promise.resolve();
        expect(setting.desc).toBe('Cards sync with the Anki profile "User 1".');

        buttons[0].click();
        expect(linkOpenAnkiProfile).not.toHaveBeenCalled();
        const [, , onConfirm] = mocks.confirm.mock.calls[0];
        linked = "User 2";
        await onConfirm();
        expect(linkOpenAnkiProfile).toHaveBeenCalledTimes(1);
        // Linking starts a new sync: every row is drawn again, so the status line follows the new runner
        expect(mocks.rebuild).toHaveBeenCalledTimes(1);
    });

    test("cloud tracking recovery requires confirmation, then refreshes the sync report", async () => {
        const recoverCloudSync = jest.fn(() => Promise.resolve());
        const syncNow = jest.fn(() => Promise.resolve({}));
        const { items, mocks } = build({ ankiSyncRunner: { recoverCloudSync, syncNow } });
        const { setting, buttons } = fakeSetting();
        const definition = row(items, "Reset cloud sync tracking");
        render(definition, setting);
        expect(definition.desc).toMatch(/Anki is idle/);
        buttons[0].click();
        expect(recoverCloudSync).not.toHaveBeenCalled();
        await mocks.confirm.mock.calls[0][2]();
        expect(recoverCloudSync).toHaveBeenCalledTimes(1);
        expect(syncNow).toHaveBeenCalledTimes(1);
    });

    test("profile not linked yet says the first sync links it", async () => {
        const { items } = build({ ankiLinkedProfile: () => Promise.resolve(null) });
        const { setting } = fakeSetting();
        render(row(items, "Anki profile"), setting);
        await Promise.resolve();
        expect(setting.desc).toMatch(/Not linked yet/);
    });

    test("decks: a checkbox per deck, stored as the deck path; a linked deck that is gone is still listed", () => {
        const deck = (path: string[], isRootDeck = false) => ({
            isRootDeck,
            getTopicPath: () => ({ path }),
        });
        const dataManager = {
            isVaultIndexLoaded: () => true,
            vaultIndex: {
                reviewableRoot: {
                    toDeckArray: () => [
                        deck([], true),
                        deck(["syntax"]),
                        deck(["syntax", "biology"]),
                    ],
                },
            },
        };
        const { items, settings, mocks } = build({ dataManager });
        settings.ankiLinkedDecks = ["old/deck"];
        const { setting } = fakeSetting();
        render(row(items, "Decks to sync"), setting);
        const boxes = [...setting.controlEl.querySelectorAll<HTMLInputElement>("input")];
        expect(boxes.map((box) => [box.dataset.deck, box.checked])).toEqual([
            ["old/deck", true],
            ["syntax", false],
            ["syntax/biology", false],
        ]);

        boxes[2].checked = true;
        boxes[2].dispatchEvent(new Event("change"));
        expect(settings.ankiLinkedDecks).toEqual(["old/deck", "syntax/biology"]);
        boxes[0].checked = false;
        boxes[0].dispatchEvent(new Event("change"));
        expect(settings.ankiLinkedDecks).toEqual(["syntax/biology"]);
        expect(mocks.commit).toHaveBeenCalledWith(["ankiLinkedDecks"]);
    });

    test("decks before the vault is read: says there are none yet", () => {
        const { items } = build({ dataManager: { isVaultIndexLoaded: () => false } });
        const { setting } = fakeSetting();
        render(row(items, "Decks to sync"), setting);
        expect(setting.controlEl.textContent).toBe("No decks yet.");
    });

    test("status follows a new runner when the switch, the address or the linked decks change", () => {
        const first = fakeRunner("synced");
        const plugin: Record<string, unknown> = { ankiSyncRunner: first };
        const { items, mocks } = build(plugin);
        const { setting } = fakeSetting();
        render(row(items, "Status"), setting);
        const [keys, refresh] = mocks.watch.mock.calls[0];
        expect([...keys].sort()).toEqual([
            "ankiAutoCloudSync",
            "ankiConnectUrl",
            "ankiKeySecret",
            "ankiLinkedDecks",
            "ankiReviewHistory",
            "ankiSyncEnabled",
        ]);

        // Ticking a deck restarts the sync with a new runner before the watchers run
        const second = fakeRunner("syncing");
        plugin.ankiSyncRunner = second;
        refresh();
        expect(first.listeners.size).toBe(0);
        expect(setting.desc).toMatch(/Syncing/);
        second.set("not-running");
        expect(setting.desc).toMatch(/Anki not open/);
    });

    test("a deck that becomes the same Anki deck as a linked one is refused, with a message", () => {
        const deck = (path: string[]) => ({ isRootDeck: false, getTopicPath: () => ({ path }) });
        const dataManager = {
            isVaultIndexLoaded: () => true,
            vaultIndex: {
                reviewableRoot: {
                    toDeckArray: () => [
                        deck(["flashcards", "Biology"]),
                        deck(["syntax", "Biology"]),
                    ],
                },
            },
        };
        const { items, settings, mocks } = build({ dataManager });
        settings.flashcardTags = ["#flashcards", "#syntax"];
        settings.ankiLinkedDecks = ["flashcards/Biology"];
        const { setting } = fakeSetting();
        render(row(items, "Decks to sync"), setting);
        const box = setting.controlEl.querySelector<HTMLInputElement>(
            'input[data-deck="syntax/Biology"]',
        );
        (Notice as unknown as jest.Mock).mockClear();
        box.checked = true;
        box.dispatchEvent(new Event("change"));
        expect(box.checked).toBe(false);
        expect(settings.ankiLinkedDecks).toEqual(["flashcards/Biology"]);
        expect(mocks.commit).not.toHaveBeenCalled();
        expect(Notice).toHaveBeenCalledWith(
            expect.stringContaining(
                '"flashcards/Biology" already syncs with the Anki deck "Biology"',
            ),
        );
    });
});
