import {
    allocateDeckNotePaths,
    ankiTagToObsidianTag,
    appendToDeckNote,
    deckLevels,
    deckNotePath,
    deckTagOfNote,
    deckTags,
    formatDeckNote,
    joinPath,
    sanitizeFileName,
    tagLine,
} from "src/import-export/deck-note";
import {
    decodeGuid,
    encodeGuid,
    findGuids,
    formatGuidComment,
    syntheticGuid,
} from "src/import-export/guid-comment";

describe("guid comments", () => {
    test("encode guids so that they cannot end the comment", () => {
        const guid = "a-->b<c>-d.e";
        const encoded = encodeGuid(guid);
        expect(encoded).not.toMatch(/[-<>.]/);
        expect(decodeGuid(encoded)).toBe(guid);
    });

    test("round trip every character Anki uses in guids", () => {
        const alphabet =
            "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!#$%&()*+,-./:;<=>?@[]^_`{|}~";
        expect(decodeGuid(encodeGuid(alphabet))).toBe(alphabet);
        expect(encodeGuid(alphabet)).not.toContain("-->");
    });

    test("decodes a broken encoding as it is", () => {
        expect(decodeGuid("100%")).toBe("100%");
    });

    test("finds the guids in a note's text", () => {
        const text = `#flashcards\n\nQ\n?\nA\n${formatGuidComment("i>WU5liws]")}\n\nB::C\n${formatGuidComment("x-->y")}\n<!--not anki-->`;
        expect(findGuids(text)).toEqual(["i>WU5liws]", "x-->y"]);
        expect(findGuids("no comments")).toEqual([]);
    });

    test("make the same synthetic guid for the same deck and first field", () => {
        expect(syntheticGuid("Deck", "front")).toBe(syntheticGuid("Deck", "front"));
        expect(syntheticGuid("Deck", "front")).not.toBe(syntheticGuid("Other", "front"));
        expect(syntheticGuid("Deck", "front")).toMatch(/^csv-/);
    });
});

describe("paths", () => {
    test("sanitizeFileName replaces what a file name or link cannot have", () => {
        expect(sanitizeFileName('a/b\\c:d*e?f"g<h>i|j#k^l[m]n')).toBe(
            "a-b-c-d-e-f-g-h-i-j-k-l-m-n",
        );
        expect(sanitizeFileName("  Unit 01 (Gemini)  ")).toBe("Unit 01 (Gemini)");
        expect(sanitizeFileName("..hidden.")).toBe("_hidden");
        expect(sanitizeFileName("")).toBe("Untitled");
        expect(sanitizeFileName("x".repeat(300))).toHaveLength(100);
    });

    test("joinPath drops empty parts and doubled slashes", () => {
        expect(joinPath("A/", "/B", "", "C/D")).toBe("A/B/C/D");
    });

    test("deckLevels splits on ::", () => {
        expect(deckLevels("A::B :: C")).toEqual(["A", "B", "C"]);
        expect(deckLevels("::")).toEqual([]);
    });

    test("deckNotePath puts a deck's note in a folder path that is the deck path", () => {
        expect(deckNotePath("Flashcards/Imported", "CIA Part 1::Unit 01 (Gemini)")).toBe(
            "Flashcards/Imported/CIA Part 1/Unit 01 (Gemini)/Unit 01 (Gemini).md",
        );
        expect(deckNotePath("Target", "Spanish")).toBe("Target/Spanish/Spanish.md");
        expect(deckNotePath("Target", "A/B::C?")).toBe("Target/A-B/C-/C-.md");
        expect(deckNotePath("Target", "")).toBe("Target/Default/Default.md");
    });
});

describe("tags", () => {
    test.each([
        ["leech", "leech"],
        ["grammar::verbs::regular", "grammar/verbs/regular"],
        ["AnKing_Step1::#UWorld::Step 1", "AnKing_Step1/UWorld/Step-1"],
        ["café", "café"],
        ["2024", "_2024"],
        ["2024::12", "_2024/12"],
        ["a b", "a-b"],
        ["!!!", null],
        ["", null],
    ])("ankiTagToObsidianTag(%p) is %p", (tag, expected) => {
        expect(ankiTagToObsidianTag(tag)).toBe(expected);
    });

    test("deckTags makes each deck's path a tag path", () => {
        const tags = deckTags("#flashcards", ["CIA Part 1::Unit 01 (Gemini)", "", "Spanish"]);
        expect(Object.fromEntries(tags)).toEqual({
            "CIA Part 1::Unit 01 (Gemini)": "#flashcards/CIA-Part-1/Unit-01-Gemini",
            "": "#flashcards",
            Spanish: "#flashcards/Spanish",
        });
        expect(deckTags("#cards", ["A::B"]).get("A::B")).toBe("#cards/A/B");
    });

    test("deckTags keeps apart decks whose names differ only in what a tag cannot have", () => {
        const decks = ["C++", "C#", "C", "Spanish 1", "Spanish-1", "Math::+", "Math", "📚"];
        expect(Object.fromEntries(deckTags("#flashcards", decks))).toEqual({
            // A name that is a tag as it is keeps it, the others get a number
            C: "#flashcards/C",
            "C#": "#flashcards/C-2",
            "C++": "#flashcards/C-3",
            "Spanish-1": "#flashcards/Spanish-1",
            "Spanish 1": "#flashcards/Spanish-1-2",
            // A level with nothing a tag can have is not left out, which would put it in its parent
            Math: "#flashcards/Math",
            "Math::+": "#flashcards/Math/_",
            "📚": "#flashcards/_",
        });
    });

    test("deckTags numbers many decks that give the same tag each with the next free number", () => {
        // "C+", "C++", ... all give the tag C, and an existing deck note already has the tag the second of them would get
        const decks = ["C", ...Array.from({ length: 2000 }, (_, i) => "C" + "+".repeat(i + 1))];
        const tags = deckTags("#flashcards", decks, new Map([["Old", "#flashcards/C-3"]]));
        expect(tags.get("C")).toBe("#flashcards/C");
        expect(tags.get("C+")).toBe("#flashcards/C-2");
        expect(tags.get("C++")).toBe("#flashcards/C-4");
        // Each deck has a tag of its own, and the numbers run on from 2 with only the existing note's 3 left out
        const numbers = decks
            .slice(1)
            .map((deck) => Number(tags.get(deck)?.slice("#flashcards/C-".length)));
        expect(new Set(numbers).size).toBe(2000);
        expect([...numbers].sort((a, b) => a - b)).toEqual([
            2,
            ...Array.from({ length: 1999 }, (_, i) => i + 4),
        ]);
    });

    test("deckTags gives the subdecks of a renamed level the same new name", () => {
        const decks = ["Lang::C++::Basics", "Lang::C::Basics", "Lang::C++", "Lang :: C"];
        expect(Object.fromEntries(deckTags("#flashcards", decks))).toEqual({
            "Lang::C::Basics": "#flashcards/Lang/C/Basics",
            "Lang :: C": "#flashcards/Lang/C",
            "Lang::C++": "#flashcards/Lang/C-2",
            "Lang::C++::Basics": "#flashcards/Lang/C-2/Basics",
        });
    });

    test("deckTags keeps the tags on existing deck notes and gives them to no other deck", () => {
        const existing = new Map([
            ["C", "#flashcards/C"],
            ["C++", "#flashcards/C-2"],
        ]);
        expect(Object.fromEntries(deckTags("#flashcards", ["C", "C#", "C++"], existing))).toEqual({
            C: "#flashcards/C",
            "C++": "#flashcards/C-2",
            "C#": "#flashcards/C-3",
        });
    });

    test("deckTags keeps the tags of an existing deck note's parents for them", () => {
        const existing = new Map([["Lang::C++::Basics", "#flashcards/Lang/C/Basics"]]);
        const decks = ["Lang::C#", "Lang::C++::Basics", "Lang::C++::Advanced"];
        expect(Object.fromEntries(deckTags("#flashcards", decks, existing))).toEqual({
            "Lang::C#": "#flashcards/Lang/C-2",
            "Lang::C++::Basics": "#flashcards/Lang/C/Basics",
            "Lang::C++::Advanced": "#flashcards/Lang/C/Advanced",
        });
    });

    test("deckTags keeps a tag changed to another depth for its deck only", () => {
        const existing = new Map([
            ["C", "#flashcards/Programming/C"],
            ["Other", "#notes/Other"],
        ]);
        const decks = ["C", "C::Basics", "Programming::C", "Other"];
        expect(Object.fromEntries(deckTags("#flashcards", decks, existing))).toEqual({
            C: "#flashcards/Programming/C",
            "C::Basics": "#flashcards/Programming/C/Basics",
            "Programming::C": "#flashcards/Programming/C-2",
            // Not a tag under the flashcard tag
            Other: "#flashcards/Other",
        });
    });

    test("deckTagOfNote reads the deck tag from a deck note's tag line", () => {
        expect(deckTagOfNote("#flashcards/C-2 #a #b\n\nq\n?\na\n", "#flashcards")).toBe(
            "#flashcards/C-2",
        );
        expect(deckTagOfNote("#flashcards/Spanish/Verbs", "#flashcards")).toBe(
            "#flashcards/Spanish/Verbs",
        );
        expect(deckTagOfNote("#cards/C\n", "#flashcards")).toBeNull();
        expect(deckTagOfNote("#flashcardsX/C\n", "#flashcards")).toBeNull();
        expect(deckTagOfNote("#flashcards\n", "#flashcards")).toBeNull();
        expect(deckTagOfNote("q\n?\na\n", "#flashcards")).toBeNull();
        expect(deckTagOfNote("", "#flashcards")).toBeNull();
    });

    test("tagLine puts the deck tag first, then the Anki tags", () => {
        expect(tagLine("#flashcards/Spanish", ["a", "b/c"])).toBe("#flashcards/Spanish #a #b/c");
    });
});

describe("deck notes", () => {
    const cards = [
        { markdown: "Q\n?\nA", guid: "g1" },
        { markdown: "B::C", guid: "g-2" },
    ];

    test("formatDeckNote writes the tag line, then each card followed by its guid comment", () => {
        expect(formatDeckNote("#flashcards/Spanish", cards)).toBe(
            "#flashcards/Spanish\n\nQ\n?\nA\n<!--anki:g1-->\n\nB::C\n<!--anki:g%2D2-->\n",
        );
    });

    test("appendToDeckNote adds cards after the existing text, and tags it does not have to the tag line", () => {
        const existing = "#flashcards/Spanish #a\n\nOld::card\n<!--anki:old-->\n\n";
        expect(appendToDeckNote(existing, [cards[0]], ["a", "b"])).toBe(
            "#flashcards/Spanish #a #b\n\nOld::card\n<!--anki:old-->\n\nQ\n?\nA\n<!--anki:g1-->\n",
        );
    });

    test("appendToDeckNote keeps the deck line a note has, whatever kind, and adds one only to a note with none", () => {
        for (const line of [
            "<!--anki-deck-extra:C%23-->",
            "<!--anki-deck-mixed-->",
            "<!--anki-deck-none-->",
            "<!--anki-deck:Other-->",
        ]) {
            const existing = `#flashcards/C\n${line}\n\nOld::card\n<!--anki:old-->\n`;
            expect(appendToDeckNote(existing, [cards[0]], [], "", "C#")).toBe(
                `#flashcards/C\n${line}\n\nOld::card\n<!--anki:old-->\n\nQ\n?\nA\n<!--anki:g1-->\n`,
            );
        }
        expect(appendToDeckNote("#flashcards/C\n\nOld\n", [cards[0]], [], "", "C#")).toContain(
            "#flashcards/C\n<!--anki-deck:C%23-->\n",
        );
    });

    test("appendToDeckNote leaves a first line that is not a tag line alone", () => {
        expect(appendToDeckNote("My own notes\n", [cards[1]], ["x"])).toBe(
            "My own notes\n\nB::C\n<!--anki:g%2D2-->\n",
        );
    });
});

describe("allocateDeckNotePaths", () => {
    const vault = (files: Record<string, string>) => ({
        listNotes: (folder: string) =>
            Promise.resolve(Object.keys(files).filter((path) => path.startsWith(`${folder}/`))),
        readText: (path: string) => Promise.resolve(files[path]),
    });
    const ownership = { flashcardTag: "#flashcards", guids: new Map<string, Set<string>>() };

    test("gives a deck whose file name is taken by another deck a numbered note", async () => {
        const files = { "T/C-/C-.md": "#flashcards/C\n<!--anki-deck:C%23-->\n\nQ\n?\nA\n" };
        const paths = await allocateDeckNotePaths(vault(files), "T", ["C#", "C?"], ownership);
        expect(Object.fromEntries(paths)).toEqual({
            "C#": "T/C-/C-.md",
            "C?": "T/C- 2/C- 2.md",
        });
    });

    test("adding a colliding deck never moves another deck's note", async () => {
        const files = {
            "T/C-/C-.md": "#flashcards/C\n<!--anki-deck:C%23-->\n\nQ\n?\nA\n",
            "T/C- 2/C- 2.md": "#flashcards/C-2\n<!--anki-deck:C%3F-->\n\nQ\n?\nB\n",
        };
        const before = await allocateDeckNotePaths(vault(files), "T", ["C#", "C?"], ownership);
        for (const extra of ["C*", "C!", "C"]) {
            const after = await allocateDeckNotePaths(
                vault(files),
                "T",
                [extra, "C#", "C?"],
                ownership,
            );
            expect(after.get("C#")).toBe(before.get("C#"));
            expect(after.get("C?")).toBe(before.get("C?"));
            expect([before.get("C#"), before.get("C?")]).not.toContain(after.get(extra));
        }
    });

    test("an older note keeps the deck whose guid it holds, whatever the decks are", async () => {
        const files = { "T/C-/C-.md": "#flashcards/C\n\nq::a\n<!--anki:g1-->\n" };
        const paths = await allocateDeckNotePaths(vault(files), "T", ["C#", "C?"], {
            ...ownership,
            guids: new Map([["C?", new Set(["g1"])]]),
        });
        expect(paths.get("C?")).toBe("T/C-/C-.md");
        expect(paths.get("C#")).toBe("T/C- 2/C- 2.md");
    });

    test("reads the deck notes of the folder, and only those", async () => {
        const read = jest.fn((path: string) => Promise.resolve(`#flashcards/X\n${path}`));
        const files = { "T/A/A.md": "", "T/B/B.md": "", "T/Z/loose.md": "" };
        await allocateDeckNotePaths(
            { listNotes: () => Promise.resolve(Object.keys(files)), readText: read },
            "T",
            ["A"],
            ownership,
        );
        expect(read.mock.calls).toEqual([["T/A/A.md"], ["T/B/B.md"]]);
    });

    test("gives exactly deckNotePath to a deck that collides with nothing, whatever the numbers in the tags", async () => {
        const files = {
            "T/C/C.md": "#flashcards/C\n\nQ\n?\nA\n<!--anki:c1-->\n",
            "T/C++/C++.md": "#flashcards/C-2\n\nQ\n?\nA\n<!--anki:p1-->\n",
        };
        const decks = ["C", "C++", "Spanish", "A::B"];
        const paths = await allocateDeckNotePaths(vault(files), "T", decks, {
            ...ownership,
            guids: new Map([
                ["C", new Set(["c1"])],
                ["C++", new Set(["p1"])],
            ]),
        });
        for (const deck of decks) expect(paths.get(deck)).toBe(deckNotePath("T", deck));
    });

    test("a sync-like call, one deck with only new guids and an older numbered-tag note, finds that note", async () => {
        const files = {
            "T/C/C.md": "#flashcards/C\n\nQ\n?\nA\n<!--anki:c1-->\n",
            "T/C++/C++.md": "#flashcards/C-2\n\nQ\n?\nA\n<!--anki:p1-->\n",
        };
        const paths = await allocateDeckNotePaths(vault(files), "T", ["C++"], {
            flashcardTag: "#flashcards",
            guids: new Map([["C++", new Set(["p1", "p2"])]]),
        });
        expect(paths.get("C++")).toBe("T/C++/C++.md");
    });

    test("known limit: an older note is the plain path's deck even when its guids are another deck's (C# renamed Csharp)", async () => {
        const files = { "T/C-/C-.md": "#flashcards/C\n\nq::a\n<!--anki:g1-->\n" };
        const paths = await allocateDeckNotePaths(vault(files), "T", ["C?", "Csharp"], {
            flashcardTag: "#flashcards",
            guids: new Map([["Csharp", new Set(["g1"])]]),
        });
        expect(paths.get("C?")).toBe("T/C-/C-.md");
    });

    test("an older note without any guid is still the plain path's deck", async () => {
        const files = { "T/C-/C-.md": "#flashcards/C\n\nmy notes\n" };
        const paths = await allocateDeckNotePaths(vault(files), "T", ["C?"], ownership);
        expect(paths.get("C?")).toBe("T/C-/C-.md");
    });
});
