import { Notice, Platform, type SettingDefinition, type SettingDefinitionItem } from "obsidian";

import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { linkedAnkiDeckNames, linkedDeckClash } from "src/import-export/export-collector";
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
        name: "Status",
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
                setting.setDesc("Anki sync is off.");
                setting.addButton((button) =>
                    button.setButtonText("Check").onClick(async () => {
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
                ["ankiSyncEnabled", "ankiConnectUrl", "ankiLinkedDecks"],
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
        name: "Anki profile",
        visible: () => Platform.isDesktopApp,
        render: (setting) => {
            const show = async () => {
                const profile = await ctx.plugin.ankiLinkedProfile();
                setting.setDesc(
                    profile === null
                        ? "Not linked yet. The first sync links the profile open in Anki."
                        : `Cards sync with the Anki profile "${profile}".`,
                );
            };
            void show();
            setting.addButton((button) =>
                button.setButtonText("Use the open profile").onClick(() =>
                    ctx.confirm(
                        "Use the profile open in Anki?",
                        "From now on this vault syncs with the profile that is open in Anki. Its linked cards are added there on the next sync. The other profile is not changed.",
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
        name: "Decks to sync",
        desc: "Each ticked deck syncs with the Anki deck of the same name, with its subdecks.",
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
            if (shown.length === 0) list.createSpan({ text: "No decks yet." });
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
                        new Notice(
                            `"${clash}" already syncs with the Anki deck "${name}". Untick it first to sync "${path}" instead.`,
                        );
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
            heading: "Anki sync",
            items: [
                {
                    name: "Anki sync runs on the desktop app",
                    visible: () => !Platform.isDesktopApp,
                },
                {
                    name: "Sync with Anki",
                    desc: "Keeps the cards of the ticked decks the same in Anki, both ways, while Anki is open with the AnkiConnect add-on.",
                    visible: desktop,
                    control: { type: "toggle", key: "ankiSyncEnabled" },
                },
                {
                    name: "AnkiConnect address",
                    desc: "Where AnkiConnect listens. Change it only if you changed it in AnkiConnect.",
                    visible: desktop,
                    control: {
                        type: "text",
                        key: "ankiConnectUrl",
                        placeholder: DEFAULT_SETTINGS.ankiConnectUrl,
                        validate: urlError,
                    },
                },
                statusRow(ctx),
                profileRow(ctx),
                decksRow(ctx),
            ],
        },
    ];
}
