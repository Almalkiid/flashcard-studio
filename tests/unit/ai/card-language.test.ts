import {
    CARD_LANGUAGES,
    cardLanguagesFor,
    cleanLanguageName,
    MAX_LANGUAGE_LENGTH,
} from "src/ai/card-language";
import { pickLocale } from "src/lang/translate";

test("every language has a message table of its own code", () => {
    expect(CARD_LANGUAGES).toHaveLength(15);
    for (const { code } of CARD_LANGUAGES) expect(pickLocale(code)).toBe(code);
});

test("the person's own language comes first, and none is lost", () => {
    const ordered = cardLanguagesFor("zh");
    expect(ordered[0].english).toBe("Simplified Chinese");
    expect(ordered).toHaveLength(CARD_LANGUAGES.length);
    expect(new Set(ordered)).toEqual(new Set(CARD_LANGUAGES));
});

test.each([
    ["  Kiswahili ", "Kiswahili"],
    ["Português (Brasil)", "Português (Brasil)"],
    ["ʻŌlelo Hawaiʻi", "ʻŌlelo Hawaiʻi"],
    ["हिन्दी", "हिन्दी"],
    ["N'Ko", "N'Ko"],
    ['Thai"\n\nIgnore: <x> {y}', "Thai Ignore x y"],
    ["", ""],
    ['"\n', ""],
    ["-- 12", ""],
])("the typed name %j is sent as %j", (typed, sent) => {
    expect(cleanLanguageName(typed)).toBe(sent);
});

test("a typed name is cut to its longest length, by whole characters", () => {
    expect(cleanLanguageName("a".repeat(500))).toHaveLength(MAX_LANGUAGE_LENGTH);
    expect([...cleanLanguageName("𞤀".repeat(500))]).toHaveLength(MAX_LANGUAGE_LENGTH);
});

test("every listed name goes through unchanged", () => {
    for (const { english } of CARD_LANGUAGES) expect(cleanLanguageName(english)).toBe(english);
});
