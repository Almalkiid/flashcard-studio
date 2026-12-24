import {
    Notice,
    Platform,
    SecretComponent,
    type SettingDefinition,
    type SettingDefinitionItem,
} from "obsidian";

import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { linkedAnkiDeckNames, linkedDeckClash } from "src/import-export/export-collector";
import { t } from "src/lang/translate";
import type { SettingsContext } from "src/settings/context";
import { bindKeys, removeEntry } from "src/settings/definitions/helpers";
import { urlError } from "src/settings/validators";
import { ankiStatusText } from "src/ui/status-bar-model";

/**
 * The status line: while the sync is on, the sync's own status, kept up to date; while it is off, a button that asks
 * Anki at the address once.
 */
function statusRow(ctx: SettingsContext): SettingDefinition {
    return {
        name: t("SETTINGS_ANKI_STATUS_NAME"),
        visible: () => Platform.isDesktopApp,
        render: (setting) => {
            let stop: (() => void) | null = null;
            const show = () => {
                stop?.();
                stop = null;
                setting.controlEl.empty();
                const runner = ctx.plugin.ankiSyncRunner;
                if (runner !== null) {
                    const write = (): void => {
                        setting.setDesc(
                            runner.status === null ? "" : ankiStatusText(runner.status),
                        );
                    };
                    write();
                    stop = runner.onStatus(write);
                    return;
                }
                setting.setDesc(t("SETTINGS_ANKI_STATUS_OFF"));
                setting.addButton((button) =>
                    button.setButtonText(t("SETTINGS_ANKI_CHECK_BUTTON")).onClick(async () => {
                        button.setDisabled(true);
                        try {
                            setting.setDesc(await ctx.plugin.checkAnkiConnection());
                        } finally {
                            button.setDisabled(false);
                        }
                    }),
                );
            };
            show();
            // The sync starts again with a new runner when the switch, the address or the decks change (the effects
            // run before the watchers, so the new runner is there by then)
            const unwatch = ctx.watch(
                [
                    "ankiSyncEnabled",
                    "ankiConnectUrl",
                    "ankiLinkedDecks",
                    "ankiAutoCloudSync",
                    "ankiReviewHistory",
                    "ankiKeySecret",
                ],
                show,
            );
            return () => {
                stop?.();
                unwatch();
            };
        },
    };
}

/** The Anki profile this device syncs with, and a button to link the one open in Anki instead. */
function profileRow(ctx: SettingsContext): SettingDefinition {
    return {
        name: t("SETTINGS_ANKI_PROFILE_NAME"),
        visible: () => Platform.isDesktopApp,
        render: (setting) => {
            const show = async () => {
                const profile = await ctx.plugin.ankiLinkedProfile();
                setting.setDesc(
                    profile === null
                        ? t("SETTINGS_ANKI_PROFILE_NOT_LINKED")
                        : t("SETTINGS_ANKI_PROFILE_LINKED", { profile }),
                );
            };
            void show();
            setting.addButton((button) =>
                button.setButtonText(t("SETTINGS_ANKI_PROFILE_USE_BUTTON")).onClick(() =>
                    ctx.confirm(
                        t("SETTINGS_ANKI_PROFILE_USE_TITLE"),
                        t("SETTINGS_ANKI_PROFILE_USE_BODY"),
                        async () => {
                            await ctx.plugin.linkOpenAnkiProfile();
                            // Linking started a new sync: draw every row again, the status line with it
                            ctx.rebuild();
                        },
                    ),
                ),
            );
        },
    };
}

/**
 * A checkbox per Flashcard Studio deck. The deck path is stored as the deck list shows it (`flashcards/Biology`),
 * which is what the sync matches; a deck's subdecks sync with it. A linked deck that no longer exists is still
 * listed, so it can be unticked.
 */
function decksRow(ctx: SettingsContext): SettingDefinition {
    return bindKeys<SettingDefinition>(["ankiLinkedDecks"], {
        name: t("SETTINGS_ANKI_DECKS_NAME"),
        desc: t("SETTINGS_ANKI_DECKS_DESC"),
        visible: () => Platform.isDesktopApp,
        render: (setting) => {
            const list = setting.controlEl.createDiv({ cls: "fs-anki-sync-decks" });
            const data = ctx.plugin.dataManager;
            const decks = data.isVaultIndexLoaded()
                ? data.vaultIndex.reviewableRoot
                      .toDeckArray()
                      .filter((deck) => !deck.isRootDeck)
                      .map((deck) => deck.getTopicPath().path.join("/"))
                : [];
            const linked = ctx.settings.ankiLinkedDecks;
            const shown = [...new Set([...decks, ...linked])].sort((a, b) => a.localeCompare(b));
            if (shown.length === 0) list.createSpan({ text: t("SETTINGS_ANKI_DECKS_NONE") });
            for (const path of shown) {
                const label = list.createEl("label");
                const box = label.createEl("input", { type: "checkbox" });
                box.dataset.deck = path;
                box.checked = linked.includes(path);
                label.appendText(path);
                box.addEventListener("change", () => {
                    const stored = ctx.settings.ankiLinkedDecks;
                    const tags = ctx.settings.flashcardTags;
                    const clash = box.checked ? linkedDeckClash(stored, path, tags) : null;
                    if (clash !== null) {
                        box.checked = false;
                        const [name] = linkedAnkiDeckNames([path], tags);
                        new Notice(t("SETTINGS_ANKI_DECKS_CLASH", { clash, name, path }));
                        return;
                    }
                    if (box.checked) {
                        if (!stored.includes(path)) stored.push(path);
                    } else {
                        removeEntry(stored, path);
                    }
                    void ctx.commit(["ankiLinkedDecks"]);
                });
            }
        },
    });
}

/** Two-way sync with Anki desktop through AnkiConnect, on the desktop app only. */
export function ankiSyncGroup(ctx: SettingsContext): SettingDefinitionItem[] {
    const desktop = () => Platform.isDesktopApp;
    return [
        {
            type: "group",
            heading: t("SETTINGS_ANKI_HEADING"),
            items: [
                {
                    name: t("SETTINGS_ANKI_DESKTOP_ONLY"),
                    visible: () => !Platform.isDesktopApp,
                },
                {
                    name: t("SETTINGS_ANKI_SYNC_NAME"),
                    desc: t("SETTINGS_ANKI_SYNC_DESC"),
                    visible: desktop,
                    control: { type: "toggle", key: "ankiSyncEnabled" },
                },
                {
                    name: t("SETTINGS_ANKI_ADDRESS_NAME"),
                    desc: t("SETTINGS_ANKI_ADDRESS_DESC"),
                    visible: desktop,
                    control: {
                        type: "text",
                        key: "ankiConnectUrl",
                        placeholder: DEFAULT_SETTINGS.ankiConnectUrl,
                        validate: urlError,
                    },
                },
                bindKeys(["ankiKeySecret"], {
                    name: t("SETTINGS_ANKI_KEY_NAME"),
                    desc: t("SETTINGS_ANKI_KEY_DESC"),
                    visible: desktop,
                    render: (setting) => {
                        setting.addComponent((el) =>
                            new SecretComponent(ctx.app, el)
                                .setValue(ctx.settings.ankiKeySecret)
                                .onChange(async (value) => {
                                    ctx.settings.ankiKeySecret = value;
                                    await ctx.commit(["ankiKeySecret"]);
                                }),
                        );
                    },
                }),
                {
                    name: t("SETTINGS_ANKI_CLOUD_NAME"),
                    desc: t("SETTINGS_ANKI_CLOUD_DESC"),
                    visible: desktop,
                    control: { type: "toggle", key: "ankiAutoCloudSync" },
                },
                {
                    name: t("SETTINGS_ANKI_HISTORY_NAME"),
                    desc: t("SETTINGS_ANKI_HISTORY_DESC"),
                    visible: desktop,
                    control: { type: "toggle", key: "ankiReviewHistory" },
                },
                {
                    name: t("SETTINGS_ANKI_CLOUD_RESET"),
                    desc: t("SETTINGS_ANKI_CLOUD_RESET_DESC"),
                    visible: desktop,
                    render: (setting) => {
                        setting.addButton((button) =>
                            button.setButtonText(t("SETTINGS_ANKI_CLOUD_RESET")).onClick(() =>
                                ctx.confirm(
                                    t("SETTINGS_ANKI_CLOUD_RESET"),
                                    t("SETTINGS_ANKI_CLOUD_RESET_DESC"),
                                    async () => {
                                        const runner = ctx.plugin.ankiSyncRunner;
                                        if (runner === null) throw new Error(t("ANKI_SYNC_OFF"));
                                        await runner.recoverCloudSync();
                                        await runner.syncNow();
                                    },
                                ),
                            ),
                        );
                    },
                },
                statusRow(ctx),
                profileRow(ctx),
                decksRow(ctx),
            ],
        },
    ];
}
