import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { setLocale } from "src/lang/translate";
import { answerLabel } from "src/ui/answer-label";

describe("answerLabel", () => {
    afterEach(() => setLocale("en"));

    const labels = (settings = DEFAULT_SETTINGS) => [
        answerLabel(settings, "flashcardAgainText"),
        answerLabel(settings, "flashcardHardText"),
        answerLabel(settings, "flashcardGoodText"),
        answerLabel(settings, "flashcardEasyText"),
    ];

    test("shows the stock labels in the current language and leaves the settings alone", () => {
        expect(labels()).toEqual(["Again", "Hard", "Good", "Easy"]);
        setLocale("it");
        expect(labels()).toEqual(["Ripeti", "Difficile", "Buono", "Facile"]);
        expect(DEFAULT_SETTINGS.flashcardAgainText).toBe("Again");
    });

    test("shows the user's own wording as written", () => {
        setLocale("it");
        const own = { ...DEFAULT_SETTINGS, flashcardGoodText: "Nailed it" };
        expect(labels(own)).toEqual(["Ripeti", "Difficile", "Nailed it", "Facile"]);
    });
});
