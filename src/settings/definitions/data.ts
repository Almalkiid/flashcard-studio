import type { SettingDefinitionAction, SettingDefinitionItem } from "obsidian";

import { DISCUSSIONS_URL, DOCS_URL, ISSUES_URL, RELEASES_URL } from "src/data/product";
import { t } from "src/lang/translate";
import {
    deleteSchedules,
    importFromLegacyPlugin,
    moveCommentsIntoCallouts,
    resetAllSettings,
} from "src/settings/actions";
import type { SettingsContext } from "src/settings/context";

/** A row that asks first (with `confirmTitle`), then deletes the schedules named by `which` (and the tags, if that option is on). */
function deleteRow(
    ctx: SettingsContext,
    name: string,
    confirmTitle: string,
    which: "all" | "notes" | "cards",
): SettingDefinitionAction {
    return {
        name,
        action: () =>
            ctx.confirm(confirmTitle, t("SETTINGS_DATA_NO_UNDO"), () =>
                deleteSchedules(ctx, which),
            ),
    };
}

/** A row that opens one of the product's web pages. */
function linkRow(name: string, url: string): SettingDefinitionAction {
    return { name, action: () => window.open(url) };
}

/**
 * Where schedules live and the actions on them: the review log, moving and deleting schedules, importing, a full
 * reset, two debug switches and the links to help.
 */
export function dataGroup(ctx: SettingsContext): SettingDefinitionItem[] {
    return [
        {
            type: "group",
            heading: t("SETTINGS_DATA_HEADING"),
            items: [
                {
                    name: t("SETTINGS_DATA_LOG_FOLDER_NAME"),
                    desc: t("SETTINGS_DATA_LOG_FOLDER_DESC"),
                    control: {
                        type: "folder",
                        key: "reviewLogFolder",
                        placeholder: "Flashcard Studio/Review log",
                    },
                },
                {
                    name: t("SETTINGS_DATA_SAME_LINE_NAME"),
                    desc: t("SETTINGS_DATA_SAME_LINE_DESC"),
                    control: { type: "toggle", key: "cardCommentOnSameLine" },
                },
                {
                    name: t("SETTINGS_DATA_CALLOUT_NAME"),
                    desc: t("SETTINGS_DATA_CALLOUT_DESC"),
                    control: { type: "toggle", key: "useCalloutsForSchedulingComments" },
                },
                {
                    name: t("SETTINGS_DATA_MOVE_NAME"),
                    desc: t("SETTINGS_DATA_MOVE_DESC"),
                    action: () =>
                        ctx.confirm(
                            t("SETTINGS_DATA_MOVE_TITLE"),
                            t("SETTINGS_DATA_MOVE_BODY"),
                            () => moveCommentsIntoCallouts(ctx),
                        ),
                },
                {
                    name: t("SETTINGS_DATA_IMPORT_NAME"),
                    desc: t("SETTINGS_DATA_IMPORT_DESC"),
                    action: () =>
                        ctx.confirm(
                            t("SETTINGS_DATA_IMPORT_TITLE"),
                            t("SETTINGS_DATA_IMPORT_BODY"),
                            () => importFromLegacyPlugin(ctx),
                        ),
                },
            ],
        },
        {
            type: "group",
            heading: t("SETTINGS_DATA_DELETE_HEADING"),
            items: [
                {
                    name: t("SETTINGS_DATA_REMOVE_TAGS_NAME"),
                    desc: t("SETTINGS_DATA_REMOVE_TAGS_DESC"),
                    control: { type: "toggle", key: "deleteTagsOnSchedulingDataDeletion" },
                },
                deleteRow(
                    ctx,
                    t("SETTINGS_DATA_DELETE_ALL_NAME"),
                    t("SETTINGS_DATA_DELETE_ALL_TITLE"),
                    "all",
                ),
                deleteRow(
                    ctx,
                    t("SETTINGS_DATA_DELETE_NOTES_NAME"),
                    t("SETTINGS_DATA_DELETE_NOTES_TITLE"),
                    "notes",
                ),
                deleteRow(
                    ctx,
                    t("SETTINGS_DATA_DELETE_CARDS_NAME"),
                    t("SETTINGS_DATA_DELETE_CARDS_TITLE"),
                    "cards",
                ),
            ],
        },
        {
            type: "group",
            heading: t("SETTINGS_DATA_RESET_HEADING"),
            items: [
                {
                    name: t("SETTINGS_DATA_RESET_NAME"),
                    desc: t("SETTINGS_DATA_RESET_DESC"),
                    action: () =>
                        ctx.confirm(
                            t("SETTINGS_DATA_RESET_TITLE"),
                            t("SETTINGS_DATA_RESET_BODY"),
                            () => resetAllSettings(ctx),
                        ),
                },
            ],
        },
        {
            type: "group",
            heading: t("SETTINGS_DATA_DEVELOPER_HEADING"),
            items: [
                {
                    name: t("SETTINGS_DATA_LOG_SCHEDULING_NAME"),
                    desc: t("SETTINGS_DATA_LOG_SCHEDULING_DESC"),
                    control: { type: "toggle", key: "showSchedulingDebugMessages" },
                },
                {
                    name: t("SETTINGS_DATA_LOG_PARSER_NAME"),
                    desc: t("SETTINGS_DATA_LOG_PARSER_DESC"),
                    control: { type: "toggle", key: "showParserDebugMessages" },
                },
            ],
        },
        {
            type: "group",
            heading: t("SETTINGS_DATA_HELP_HEADING"),
            items: [
                linkRow(t("SETTINGS_DATA_DOCS"), DOCS_URL),
                linkRow(t("SETTINGS_DATA_REPORT"), ISSUES_URL),
                linkRow(t("SETTINGS_DATA_DISCUSSIONS"), DISCUSSIONS_URL),
                linkRow(t("SETTINGS_DATA_RELEASES"), RELEASES_URL),
            ],
        },
    ];
}
