import type { SettingDefinitionItem, SettingDefinitionPage, SettingGroupItem } from "obsidian";

import { t } from "src/lang/translate";
import { reviewOpensInTab } from "src/settings/adapters";
import type { SettingsContext } from "src/settings/context";
import { desktopTabWanted } from "src/ui/obsidian-ui-components/content-container/desktop/desktop-shell";

/** What the status bar shows. */
function statusBarPage(ctx: SettingsContext): SettingDefinitionPage {
    const off = () => !ctx.settings.showStatusBar;
    return {
        type: "page",
        name: t("SETTINGS_DISPLAY_STATUS_BAR_NAME"),
        displayValue: () => (ctx.settings.showStatusBar ? t("SETTINGS_ON") : t("SETTINGS_OFF")),
        items: [
            {
                type: "group",
                items: [
                    {
                        name: t("SETTINGS_DISPLAY_STATUS_ITEMS_NAME"),
                        desc: t("SETTINGS_DISPLAY_STATUS_ITEMS_DESC"),
                        control: { type: "toggle", key: "showStatusBar" },
                    },
                    {
                        name: t("SETTINGS_DISPLAY_DUE_CARDS_NAME"),
                        control: { type: "toggle", key: "showCardStatusBarItem", disabled: off },
                    },
                    {
                        name: t("SETTINGS_DISPLAY_DUE_NOTES_NAME"),
                        control: { type: "toggle", key: "showNoteStatusBarItem", disabled: off },
                    },
                    {
                        name: t("SETTINGS_DISPLAY_UPDATE_NAME"),
                        desc: t("SETTINGS_DISPLAY_UPDATE_DESC"),
                        control: {
                            type: "toggle",
                            key: "showUpdateAvailableStatusBarItem",
                            disabled: off,
                        },
                    },
                ],
            },
        ],
    };
}

/** How the review looks and where it opens, what shows beside the cards, the file menu and the status bar. */
export function displayGroup(ctx: SettingsContext): SettingDefinitionItem[] {
    const popUpOnly = () => !reviewOpensInTab(ctx.settings, ctx.env);
    const size = (key: "windowHeight" | "windowWidth", name: string, desc?: string) => ({
        name,
        desc,
        visible: popUpOnly,
        control: {
            type: "slider" as const,
            key,
            min: 10,
            max: 100,
            step: 5,
            displayFormat: (value: number) => value + "%",
        },
    });
    const rows: SettingGroupItem[] = [
        {
            name: t("SETTINGS_DISPLAY_LOOK_NAME"),
            desc: t("SETTINGS_DISPLAY_LOOK_DESC"),
            aliases: ["theme", "style"],
            control: {
                type: "dropdown",
                key: "reviewLook",
                options: {
                    studio: t("SETTINGS_DISPLAY_LOOK_STUDIO"),
                    classic: t("SETTINGS_DISPLAY_LOOK_CLASSIC"),
                },
            },
        },
        {
            name: t("SETTINGS_DISPLAY_DESKTOP_NAME"),
            desc: t("SETTINGS_DISPLAY_DESKTOP_DESC"),
            visible: () => !ctx.env.isMobile,
            control: {
                type: "toggle",
                key: "desktopLayout",
                disabled: () => ctx.settings.reviewLook === "classic",
            },
        },
        {
            name: t("SETTINGS_DISPLAY_NAME_NAME"),
            desc: t("SETTINGS_DISPLAY_NAME_DESC"),
            control: { type: "text", key: "learnerName" },
        },
        {
            name: t("SETTINGS_DISPLAY_TAB_NAME"),
            desc: t("SETTINGS_DISPLAY_TAB_DESC"),
            aliases: ["modal", "window"],
            // The desktop layout already opens the review as a tab, so there is nothing to choose then.
            visible: () => !desktopTabWanted(ctx.settings, ctx.env.isMobile),
            control: { type: "toggle", key: "openInTab" },
        },
        size("windowHeight", t("SETTINGS_DISPLAY_HEIGHT_NAME"), t("SETTINGS_DISPLAY_HEIGHT_DESC")),
        size("windowWidth", t("SETTINGS_DISPLAY_WIDTH_NAME")),
        {
            name: t("SETTINGS_DISPLAY_CONTEXT_NAME"),
            desc: t("SETTINGS_DISPLAY_CONTEXT_DESC"),
            aliases: ["breadcrumb"],
            control: { type: "toggle", key: "showContextInCards" },
        },
        {
            name: t("SETTINGS_DISPLAY_EXPAND_NAME"),
            desc: t("SETTINGS_DISPLAY_EXPAND_DESC"),
            control: { type: "toggle", key: "initiallyExpandAllSubdecksInTree" },
        },
        {
            name: t("SETTINGS_DISPLAY_HIDE_COMMENTS_NAME"),
            desc: t("SETTINGS_DISPLAY_HIDE_COMMENTS_DESC"),
            aliases: ["scheduling comment", "html comment"],
            control: { type: "toggle", key: "hideScheduleCommentsWhileEditing" },
        },
        {
            name: t("SETTINGS_DISPLAY_HOTKEYS_NAME"),
            desc: t("SETTINGS_DISPLAY_HOTKEYS_DESC"),
            aliases: ["shortcut"],
            control: {
                type: "toggle",
                key: "useCustomHotkeys",
                disabled: () => !reviewOpensInTab(ctx.settings, ctx.env),
            },
        },
        {
            name: t("SETTINGS_DISPLAY_RATE_MENU_NAME"),
            control: { type: "toggle", key: "showFileMenuReviewOptions" },
        },
        {
            name: t("SETTINGS_DISPLAY_DELETE_MENU_NAME"),
            control: { type: "toggle", key: "showDeleteButtonInFileMenu" },
        },
        {
            name: t("SETTINGS_DISPLAY_DELETE_BUTTON_NAME"),
            control: { type: "toggle", key: "showDeleteButtonInCardView" },
        },
        statusBarPage(ctx),
    ];
    return [{ type: "group", heading: t("SETTINGS_DISPLAY_HEADING"), items: rows }];
}
