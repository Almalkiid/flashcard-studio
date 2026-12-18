import * as fs from "fs";
import type { SettingDefinition } from "obsidian";

import ja from "src/lang/ja-strings";
import { setLocale } from "src/lang/translate";

import { buildDefinitions, harvestSettings, installDomHelpers } from "../helpers/harvest-settings";

jest.mock("obsidian", () =>
    jest
        .requireActual<typeof import("../helpers/harvest-settings")>("../helpers/harvest-settings")
        .harvestObsidianMock(),
);
jest.mock("src/settings/settings.css", () => ({}));
jest.mock("src/math/cloze-macro", () => ({ setClozeMathMacro: jest.fn() }));
jest.mock("src/ui/obsidian-ui-components/modals/confirm-modal", () => ({
    ConfirmationModal: jest.fn().mockImplementation(() => ({ open: jest.fn() })),
}));
jest.mock("src/ui/obsidian-ui-components/modals/fsrs-optimizer-modal", () => ({
    FsrsOptimizerModal: class {
        constructor(
            public app: unknown,
            public plugin: unknown,
            public callback: (weights: number[]) => Promise<void>,
        ) {
            const holder = window as unknown as { __optimizers?: unknown[] };
            (holder.__optimizers ??= []).push(this);
        }
        open() {}
    },
}));
jest.mock("src/ui/speech", () => ({
    speechAvailable: jest.fn(() => true),
    VoiceWatcher: class {
        watch() {}
        dispose() {}
    },
}));
jest.mock("src/ui/statistics-view/stats-data", () => ({
    collectStatsCards: jest.fn(() => {
        if ((window as unknown as { __statsThrows?: boolean }).__statsThrows)
            throw new Error("stats failed");
        return {
            cards: Array.from({ length: 25 }, (_, i) => ({
                isFsrs: true,
                suspended: false,
                stability: 5 + i,
            })),
            decks: [] as string[],
        };
    }),
    currentDayKeyFn: jest.fn(() => () => "day"),
}));

const TEXTS = "tests/unit/fixtures/settings-english-texts.json";
const PERSISTED = "tests/unit/fixtures/settings-persisted.json";

beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.spyOn(console, "debug").mockImplementation(() => undefined);
});

beforeAll(() => {
    installDomHelpers();
    (window as unknown as { activeWindow: unknown }).activeWindow = {
        speechSynthesis: {
            getVoices: () => [{ voiceURI: "v1", name: "Anna", lang: "de-DE" }],
            addEventListener: (): void => undefined,
            removeEventListener: (): void => undefined,
        },
        SpeechSynthesisUtterance: function () {},
    };
});

// The two lists are taken from the code as it was before the settings text moved to t(). Set
// UPDATE_SETTINGS_FIXTURES=1 only to take them again on purpose.
const update = process.env.UPDATE_SETTINGS_FIXTURES === "1";

test("every text of the settings tab is exactly the English it was", async () => {
    const { texts } = await harvestSettings();
    if (update) fs.writeFileSync(TEXTS, JSON.stringify(texts, null, 4) + "\n");
    expect(texts.length).toBeGreaterThan(300);
    expect(texts).toEqual(JSON.parse(fs.readFileSync(TEXTS, "utf8")) as string[]);
});

test("every saved key, option value and control type is unchanged", async () => {
    const { persisted } = await harvestSettings();
    if (update) fs.writeFileSync(PERSISTED, JSON.stringify(persisted, null, 4) + "\n");
    expect(persisted.length).toBeGreaterThan(100);
    expect(persisted).toEqual(JSON.parse(fs.readFileSync(PERSISTED, "utf8")) as string[]);
});

describe("the language Obsidian picked is used when the definitions are built", () => {
    // A few of the new keys, in a fake Japanese table: whatever the real table says later, the text must follow it
    const fake = {
        SETTINGS_SOURCES_TAGS_NAME: "FAKE tags name",
        SETTINGS_STUDYING_HEADING: "FAKE studying",
        SETTINGS_NONE: "FAKE none",
        SETTINGS_SOURCES_SKIPPED_NAME: "FAKE skipped folders",
        SETTINGS_VALIDATION_TAGS: "FAKE tags error",
    };
    const table = ja as unknown as Record<string, string | undefined>;
    const saved: Record<string, string | undefined> = {};

    beforeEach(() => {
        for (const [key, text] of Object.entries(fake)) {
            saved[key] = table[key];
            table[key] = text;
        }
    });
    afterEach(() => {
        setLocale("en");
        for (const key of Object.keys(fake)) {
            if (saved[key] === undefined) delete table[key];
            else table[key] = saved[key];
        }
    });

    function build() {
        const items = buildDefinitions((settings) => (settings.noteFoldersToIgnore = []));
        const rows = items.flatMap((item) => ("items" in item ? (item.items ?? []) : [item]));
        const headings = items.flatMap((item) =>
            "heading" in item && item.heading !== undefined ? [item.heading] : [],
        );
        const tags = rows.find(
            (row) => "control" in row && row.control?.key === "flashcardTags",
        ) as SettingDefinition | undefined;
        const skipped = rows.find((row) => "type" in row && row.type === "page");
        return { rows, headings, tags, skipped };
    }

    test("English until the language is switched, translated after, English again after switching back", () => {
        const english = build();
        expect(english.tags?.name).toBe("Flashcard tags");
        expect(english.headings).toContain("Studying");

        setLocale("ja");
        const japanese = build();
        expect(japanese.tags?.name).toBe("FAKE tags name");
        expect(japanese.headings).toContain("FAKE studying");
        const skipped = japanese.skipped as { name: string; displayValue: () => string };
        expect(skipped.name).toBe("FAKE skipped folders");
        expect(skipped.displayValue()).toBe("FAKE none");
        const validate = (japanese.tags as { control: { validate: (v: string) => string } }).control
            .validate;
        expect(validate("no-hash")).toBe("FAKE tags error");

        setLocale("en");
        expect(build().tags?.name).toBe("Flashcard tags");
    });

    test("a key a language does not have yet falls back to English, so nothing shows blank", () => {
        setLocale("ja");
        delete table.SETTINGS_SOURCES_TAGS_NAME;
        expect(build().tags?.name).toBe("Flashcard tags");
    });
});
