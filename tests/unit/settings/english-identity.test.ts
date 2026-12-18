import * as fs from "fs";

import { harvestSettings, installDomHelpers } from "../helpers/harvest-settings";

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

beforeAll(() => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.spyOn(console, "debug").mockImplementation(() => undefined);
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
