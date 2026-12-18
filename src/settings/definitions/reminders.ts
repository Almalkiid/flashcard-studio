import type { SettingDefinitionItem } from "obsidian";

import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { t } from "src/lang/translate";
import type { SettingsContext } from "src/settings/context";
import { wholeNumberError } from "src/settings/validators";

/** Nudges to review when cards are due; every option is off while the switch is. */
export function remindersGroup(ctx: SettingsContext): SettingDefinitionItem[] {
    const off = () => !ctx.settings.enableReviewReminders;
    const onComputer = () => !ctx.env.isMobile;
    return [
        {
            type: "group",
            heading: t("SETTINGS_REMINDERS_HEADING"),
            items: [
                {
                    name: t("SETTINGS_REMINDERS_ENABLE_NAME"),
                    desc: t("SETTINGS_REMINDERS_ENABLE_DESC"),
                    control: { type: "toggle", key: "enableReviewReminders" },
                },
                {
                    name: t("SETTINGS_REMINDERS_INTERVAL_NAME"),
                    control: {
                        type: "number",
                        key: "reviewReminderIntervalMinutes",
                        min: 1,
                        max: 1440,
                        defaultValue: DEFAULT_SETTINGS.reviewReminderIntervalMinutes,
                        validate: (value) => wholeNumberError(value, 1, 1440),
                        disabled: off,
                    },
                },
                {
                    name: t("SETTINGS_REMINDERS_STARTUP_NAME"),
                    control: { type: "toggle", key: "reviewReminderCheckOnStartup", disabled: off },
                },
                {
                    name: t("SETTINGS_REMINDERS_TEXT_NAME"),
                    desc: t("SETTINGS_REMINDERS_TEXT_DESC"),
                    control: { type: "text", key: "reviewReminderMessage", disabled: off },
                },
                {
                    name: t("SETTINGS_REMINDERS_OPEN_NAME"),
                    control: { type: "toggle", key: "reviewReminderAutoOpen", disabled: off },
                },
                {
                    name: t("SETTINGS_REMINDERS_NOTICE_NAME"),
                    control: { type: "toggle", key: "reviewReminderShowNotice", disabled: off },
                },
                {
                    name: t("SETTINGS_REMINDERS_SOUND_NAME"),
                    visible: onComputer,
                    control: { type: "toggle", key: "reviewReminderPlaySound", disabled: off },
                },
                {
                    name: t("SETTINGS_REMINDERS_DOCK_NAME"),
                    visible: onComputer,
                    control: { type: "toggle", key: "reviewReminderBounceDock", disabled: off },
                },
            ],
        },
    ];
}
