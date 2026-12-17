import de from "src/lang/de-strings";
import en from "src/lang/en-strings";
import es from "src/lang/es-strings";
import fr from "src/lang/fr-strings";
import it from "src/lang/it-strings";
import { currentLocale, fillParameters, pickLocale, setLocale, t } from "src/lang/translate";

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
    { name: "German", code: "de", region: "de-AT", table: de, cancel: "Abbrechen" },
    { name: "Spanish", code: "es", region: "es-MX", table: es, cancel: "Cancelar" },
    { name: "French", code: "fr", region: "fr-CA", table: fr, cancel: "Annuler" },
    { name: "Italian", code: "it", region: "it-IT", table: it, cancel: "Annulla" },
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
});
