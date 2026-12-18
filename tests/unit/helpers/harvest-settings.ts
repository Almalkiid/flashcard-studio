/* eslint-disable @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument -- walks loosely typed Obsidian definitions */

/** A loosely typed value: the Obsidian definitions are walked without their types. */
type Loose = ReturnType<typeof JSON.parse>;
// Builds every settings definition the way Obsidian does, and writes down every piece of text a person could see,
// and every value that is saved. The English identity test compares the first list with a copy taken before the
// strings moved to t(); the persisted-values test compares the second.
//
// The calling test file mocks "obsidian" with `harvestObsidianMock()` and the modules listed in its header.
import { Notice, Platform } from "obsidian";

import { cloneDefaultSettings, StudioSettings } from "src/data/settings-model";
import { SettingsManager } from "src/data/stored-data";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import { CardRegionsModal } from "src/settings/card-regions-modal";
import { coveredKeys } from "src/settings/definitions/helpers";
import { schedulingNotices } from "src/settings/definitions/scheduling";
import { StudioSettingTab } from "src/settings/settings-tab";
import * as validators from "src/settings/validators";
import { cardsText, workloadText } from "src/settings/workload";
import type FlashcardStudioPlugin from "src/studio-plugin";
import { ConfirmationModal } from "src/ui/obsidian-ui-components/modals/confirm-modal";

/** The modals the code under test opened, in order (the mocked Modal pushes itself here). */
export const openedModals: Loose[] = [];

export function create(tag: string): HTMLElement {
    return document.createElementNS("http://www.w3.org/1999/xhtml", tag);
}

function make(parent: HTMLElement, tag: string, options: Loose = {}): HTMLElement {
    const el = create(tag);
    if (typeof options.cls === "string") el.className = options.cls;
    if (typeof options.text === "string") el.textContent = options.text;
    if (typeof options.type === "string") el.setAttribute("type", options.type);
    if (typeof options.placeholder === "string")
        el.setAttribute("placeholder", options.placeholder);
    parent.appendChild(el);
    return el;
}

/** Obsidian's element helpers, as far as the settings code uses them. */
export function installDomHelpers(): void {
    Object.assign(HTMLElement.prototype, {
        createEl(this: HTMLElement, tag: string, options?: Loose) {
            return make(this, tag, options);
        },
        createDiv(this: HTMLElement, options?: Loose) {
            return make(this, "div", options);
        },
        createSpan(this: HTMLElement, options?: Loose) {
            return make(this, "span", options);
        },
        empty(this: HTMLElement) {
            this.replaceChildren();
        },
        setText(this: HTMLElement, text: string) {
            this.textContent = text;
        },
        appendText(this: HTMLElement, text: string) {
            this.appendChild(document.createTextNode(text));
        },
    });
}

/** The `obsidian` module for this test: a tab base class, a Modal that records itself, and a small Setting. */
export function harvestObsidianMock(): Record<string, unknown> {
    class Modal {
        contentEl = create("div");
        modalEl = create("div");
        constructor(public app: unknown) {}
        setTitle(title: string) {
            this.modalEl.setAttribute("data-title", title);
            return this;
        }
        open() {
            openedModals.push(this);
            (this as Loose).onOpen();
        }
        close() {}
    }
    class Setting {
        private readonly rowEl: HTMLElement;
        constructor(containerEl: HTMLElement) {
            this.rowEl = create("div");
            containerEl.appendChild(this.rowEl);
        }
        setName(name: string) {
            const nameEl = create("div");
            nameEl.className = "setting-item-name";
            nameEl.textContent = name;
            this.rowEl.appendChild(nameEl);
            return this;
        }
        addText(cb: (text: unknown) => void) {
            const inputEl = create("input") as HTMLInputElement;
            this.rowEl.appendChild(inputEl);
            const text: Loose = {
                inputEl,
                setPlaceholder: (placeholder: string) => (
                    inputEl.setAttribute("placeholder", placeholder),
                    text
                ),
                setValue: (value: string) => ((inputEl.value = value), text),
                onChange: () => text,
            };
            cb(text);
            return this;
        }
        addButton(cb: (button: unknown) => void) {
            const el = create("button") as HTMLButtonElement;
            this.rowEl.appendChild(el);
            const button: Loose = {
                buttonEl: el,
                setButtonText: (text: string) => ((el.textContent = text), button),
                setCta: () => button,
                setDisabled: () => button,
                onClick: () => button,
            };
            cb(button);
            return this;
        }
    }
    class SecretComponent {
        setValue() {
            return this;
        }
        onChange() {
            return this;
        }
    }
    return {
        ...jest.requireActual<Record<string, unknown>>("../support/obsidian"),
        PluginSettingTab: class {
            constructor(
                public app: unknown,
                public plugin: unknown,
            ) {}
            update() {}
            refreshDomState() {}
        },
        Notice: jest.fn(),
        Platform: { isMobile: false, isDesktopApp: true },
        Modal,
        Setting,
        SecretComponent,
    };
}

type Line = string;

/** A row's Setting, standing in for Obsidian's: it writes down what a row puts on screen. */
function recordingSetting(
    say: (what: string, text: string) => void,
    stored: (line: string) => void,
) {
    const clicks: (() => unknown)[] = [];
    const changes: ((value: string) => unknown)[] = [];
    const setting: Loose = {
        controlEl: create("div"),
        setName(text: string) {
            say("setName", text);
            return setting;
        },
        setDesc(text: string) {
            say("setDesc", text);
            return setting;
        },
        addButton(make: (button: unknown) => unknown) {
            const button: Loose = {
                setButtonText(text: string) {
                    say("button", text);
                    return button;
                },
                setTooltip(text: string) {
                    say("tooltip", text);
                    return button;
                },
                setDisabled: () => button,
                setCta: () => button,
                onClick(fn: () => unknown) {
                    clicks.push(fn);
                    return button;
                },
            };
            make(button);
            return setting;
        },
        addDropdown(make: (dropdown: unknown) => unknown) {
            const dropdown: Loose = {
                selectEl: create("select"),
                addOption(value: string, label: string) {
                    say("option", `${value} = ${label}`);
                    stored(`render option | ${value}`);
                    return dropdown;
                },
                setValue: () => dropdown,
                onChange(fn: (value: string) => unknown) {
                    changes.push(fn);
                    return dropdown;
                },
            };
            make(dropdown);
            return setting;
        },
        addToggle(make: (toggle: unknown) => unknown) {
            const toggle: Loose = { setValue: () => toggle, onChange: () => toggle };
            make(toggle);
            return setting;
        },
        addComponent(make: (el: HTMLElement) => unknown) {
            make(create("div"));
            return setting;
        },
    };
    return { setting, clicks, changes };
}

const TEXT_PROBES = [
    "",
    " ",
    "x",
    "abc def",
    "#a #b",
    "a b",
    "http",
    "ftp://x",
    "1m 10m",
    "1x",
    "04:00",
    "25:99",
    "answer",
    "answer [123;;]",
    "{{answer[123;;][;;hint]}}",
    "!x",
    "Templates",
    "flash",
    "0.5 0.5",
    "garbage",
];
const NUMBER_PROBES = [Number.NaN, 0.5, -1, 0, 1, 7, 50, 100, 1000, 99999999];

/** The text that comes back from a function when it is called with each probe. */
function probe(fn: (value: Loose) => unknown, probes: unknown[]): string[] {
    const out: string[] = [];
    for (const value of probes) {
        try {
            const result = fn(value);
            if (typeof result === "string") out.push(result);
        } catch {
            // a probe of the wrong kind for this function
        }
    }
    return out;
}

interface Harvest {
    texts: Set<Line>;
    persisted: Set<Line>;
}

/** Walks definitions the way Obsidian does and writes down the text and the stored names. */
function walk(items: Loose[], path: string, h: Harvest, ctx: Loose): void {
    for (const item of items) {
        if (item.type === "group" || item.type === "list") {
            const groupPath = `${path}/${item.heading ?? "(group)"}`;
            const where = (what: string, value: unknown) => {
                if (typeof value === "string") h.texts.add(`${groupPath} | ${what} | ${value}`);
            };
            where("heading", item.heading);
            where("emptyState", item.emptyState);
            where("addItem", item.addItem?.name);
            const confirmsBefore = (ConfirmationModal as jest.Mock).mock.calls.length;
            for (const button of item.extraButtons ?? []) {
                const fake: Loose = {
                    setIcon: () => fake,
                    setTooltip: (tip: string) => (where("extraButton tooltip", tip), fake),
                    onClick: (fn: () => void) => ((fake.fn = fn), fake),
                };
                button(fake);
                fake.fn?.();
            }
            recordConfirms(confirmsBefore, groupPath, h);
            if (item.addItem !== undefined) {
                const before = openedModals.length;
                item.addItem.action(create("div"));
                recordModals(before, groupPath, h);
            }
            walk(item.items ?? [], groupPath, h, ctx);
            continue;
        }
        if (item.type === "page") {
            const pagePath = `${path}/${item.name}`;
            const where = (what: string, value: unknown) => {
                if (typeof value === "string") h.texts.add(`${pagePath} | ${what} | ${value}`);
            };
            where("page name", item.name);
            where("page desc", item.desc);
            const display =
                typeof item.displayValue === "function" ? item.displayValue() : item.displayValue;
            where("page displayValue", display);
            walk(item.items ?? [], pagePath, h, ctx);
            continue;
        }
        // a row
        const rowPath = `${path}/${item.name}`;
        const where = (what: string, value: unknown) => {
            if (typeof value === "string") h.texts.add(`${rowPath} | ${what} | ${value}`);
        };
        where("name", item.name);
        where("desc", item.desc);
        if (item.control !== undefined) {
            const control = item.control;
            h.persisted.add(`control | ${control.key} | ${control.type}`);
            where("placeholder", control.placeholder);
            for (const [value, label] of Object.entries<string>(control.options ?? {})) {
                h.persisted.add(`option | ${control.key} | ${value}`);
                where(`option ${value}`, label);
            }
            if (typeof control.displayFormat === "function") {
                for (const value of [0, 0.5, 1, 1.5, 5, 50, 100, 5000]) {
                    where(`displayFormat(${value})`, control.displayFormat(value));
                }
            }
            if (typeof control.validate === "function") {
                const probes = [...TEXT_PROBES, ...NUMBER_PROBES, "deterministic", "ai-assisted"];
                for (const result of probe(control.validate, probes)) where("validate", result);
            }
        }
        if (typeof item.action === "function") {
            const before = openedModals.length;
            const confirmsBefore = (ConfirmationModal as jest.Mock).mock.calls.length;
            item.action(create("div"), 0);
            recordModals(before, rowPath, h);
            recordConfirms(confirmsBefore, rowPath, h);
        }
        if (typeof item.render === "function") renderRow(item, rowPath, h, ctx);
    }
}

function recordConfirms(from: number, path: string, h: Harvest): void {
    const calls = (ConfirmationModal as jest.Mock).mock.calls;
    for (const call of calls.slice(from)) {
        h.texts.add(`${path} | confirm title | ${call[1]}`);
        h.texts.add(`${path} | confirm body | ${call[2]}`);
    }
}

/** The title, text, placeholders and buttons of the modals opened since `from`. */
function recordModals(from: number, path: string, h: Harvest): void {
    for (const modal of openedModals.slice(from)) {
        const kind = modal instanceof CardRegionsModal ? "card regions" : "text prompt";
        const where = (what: string, value: unknown) => {
            if (typeof value === "string" && value !== "")
                h.texts.add(`${path} | modal ${kind} ${what} | ${value}`);
        };
        where("title", modal.modalEl.getAttribute("data-title"));
        for (const el of Array.from(modal.contentEl.querySelectorAll("p"))) {
            where("paragraph", (el as HTMLElement).textContent);
        }
        for (const el of Array.from(modal.contentEl.querySelectorAll("input"))) {
            where("placeholder", (el as HTMLElement).getAttribute("placeholder"));
        }
        for (const el of Array.from(modal.contentEl.querySelectorAll("button"))) {
            where("button", (el as HTMLElement).textContent);
        }
        for (const el of Array.from(modal.contentEl.querySelectorAll(".setting-item-name"))) {
            where("field", (el as HTMLElement).textContent);
        }
        const check = modal.options?.check;
        if (typeof check === "function") {
            for (const result of probe(check, [
                "",
                " ",
                "x",
                "!x",
                "!x ",
                "answer",
                "Templates",
                "dup",
                "{{answer}}",
                "{{[123;;]answer[;;hint]}}",
            ]))
                where("check", result);
        }
    }
    openedModals.length = from;
}

function renderRow(item: Loose, rowPath: string, h: Harvest, ctx: Loose): void {
    const say = (what: string, value: string) =>
        h.texts.add(`${rowPath} | render ${what} | ${value}`);
    const { setting, clicks, changes } = recordingSetting(say, (line) =>
        h.persisted.add(`${rowPath} | ${line}`),
    );
    const confirmsBefore = (ConfirmationModal as jest.Mock).mock.calls.length;
    const cleanup = item.render(setting, {});
    // The controlEl text (the decks row writes its checkboxes and "No decks yet." there)
    const controlText = (setting.controlEl as HTMLElement).textContent ?? "";
    if (controlText !== "") say("controlEl", controlText);
    for (const label of Array.from((setting.controlEl as HTMLElement).querySelectorAll("label"))) {
        say("label", label.textContent ?? "");
    }
    for (const fn of clicks) void fn();
    for (const fn of changes) {
        for (const value of [SchedulerKind.FSRS, SchedulerKind.SM2, "6", "7"]) void fn(value);
    }
    recordConfirms(confirmsBefore, rowPath, h);
    if (typeof cleanup === "function") cleanup();
    void ctx;
}

/** A plugin double with what the settings rows read from it. */
function fakePlugin(
    settingsManager: SettingsManager,
    variant: { runner: unknown; profile: string | null; decks: boolean; throwing: boolean },
) {
    const deck = (path: string[]) => ({ isRootDeck: false, getTopicPath: () => ({ path }) });
    return {
        dataManager: {
            settingsManager,
            refreshAlgorithmParameters: (): void => undefined,
            setupDataStoreAndAlgorithmInstances: (): void => undefined,
            isVaultIndexLoaded: () => variant.decks,
            vaultIndex: {
                reviewableRoot: {
                    toDeckArray: () => [
                        deck(["flashcards", "Biology"]),
                        deck(["syntax", "Biology"]),
                    ],
                },
            },
        },
        ankiSyncRunner: variant.runner,
        ankiLinkedProfile: () => Promise.resolve(variant.profile),
        checkAnkiConnection: () => Promise.resolve("Connected"),
        linkOpenAnkiProfile: () => Promise.resolve(),
    };
}

const flushAll = async () => {
    for (let i = 0; i < 3; i++) await new Promise((resolve) => window.setTimeout(resolve, 0));
};

type Mutator = (settings: StudioSettings) => void;

/** The settings states that bring every conditional text on screen. */
const STATES: Mutator[] = [
    () => undefined,
    (s) => {
        s.algorithm = SchedulerKind.FSRS;
        s.fsrsVersion = 7;
    },
    (s) => (s.typeAnswers = true),
    (s) => {
        s.fsrsWeights = "1 2 3";
        s.fsrsEasyDays = [0, 3];
        s.showStatusBar = false;
    },
    (s) => {
        s.leechThreshold = 0;
        s.readQuestionAloud = true;
    },
    (s) => (s.leechThreshold = 1),
    (s) => (s.leechThreshold = 5),
    (s) => (s.noteFoldersToIgnore = ["Templates"]),
    (s) => (s.noteFoldersToIgnore = ["a", "b", "!c"]),
    (s) => (s.clozePatterns = []),
    (s) => (s.clozePatterns = ["{{answer}}"]),
    (s) => {
        s.multilineCardStartMarker = "+++";
        s.multilineCardEndMarker = "";
    },
    (s) => {
        s.multilineCardStartMarker = "+++";
        s.multilineCardEndMarker = "+++";
    },
    (s) => {
        s.multilineCardStartMarker = "+++";
        s.multilineCardEndMarker = "---";
    },
    (s) => {
        s.multilineCardStartMarker = "";
        s.multilineCardEndMarker = "---";
    },
    (s) => (s.reviewLook = "classic"),
    (s) => (s.openViewInNewTab = true),
    (s) => (s.baseEase = 250),
];

const PLUGINS = [
    { runner: null, profile: null, decks: false, throwing: false },
    {
        runner: { status: "syncing", onStatus: (): (() => void) => () => undefined },
        profile: "User 1",
        decks: true,
        throwing: true,
    },
    { runner: null, profile: "User 2", decks: true, throwing: false },
];

/** Every text a person can see in the settings tab, as "where | what | text" lines, sorted. */
export async function harvestSettings(): Promise<{ texts: string[]; persisted: string[] }> {
    const h: Harvest = { texts: new Set(), persisted: new Set() };
    const platform = Platform as unknown as { isMobile: boolean; isDesktopApp: boolean };
    (window as Loose).window.open = jest.fn();
    for (const state of STATES) {
        for (const desktop of [true, false]) {
            platform.isDesktopApp = desktop;
            platform.isMobile = !desktop;
            for (const variant of PLUGINS) {
                const settings = cloneDefaultSettings();
                state(settings);
                const manager = new SettingsManager(settings, () => Promise.resolve());
                (window as unknown as { __statsThrows: boolean }).__statsThrows = variant.throwing;
                const plugin = fakePlugin(manager, variant);
                const tab = new StudioSettingTab(
                    {} as never,
                    plugin as unknown as FlashcardStudioPlugin,
                    manager,
                );
                const items = tab.getSettingDefinitions();
                for (const key of coveredKeys(items)) h.persisted.add(`covered | ${key}`);
                walk(items, "settings", h, tab.context());
                await flushAll();
            }
        }
    }
    platform.isDesktopApp = true;
    platform.isMobile = false;
    await harvestOthers(h);
    return { texts: [...h.texts].sort(), persisted: [...h.persisted].sort() };
}

/** The messages that are not part of a definition: validators, notices, workload text, modals, actions. */
async function harvestOthers(h: Harvest): Promise<void> {
    const add = (where: string, what: string, value: unknown) => {
        if (typeof value === "string") h.texts.add(`${where} | ${what} | ${value}`);
    };

    // validators, with every kind of bad input
    for (const [name, fn] of Object.entries(validators)) {
        if (typeof fn !== "function" || !name.endsWith("Error")) continue;
        for (const result of probe(fn as Loose, [
            ...TEXT_PROBES,
            ...NUMBER_PROBES,
            "deterministic",
        ])) {
            add(`validators/${name}`, "result", result);
        }
    }
    const probes2 = [1.5, 0, 5, 1000, Number.NaN, -3];
    for (const value of probes2) {
        add(
            "validators/wholeNumberError",
            `value ${value}`,
            validators.wholeNumberError(value, 1, 36500),
        );
        add(
            "validators/decimalRangeError",
            `value ${value}`,
            validators.decimalRangeError(value, 70, 99),
        );
    }
    for (const text of ["", "x", "1 2 3", "1,2", "0.9 0.8", "abc def ghi"]) {
        add("validators/weightsError", `text ${text}`, validators.weightsError(text, "10m"));
    }
    for (const value of ["", "x", "dup", "!neg", "answer", "{{answer}}"]) {
        add("validators/skippedFolderError", value, validators.skippedFolderError(value, ["dup"]));
        add("validators/clozePatternError", value, validators.clozePatternError(value, ["dup"]));
        add("validators/listEntryError", value, validators.listEntryError(value, ["dup"]));
    }
    add("validators/separatorError", "clash", validators.separatorError("::", ["::"]));
    add("validators/separatorError", "empty", validators.separatorError(" ", ["::"]));

    // notices after a typed value
    const base = cloneDefaultSettings();
    const withSteps = { ...base, fsrsLearningSteps: "10m", fsrsRelearningSteps: "10m" };
    for (const raw of ["1d", "1m 2d", "10m", "x"]) {
        for (const key of ["fsrsLearningSteps", "fsrsRelearningSteps"]) {
            add(`notice/${key}`, raw, schedulingNotices[key]?.(raw, withSteps));
        }
    }
    const weights17 = Array.from({ length: 17 }, (_, i) => String(0.1 * (i + 1))).join(", ");
    const weights19 = Array.from({ length: 19 }, (_, i) => String(0.1 * (i + 1))).join(", ");
    for (const raw of [weights17, weights19, "1 2 3"]) {
        add("notice/fsrsWeights", raw.slice(0, 12), schedulingNotices.fsrsWeights?.(raw, base));
        add(
            "notice/fsrsWeights",
            "again " + raw.slice(0, 12),
            schedulingNotices.fsrsWeights?.(raw, base, raw),
        );
    }

    // the workload sentence
    const settings = cloneDefaultSettings();
    const cardSets = [
        [],
        Array.from({ length: 19 }, () => 10),
        Array.from({ length: 20 }, () => 10),
        Array.from({ length: 1500 }, (_, i) => 1 + (i % 400)),
        Array.from({ length: 30 }, () => 0.01),
    ];
    for (const retention of [0.7, 0.9, 0.99, 0.72]) {
        for (const stabilities of cardSets) {
            const text = workloadText(stabilities, {
                ...settings,
                fsrsDesiredRetention: retention,
            });
            add(`workload/${retention}/${stabilities.length}`, "text", text);
        }
    }
    for (const count of [0, 1, 2, 20, 1500])
        add("workload/cardsText", String(count), cardsText(count));

    // notices of the tab: a failed save, a failed effect
    const manager = new SettingsManager(cloneDefaultSettings(), () =>
        Promise.reject(new Error("boom")),
    );
    const tab = new StudioSettingTab(
        {} as never,
        fakePlugin(manager, PLUGINS[0]) as unknown as FlashcardStudioPlugin,
        manager,
    );
    const noticeSpy = Notice as unknown as jest.Mock;
    const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    noticeSpy.mockClear();
    await tab.setControlValue("flashcardTags", "#a");
    await tab.setControlValue("fsrsLearningSteps", "1d");
    for (const call of noticeSpy.mock.calls) add("tab notices", "failed save", call[0]);
    consoleSpy.mockRestore();

    // the actions that end in a notice
    const actions = await import("src/settings/actions");
    const { DataStore } = await import("src/data/data-store/store");
    noticeSpy.mockClear();
    const consoleSpy2 = jest.spyOn(console, "error").mockImplementation(() => undefined);
    actions.reportFailure(new Error("boom"));
    actions.reportFailure("plain text");
    (DataStore as Loose).instance = {
        fileModifier: { migrateCommentsToCallouts: () => Promise.resolve(0) },
    };
    await actions.moveCommentsIntoCallouts({} as Loose);
    (DataStore as Loose).instance = {
        fileModifier: { migrateCommentsToCallouts: () => Promise.resolve(3) },
    };
    await actions.moveCommentsIntoCallouts({} as Loose);
    const settingsForReset = cloneDefaultSettings();
    await actions.resetAllSettings({
        settings: settingsForReset,
        commit: () => Promise.resolve(),
        rebuild: (): void => undefined,
    } as Loose);
    consoleSpy2.mockRestore();
    for (const call of noticeSpy.mock.calls) add("action notices", "notice", call[0]);

    // the optimizer dialog hands its parameters back: a notice
    const optimizers: Loose[] = (window as Loose).__optimizers ?? [];
    noticeSpy.mockClear();
    for (const optimizer of optimizers.slice(-1)) {
        await optimizer.callback([0.1, 0.2]);
    }
    for (const call of noticeSpy.mock.calls) add("optimizer", "notice", call[0]);
    noticeSpy.mockClear();

    // a deck that would clash with a linked one is refused with a notice
    {
        const { fakeContext } = await import("./fake-settings-context");
        const { ankiSyncGroup } = await import("src/settings/definitions/anki-sync");
        const deck = (path: string[]) => ({ isRootDeck: false, getTopicPath: () => ({ path }) });
        const plugin = {
            dataManager: {
                isVaultIndexLoaded: () => true,
                vaultIndex: {
                    reviewableRoot: {
                        toDeckArray: () => [
                            deck(["flashcards", "Biology"]),
                            deck(["syntax", "Biology"]),
                        ],
                    },
                },
            },
        };
        const built = fakeContext(undefined, { plugin: plugin as Loose });
        built.settings.flashcardTags = ["#flashcards", "#syntax"];
        built.settings.ankiLinkedDecks = ["flashcards/Biology"];
        const rows = ankiSyncGroup(built.ctx).flatMap((item: Loose) => item.items ?? []);
        const decks = rows.find((row: Loose) => row.name === "Decks to sync");
        const { setting } = recordingSetting(
            () => undefined,
            () => undefined,
        );
        decks.render(setting, {});
        const box = setting.controlEl.querySelector('input[data-deck="syntax/Biology"]');
        box.checked = true;
        box.dispatchEvent(new Event("change"));
        for (const call of noticeSpy.mock.calls) add("anki decks row", "notice", call[0]);
    }

    // modals opened on their own
    const before = openedModals.length;
    new CardRegionsModal({} as never, "", "", () => Promise.resolve()).open();
    recordModals(before, "modal/card regions", h);
}

/** The definitions of the whole tab for settings changed by `mutate`, built now, in the language that is set now. */
export function buildDefinitions(mutate: (settings: StudioSettings) => void = () => undefined) {
    const settings = cloneDefaultSettings();
    mutate(settings);
    const manager = new SettingsManager(settings, () => Promise.resolve());
    const plugin = fakePlugin(manager, PLUGINS[0]);
    const tab = new StudioSettingTab(
        {} as never,
        plugin as unknown as FlashcardStudioPlugin,
        manager,
    );
    return tab.getSettingDefinitions();
}
