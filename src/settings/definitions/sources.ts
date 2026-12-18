import type { SettingDefinitionItem, SettingDefinitionList, SettingDefinitionPage } from "obsidian";

import { t } from "src/lang/translate";
import type { SettingsContext } from "src/settings/context";
import { bindKeys, distinctEntries, removeEntry } from "src/settings/definitions/helpers";
import { TextPromptModal } from "src/settings/text-prompt-modal";
import { isNegatedFolderPattern, skippedFolderError, tagListError } from "src/settings/validators";

/** The skipped folders and patterns as a list to add to and delete from, shown on their own page. */
function skippedFoldersPage(ctx: SettingsContext): SettingDefinitionPage {
    const list = bindKeys<SettingDefinitionList>(["noteFoldersToIgnore"], {
        type: "list",
        heading: t("SETTINGS_SOURCES_FOLDERS_HEADING"),
        emptyState: t("SETTINGS_SOURCES_FOLDERS_EMPTY"),
        // A folder stored twice shows once, and deleting it takes out every copy.
        // An entry that starts with ! can only have been saved by an earlier version: it is shown, flagged, so it can
        // be deleted, and never changed for the person.
        items: distinctEntries(ctx.settings.noteFoldersToIgnore).map((entry) => ({
            name: entry,
            ...(isNegatedFolderPattern(entry)
                ? { desc: t("SETTINGS_SOURCES_NEGATED_WARNING") }
                : {}),
            searchable: false,
        })),
        onDelete: (index) => {
            removeEntry(
                ctx.settings.noteFoldersToIgnore,
                distinctEntries(ctx.settings.noteFoldersToIgnore)[index],
            );
            void ctx.commit(["noteFoldersToIgnore"]);
            ctx.rebuild();
        },
        addItem: {
            name: t("SETTINGS_SOURCES_FOLDER_ADD"),
            action: () =>
                new TextPromptModal(ctx.app, {
                    title: t("SETTINGS_SOURCES_FOLDER_MODAL_TITLE"),
                    placeholder: t("SETTINGS_SOURCES_FOLDER_PLACEHOLDER"),
                    check: (value) => skippedFolderError(value, ctx.settings.noteFoldersToIgnore),
                    onSubmit: async (value) => {
                        ctx.settings.noteFoldersToIgnore.push(value.trim());
                        await ctx.commit(["noteFoldersToIgnore"]);
                        ctx.rebuild();
                    },
                }).open(),
        },
    });

    return {
        type: "page",
        name: t("SETTINGS_SOURCES_SKIPPED_NAME"),
        desc: t("SETTINGS_SOURCES_SKIPPED_DESC"),
        status: () =>
            ctx.settings.noteFoldersToIgnore.some(isNegatedFolderPattern) ? "warning" : null,
        displayValue: () => {
            const count = distinctEntries(ctx.settings.noteFoldersToIgnore).length;
            if (count === 0) return t("SETTINGS_NONE");
            return count === 1
                ? t("SETTINGS_SOURCES_FOLDER_ONE")
                : t("SETTINGS_SOURCES_FOLDER_MANY", { count });
        },
        items: [list],
    };
}

/** Where cards come from: the tags that mark flashcard notes, folders as decks, and what to skip. */
export function sourcesGroup(ctx: SettingsContext): SettingDefinitionItem[] {
    return [
        {
            type: "group",
            items: [
                {
                    name: t("SETTINGS_SOURCES_TAGS_NAME"),
                    desc: t("SETTINGS_SOURCES_TAGS_DESC"),
                    aliases: ["tag", "deck"],
                    control: {
                        type: "text",
                        key: "flashcardTags",
                        placeholder: "#flashcards",
                        validate: tagListError,
                    },
                },
                {
                    name: t("SETTINGS_SOURCES_FOLDERS_AS_DECKS_NAME"),
                    desc: t("SETTINGS_SOURCES_FOLDERS_AS_DECKS_DESC"),
                    aliases: ["folder"],
                    control: { type: "toggle", key: "convertFoldersToDecks" },
                },
                {
                    name: t("SETTINGS_TAGS_TO_SKIP"),
                    desc: t("SETTINGS_SOURCES_TAGS_SKIP_DESC"),
                    aliases: ["ignore", "exclude"],
                    control: {
                        type: "text",
                        key: "flashcardTagsToIgnore",
                        validate: tagListError,
                    },
                },
                skippedFoldersPage(ctx),
            ],
        },
    ];
}
