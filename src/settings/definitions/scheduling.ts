import type {
    Setting,
    SettingDefinition,
    SettingDefinitionItem,
    SettingDefinitionPage,
    SettingDefinitionRender,
    SettingGroupItem,
} from "obsidian";
import { Notice } from "obsidian";

import { DEFAULT_SETTINGS, StudioSettings } from "src/data/settings-model";
import { t } from "src/lang/translate";
import {
    formatFsrsWeights,
    hasStepOfADayOrMore,
    parseFsrsSteps,
    parseFsrsWeights,
} from "src/scheduling/fsrs/fsrs-settings";
import { MIN_REVIEWS_TO_OPTIMIZE } from "src/scheduling/optimizer/optimize";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import type { SettingsContext } from "src/settings/context";
import { bindKeys, restoreDefaultsButton } from "src/settings/definitions/helpers";
import {
    decimalRangeError,
    normalizeEasyDays,
    RETENTION_MAX_PERCENT,
    RETENTION_MIN_PERCENT,
    startOfDayError,
    stepsError,
    weightsError,
    wholeNumberError,
} from "src/settings/validators";
import { WorkloadMemory, workloadText } from "src/settings/workload";
import { FsrsOptimizerModal } from "src/ui/obsidian-ui-components/modals/fsrs-optimizer-modal";
import { collectStatsCards, currentDayKeyFn } from "src/ui/statistics-view/stats-data";

/** Says so when the typed steps have a step of a day or more and the steps stored so far had none. */
function stepsNotice(
    key: "fsrsLearningSteps" | "fsrsRelearningSteps",
): (raw: unknown, settings: StudioSettings) => string | undefined {
    return (raw, settings) => {
        // eslint-disable-next-line @typescript-eslint/no-base-to-string -- the control hands over the text as typed
        const typed = hasStepOfADayOrMore(parseFsrsSteps(String(raw)) ?? []);
        const stored = hasStepOfADayOrMore(parseFsrsSteps(settings[key]) ?? []);
        return typed && !stored ? t("SETTINGS_SCHEDULING_STEPS_NOTICE") : undefined;
    };
}

/** How many numbers were typed when they make up parameters of the older 17 or 19, otherwise 0. */
function olderParameterCount(text: string, relearningSteps: string): number {
    const relearning = (parseFsrsSteps(relearningSteps) ?? []).length;
    const { error, typedCount } = parseFsrsWeights(text, relearning);
    return error === null && (typedCount === 17 || typedCount === 19) ? typedCount : 0;
}

/**
 * Notices to show after a typed value has been saved, by control key. They are decided from what was typed and from
 * the settings as they were before it was written, and only on a change: more keystrokes into steps that already
 * had a day, or into parameters already converted, say nothing again.
 *
 * `previous` is what was typed into the same control the time before, if anything was. The stored parameters are
 * always the 21 an older list became, so only the text typed before can say that it had the same count.
 */
export const schedulingNotices: Partial<
    Record<
        string,
        (raw: unknown, settings: StudioSettings, previous?: unknown) => string | undefined
    >
> = {
    fsrsLearningSteps: stepsNotice("fsrsLearningSteps"),
    fsrsRelearningSteps: stepsNotice("fsrsRelearningSteps"),
    fsrsWeights: (raw, settings, previous) => {
        // eslint-disable-next-line @typescript-eslint/no-base-to-string -- the control hands over the text as typed
        const count = olderParameterCount(String(raw), settings.fsrsRelearningSteps);
        if (count === 0) return undefined;
        // eslint-disable-next-line @typescript-eslint/no-base-to-string -- it is the text that was typed before
        const before = previous === undefined ? settings.fsrsWeights : String(previous);
        return olderParameterCount(before, settings.fsrsRelearningSteps) === count
            ? undefined
            : t("SETTINGS_SCHEDULING_CONVERTED_NOTICE");
    },
};

/** A stored fraction as the percent a number control shows. */
const asPercent = (fraction: number) => Math.round(fraction * 100);

const onFsrs = (ctx: SettingsContext) => () => ctx.settings.algorithm === SchedulerKind.FSRS;

/**
 * The algorithm choice. Changing it rewrites how every card is saved from its next answer, so the dropdown stays on
 * the stored algorithm until the change is confirmed.
 */
function algorithmRow(ctx: SettingsContext): SettingDefinition {
    return bindKeys<SettingDefinition>(["algorithm"], {
        name: t("SETTINGS_SCHEDULING_ALGORITHM_NAME"),
        desc: t("SETTINGS_SCHEDULING_ALGORITHM_DESC"),
        aliases: ["fsrs", "sm-2", "sm2"],
        render: (setting: Setting) => {
            setting.addDropdown((dropdown) => {
                dropdown
                    .addOption(
                        SchedulerKind.FSRS,
                        t("SETTINGS_OPTION_RECOMMENDED", { name: "FSRS" }),
                    )
                    .addOption(SchedulerKind.SM2, "SM-2")
                    .setValue(ctx.settings.algorithm)
                    .onChange((value) => {
                        // The dropdown offers only the two algorithms.
                        const chosen = value as SchedulerKind;
                        if (chosen === ctx.settings.algorithm) return;
                        dropdown.setValue(ctx.settings.algorithm);
                        const toFsrs = chosen === SchedulerKind.FSRS;
                        ctx.confirm(
                            toFsrs
                                ? t("SETTINGS_SCHEDULING_SWITCH_FSRS_TITLE")
                                : t("SETTINGS_SCHEDULING_SWITCH_SM2_TITLE"),
                            toFsrs
                                ? t("SETTINGS_SCHEDULING_SWITCH_FSRS_BODY")
                                : t("SETTINGS_SCHEDULING_SWITCH_SM2_BODY"),
                            async () => {
                                ctx.settings.algorithm = chosen;
                                await ctx.commit(["algorithm"]);
                                ctx.refresh();
                                dropdown.setValue(chosen);
                            },
                        );
                    });
            });
        },
    });
}

/**
 * FSRS-6 or FSRS-7 (issue #27). Like the algorithm, the choice is confirmed first; it changes no card until it is
 * answered, and each card keeps its due date.
 */
function fsrsVersionRow(ctx: SettingsContext): SettingDefinition {
    return bindKeys<SettingDefinition>(["fsrsVersion"], {
        name: t("SETTINGS_SCHEDULING_VERSION_NAME"),
        desc: t("SETTINGS_SCHEDULING_VERSION_DESC"),
        aliases: ["fsrs-7", "fsrs7", "fsrs-6", "fsrs6", "version"],
        visible: onFsrs(ctx),
        render: (setting: Setting) => {
            setting.addDropdown((dropdown) => {
                dropdown
                    .addOption("7", t("SETTINGS_OPTION_RECOMMENDED", { name: "FSRS-7" }))
                    .addOption("6", "FSRS-6")
                    .setValue(String(ctx.settings.fsrsVersion))
                    .onChange((value) => {
                        const chosen = value === "7" ? 7 : 6;
                        if (chosen === ctx.settings.fsrsVersion) return;
                        dropdown.setValue(String(ctx.settings.fsrsVersion));
                        ctx.confirm(
                            chosen === 7
                                ? t("SETTINGS_SCHEDULING_SWITCH_7_TITLE")
                                : t("SETTINGS_SCHEDULING_SWITCH_6_TITLE"),
                            chosen === 7
                                ? t("SETTINGS_SCHEDULING_SWITCH_7_BODY")
                                : t("SETTINGS_SCHEDULING_SWITCH_6_BODY"),
                            async () => {
                                ctx.settings.fsrsVersion = chosen;
                                await ctx.commit(["fsrsVersion"]);
                                ctx.refresh();
                                dropdown.setValue(String(chosen));
                            },
                        );
                    });
            });
        },
    });
}

/** The memory of every FSRS card in play, or none while the cards are still loading. */
function fsrsMemories(ctx: SettingsContext): WorkloadMemory[] {
    const { dataManager } = ctx.plugin;
    if (!dataManager.isVaultIndexLoaded()) return [];
    const { cards } = collectStatsCards(
        dataManager.vaultIndex.reviewableRoot,
        currentDayKeyFn()(Date.now()),
    );
    return cards
        .filter((c) => c.isFsrs && !c.suspended && c.stability > 0)
        .map((c) => (c.fsrs7 ? { ...c.fsrs7, difficulty: c.difficulty } : c.stability));
}

/**
 * What the desired retention costs: the reviews a day these cards would need, redrawn as the algorithm, retention,
 * the parameters or the maximum interval change. Nothing is read while the algorithm is not FSRS, as the row is not
 * shown then; the cards are read once, the first time it is. A failure is logged and the row says it could not
 * estimate, so the rest of the settings still open.
 */
function workloadRow(ctx: SettingsContext): SettingDefinitionRender {
    return {
        name: t("SETTINGS_SCHEDULING_WORKLOAD_NAME"),
        visible: onFsrs(ctx),
        render: (setting: Setting) => {
            let memories: WorkloadMemory[] | undefined;
            const show = () => {
                if (!onFsrs(ctx)()) return;
                try {
                    memories ??= fsrsMemories(ctx);
                    setting.setDesc(
                        workloadText(memories, ctx.settings) ??
                            t("SETTINGS_SCHEDULING_WORKLOAD_MORE"),
                    );
                } catch (error) {
                    console.error("Couldn't estimate the workload", error);
                    setting.setDesc(t("SETTINGS_SCHEDULING_WORKLOAD_FAILED"));
                }
            };
            show();
            return ctx.watch(
                [
                    "algorithm",
                    "fsrsDesiredRetention",
                    "fsrsWeights",
                    "fsrs7Calibration",
                    "maximumInterval",
                ],
                show,
            );
        },
    };
}

/** Fits the FSRS parameters to the person's own reviews, in the optimizer dialog. */
function optimizeRow(ctx: SettingsContext): SettingDefinition {
    return bindKeys<SettingDefinition>(["fsrsWeights", "fsrs7Calibration"], {
        name: t("SETTINGS_SCHEDULING_OPTIMIZE_NAME"),
        desc: t("SETTINGS_SCHEDULING_OPTIMIZE_DESC", { count: MIN_REVIEWS_TO_OPTIMIZE }),
        aliases: ["optimizer", "weights"],
        visible: onFsrs(ctx),
        action: () =>
            new FsrsOptimizerModal(
                ctx.app,
                ctx.plugin,
                async (weights: number[]) => {
                    ctx.settings.fsrsWeights = formatFsrsWeights(weights);
                    await ctx.commit(["fsrsWeights"]);
                    // The Advanced FSRS entry says whether the parameters are the defaults.
                    ctx.rebuild();
                    new Notice(t("SETTINGS_SCHEDULING_OPTIMIZE_DONE"));
                },
                async (factor) => {
                    if (factor === 1) delete ctx.settings.fsrs7Calibration;
                    else ctx.settings.fsrs7Calibration = factor;
                    await ctx.commit(["fsrs7Calibration"]);
                    ctx.rebuild();
                    new Notice(
                        factor === 1
                            ? t("SETTINGS_SCHEDULING_CALIBRATION_RESET")
                            : t("SETTINGS_SCHEDULING_CALIBRATION_APPLIED"),
                    );
                },
            ).open(),
    });
}

/** Learning steps, spreading, and custom FSRS parameters. */
function advancedFsrsPage(ctx: SettingsContext): SettingDefinitionPage {
    return {
        type: "page",
        name: t("SETTINGS_SCHEDULING_ADVANCED_NAME"),
        visible: onFsrs(ctx),
        displayValue: () =>
            ctx.settings.fsrsWeights === ""
                ? t("SETTINGS_SCHEDULING_ADVANCED_DEFAULT")
                : t("SETTINGS_SCHEDULING_ADVANCED_CUSTOM"),
        items: [
            {
                type: "group",
                extraButtons: [
                    restoreDefaultsButton(ctx, [
                        "fsrsLearningSteps",
                        "fsrsRelearningSteps",
                        "fsrsEnableFuzz",
                        "fsrsLoadBalance",
                        "fsrsWeights",
                    ]),
                ],
                items: [
                    {
                        name: t("SETTINGS_SCHEDULING_LEARNING_NAME"),
                        desc: t("SETTINGS_SCHEDULING_LEARNING_DESC"),
                        control: { type: "text", key: "fsrsLearningSteps", validate: stepsError },
                    },
                    {
                        name: t("SETTINGS_SCHEDULING_RELEARNING_NAME"),
                        desc: t("SETTINGS_SCHEDULING_RELEARNING_DESC"),
                        control: { type: "text", key: "fsrsRelearningSteps", validate: stepsError },
                    },
                    {
                        name: t("SETTINGS_SCHEDULING_FUZZ_NAME"),
                        desc: t("SETTINGS_SCHEDULING_FUZZ_DESC"),
                        control: { type: "toggle", key: "fsrsEnableFuzz" },
                    },
                    {
                        name: t("SETTINGS_SCHEDULING_BALANCE_NAME"),
                        desc: t("SETTINGS_SCHEDULING_BALANCE_DESC"),
                        control: { type: "toggle", key: "fsrsLoadBalance" },
                    },
                    {
                        name: t("SETTINGS_SCHEDULING_PARAMETERS_NAME"),
                        desc: t("SETTINGS_SCHEDULING_PARAMETERS_DESC"),
                        control: {
                            type: "textarea",
                            key: "fsrsWeights",
                            rows: 3,
                            validate: (value) =>
                                weightsError(value, ctx.settings.fsrsRelearningSteps),
                        },
                    },
                ],
            },
        ],
    };
}

/** Weekdays whose candidate weights are reduced while FSRS load balancing is on. */
function easyDaysPage(ctx: SettingsContext): SettingDefinitionPage {
    const weekdays = [
        t("SETTINGS_SCHEDULING_DAY_SUNDAY"),
        t("SETTINGS_SCHEDULING_DAY_MONDAY"),
        t("SETTINGS_SCHEDULING_DAY_TUESDAY"),
        t("SETTINGS_SCHEDULING_DAY_WEDNESDAY"),
        t("SETTINGS_SCHEDULING_DAY_THURSDAY"),
        t("SETTINGS_SCHEDULING_DAY_FRIDAY"),
        t("SETTINGS_SCHEDULING_DAY_SATURDAY"),
    ];
    return bindKeys<SettingDefinitionPage>(["fsrsEasyDays"], {
        type: "page",
        name: t("SETTINGS_SCHEDULING_EASY_NAME"),
        desc: t("SETTINGS_SCHEDULING_EASY_DESC"),
        visible: onFsrs(ctx),
        displayValue: () =>
            ctx.settings.fsrsEasyDays.length === 0
                ? t("SETTINGS_NONE")
                : t("SETTINGS_SCHEDULING_EASY_COUNT", { count: ctx.settings.fsrsEasyDays.length }),
        items: [
            {
                type: "group",
                items: weekdays.map((name, day) => ({
                    name,
                    render: (setting: Setting) => {
                        setting.addToggle((toggle) => {
                            toggle
                                .setValue(ctx.settings.fsrsEasyDays.includes(day))
                                .onChange(async (enabled) => {
                                    ctx.settings.fsrsEasyDays = normalizeEasyDays(
                                        enabled
                                            ? [...ctx.settings.fsrsEasyDays, day]
                                            : ctx.settings.fsrsEasyDays.filter(
                                                  (value) => value !== day,
                                              ),
                                    );
                                    await ctx.commit(["fsrsEasyDays"]);
                                    ctx.rebuild();
                                });
                        });
                    },
                })),
            },
        ],
    });
}

/** The options of the SM-2 algorithm, which only matter while it is in use. */
function sm2Page(ctx: SettingsContext): SettingDefinitionPage {
    return {
        type: "page",
        name: "SM-2",
        visible: () => ctx.settings.algorithm === SchedulerKind.SM2,
        displayValue: () => t("SETTINGS_SCHEDULING_SM2_DISPLAY", { value: ctx.settings.baseEase }),
        items: [
            {
                type: "group",
                extraButtons: [
                    restoreDefaultsButton(ctx, [
                        "baseEase",
                        "maxLinkFactor",
                        "lapsesIntervalChange",
                        "easyBonus",
                        "loadBalance",
                    ]),
                ],
                items: [
                    {
                        name: t("SETTINGS_SCHEDULING_EASE_NAME"),
                        desc: t("SETTINGS_SCHEDULING_EASE_DESC"),
                        control: {
                            type: "number",
                            key: "baseEase",
                            min: 130,
                            max: 1000,
                            defaultValue: DEFAULT_SETTINGS.baseEase,
                            validate: (value) => wholeNumberError(value, 130, 1000),
                        },
                    },
                    {
                        name: t("SETTINGS_SCHEDULING_LINK_NAME"),
                        desc: t("SETTINGS_SCHEDULING_LINK_DESC"),
                        control: {
                            type: "slider",
                            key: "maxLinkFactor",
                            min: 0,
                            max: 100,
                            step: 1,
                            displayFormat: (value) => value + "%",
                        },
                    },
                    {
                        name: t("SETTINGS_SCHEDULING_HARD_NAME"),
                        desc: t("SETTINGS_SCHEDULING_HARD_DESC"),
                        control: {
                            type: "slider",
                            key: "lapsesIntervalChange",
                            min: 1,
                            max: 99,
                            step: 1,
                            displayFormat: (value) => value + "%",
                        },
                    },
                    {
                        name: t("SETTINGS_SCHEDULING_BONUS_NAME"),
                        desc: t("SETTINGS_SCHEDULING_BONUS_DESC"),
                        control: {
                            type: "number",
                            key: "easyBonus",
                            min: 100,
                            max: 1000,
                            defaultValue: asPercent(DEFAULT_SETTINGS.easyBonus),
                            validate: (value) => wholeNumberError(value, 100, 1000),
                        },
                    },
                    {
                        name: t("SETTINGS_SCHEDULING_LOAD_NAME"),
                        desc: t("SETTINGS_SCHEDULING_LOAD_DESC"),
                        control: { type: "toggle", key: "loadBalance" },
                    },
                ],
            },
        ],
    };
}

/** How cards are scheduled: the algorithm, desired retention, the day boundary and the options of each algorithm. */
export function schedulingGroup(ctx: SettingsContext): SettingDefinitionItem[] {
    const rows: SettingGroupItem[] = [
        algorithmRow(ctx),
        fsrsVersionRow(ctx),
        {
            name: t("SETTINGS_SCHEDULING_RETENTION_NAME"),
            desc: t("SETTINGS_SCHEDULING_RETENTION_DESC"),
            aliases: ["retention", "memory"],
            visible: onFsrs(ctx),
            control: {
                type: "number",
                key: "fsrsDesiredRetention",
                min: RETENTION_MIN_PERCENT,
                max: RETENTION_MAX_PERCENT,
                step: 1,
                defaultValue: asPercent(DEFAULT_SETTINGS.fsrsDesiredRetention),
                validate: (value) =>
                    decimalRangeError(value, RETENTION_MIN_PERCENT, RETENTION_MAX_PERCENT),
            },
        },
        workloadRow(ctx),
        optimizeRow(ctx),
        {
            name: t("SETTINGS_SCHEDULING_DAY_START_NAME"),
            desc: t("SETTINGS_SCHEDULING_DAY_START_DESC"),
            aliases: ["midnight", "day"],
            control: { type: "text", key: "startOfDay", validate: startOfDayError },
        },
        {
            name: t("SETTINGS_SCHEDULING_MAX_NAME"),
            desc: t("SETTINGS_SCHEDULING_MAX_DESC"),
            control: {
                type: "number",
                key: "maximumInterval",
                min: 1,
                max: 36525,
                defaultValue: DEFAULT_SETTINGS.maximumInterval,
                validate: (value) => wholeNumberError(value, 1, 36525),
            },
        },
        advancedFsrsPage(ctx),
        easyDaysPage(ctx),
        sm2Page(ctx),
    ];
    return [{ type: "group", heading: t("SETTINGS_SCHEDULING_HEADING"), items: rows }];
}
