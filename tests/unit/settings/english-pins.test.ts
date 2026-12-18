import { setLocale, t } from "src/lang/translate";

// English sentences the settings snapshot does not reach (a workload of exactly one review a day, and a failed change),
// pinned to the text the settings tab showed before it went through t()
describe("settings English the snapshot does not reach", () => {
    beforeAll(() => setLocale("en"));

    test("about one review a day", () => {
        expect(t("SETTINGS_WORKLOAD_ONE", { cards: "5 cards" })).toBe(
            "About 1 review a day for your 5 cards.",
        );
    });

    test("a change that could not be applied", () => {
        expect(t("SETTINGS_TAB_APPLY_FAILED", { message: "disk full" })).toBe(
            "Couldn't apply the change: disk full",
        );
    });
});
