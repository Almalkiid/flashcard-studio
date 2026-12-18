import { SecretComponent, type SettingDefinitionItem } from "obsidian";

import type { AiProviderId } from "src/ai/ai-provider";
import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { t } from "src/lang/translate";
import type { SettingsContext } from "src/settings/context";
import { bindKeys } from "src/settings/definitions/helpers";
import { urlError } from "src/settings/validators";

/** An example model name for each provider, shown while the model is empty. */
const MODEL_PLACEHOLDER: Record<AiProviderId, string> = {
    anthropic: DEFAULT_SETTINGS.aiModel,
    openai: "gpt-5.1",
    "openai-compatible": "llama3.2",
    gemini: "gemini-3.8-flash",
    // Each the example in the provider's own API reference
    openrouter: "openai/gpt-5.2",
    deepseek: "deepseek-flash",
    mistral: "mistral-small-latest",
    xai: "grok-4.7",
};

/** Making cards with AI: which provider, which model, where it lives, and the key kept in secret storage. */
export function aiGroup(ctx: SettingsContext): SettingDefinitionItem[] {
    return [
        {
            type: "group",
            heading: t("SETTINGS_AI_HEADING"),
            items: [
                {
                    name: t("SETTINGS_AI_PROVIDER_NAME"),
                    control: {
                        type: "dropdown",
                        key: "aiProvider",
                        options: {
                            anthropic: t("AI_PROVIDER_ANTHROPIC"),
                            openai: t("AI_PROVIDER_OPENAI"),
                            gemini: t("AI_PROVIDER_GEMINI"),
                            deepseek: t("AI_PROVIDER_DEEPSEEK"),
                            mistral: t("AI_PROVIDER_MISTRAL"),
                            xai: t("SETTINGS_AI_PROVIDER_XAI"),
                            openrouter: t("SETTINGS_AI_PROVIDER_OPENROUTER"),
                            "openai-compatible": t("SETTINGS_AI_PROVIDER_COMPATIBLE"),
                        },
                    },
                },
                {
                    name: t("SETTINGS_AI_MODEL_NAME"),
                    desc: t("SETTINGS_AI_MODEL_DESC"),
                    // Changing the provider resets the model and redraws the tab, so the provider read here is current.
                    control: {
                        type: "text",
                        key: "aiModel",
                        placeholder: MODEL_PLACEHOLDER[ctx.settings.aiProvider],
                    },
                },
                {
                    name: t("SETTINGS_AI_SERVER_NAME"),
                    desc: t("SETTINGS_AI_SERVER_DESC"),
                    visible: () => ctx.settings.aiProvider === "openai-compatible",
                    control: {
                        type: "text",
                        key: "aiBaseUrl",
                        placeholder: "http://localhost:11434/v1",
                        validate: urlError,
                    },
                },
                // What is stored is the secret's name in Obsidian's storage, never the key itself.
                bindKeys(["aiKeySecret"], {
                    name: t("SETTINGS_AI_KEY_NAME"),
                    desc: t("SETTINGS_AI_KEY_DESC"),
                    render: (setting) => {
                        setting.addComponent((el) =>
                            new SecretComponent(ctx.app, el)
                                .setValue(ctx.settings.aiKeySecret)
                                .onChange(async (value) => {
                                    ctx.settings.aiKeySecret = value;
                                    await ctx.commit(["aiKeySecret"]);
                                }),
                        );
                    },
                }),
                {
                    name: t("AI_PRIVACY_LABEL"),
                    desc: t("AI_PRIVACY_DESC"),
                },
            ],
        },
    ];
}
