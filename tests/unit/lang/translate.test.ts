import { CURLY_CLOZE_PATTERN } from "src/import-export/anki-cloze";
import ar from "src/lang/ar-strings";
import de from "src/lang/de-strings";
import en from "src/lang/en-strings";
import es from "src/lang/es-strings";
import fr from "src/lang/fr-strings";
import id from "src/lang/id-strings";
import it from "src/lang/it-strings";
import ja from "src/lang/ja-strings";
import ko from "src/lang/ko-strings";
import pt from "src/lang/pt-strings";
import ru from "src/lang/ru-strings";
import tr from "src/lang/tr-strings";
import { currentLocale, fillParameters, pickLocale, setLocale, t } from "src/lang/translate";
import vi from "src/lang/vi-strings";
import zh from "src/lang/zh-strings";
import zhTw from "src/lang/zh-tw-strings";

describe("fillParameters", () => {
    test("fills each parameter in one pass", () => {
        expect(fillParameters("${a} and ${b}", { a: "x", b: 2 })).toBe("x and 2");
    });

    test.each(["$&", "$$", "$`", "$'", "$1"])("inserts the value %s as it is", (value) => {
        expect(fillParameters("deck ${name} ready", { name: value })).toBe(`deck ${value} ready`);
    });

    test("fills every occurrence of a name", () => {
        expect(fillParameters("${a}-${a}", { a: "x" })).toBe("x-x");
    });

    test("a value that looks like a name is not filled in again", () => {
        expect(fillParameters("${a} ${b}", { a: "${b}", b: "late" })).toBe("${b} late");
    });

    test("a name with no parameter stays as written", () => {
        expect(fillParameters("${a} ${missing}", { a: "x" })).toBe("x ${missing}");
    });

    test("a parameter that is not in the text is ignored", () => {
        expect(fillParameters("plain", { a: "x" })).toBe("plain");
    });

    test("inherited object keys are not parameters", () => {
        expect(fillParameters("${toString}", {})).toBe("${toString}");
    });
});

describe("pickLocale", () => {
    let warn: jest.SpyInstance;
    beforeEach(() => {
        warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    });
    afterEach(() => {
        warn.mockRestore();
        setLocale("en");
    });

    test("finds English by its code, its regional form and its capitals", () => {
        expect(pickLocale("en")).toBe("en");
        expect(pickLocale("en-GB")).toBe("en");
        expect(pickLocale("EN")).toBe("en");
        expect(warn).not.toHaveBeenCalled();
    });

    // The plugin failed to load when Obsidian's language had no table (e.g. Swedish)
    test("falls back to English for a language without a table, with one warning", () => {
        expect(pickLocale("sv")).toBe("en");
        expect(pickLocale("sv")).toBe("en");
        expect(warn).toHaveBeenCalledTimes(1);
    });

    test("t() reads English after switching to an unknown language", () => {
        setLocale("sv");
        expect(currentLocale()).toBe("en");
        expect(t("DECKS")).toBe(en.DECKS);
        expect(t("NEXT_REVIEW_IN", { interval: "3d" })).toBe("next in 3d");
    });
});

describe.each([
    { name: "Arabic", code: "ar", region: "ar-QA", table: ar, cancel: "إلغاء" },
    { name: "German", code: "de", region: "de-AT", table: de, cancel: "Abbrechen" },
    { name: "Spanish", code: "es", region: "es-MX", table: es, cancel: "Cancelar" },
    { name: "French", code: "fr", region: "fr-CA", table: fr, cancel: "Annuler" },
    { name: "Indonesian", code: "id", region: "id-ID", table: id, cancel: "Batal" },
    { name: "Italian", code: "it", region: "it-IT", table: it, cancel: "Annulla" },
    { name: "Japanese", code: "ja", region: "ja-JP", table: ja, cancel: "キャンセル" },
    { name: "Korean", code: "ko", region: "ko-KR", table: ko, cancel: "취소" },
    { name: "Portuguese", code: "pt", region: "pt-BR", table: pt, cancel: "Cancelar" },
    { name: "Russian", code: "ru", region: "ru-RU", table: ru, cancel: "Отмена" },
    { name: "Turkish", code: "tr", region: "tr-TR", table: tr, cancel: "İptal" },
    { name: "Vietnamese", code: "vi", region: "vi-VN", table: vi, cancel: "Hủy" },
    { name: "Simplified Chinese", code: "zh", region: "zh-CN", table: zh, cancel: "取消" },
    { name: "Traditional Chinese", code: "zh-tw", region: "zh-TW", table: zhTw, cancel: "取消" },
])("$name", ({ code, region, table, cancel }) => {
    afterEach(() => setLocale("en"));

    test("t() reads it for its code and its regional form", () => {
        for (const given of [code, region]) {
            setLocale(given);
            expect(currentLocale()).toBe(code);
            expect(t("CANCEL")).toBe(cancel);
        }
    });

    const parts = (text: string) => (text.match(/\$\{\w+\}|\||<[^>]+>|\{\{|\}\}|::/g) ?? []).sort();

    test("has every message, with the same parameters, plural forms and markup as English", () => {
        expect(Object.keys(table).sort()).toEqual(Object.keys(en).sort());
        for (const key of Object.keys(en) as (keyof typeof en)[]) {
            expect([key, parts(table[key])]).toEqual([key, parts(en[key])]);
            expect([key, table[key].trim()]).not.toEqual([key, ""]);
        }
    });

    test("names the cloze pattern exactly as the setting needs it", () => {
        expect(table.ANKI_IMPORT_CLOZE_PATTERN_ADDED).toContain(CURLY_CLOZE_PATTERN);
    });
});
