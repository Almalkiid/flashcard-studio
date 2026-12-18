import type { SettingDefinitionItem } from "obsidian";

import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { t } from "src/lang/translate";
import type { SettingsContext } from "src/settings/context";
import { nonEmptyError, tagListError, wholeNumberError } from "src/settings/validators";

/** Which notes join note review, how the pane lists them, and what happens after a rating. */
export function noteReviewGroup(_ctx: SettingsContext): SettingDefinitionItem[] {
    return [
        {
            type: "group",
            heading: t("SETTINGS_NOTE_REVIEW_HEADING"),
            items: [
                {
                    name: t("SETTINGS_NOTE_REVIEW_TAGS_NAME"),
                    desc: t("SETTINGS_NOTE_REVIEW_TAGS_DESC"),
                    control: {
                        type: "text",
                        key: "tagsToReview",
                        placeholder: "#review",
                        validate: tagListError,
                    },
                },
                {
                    name: t("SETTINGS_TAGS_TO_SKIP"),
                    desc: t("SETTINGS_NOTE_REVIEW_TAGS_SKIP_DESC"),
                    control: { type: "text", key: "noteTagsToIgnore", validate: tagListError },
                },
                {
                    name: t("SETTINGS_NOTE_REVIEW_DATE_NAME"),
                    desc: t("SETTINGS_NOTE_REVIEW_DATE_DESC"),
                    control: {
                        type: "text",
                        key: "preferredDateFormatForNoteReviewQueue",
                        placeholder: "MMM DD YYYY",
                        validate: nonEmptyError,
                    },
                },
                {
                    name: t("SETTINGS_NOTE_REVIEW_NEXT_NAME"),
                    desc: t("SETTINGS_NOTE_REVIEW_NEXT_DESC"),
                    control: { type: "toggle", key: "autoNextNote" },
                },
                {
                    name: t("SETTINGS_NOTE_REVIEW_RANDOM_NAME"),
                    desc: t("SETTINGS_NOTE_REVIEW_RANDOM_DESC"),
                    control: { type: "toggle", key: "openRandomNote" },
                },
                {
                    name: t("SETTINGS_NOTE_REVIEW_STARTUP_NAME"),
                    desc: t("SETTINGS_NOTE_REVIEW_STARTUP_DESC"),
                    control: { type: "toggle", key: "enableNoteReviewPaneOnStartup" },
                },
                {
                    name: t("SETTINGS_NOTE_REVIEW_DAYS_NAME"),
                    desc: t("SETTINGS_NOTE_REVIEW_DAYS_DESC"),
                    control: {
                        type: "number",
                        key: "maxNDaysNotesReviewQueue",
                        min: 1,
                        max: 36500,
                        defaultValue: DEFAULT_SETTINGS.maxNDaysNotesReviewQueue,
                        validate: (value) => wholeNumberError(value, 1, 36500),
                    },
                },
            ],
        },
    ];
}
