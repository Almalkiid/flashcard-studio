import {
    Notice,
    Platform,
    type Setting,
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

/** The sync goes through AnkiConnect, which needs Anki open on the desktop app. */
const viaAnkiConnect = (ctx: SettingsContext) => ctx.settings.ankiSyncMode !== "ankiweb";
const viaAnkiWeb = (ctx: SettingsContext) => ctx.settings.ankiSyncMode === "ankiweb";
/** The sync can run on this device in the way chosen. */
const runsHere = (ctx: SettingsContext) => viaAnkiWeb(ctx) || Platform.isDesktopApp;

/**
 * The status line: while the sync is on, the sync's own status, kept up to date; while it is off, a button that asks
 * Anki at the address once (through AnkiConnect).
 */
function statusRow(ctx: SettingsContext): SettingDefinition {
    return {
        name: t("SETTINGS_ANKI_STATUS_NAME"),
        visible: () => runsHere(ctx),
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
                if (viaAnkiWeb(ctx)) return;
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
                ["ankiSyncEnabled", "ankiSyncMode", "ankiConnectUrl", "ankiLinkedDecks"],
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
        visible: () => Platform.isDesktopApp && viaAnkiConnect(ctx),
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
        visible: () => runsHere(ctx),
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

/**
 * The AnkiWeb sign-in: who is signed in and a button to sign out, or the email and password fields to sign in. The
 * password goes to AnkiWeb with the sign-in and is kept nowhere.
 */
function accountRow(ctx: SettingsContext): SettingDefinition {
    return {
        name: t("SETTINGS_ANKIWEB_ACCOUNT_NAME"),
        visible: () => viaAnkiWeb(ctx),
        render: (setting) => {
            const show = (): void => {
                setting.controlEl.empty();
                setting.setDesc("");
                // The account is read only for AnkiWeb, and drawn again when that is chosen
                if (!viaAnkiWeb(ctx)) return;
                const username = ctx.plugin.ankiWebUsername();
                if (username !== null) signedIn(ctx, setting, username);
                else signInForm(ctx, setting);
            };
            show();
            return ctx.watch(["ankiSyncMode"], show);
        },
    };
}

function signedIn(ctx: SettingsContext, setting: Setting, username: string): void {
    setting.setDesc(t("SETTINGS_ANKIWEB_SIGNED_IN", { username }));
    setting.addButton((button) =>
        button.setButtonText(t("SETTINGS_ANKIWEB_SIGN_OUT")).onClick(() =>
            ctx.confirm(
                t("SETTINGS_ANKIWEB_SIGN_OUT_TITLE"),
                t("SETTINGS_ANKIWEB_SIGN_OUT_BODY"),
                async () => {
                    await ctx.plugin.signOutOfAnkiWeb();
                    ctx.rebuild();
                },
            ),
        ),
    );
}

function signInForm(ctx: SettingsContext, setting: Setting): void {
    setting.setDesc(t("SETTINGS_ANKIWEB_SIGNED_OUT"));
    let email = "";
    let password = "";
    setting.addText((text) => {
        text.inputEl.type = "email";
        text.inputEl.autocomplete = "username";
        text.setPlaceholder(t("SETTINGS_ANKIWEB_EMAIL_PLACEHOLDER")).onChange((value) => {
            email = value;
        });
    });
    setting.addText((text) => {
        text.inputEl.type = "password";
        text.inputEl.autocomplete = "current-password";
        text.setPlaceholder(t("SETTINGS_ANKIWEB_PASSWORD_PLACEHOLDER")).onChange((value) => {
            password = value;
        });
    });
    setting.addButton((button) =>
        button
            .setButtonText(t("SETTINGS_ANKIWEB_SIGN_IN"))
            .setCta()
            .onClick(async () => {
                button.setDisabled(true);
                try {
                    await ctx.plugin.signInToAnkiWeb(email, password);
                    password = "";
                    // Signing in started a new sync: draw every row again, the status line with it
                    ctx.rebuild();
                } catch (error) {
                    new Notice(error instanceof Error ? error.message : String(error));
                } finally {
                    button.setDisabled(false);
                }
            }),
    );
}

/** Two-way sync with Anki: through AnkiConnect on the desktop app, or with AnkiWeb directly on any device. */
export function ankiSyncGroup(ctx: SettingsContext): SettingDefinitionItem[] {
    const desktopAnkiConnect = () => Platform.isDesktopApp && viaAnkiConnect(ctx);
    return [
        {
            type: "group",
            heading: t("SETTINGS_ANKI_HEADING"),
            items: [
                {
                    name: t("SETTINGS_ANKI_MODE_NAME"),
                    desc: t("SETTINGS_ANKI_MODE_DESC"),
                    control: {
                        type: "dropdown",
                        key: "ankiSyncMode",
                        options: {
                            ankiconnect: t("SETTINGS_ANKI_MODE_ANKICONNECT"),
                            ankiweb: t("SETTINGS_ANKI_MODE_ANKIWEB"),
                        },
                    },
                },
                {
                    name: t("SETTINGS_ANKI_DESKTOP_ONLY"),
                    visible: () => !runsHere(ctx),
                },
                {
                    name: t("SETTINGS_ANKI_SYNC_NAME"),
                    desc: t("SETTINGS_ANKI_SYNC_DESC"),
                    visible: desktopAnkiConnect,
                    control: { type: "toggle", key: "ankiSyncEnabled" },
                },
                {
                    name: t("SETTINGS_ANKI_SYNC_NAME"),
                    desc: t("SETTINGS_ANKIWEB_SYNC_DESC"),
                    visible: () => viaAnkiWeb(ctx),
                    control: { type: "toggle", key: "ankiSyncEnabled" },
                },
                accountRow(ctx),
                {
                    name: t("SETTINGS_ANKI_ADDRESS_NAME"),
                    desc: t("SETTINGS_ANKI_ADDRESS_DESC"),
                    visible: desktopAnkiConnect,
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
