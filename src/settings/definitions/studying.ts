import type {
    SettingDefinition,
    SettingDefinitionItem,
    SettingDefinitionPage,
    SettingGroupItem,
} from "obsidian";

import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { t } from "src/lang/translate";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import type { SettingsContext } from "src/settings/context";
import { bindKeys, restoreDefaultsButton } from "src/settings/definitions/helpers";
import {
    nonEmptyError,
    typedAnswerEvaluationError,
    wholeNumberError,
} from "src/settings/validators";
import { speechAvailable, VoiceWatcher } from "src/ui/speech";

const LABEL_KEYS = [
    "flashcardAgainText",
    "flashcardHardText",
    "flashcardGoodText",
    "flashcardEasyText",
] as const;
type SettingLabelKey = (typeof LABEL_KEYS)[number];

/** The button wording: one text row per answer button, with a header button to put them all back. */
function answerLabelsPage(ctx: SettingsContext): SettingDefinitionPage {
    const label = (key: SettingLabelKey, name: string, desc?: string): SettingDefinition => ({
        name,
        desc,
        control: { type: "text", key, validate: nonEmptyError },
    });
    return {
        type: "page",
        name: t("SETTINGS_STUDYING_LABELS_NAME"),
        displayValue: () => LABEL_KEYS.map((key) => ctx.settings[key]).join(", "),
        items: [
            {
                type: "group",
                extraButtons: [restoreDefaultsButton(ctx, [...LABEL_KEYS])],
                items: [
                    label("flashcardAgainText", t("AGAIN"), t("SETTINGS_STUDYING_LABELS_DESC")),
                    label("flashcardHardText", t("HARD")),
                    label("flashcardGoodText", t("GOOD")),
                    label("flashcardEasyText", t("EASY")),
                ],
            },
        ],
    };
}

/**
 * The voice list: Automatic, then every voice the device has. Devices load voices a moment after start, so the list
 * is refilled when they change; leaving the page stops that.
 */
function voiceRow(ctx: SettingsContext): SettingDefinition {
    return bindKeys<SettingDefinition>(["speechVoice"], {
        name: t("SETTINGS_STUDYING_VOICE_NAME"),
        desc: t("SETTINGS_STUDYING_VOICE_DESC"),
        render: (setting) => {
            const win = activeWindow;
            const synth = speechAvailable(win) ? win.speechSynthesis : null;
            const watcher = synth === null ? null : new VoiceWatcher(synth);
            setting.addDropdown((dropdown) => {
                const fill = () => {
                    const offered = [""];
                    dropdown.selectEl.empty();
                    dropdown.addOption("", t("SETTINGS_STUDYING_VOICE_AUTOMATIC"));
                    for (const voice of synth?.getVoices() ?? []) {
                        dropdown.addOption(voice.voiceURI, `${voice.name} (${voice.lang})`);
                        offered.push(voice.voiceURI);
                    }
                    // A voice this device does not have is shown as Automatic, which is what it falls back to. The
                    // stored choice is left alone: another device, or voices still loading, may have it.
                    const chosen = ctx.settings.speechVoice;
                    dropdown.setValue(offered.includes(chosen) ? chosen : "");
                };
                fill();
                watcher?.watch(dropdown.selectEl, fill);
                dropdown.onChange(async (value) => {
                    ctx.settings.speechVoice = value;
                    await ctx.commit(["speechVoice"]);
                });
            });
            return () => watcher?.dispose();
        },
    });
}

/** Reading cards out loud, on devices that can. */
function readAloudPage(ctx: SettingsContext): SettingDefinitionPage {
    return {
        type: "page",
        name: t("READ_ALOUD"),
        visible: () => speechAvailable(),
        displayValue: () =>
            ctx.settings.readQuestionAloud || ctx.settings.readAnswerAloud
                ? t("SETTINGS_ON")
                : t("SETTINGS_OFF"),
        items: [
            {
                type: "group",
                items: [
                    {
                        name: t("SETTINGS_STUDYING_READ_QUESTION_NAME"),
                        desc: t("SETTINGS_STUDYING_READ_QUESTION_DESC"),
                        control: { type: "toggle", key: "readQuestionAloud" },
                    },
                    {
                        name: t("SETTINGS_STUDYING_READ_ANSWER_NAME"),
                        desc: t("SETTINGS_STUDYING_READ_ANSWER_DESC"),
                        control: { type: "toggle", key: "readAnswerAloud" },
                    },
                    voiceRow(ctx),
                    {
                        name: t("SETTINGS_STUDYING_SPEED_NAME"),
                        control: {
                            type: "slider",
                            key: "speechRate",
                            min: 0.5,
                            max: 2,
                            step: 0.1,
                            displayFormat: (value) => value.toFixed(1) + "×",
                        },
                    },
                ],
            },
        ],
    };
}

/** When a card that keeps being forgotten is set aside. */
function leechesPage(ctx: SettingsContext): SettingDefinitionPage {
    return {
        type: "page",
        name: t("SETTINGS_STUDYING_LEECHES_NAME"),
        desc: t("SETTINGS_STUDYING_LEECHES_DESC"),
        displayValue: () => {
            const lapses = ctx.settings.leechThreshold;
            if (lapses === 0) return t("SETTINGS_OFF");
            return lapses === 1
                ? t("SETTINGS_STUDYING_LAPSE_ONE")
                : t("SETTINGS_STUDYING_LAPSE_MANY", { count: lapses });
        },
        items: [
            {
                type: "group",
                items: [
                    {
                        name: t("SETTINGS_STUDYING_LAPSES_NAME"),
                        desc: t("SETTINGS_STUDYING_LAPSES_DESC"),
                        control: {
                            type: "number",
                            key: "leechThreshold",
                            min: 0,
                            max: 99,
                            defaultValue: DEFAULT_SETTINGS.leechThreshold,
                            validate: (value) => wholeNumberError(value, 0, 99),
                        },
                    },
                    {
                        name: t("SETTINGS_STUDYING_LEECH_ACTION_NAME"),
                        control: {
                            type: "dropdown",
                            key: "leechAction",
                            options: {
                                suspend: t("SETTINGS_STUDYING_LEECH_SUSPEND"),
                                tag: t("SETTINGS_STUDYING_LEECH_TAG"),
                            },
                        },
                    },
                ],
            },
        ],
    };
}

/** How a study session runs: daily limits, card order, typing, buttons, reading aloud and leeches. */
export function studyingGroup(ctx: SettingsContext): SettingDefinitionItem[] {
    const rows: SettingGroupItem[] = [
        {
            name: t("SETTINGS_STUDYING_LIMITS_NAME"),
            desc: t("SETTINGS_STUDYING_LIMITS_DESC"),
            aliases: ["limit", "anki"],
            control: { type: "toggle", key: "dailyLimitsEnabled" },
        },
        {
            name: t("SETTINGS_STUDYING_NEW_NAME"),
            desc: t("SETTINGS_STUDYING_ACROSS_DECKS"),
            control: {
                type: "number",
                key: "newCardsPerDay",
                min: 0,
                max: 9999,
                defaultValue: DEFAULT_SETTINGS.newCardsPerDay,
                step: 1,
                validate: (value) => wholeNumberError(value, 0, 9999),
                disabled: () => !ctx.settings.dailyLimitsEnabled,
            },
        },
        {
            name: t("SETTINGS_STUDYING_REVIEWS_NAME"),
            desc: t("SETTINGS_STUDYING_ACROSS_DECKS"),
            control: {
                type: "number",
                key: "reviewsPerDay",
                min: 0,
                max: 99999,
                defaultValue: DEFAULT_SETTINGS.reviewsPerDay,
                step: 1,
                validate: (value) => wholeNumberError(value, 0, 99999),
                disabled: () => !ctx.settings.dailyLimitsEnabled,
            },
        },
        {
            name: t("SETTINGS_STUDYING_CARD_ORDER_NAME"),
            desc: t("SETTINGS_STUDYING_CARD_ORDER_DESC"),
            control: {
                type: "dropdown",
                key: "flashcardCardOrder",
                options: {
                    DueFirstRandom: t("SETTINGS_STUDYING_ORDER_DUE_SHUFFLED"),
                    DueFirstSequential: t("SETTINGS_STUDYING_ORDER_DUE_IN_ORDER"),
                    NewFirstRandom: t("SETTINGS_STUDYING_ORDER_NEW_SHUFFLED"),
                    NewFirstSequential: t("SETTINGS_STUDYING_ORDER_NEW_IN_ORDER"),
                    EveryCardRandomDeckAndCard: t("SETTINGS_STUDYING_ORDER_ANY"),
                },
            },
        },
        {
            name: t("SETTINGS_STUDYING_REVIEW_ORDER_NAME"),
            desc: t("SETTINGS_STUDYING_REVIEW_ORDER_DESC"),
            control: {
                type: "dropdown",
                key: "reviewOrder",
                options: {
                    dueDate: t("SETTINGS_STUDYING_REVIEW_DUE_DATE"),
                    mostAtRisk: t("SETTINGS_STUDYING_REVIEW_AT_RISK"),
                },
            },
        },
        {
            name: t("SETTINGS_STUDYING_DECK_ORDER_NAME"),
            desc: t("SETTINGS_STUDYING_DECK_ORDER_DESC"),
            control: {
                type: "dropdown",
                key: "flashcardDeckOrder",
                options: {
                    PrevDeckComplete_Sequential: t("SETTINGS_STUDYING_DECK_IN_ORDER"),
                    PrevDeckComplete_Random: t("SETTINGS_STUDYING_DECK_SHUFFLED"),
                },
                disabled: () => ctx.settings.flashcardCardOrder === "EveryCardRandomDeckAndCard",
            },
        },
        {
            name: t("SETTINGS_STUDYING_BURY_NAME"),
            desc: t("SETTINGS_STUDYING_BURY_DESC"),
            aliases: ["sibling"],
            control: { type: "toggle", key: "burySiblingCards" },
        },
        {
            name: t("SETTINGS_STUDYING_AHEAD_NAME"),
            desc: t("SETTINGS_STUDYING_AHEAD_DESC"),
            visible: () => ctx.settings.algorithm === SchedulerKind.FSRS,
            control: {
                type: "number",
                key: "learnAheadMinutes",
                min: 0,
                max: 1440,
                defaultValue: DEFAULT_SETTINGS.learnAheadMinutes,
                validate: (value) => wholeNumberError(value, 0, 1440),
            },
        },
        {
            name: t("SETTINGS_STUDYING_KEYS_NAME"),
            desc: t("SETTINGS_STUDYING_KEYS_DESC"),
            aliases: ["keyboard", "shortcut"],
            control: {
                type: "dropdown",
                key: "answerKeys",
                options: {
                    anki: t("SETTINGS_STUDYING_KEYS_ANKI"),
                    original: t("SETTINGS_STUDYING_KEYS_ORIGINAL"),
                },
            },
        },
        {
            name: t("SETTINGS_STUDYING_DELAY_NAME"),
            desc: t("SETTINGS_STUDYING_DELAY_DESC"),
            control: {
                type: "slider",
                key: "reviewButtonDelay",
                min: 0,
                max: 5000,
                step: 100,
                displayFormat: (value) =>
                    value === 0
                        ? t("SETTINGS_OFF")
                        : t("SETTINGS_STUDYING_SECONDS", { value: (value / 1000).toFixed(1) }),
            },
        },
        {
            name: t("SETTINGS_STUDYING_TAP_NAME"),
            desc: t("SETTINGS_STUDYING_TAP_DESC"),
            aliases: ["click", "touch"],
            // The Classic look has no tapping, so there is nothing to choose then.
            visible: () => ctx.settings.reviewLook !== "classic",
            control: { type: "toggle", key: "tapToReveal" },
        },
        {
            name: t("SETTINGS_STUDYING_TYPE_NAME"),
            desc: t("SETTINGS_STUDYING_TYPE_DESC"),
            aliases: ["typing", "input"],
            control: { type: "toggle", key: "typeAnswers" },
        },
        {
            name: t("AI_MEANING_SETTING"),
            desc: t("AI_MEANING_SETTING_DESC"),
            visible: () => ctx.settings.typeAnswers,
            control: {
                type: "dropdown",
                key: "typedAnswerEvaluation",
                options: { deterministic: t("AI_MEANING_OFF"), "ai-assisted": t("AI_MEANING_ON") },
                validate: typedAnswerEvaluationError,
            },
        },
        {
            name: t("SETTINGS_STUDYING_ACCENTS_NAME"),
            desc: t("SETTINGS_STUDYING_ACCENTS_DESC"),
            control: { type: "toggle", key: "ignoreAccentsWhenTyping" },
        },
        {
            name: t("SETTINGS_STUDYING_SHUFFLE_NAME"),
            desc: t("SETTINGS_STUDYING_SHUFFLE_DESC"),
            aliases: ["multiple choice"],
            control: { type: "toggle", key: "shuffleChoices" },
        },
        {
            name: t("SETTINGS_STUDYING_BLANKS_NAME"),
            desc: t("SETTINGS_STUDYING_BLANKS_DESC"),
            // Typing answers already turns every blank into a field, so there is nothing to choose while it is on.
            visible: () => !ctx.settings.typeAnswers,
            control: { type: "toggle", key: "convertClozePatternsToInputs" },
        },
        {
            name: t("SETTINGS_STUDYING_INTERVALS_NAME"),
            desc: t("SETTINGS_STUDYING_INTERVALS_DESC"),
            control: { type: "toggle", key: "showIntervalInReviewButtons" },
        },
        {
            name: t("SETTINGS_STUDYING_PASS_NAME"),
            desc: t("SETTINGS_STUDYING_PASS_DESC"),
            control: {
                type: "slider",
                key: "examPassPercent",
                min: 1,
                max: 100,
                step: 1,
                displayFormat: (value) => value + "%",
            },
        },
        answerLabelsPage(ctx),
        readAloudPage(ctx),
        leechesPage(ctx),
    ];
    return [{ type: "group", heading: t("SETTINGS_STUDYING_HEADING"), items: rows }];
}
