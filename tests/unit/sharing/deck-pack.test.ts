import { Card } from "src/data/data-structures/card/flashcard";
import { CardType, Question } from "src/data/data-structures/card/question";
import { Deck } from "src/data/decks/deck";
import { cloneDefaultSettings } from "src/data/settings-model";
import { packFromDeck, planPackImport, readPack } from "src/sharing/deck-pack";

const card = (front: string, back = "answer", type = CardType.SingleLineBasic) => {
    const c = new Card({
        front,
        back,
        question: {
            questionType: type,
            note: { filePath: "private-source.md" },
        } as unknown as Question,
    });
    c.meta.id = "private-id";
    return c;
};
const sample = {
    format: "flashcard-studio/deck",
    version: 1,
    name: "Basic Chemistry",
    cards: [{ front: "Element?", back: "Oxygen" }],
};

describe("sharing data-only deck packs", () => {
    test("reviews and original locations stay private and duplicate, suspended and unsupported cards are counted", () => {
        const deck = Deck.emptyDeck;
        const suspended = card("Old");
        suspended.meta.suspended = true;
        deck.newReviewItems.push(
            card("Element?", "Oxygen"),
            card("Secret?", "[[source]]"),
            card("Hidden", "answer", CardType.Cloze),
            suspended,
        );
        deck.dueReviewItems.push(card("Element?", "Oxygen"));
        const { pack, skipped } = packFromDeck(deck, sample.name);
        expect(skipped).toBe(4);
        expect(pack).toEqual(sample);
        expect(JSON.stringify(pack)).not.toContain("private");
        expect(readPack(JSON.stringify(pack))).toEqual(pack);
    });
    test("extension fields never become Markdown or influence the destination", () => {
        const pack = readPack(
            JSON.stringify({
                ...sample,
                path: "../",
                cards: [{ ...sample.cards[0], script: "unsafe" }],
            }),
        );
        expect(pack).toEqual(sample);
        const settings = cloneDefaultSettings();
        settings.flashcardTags = ["#my-cards/"];
        const plan = planPackImport(pack, Deck.emptyDeck, settings);
        expect(plan.content).toBe("#my-cards/Shared/Basic-Chemistry\n\nElement?::Oxygen\n");
        expect(plan.path).toMatch(
            /^Flashcard Studio\/Shared\/Pack-Basic-Chemistry\/Deck-[a-f0-9]+\.md$/,
        );
        const folder = planPackImport(pack, Deck.emptyDeck, {
            ...settings,
            convertFoldersToDecks: true,
        });
        expect(folder.content).toBe("Element?::Oxygen\n");
        expect(plan.linked).toBe(false);
        const linked = planPackImport(pack, Deck.emptyDeck, {
            ...settings,
            ankiSyncEnabled: true,
            ankiLinkedDecks: ["my-cards/Shared"],
        });
        expect(linked.linked).toBe(true);
    });
    test("skips exact repeats in a pack and in the vault, rejecting an empty import", () => {
        const deck = Deck.emptyDeck;
        deck.newReviewItems.push(card("Present?", "Yes"));
        const settings = cloneDefaultSettings();
        const pack = readPack(
            JSON.stringify({
                ...sample,
                cards: [...sample.cards, ...sample.cards, { front: "Present?", back: "Yes" }],
            }),
        );
        expect(planPackImport(pack, deck, settings).skipped).toBe(2);
        deck.newReviewItems.push(card("Element?", "Oxygen"));
        expect(() => planPackImport(pack, deck, settings)).toThrow("already");
    });
    test("rejects dangerous markup, unknown versions, bad paths and invalid sides", () => {
        for (const front of [
            "x\ny",
            "%%secret%%",
            "<script>",
            "[[file]]",
            "![img](url)",
            "#tag",
            "A::B",
            "https://x",
            "a\u202eb",
            "",
            " ",
            false,
            42,
        ])
            expect(() =>
                readPack(JSON.stringify({ ...sample, cards: [{ front, back: "x" }] })),
            ).toThrow();
        const invalid: unknown[] = [
            null,
            [],
            { ...sample, name: "../path" },
            { ...sample, cards: [] },
            { ...sample, version: 2 },
            { ...sample, format: "unknown" },
        ];
        for (const value of invalid) expect(() => readPack(JSON.stringify(value))).toThrow();
        expect(() => packFromDeck(Deck.emptyDeck, "Invalid/Name")).toThrow();
        expect(() => packFromDeck(Deck.emptyDeck, "Name")).toThrow("no suitable");
    });
});
