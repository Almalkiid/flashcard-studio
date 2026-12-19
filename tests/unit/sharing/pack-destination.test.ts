import { Deck } from "src/data/decks/deck";
import { cloneDefaultSettings } from "src/data/settings-model";
import { DeckPack, planPackImport } from "src/sharing/deck-pack";

const pack: DeckPack = {
    format: "flashcard-studio/deck",
    version: 1,
    name: "Science",
    cards: [{ front: "Element?", back: "Oxygen" }],
};

test.each([true, false])(
    "pack destinations must pass the vault path filters (folders mode %s)",
    (convertFoldersToDecks) => {
        const settings = { ...cloneDefaultSettings(), convertFoldersToDecks };
        const plan = () => planPackImport(pack, Deck.emptyDeck, settings);
        expect(plan().cards).toHaveLength(1);
        for (const path of ["Flashcard Studio/Shared", "**/Pack-Science/*.md"]) {
            settings.noteFoldersToIgnore = [path];
            expect(plan).toThrow("skipped folder");
        }
        settings.noteFoldersToIgnore = [];
        settings.reviewLogFolder = "Flashcard Studio/Shared/";
        expect(plan).toThrow("skipped folder");
        settings.reviewLogFolder = "Flashcard Studio/Share";
        expect(plan().cards).toHaveLength(1);
    },
);

test("an excluded pack tag prevents the write, including when exclusion changed since preview", () => {
    const settings = cloneDefaultSettings();
    const plan = () => planPackImport(pack, Deck.emptyDeck, settings);
    expect(plan().content).toContain("#flashcards/Shared/Science");
    settings.flashcardTagsToIgnore = ["#flashcards/Shared"];
    expect(plan).toThrow("excluded from review");
    settings.convertFoldersToDecks = true;
    expect(plan().content).toBe("Element?::Oxygen\n");
});
