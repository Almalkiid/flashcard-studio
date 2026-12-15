import { emptyCardMeta } from "src/data/card-meta";
import { DEFAULT_SETTINGS, StudioSettings } from "src/data/settings-model";
import { CURLY_CLOZE_PATTERN } from "src/import-export/anki-cloze";
import { collectLinkedCards, linkedDeckClash } from "src/import-export/export-collector";

import { deckFromText } from "../import-export/helpers/deck-from-text";
import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";

const settings: StudioSettings = { ...DEFAULT_SETTINGS };

beforeAll(() => {
    unitTestSetupStandardDataStoreAlgorithm(settings);
});

describe("collectLinkedCards", () => {
    it("returns the guid and the line places of a card with an anki comment", async () => {
        const text = [
            "#flashcards/Spanish",
            "",
            "hola::hello",
            "<!--anki:x-->",
            "",
            "next::card",
            "",
        ].join("\n");
        const { cards } = await collectLinkedCards(await deckFromText(text, settings), settings, [
            "Spanish",
        ]);
        expect(cards).toHaveLength(2);
        expect(cards[0]).toMatchObject({
            guid: "x",
            firstLine: 2,
            lastLine: 2,
            guidLine: 3,
            srSegments: 1,
        });
        expect(cards[0].segments).toHaveLength(1);
    });

    it("gives guid null and no id for a card without a comment", async () => {
        const { cards } = await collectLinkedCards(
            await deckFromText("#flashcards/Spanish\n\nhola::hello\n", settings),
            settings,
            ["Spanish"],
        );
        expect(cards[0]).toMatchObject({ guid: null, guidLine: null });
        expect(cards[0].segments).toHaveLength(1);
        expect(cards[0].segments[0]).toEqual({ cardId: null, meta: emptyCardMeta() });
    });

    it("reads the card id, suspended and flag of an SR comment per segment", async () => {
        const text = [
            "#flashcards/Spanish",
            "",
            "hola::hello",
            "<!--SR:!2026-10-06,7,250,id=abc123,susp,flag=3-->",
            "",
        ].join("\n");
        const { cards } = await collectLinkedCards(await deckFromText(text, settings), settings, [
            "Spanish",
        ]);
        expect(cards[0].segments[0].cardId).toBe("abc123");
        expect(cards[0].segments[0].meta).toMatchObject({ suspended: true, flag: 3 });
    });

    it("lists the cloze numbers present", async () => {
        const { cards } = await collectLinkedCards(
            await deckFromText("#flashcards/Spanish\n\nEl ==perro== y ==gato==\n", settings),
            settings,
            ["Spanish"],
        );
        expect(cards[0].kind).toBe("cloze");
        expect(cards[0].clozeNumbers).toEqual([1, 2]);
        expect(cards[0].segments).toHaveLength(2);
    });

    it("sorts non-contiguous cloze numbers", async () => {
        const custom = {
            ...settings,
            clozePatterns: [...settings.clozePatterns, CURLY_CLOZE_PATTERN],
        };
        const { cards } = await collectLinkedCards(
            await deckFromText("#flashcards/S\n\n{{3;;a}} and {{1;;b}}\n", custom),
            custom,
            ["S"],
        );
        expect(cards[0].clozeNumbers).toEqual([1, 3]);
    });

    it("takes a linked deck and its subdecks only", async () => {
        const text =
            "#flashcards/A\n\nin::a\n\n#flashcards/A/Sub\nin::sub\n\n#flashcards/B\nout::b\n";
        const { cards } = await collectLinkedCards(await deckFromText(text, settings), settings, [
            "flashcards/A",
        ]);
        expect(cards.map((c) => c.front).sort()).toEqual(["in", "in"]);
        expect(cards.map((c) => c.deck).sort()).toEqual(["A", "A::Sub"]);
    });

    it("puts an image occlusion card in notSynced", async () => {
        const text = [
            "#flashcards/Anatomy",
            "",
            "```image-occlusion",
            "image: [[Heart.png]]",
            "question: Name",
            "mask: a rect 0 0 .5 .5 | Left",
            "```",
            "",
            "plain::card",
            "",
        ].join("\n");
        const { cards, notSynced } = await collectLinkedCards(
            await deckFromText(text, settings),
            settings,
            ["Anatomy"],
        );
        expect(cards.map((c) => c.front)).toEqual(["plain"]);
        expect(notSynced).toEqual([{ path: "Notes/a.md", line: 2, cardIds: [] }]);
    });

    it("gives the guid of a card that was synced and is no longer read, so it is not taken as deleted", async () => {
        const text = [
            "#flashcards/Anatomy",
            "",
            "```image-occlusion",
            "image: [[Heart.png]]",
            "question: Name",
            "mask: a rect 0 0 .5 .5 | Left",
            "```",
            "<!--SR:!2026-12-10,4,250,id=occ111-->",
            "<!--anki:was-synced-->",
            "",
        ].join("\n");
        const { notSynced } = await collectLinkedCards(
            await deckFromText(text, settings),
            settings,
            ["Anatomy"],
        );
        expect(notSynced).toEqual([
            { path: "Notes/a.md", line: 2, guid: "was-synced", cardIds: ["occ111"] },
        ]);
    });
});

describe("linkedDeckClash", () => {
    const tags = ["#flashcards", "#syntax"];

    test("a deck whose Anki name another linked deck has already is refused, naming that deck", () => {
        // Both lose their flashcard tag and become the Anki deck "Biology"
        expect(linkedDeckClash(["flashcards/Biology"], "syntax/Biology", tags)).toBe(
            "flashcards/Biology",
        );
    });

    test("different names, a subdeck of a linked deck, and the deck itself again are fine", () => {
        expect(linkedDeckClash(["flashcards/Biology"], "flashcards/Chemistry", tags)).toBeNull();
        expect(
            linkedDeckClash(["flashcards/Biology"], "flashcards/Biology/Cells", tags),
        ).toBeNull();
        expect(linkedDeckClash(["flashcards/Biology"], "flashcards/Biology", tags)).toBeNull();
        expect(linkedDeckClash([], "syntax/Biology", tags)).toBeNull();
    });

    test("names are compared as Anki deck names, levels joined with ::", () => {
        expect(linkedDeckClash(["Biology::Cells"], "flashcards/Biology/Cells", tags)).toBe(
            "Biology::Cells",
        );
    });
});
