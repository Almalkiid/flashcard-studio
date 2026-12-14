import { applyToNotes } from "src/anki-sync/apply-notes";
import { cardHash } from "src/anki-sync/card-text";
import { AnkiNoteView, SyncAction } from "src/anki-sync/plan-sync";
import { DEFAULT_SETTINGS, StudioSettings } from "src/data/settings-model";
import { collectLinkedCards, LinkedCard } from "src/import-export/export-collector";
import { formatGuidComment } from "src/import-export/guid-comment";

import { deckFromText } from "../import-export/helpers/deck-from-text";
import { FakeHost } from "../import-export/helpers/fake-host";
import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";

const settings: StudioSettings = { ...DEFAULT_SETTINGS };

beforeAll(() => {
    unitTestSetupStandardDataStoreAlgorithm(settings);
});

const PATH = "Notes/a.md";
const options = {
    targetFolder: "Flashcards/Imported",
    flashcardTag: "#flashcards",
    clozePatterns: settings.clozePatterns,
};

async function cardsOf(text: string): Promise<LinkedCard[]> {
    return (
        await collectLinkedCards(await deckFromText(text, settings, PATH), settings, ["Spanish"])
    ).cards;
}

function hostWith(text: string): FakeHost {
    const host = new FakeHost();
    host.texts.set(PATH, text);
    return host;
}

function view(over: Partial<AnkiNoteView> = {}): AnkiNoteView {
    return {
        noteId: 100,
        fsId: "g1",
        deck: "Spanish",
        modelName: "Flashcard Studio Basic",
        fieldsMarkdown: { front: "hola", back: "hello" },
        tags: [],
        mod: 50,
        ...over,
    };
}

const FILE = [
    "#flashcards/Spanish",
    "",
    "Intro text that is not a card.",
    "",
    "hola::hello",
    "<!--SR:!2026-10-06,7,250-->",
    "<!--anki:g1-->",
    "",
    "perro",
    "?",
    "dog",
    "<!--anki:g2-->",
    "",
    "gato::cat",
    "",
    "Closing words.",
    "",
].join("\n");

describe("applyToNotes", () => {
    test("pull-update changes only the card's lines; every other byte is equal", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        const action: SyncAction = {
            kind: "pull-update",
            card: cards[0],
            note: view({ fieldsMarkdown: { front: "hola", back: "hi there" }, mod: 77 }),
        };
        const result = await applyToNotes(host, [action], options);

        expect(result.failed).toEqual([]);
        expect(result.done).toEqual([action]);
        expect(host.texts.get(PATH)).toBe(FILE.replace("hola::hello", "hola::hi there"));
        expect(result.records).toEqual([
            {
                guid: "g1",
                noteId: 100,
                ankiMod: 77,
                obsidianHash: cardHash("hola", "hi there"),
                ankiMarkdownHash: cardHash("hola", "hi there"),
                path: PATH,
            },
        ]);
    });

    test("pull-update of a multi-line card keeps its layout", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        await applyToNotes(
            host,
            [
                {
                    kind: "pull-update",
                    card: cards[1],
                    note: view({
                        fsId: "g2",
                        fieldsMarkdown: { front: "el perro", back: "the dog\nwoof" },
                    }),
                },
            ],
            options,
        );
        expect(host.texts.get(PATH)).toBe(
            FILE.replace("perro\n?\ndog", "el perro\n?\nthe dog\nwoof"),
        );
    });

    test("a card edited after planning is not written, and the action fails", async () => {
        const cards = await cardsOf(FILE);
        const edited = FILE.replace("hola::hello", "hola::hello!");
        const host = hostWith(edited);
        const action: SyncAction = {
            kind: "pull-update",
            card: cards[0],
            note: view({ fieldsMarkdown: { front: "hola", back: "hi" } }),
        };
        const result = await applyToNotes(host, [action], options);
        expect(host.texts.get(PATH)).toBe(edited);
        expect(result.failed).toEqual([{ action, error: "changed since planning" }]);
        expect(result.done).toEqual([]);
        expect(result.records).toEqual([]);
    });

    test("a card moved down by a line added above is not written", async () => {
        const cards = await cardsOf(FILE);
        const moved = FILE.replace("Intro text", "New line\nIntro text");
        const host = hostWith(moved);
        const action: SyncAction = { kind: "push-add", card: { ...cards[2], guid: "g3" } };
        const result = await applyToNotes(host, [action], options);
        expect(host.texts.get(PATH)).toBe(moved);
        expect(result.failed).toEqual([{ action, error: "changed since planning" }]);
    });

    test("push-add writes the guid comment on the line after the card", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        const action: SyncAction = { kind: "push-add", card: { ...cards[2], guid: "fs-new" } };
        const result = await applyToNotes(host, [action], options);
        expect(result.done).toEqual([action]);
        expect(result.records).toEqual([]);
        expect(host.texts.get(PATH)).toBe(
            FILE.replace("gato::cat\n", "gato::cat\n<!--anki:fs%2Dnew-->\n"),
        );
    });

    test("push-add of a card with an SR comment puts the guid after the SR comment", async () => {
        const text = "#flashcards/Spanish\n\nuno::one\n<!--SR:!2026-10-06,7,250-->\n";
        const host = hostWith(text);
        const [only] = await cardsOf(text);
        await applyToNotes(host, [{ kind: "push-add", card: { ...only, guid: "x" } }], options);
        expect(host.texts.get(PATH)).toBe(
            "#flashcards/Spanish\n\nuno::one\n<!--SR:!2026-10-06,7,250-->\n<!--anki:x-->\n",
        );
    });

    test("push-add with no guid fails: guids are assigned first", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        const action: SyncAction = { kind: "push-add", card: cards[2] };
        const result = await applyToNotes(host, [action], options);
        expect(result.failed).toEqual([
            { action, error: expect.stringContaining("guid") as string },
        ]);
        expect(host.texts.get(PATH)).toBe(FILE);
    });

    test("several actions on one file are applied bottom-up in one write", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        const result = await applyToNotes(
            host,
            [
                {
                    kind: "pull-update",
                    card: cards[0],
                    note: view({ fieldsMarkdown: { front: "hola", back: "hi" } }),
                },
                { kind: "push-add", card: { ...cards[2], guid: "g3" } },
                {
                    kind: "pull-update",
                    card: cards[1],
                    note: view({ fsId: "g2", fieldsMarkdown: { front: "perro", back: "hound" } }),
                },
            ],
            options,
        );
        expect(result.failed).toEqual([]);
        expect(result.done).toHaveLength(3);
        expect(host.log.filter((entry) => entry === `process ${PATH}`)).toHaveLength(1);
        expect(host.texts.get(PATH)).toBe(
            FILE.replace("hola::hello", "hola::hi")
                .replace("?\ndog", "?\nhound")
                .replace("gato::cat\n", "gato::cat\n<!--anki:g3-->\n"),
        );
    });

    test("multi-line text is not written into a one-line card", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        const action: SyncAction = {
            kind: "pull-update",
            card: cards[0],
            note: view({ fieldsMarkdown: { front: "hola", back: "two\nlines" } }),
        };
        const result = await applyToNotes(host, [action], options);
        expect(result.failed).toEqual([
            { action, error: expect.stringContaining("one-line") as string },
        ]);
        expect(host.texts.get(PATH)).toBe(FILE);
    });

    test("a separator in pulled text is protected so it does not start a new card", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        await applyToNotes(
            host,
            [
                {
                    kind: "pull-update",
                    card: cards[1],
                    note: view({
                        fsId: "g2",
                        fieldsMarkdown: { front: "perro", back: "std::dog" },
                    }),
                },
            ],
            options,
        );
        expect(host.texts.get(PATH)).toBe(FILE.replace("?\ndog", "?\nstd:&#58;dog"));
    });

    test("a cloze card gets its guid comment, but its text is not rewritten", async () => {
        const text = "#flashcards/Spanish\n\nLa ==casa== es roja\n";
        const host = hostWith(text);
        const [cloze] = await cardsOf(text);
        expect(cloze.kind).toBe("cloze");
        const pull: SyncAction = {
            kind: "pull-update",
            card: { ...cloze, guid: "c1" },
            note: view({ fieldsMarkdown: { front: "La {{c1::casa}} es azul", back: "" } }),
        };
        const add: SyncAction = { kind: "push-add", card: { ...cloze, guid: "c1" } };
        const result = await applyToNotes(host, [pull, add], options);
        expect(result.done).toEqual([add]);
        expect(result.failed).toEqual([
            { action: pull, error: expect.stringContaining("cloze") as string },
        ]);
        expect(host.texts.get(PATH)).toBe(
            "#flashcards/Spanish\n\nLa ==casa== es roja\n<!--anki:c1-->\n",
        );
    });

    test("pull-add appends to the deck note as the importer does, and leaves its tag line alone", async () => {
        const host = new FakeHost();
        const deckNote = "Flashcards/Imported/Spanish/Spanish.md";
        host.texts.set(deckNote, "#flashcards/Spanish #old\n\nuno::one\n<!--anki:u-->\n");
        const action: SyncAction = {
            kind: "pull-add",
            note: view({
                fsId: null,
                noteId: 5,
                mod: 9,
                tags: ["newtag"],
                fieldsMarkdown: { front: "dos", back: "two" },
            }),
        };
        const result = await applyToNotes(host, [action], options);
        expect(result.done).toEqual([action]);
        const guid = result.records[0].guid;
        expect(guid).toMatch(/^fs-/);
        expect(host.texts.get(deckNote)).toBe(
            `#flashcards/Spanish #old\n\nuno::one\n<!--anki:u-->\n\ndos\n?\ntwo\n${formatGuidComment(guid)}\n`,
        );
        expect(result.records).toEqual([
            {
                guid,
                noteId: 5,
                ankiMod: 9,
                obsidianHash: cardHash("dos", "two"),
                ankiMarkdownHash: cardHash("dos", "two"),
                path: deckNote,
            },
        ]);
    });

    test("pull-add makes a deck note with the deck's tag when there is none", async () => {
        const host = new FakeHost();
        const result = await applyToNotes(
            host,
            [
                {
                    kind: "pull-add",
                    note: view({
                        fsId: null,
                        noteId: 1,
                        deck: "Spanish::Verbs",
                        fieldsMarkdown: { front: "ir", back: "to go" },
                    }),
                },
                {
                    kind: "pull-add",
                    note: view({
                        fsId: null,
                        noteId: 2,
                        deck: "Spanish::Verbs",
                        fieldsMarkdown: { front: "ser", back: "to be" },
                    }),
                },
            ],
            options,
        );
        expect(result.failed).toEqual([]);
        const text = host.texts.get("Flashcards/Imported/Spanish/Verbs/Verbs.md");
        expect(text?.startsWith("#flashcards/Spanish/Verbs\n\nir\n?\nto go\n<!--anki:")).toBe(true);
        expect(text).toContain("\n\nser\n?\nto be\n<!--anki:");
        expect(result.records.map((r) => r.noteId)).toEqual([1, 2]);
    });

    test("pull-add of an empty note fails", async () => {
        const host = new FakeHost();
        const action: SyncAction = {
            kind: "pull-add",
            note: view({ fsId: null, fieldsMarkdown: { front: "", back: "" } }),
        };
        const result = await applyToNotes(host, [action], options);
        expect(result.failed).toEqual([
            { action, error: expect.stringContaining("empty") as string },
        ]);
        expect(host.texts.size).toBe(0);
    });

    test("Anki-side, list and conflict actions are neither done nor failed, and no file is touched", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        const record = {
            guid: "g",
            noteId: 1,
            ankiMod: 1,
            obsidianHash: "",
            ankiMarkdownHash: "",
            path: PATH,
        };
        const result = await applyToNotes(
            host,
            [
                { kind: "push-update", card: cards[0], noteId: 1 },
                { kind: "move-back", noteId: 1, deck: "Spanish" },
                { kind: "relink", card: cards[0], note: view() },
                { kind: "match-imported", card: cards[0], noteId: 1 },
                { kind: "conflict", card: cards[0], note: view() },
                { kind: "gone-in-obsidian", record },
                { kind: "gone-in-anki", card: cards[0] },
                { kind: "unlinked", reason: "needs-linking", card: cards[0] },
            ],
            options,
        );
        expect(result).toEqual({ done: [], failed: [], records: [] });
        expect(host.log).toEqual([]);
    });
});
