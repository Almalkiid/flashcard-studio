/** A language the cards can be written in: its own name for the dialog, and its English name for the prompt. */
export interface CardLanguage {
    code: string;
    name: string;
    english: string;
}

/** The languages the plugin itself speaks, by the codes of its message tables. */
export const CARD_LANGUAGES: CardLanguage[] = [
    { code: "ar", name: "العربية", english: "Arabic" },
    { code: "de", name: "Deutsch", english: "German" },
    { code: "en", name: "English", english: "English" },
    { code: "es", name: "Español", english: "Spanish" },
    { code: "fr", name: "Français", english: "French" },
    { code: "id", name: "Bahasa Indonesia", english: "Indonesian" },
    { code: "it", name: "Italiano", english: "Italian" },
    { code: "ja", name: "日本語", english: "Japanese" },
    { code: "ko", name: "한국어", english: "Korean" },
    { code: "pt", name: "Português", english: "Portuguese" },
    { code: "ru", name: "Русский", english: "Russian" },
    { code: "tr", name: "Türkçe", english: "Turkish" },
    { code: "vi", name: "Tiếng Việt", english: "Vietnamese" },
    { code: "zh", name: "简体中文", english: "Simplified Chinese" },
    { code: "zh-tw", name: "繁體中文", english: "Traditional Chinese" },
];

/** The longest language name that is sent, in characters. */
export const MAX_LANGUAGE_LENGTH = 40;

/**
 * A typed language name as it may go into the prompt: one line of letters, digits, spaces and the marks names are
 * written with, such as "Kiswahili" or "Português (Brasil)". No quotes, line breaks or other punctuation are left, so
 * it cannot leave the quotes it is put in. "" when nothing usable was typed.
 */
export function cleanLanguageName(text: string): string {
    const plain = text
        .normalize("NFC")
        .replace(/[^\p{L}\p{M}\p{N}'’(),-]+/gu, " ")
        .trim();
    // Without a letter it names nothing
    return /\p{L}/u.test(plain) ? [...plain].slice(0, MAX_LANGUAGE_LENGTH).join("").trim() : "";
}

/** The languages with the person's own (the one the plugin is shown in) first. */
export function cardLanguagesFor(locale: string): CardLanguage[] {
    return [
        ...CARD_LANGUAGES.filter(({ code }) => code === locale),
        ...CARD_LANGUAGES.filter(({ code }) => code !== locale),
    ];
}
