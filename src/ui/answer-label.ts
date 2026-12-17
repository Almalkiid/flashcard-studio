import { StudioSettings } from "src/data/settings-model";
import en from "src/lang/en-strings";
import { t } from "src/lang/translate";

const STOCK = {
    flashcardAgainText: "AGAIN",
    flashcardHardText: "HARD",
    flashcardGoodText: "GOOD",
    flashcardEasyText: "EASY",
} as const;

/**
 * The text of an answer button: the user's own wording, or the stock label in the current language. The settings keep
 * the English stock label, so what is saved does not depend on the language.
 */
export function answerLabel(settings: StudioSettings, key: keyof typeof STOCK): string {
    return settings[key] === en[STOCK[key]] ? t(STOCK[key]) : settings[key];
}
