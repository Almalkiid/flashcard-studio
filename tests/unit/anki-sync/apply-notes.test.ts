import { AnkiConnect } from "src/anki-sync/anki-connect";
import {
    ankiMediaLookup,
    ankiNameForVaultFile,
    applyToAnki,
    readAnkiNotes,
} from "src/anki-sync/apply-anki";
import { applyToNotes, guidCardsOf } from "src/anki-sync/apply-notes";
import { cardHash } from "src/anki-sync/card-text";
import { ensureNoteTypes } from "src/anki-sync/note-types";
import { AnkiNoteView, SyncAction } from "src/anki-sync/plan-sync";
import { DEFAULT_SETTINGS, StudioSettings } from "src/data/settings-model";
import { DeckMap, DeckMapInput, resolveDeckMap } from "src/import-export/deck-map";
import { collectLinkedCards, LinkedCard } from "src/import-export/export-collector";
import { formatDeckLine, formatGuidComment } from "src/import-export/guid-comment";
import { NoteFactsCache } from "src/import-export/note-facts";

import { deckFromText } from "../import-export/helpers/deck-from-text";
import { FakeHost } from "../import-export/helpers/fake-host";
import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";
import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeAnki } from "./fake-anki";

const settings: StudioSettings = { ...DEFAULT_SETTINGS };

beforeAll(() => {
    unitTestSetupStandardDataStoreAlgorithm(settings);
});

const PATH = "Notes/a.md";
const options = {
    settings,
    targetFolder: "Flashcards/Imported",
    flashcardTag: "#flashcards",
    htmlToMarkdown: simpleHtmlToMarkdown,
};
const UNSUPPORTED = "card format not supported for sync";
const ankiOptions = { htmlToMarkdown: simpleHtmlToMarkdown };

async function cardsOf(text: string): Promise<LinkedCard[]> {
    return (
        await collectLinkedCards(await deckFromText(text, settings, PATH), settings, ["Spanish"])
    ).cards;
}

/** The deck map a sync would read for the host's notes, with every deck known in Anki. */
async function mapOf(
    host: FakeHost,
    knownDecks: string[],
    over: Partial<DeckMapInput> = {},
): Promise<DeckMap> {
    const { facts } = await new NoteFactsCache().read(host, "#flashcards");
    return resolveDeckMap({
        folder: options.targetFolder,
        flashcardTag: options.flashcardTag,
        facts,
        knownDecks,
        evidence: new Map(),
        textMatches: new Map(),
        complete: true,
        ankiDecks: new Set(knownDecks),
        vaultTags: [],
        ...over,
    });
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
                recheck: true,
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
        expect(result.failed).toEqual([{ action, error: UNSUPPORTED }]);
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

    test("a cloze card gets its guid comment", async () => {
        const text = "#flashcards/Spanish\n\nLa ==casa== es roja\n";
        const host = hostWith(text);
        const [cloze] = await cardsOf(text);
        const add: SyncAction = { kind: "push-add", card: { ...cloze, guid: "c1" } };
        const result = await applyToNotes(host, [add], options);
        expect(result.done).toEqual([add]);
        expect(host.texts.get(PATH)).toBe(text.replace("roja\n", "roja\n<!--anki:c1-->\n"));
    });

    test("cloze pull-update is written in the cloze syntax the card already uses", async () => {
        const text = "#flashcards/Spanish\n\nLa ==casa== es roja\n<!--anki:c1-->\n\nnext::card\n";
        const host = hostWith(text);
        const [cloze] = await cardsOf(text);
        expect(cloze.kind).toBe("cloze");
        const action: SyncAction = {
            kind: "pull-update",
            card: cloze,
            note: view({
                fsId: "c1",
                modelName: "Flashcard Studio Cloze",
                fieldsMarkdown: { front: "La {{c1::casita}} es azul", back: "" },
            }),
        };
        const result = await applyToNotes(host, [action], options);
        expect(result.failed).toEqual([]);
        expect(host.texts.get(PATH)).toBe(
            text.replace("La ==casa== es roja", "La ==casita== es azul"),
        );
        expect(result.records[0]).toMatchObject({
            guid: "c1",
            obsidianHash: cardHash("La {{c1::casita}} es azul", ""),
        });
        // An update keeps the card's first link time: storeRecords keeps the stored one
        expect(result.records[0].linkedAt).toBeUndefined();
    });

    test("numbered clozes keep their numbers and hints", async () => {
        const text = "#flashcards/Spanish\n\n==1;;uno== y ==2;;dos;;num==\n<!--anki:c2-->\n";
        const host = hostWith(text);
        const [cloze] = await cardsOf(text);
        const result = await applyToNotes(
            host,
            [
                {
                    kind: "pull-update",
                    card: cloze,
                    note: view({
                        fsId: "c2",
                        fieldsMarkdown: { front: "{{c1::one}} y {{c2::two::number}}", back: "" },
                    }),
                },
            ],
            options,
        );
        expect(result.failed).toEqual([]);
        expect(host.texts.get(PATH)).toBe(
            text.replace("==1;;uno== y ==2;;dos;;num==", "==1;;one== y ==2;;two;;number=="),
        );
    });

    test("a cloze that reads back with the same numbers but other text is not written", async () => {
        const text = "#flashcards/Spanish\n\nLa ==casa== es roja\n<!--anki:c1-->\n";
        const host = hostWith(text);
        const [cloze] = await cardsOf(text);
        const action: SyncAction = {
            kind: "pull-update",
            card: cloze,
            note: view({ fsId: "c1", fieldsMarkdown: { front: "La {{c1::a==b}} es", back: "" } }),
        };
        const result = await applyToNotes(host, [action], options);
        expect(result.failed).toEqual([{ action, error: UNSUPPORTED }]);
        expect(host.texts.get(PATH)).toBe(text);
    });

    test("a cloze the card's syntax cannot hold, and the settings cannot read, fails without writing", async () => {
        const text = "#flashcards/Spanish\n\nLa ==casa== es roja\n<!--anki:c1-->\n";
        const host = hostWith(text);
        const [cloze] = await cardsOf(text);
        const action: SyncAction = {
            kind: "pull-update",
            card: cloze,
            note: view({
                fsId: "c1",
                fieldsMarkdown: { front: "La {{c1::{{c2::casa}}}} es", back: "" },
            }),
        };
        const result = await applyToNotes(host, [action], options);
        expect(result.failed).toEqual([{ action, error: UNSUPPORTED }]);
        expect(host.texts.get(PATH)).toBe(text);
    });

    test("a pulled front that merges with the separator is not written", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        const action: SyncAction = {
            kind: "pull-update",
            card: cards[2],
            note: view({ fsId: "g3", fieldsMarkdown: { front: "gato:", back: "cat" } }),
        };
        const result = await applyToNotes(host, [action], options);
        expect(result.failed).toEqual([{ action, error: UNSUPPORTED }]);
        expect(host.texts.get(PATH)).toBe(FILE);
    });

    test("a callout card whose lines cannot take the new text fails as unsupported, not as changed", async () => {
        const text = "#flashcards/Spanish\n\n> [!card] hola\n> hello\n<!--anki:k-->\n";
        const host = hostWith(text);
        const [callout] = await cardsOf(text);
        const action: SyncAction = {
            kind: "pull-update",
            card: callout,
            note: view({ fsId: "k", fieldsMarkdown: { front: "hola", back: "hi\nthere" } }),
        };
        const result = await applyToNotes(host, [action], options);
        expect(result.failed).toEqual([{ action, error: UNSUPPORTED }]);
        expect(host.texts.get(PATH)).toBe(text);
    });

    test("push-add of a card that has its guid comment already (a retry) writes nothing and is done", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        const action: SyncAction = { kind: "push-add", card: cards[0] };
        const result = await applyToNotes(host, [action], options);
        expect(result.done).toEqual([action]);
        expect(host.texts.get(PATH)).toBe(FILE);
    });

    test("relink of a card with no guid comment writes the comment; one with a comment is not the note side's", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        const withComment: SyncAction = { kind: "relink", card: cards[0], note: view() };
        const without: SyncAction = {
            kind: "relink",
            card: { ...cards[2], guid: "g3" },
            note: view({ fsId: "g3" }),
        };
        const result = await applyToNotes(host, [withComment, without], options);
        expect(result.done).toEqual([without]);
        expect(result.records).toEqual([]);
        expect(host.texts.get(PATH)).toBe(
            FILE.replace("gato::cat\n", "gato::cat\n<!--anki:g3-->\n"),
        );
    });

    test("pulled media not in the vault is downloaded into the attachments folder before the card is written", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        const fetched: string[] = [];
        const action: SyncAction = {
            kind: "pull-update",
            card: cards[1],
            note: view({
                fsId: "g2",
                fieldsMarkdown: { front: "perro", back: "![[pic.png]]" },
                fieldsHtml: { front: "perro", back: '<img src="pic.png">' },
            }),
        };
        const result = await applyToNotes(host, [action], {
            ...options,
            retrieveMedia: async (name: string) => {
                fetched.push(name);
                return new Uint8Array([1, 2]);
            },
        });
        expect(result.failed).toEqual([]);
        expect(fetched).toEqual(["pic.png"]);
        expect(host.binaries.get("Flashcards/Imported/attachments/pic.png")).toEqual(
            new Uint8Array([1, 2]),
        );
        expect(host.texts.get(PATH)).toContain("?\n![[pic.png]]\n");
    });

    test("a pulled file with the same name and bytes as one in attachments is reused, not copied", async () => {
        const host = new FakeHost();
        host.binaries.set("Flashcards/Imported/attachments/pic.png", new Uint8Array([1]));
        const result = await applyToNotes(
            host,
            [
                {
                    kind: "pull-add",
                    guid: "p1",
                    note: view({
                        fsId: null,
                        fieldsMarkdown: { front: "foto", back: "![[pic.png]]" },
                        fieldsHtml: { front: "foto", back: '<img src="pic.png">' },
                    }),
                },
            ],
            {
                ...options,
                retrieveMedia: async () => new Uint8Array([1]),
                deckMap: await mapOf(host, ["Spanish"]),
            },
        );
        expect(result.failed).toEqual([]);
        expect([...host.binaries.keys()]).toEqual(["Flashcards/Imported/attachments/pic.png"]);
        expect(host.texts.get("Flashcards/Imported/Spanish/Spanish.md")).toContain("![[pic.png]]");
    });

    test("a pushed picture pulled back keeps the user's embed: no download, no new file, same Anki name on the next push", async () => {
        const text = "#flashcards/Spanish\n\n![[pic.png]]\n?\nold back\n<!--anki:m1-->\n";
        const host = hostWith(text);
        host.binaries.set("img/pic.png", new Uint8Array([7]));
        const vaultMedia = {
            resolve: (target: string) => (target === "pic.png" ? "img/pic.png" : null),
            read: async () => new Uint8Array([7]),
        };
        const fake = new FakeAnki();
        const client = new AnkiConnect("http://127.0.0.1:8765", fake.request);
        await ensureNoteTypes(client);
        const [pushed] = await cardsOf(text);
        await applyToAnki(client, [{ kind: "push-add", card: pushed }], vaultMedia, ankiOptions);
        const ankiName = ankiNameForVaultFile("img/pic.png");
        expect(fake.media.has(ankiName)).toBe(true);

        // The back is edited in Anki; the note comes back with Anki's name for the picture
        const [stored] = [...fake.notes.values()];
        stored.fields.Back = "new back";
        const lookup = ankiMediaLookup(["img/pic.png", "Notes/a.md"]);
        const [noteView] = await readAnkiNotes(client, ["Spanish"], {
            ...ankiOptions,
            ankiMediaToVault: lookup,
        });
        const fetched: string[] = [];
        const result = await applyToNotes(
            host,
            [{ kind: "pull-update", card: pushed, note: noteView }],
            {
                ...options,
                ankiMediaToVault: lookup,
                retrieveMedia: async (name: string) => {
                    fetched.push(name);
                    return null;
                },
            },
        );
        expect(result.failed).toEqual([]);
        expect(fetched).toEqual([]);
        expect([...host.binaries.keys()]).toEqual(["img/pic.png"]);
        expect(host.texts.get(PATH)).toBe(text.replace("old back", "new back"));

        // The next push names the picture the same way
        const [again] = await cardsOf(host.texts.get(PATH) ?? "");
        await applyToAnki(
            client,
            [
                {
                    kind: "push-update",
                    card: again,
                    noteId: stored.noteId,
                    noteMod: stored.mod,
                },
            ],
            vaultMedia,
            ankiOptions,
        );
        expect([...fake.media.keys()]).toEqual([ankiName]);
        expect(fake.notes.get(stored.noteId)?.fields.Front).toContain(ankiName);
    });

    test("a pulled file whose name is taken by another file is saved under a new name, and the card names that", async () => {
        const host = new FakeHost();
        host.binaries.set("Flashcards/Imported/attachments/pic.png", new Uint8Array([9]));
        const result = await applyToNotes(
            host,
            [
                {
                    kind: "pull-add",
                    guid: "p1",
                    note: view({
                        fsId: null,
                        fieldsMarkdown: { front: "foto", back: "![[pic.png]]" },
                        fieldsHtml: { front: "foto", back: '<img src="pic.png">' },
                    }),
                },
            ],
            {
                ...options,
                retrieveMedia: async () => new Uint8Array([1]),
                deckMap: await mapOf(host, ["Spanish"]),
            },
        );
        expect(result.failed).toEqual([]);
        expect(host.binaries.get("Flashcards/Imported/attachments/pic 2.png")).toEqual(
            new Uint8Array([1]),
        );
        expect(host.texts.get("Flashcards/Imported/Spanish/Spanish.md")).toContain(
            "![[pic 2.png]]",
        );
    });

    test("a pulled file that cannot be downloaded fails the action and writes no card", async () => {
        const cards = await cardsOf(FILE);
        const host = hostWith(FILE);
        const action: SyncAction = {
            kind: "pull-update",
            card: cards[1],
            note: view({
                fsId: "g2",
                fieldsMarkdown: { front: "perro", back: "![[pic.png]]" },
                fieldsHtml: { front: "perro", back: '<img src="pic.png">' },
            }),
        };
        const result = await applyToNotes(host, [action], {
            ...options,
            retrieveMedia: async () => {
                throw new Error("Anki closed");
            },
        });
        expect(result.failed).toEqual([
            { action, error: expect.stringContaining("pic.png") as string },
        ]);
        expect(host.texts.get(PATH)).toBe(FILE);
    });

    test("pull-add appends to the deck note as the importer does, and leaves its tag line alone", async () => {
        const host = new FakeHost();
        const deckNote = "Flashcards/Imported/Spanish/Spanish.md";
        host.texts.set(deckNote, "#flashcards/Spanish #old\n\nuno::one\n<!--anki:u-->\n");
        const action: SyncAction = {
            kind: "pull-add",
            guid: "fs-pulled",
            note: view({
                fsId: null,
                noteId: 5,
                mod: 9,
                tags: ["newtag"],
                fieldsMarkdown: { front: "dos", back: "two" },
            }),
        };
        // The note holds a guid of the deck, so the map makes it the deck's and stamps it
        const deckMap = await mapOf(host, ["Spanish"], { evidence: new Map([["u", ["Spanish"]]]) });
        const result = await applyToNotes(host, [action], { ...options, now: 4242, deckMap });
        expect(result.done).toEqual([action]);
        const guid = result.records[0].guid;
        expect(guid).toBe("fs-pulled");
        expect(host.texts.get(deckNote)).toBe(
            `#flashcards/Spanish #old\n<!--anki-deck:Spanish-->\n\nuno::one\n<!--anki:u-->\n\ndos\n?\ntwo\n${formatGuidComment(guid)}\n`,
        );
        // The stamp and the card in one write
        expect(host.log).toEqual([`process ${deckNote}`]);
        expect(result.stamped).toEqual([deckNote]);
        expect(result.records).toEqual([
            {
                guid,
                noteId: 5,
                ankiMod: 9,
                obsidianHash: cardHash("dos", "two"),
                ankiMarkdownHash: cardHash("dos", "two"),
                recheck: true,
                path: deckNote,
                linkedAt: 4242,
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
                    guid: "v1",
                    note: view({
                        fsId: null,
                        noteId: 1,
                        deck: "Spanish::Verbs",
                        fieldsMarkdown: { front: "ir", back: "to go" },
                    }),
                },
                {
                    kind: "pull-add",
                    guid: "v2",
                    note: view({
                        fsId: null,
                        noteId: 2,
                        deck: "Spanish::Verbs",
                        fieldsMarkdown: { front: "ser", back: "to be" },
                    }),
                },
            ],
            { ...options, deckMap: await mapOf(host, ["Spanish::Verbs"]) },
        );
        expect(result.failed).toEqual([]);
        const text = host.texts.get("Flashcards/Imported/Spanish/Verbs/Verbs.md");
        expect(text).toBe(
            "#flashcards/Spanish/Verbs\n<!--anki-deck:Spanish%3A%3AVerbs-->\n\nir\n?\nto go\n<!--anki:v1-->\n\nser\n?\nto be\n<!--anki:v2-->\n",
        );
        expect(result.records.map((r) => r.noteId)).toEqual([1, 2]);
    });

    test("pull-add without a deck map, or for a deck the map holds, fails and writes nothing", async () => {
        const host = new FakeHost();
        const older = "#flashcards/C\n\nq::a\n<!--anki:g1-->\n";
        host.texts.set("Flashcards/Imported/C-/C-.md", older);
        const action: SyncAction = {
            kind: "pull-add",
            guid: "v1",
            note: view({ fsId: null, noteId: 1, deck: "C?" }),
        };
        const none = await applyToNotes(host, [action], options);
        expect(none.failed).toEqual([
            { action, error: expect.stringContaining("deck map") as string },
        ]);
        // Two decks share the older note's path and no guid tells which: both are held
        const deckMap = await mapOf(host, ["C#", "C?"]);
        expect(deckMap.decks.get("C?")?.status).toBe("held");
        const held = await applyToNotes(host, [action], { ...options, deckMap });
        expect(held.failed).toEqual([
            { action, error: expect.stringContaining("by hand") as string },
        ]);
        expect(host.log).toEqual([]);
        expect(host.texts.get("Flashcards/Imported/C-/C-.md")).toBe(older);
    });

    test("pull-add into a new note whose path has a file already fails and writes nothing into the file", async () => {
        const host = new FakeHost();
        const deckMap = await mapOf(host, ["French"]);
        const path = "Flashcards/Imported/French/French.md";
        expect(deckMap.decks.get("French")?.path).toBe(path);
        host.texts.set(path, "My own notes\n");
        const action: SyncAction = {
            kind: "pull-add",
            guid: "v1",
            note: view({ fsId: null, noteId: 1, deck: "French" }),
        };
        const result = await applyToNotes(host, [action], { ...options, deckMap });
        expect(result.failed).toEqual([{ action, error: expect.stringContaining(path) as string }]);
        expect(host.texts.get(path)).toBe("My own notes\n");
    });

    test("a deck line with no card to pull is written alone, only when it changes the note", async () => {
        const host = new FakeHost();
        const path = "Flashcards/Imported/Spanish/Spanish.md";
        host.texts.set(path, "#flashcards/Spanish\n\nuno::one\n<!--anki:u-->\n");
        const deckMap = await mapOf(host, ["Spanish"], { evidence: new Map([["u", ["Spanish"]]]) });
        const result = await applyToNotes(host, [], { ...options, deckMap });
        expect(result.stamped).toEqual([path]);
        expect(host.texts.get(path)).toBe(
            `#flashcards/Spanish\n${formatDeckLine({ kind: "owner", deck: "Spanish" })}\n\nuno::one\n<!--anki:u-->\n`,
        );
        host.log.length = 0;
        expect((await applyToNotes(host, [], { ...options, deckMap })).stamped).toEqual([]);
        expect(host.log).toEqual([]);
    });

    test("guidCardsOf reads a note's guid cards as the collector reads them", () => {
        expect(guidCardsOf(FILE, settings)).toEqual([
            { guid: "g1", kind: "basic", front: "hola", back: "hello" },
            { guid: "g2", kind: "basic", front: "perro", back: "dog" },
        ]);
    });

    describe("pull-add: decks whose names make the same note name", () => {
        const pull = (deck: string, guid: string, noteId: number): SyncAction => ({
            kind: "pull-add",
            guid,
            note: view({
                fsId: null,
                noteId,
                deck,
                fieldsMarkdown: { front: `front ${guid}`, back: `back ${guid}` },
            }),
        });
        const decks = ["C#", "C?"];

        test("C? is pulled into a note and a tag of its own and the note of C# is untouched", async () => {
            const host = new FakeHost();
            const own = "#flashcards/C\n<!--anki-deck:C#-->\n\nold\n?\ncard\n<!--anki:old1-->\n";
            host.texts.set("Flashcards/Imported/C-/C-.md", own);
            const result = await applyToNotes(host, [pull("C?", "v1", 1)], {
                ...options,
                deckMap: await mapOf(host, decks),
            });
            expect(result.failed).toEqual([]);
            expect(host.texts.get("Flashcards/Imported/C-/C-.md")).toBe(own);
            const other = [...host.texts].find(([path]) => path !== "Flashcards/Imported/C-/C-.md");
            expect(other?.[0]).toBe("Flashcards/Imported/C- 2/C- 2.md");
            expect(other?.[1]).toBe(
                "#flashcards/C-2\n<!--anki-deck:C%3F-->\n\nfront v1\n?\nback v1\n<!--anki:v1-->\n",
            );
            expect(result.records[0].path).toBe("Flashcards/Imported/C- 2/C- 2.md");
        });

        test("adding another colliding deck changes no other deck's path or tag", async () => {
            const host = new FakeHost();
            const c1 = "#flashcards/C\n<!--anki-deck:C%23-->\n\nq\n?\na\n<!--anki:g1-->\n";
            const c2 = "#flashcards/C-2\n<!--anki-deck:C%3F-->\n\nq\n?\nb\n<!--anki:g2-->\n";
            host.texts.set("Flashcards/Imported/C-/C-.md", c1);
            host.texts.set("Flashcards/Imported/C- 2/C- 2.md", c2);
            const before = await mapOf(host, decks);
            for (const extra of ["C*", "C!", "C"]) {
                const after = await mapOf(host, [extra, ...decks]);
                for (const deck of decks)
                    expect(after.decks.get(deck)).toEqual(before.decks.get(deck));
                expect(after.decks.get(extra)?.path).not.toBe(before.decks.get("C#")?.path);
                expect(after.decks.get(extra)?.path).not.toBe(before.decks.get("C?")?.path);
            }
            const result = await applyToNotes(host, [pull("C*", "v9", 9)], {
                ...options,
                deckMap: await mapOf(host, ["C*", ...decks]),
            });
            expect(result.failed).toEqual([]);
            expect(host.texts.get("Flashcards/Imported/C-/C-.md")).toBe(c1);
            expect(host.texts.get("Flashcards/Imported/C- 2/C- 2.md")).toBe(c2);
            const made = host.texts.get("Flashcards/Imported/C- 3/C- 3.md");
            expect(made?.split("\n")[0]).toBe("#flashcards/C-3");
        });

        test("an older note imported for C? stays C?'s when C# appears, by its guids", async () => {
            const host = new FakeHost();
            const older = "#flashcards/C\n\nq\n?\na\n<!--anki:g1-->\n";
            host.texts.set("Flashcards/Imported/C-/C-.md", older);
            const deckMap = await mapOf(host, decks, { evidence: new Map([["g1", ["C?"]]]) });
            expect(deckMap.decks.get("C?")?.path).toBe("Flashcards/Imported/C-/C-.md");
            expect(deckMap.decks.get("C#")?.path).toBe("Flashcards/Imported/C- 2/C- 2.md");
            expect(deckMap.decks.get("C?")?.tag).toBe("#flashcards/C");
            // A pull for C? joins its note, and the note is marked as C?'s (a guid in it proves it)
            await applyToNotes(host, [pull("C?", "v1", 1)], { ...options, deckMap });
            expect(host.texts.get("Flashcards/Imported/C-/C-.md")).toContain(
                "<!--anki-deck:C%3F-->",
            );
        });

        test("an older note holding the guids of a renamed deck holds C?: nothing is pulled into it or a new note", async () => {
            const host = new FakeHost();
            const older = "#flashcards/C\n\nq\n?\na\n<!--anki:g1-->\n";
            host.texts.set("Flashcards/Imported/C-/C-.md", older);
            // C# was renamed Csharp in Anki: its guid is there, not in C?
            const deckMap = await mapOf(host, ["C?", "Csharp"], {
                evidence: new Map([["g1", ["Csharp"]]]),
            });
            const result = await applyToNotes(host, [pull("C?", "v1", 1)], { ...options, deckMap });
            expect(result.done).toEqual([]);
            expect(host.texts.get("Flashcards/Imported/C-/C-.md")).toBe(older);
            expect(host.texts.size).toBe(1);
        });

        test("a new deck takes no tag that a hand-made deck of the vault has", async () => {
            const host = new FakeHost();
            await applyToNotes(host, [pull("C#", "v1", 1), pull("C?", "v2", 2)], {
                ...options,
                deckMap: await mapOf(host, decks, { vaultTags: ["#flashcards/C-2"] }),
            });
            expect(host.texts.get("Flashcards/Imported/C-/C-.md")?.split("\n")[0]).toBe(
                "#flashcards/C",
            );
            expect(host.texts.get("Flashcards/Imported/C- 2/C- 2.md")?.split("\n")[0]).toBe(
                "#flashcards/C-3",
            );
        });

        test("a child deck pulled while its parent has a note is tagged under the parent's tag", async () => {
            const host = new FakeHost();
            host.texts.set(
                "Flashcards/Imported/Spanish/Spanish.md",
                "#flashcards/Spanish\n<!--anki-deck:Spanish-->\n\nq\n?\na\n<!--anki:g1-->\n",
            );
            await applyToNotes(host, [pull("Spanish::Verbs", "v1", 1)], {
                ...options,
                deckMap: await mapOf(host, ["Spanish", "Spanish::Verbs"]),
            });
            expect(
                host.texts.get("Flashcards/Imported/Spanish/Verbs/Verbs.md")?.split("\n")[0],
            ).toBe("#flashcards/Spanish/Verbs");
        });

        test("a deck that collides with nothing keeps its plain path and tag", async () => {
            const host = new FakeHost();
            host.texts.set(
                "Flashcards/Imported/Spanish/Spanish.md",
                "#flashcards/Spanish\n\nold\n?\ncard\n<!--anki:old1-->\n",
            );
            const result = await applyToNotes(
                host,
                [pull("Spanish", "v1", 1), pull("French", "v2", 2)],
                {
                    ...options,
                    deckMap: await mapOf(host, ["Spanish", "French"], {
                        evidence: new Map([["old1", ["Spanish"]]]),
                    }),
                },
            );
            expect(result.failed).toEqual([]);
            expect(host.texts.get("Flashcards/Imported/Spanish/Spanish.md")).toContain(
                "<!--anki:v1-->",
            );
            expect(host.texts.get("Flashcards/Imported/French/French.md")?.split("\n")[0]).toBe(
                "#flashcards/French",
            );
        });

        test("an older note without a deck line and without guids is no deck's: the deck gets a note of its own", async () => {
            const host = new FakeHost();
            host.texts.set("Flashcards/Imported/C-/C-.md", "#flashcards/C\n\nNotes of mine\n");
            const result = await applyToNotes(host, [pull("C#", "v1", 1)], {
                ...options,
                deckMap: await mapOf(host, decks),
            });
            expect(result.failed).toEqual([]);
            expect(host.texts.get("Flashcards/Imported/C-/C-.md")).toBe(
                "#flashcards/C\n\nNotes of mine\n",
            );
            expect(host.texts.get("Flashcards/Imported/C- 2/C- 2.md")).toContain("<!--anki:v1-->");
        });
    });

    test("pull-add with no guid fails: guids are assigned first", async () => {
        const host = new FakeHost();
        const action: SyncAction = { kind: "pull-add", note: view({ fsId: null }) };
        const result = await applyToNotes(host, [action], options);
        expect(result.failed).toEqual([
            { action, error: expect.stringContaining("guid") as string },
        ]);
        expect(host.texts.size).toBe(0);
    });

    test("pull-add of an empty note fails", async () => {
        const host = new FakeHost();
        const action: SyncAction = {
            kind: "pull-add",
            guid: "fs-pulled",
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
                { kind: "push-update", card: cards[0], noteId: 1, noteMod: 1 },
                { kind: "move-back", noteId: 1, deck: "Spanish" },
                { kind: "relink", card: cards[0], note: view() },
                { kind: "match-imported", card: cards[0], noteId: 1 },
                { kind: "conflict", card: cards[0], note: view() },
                { kind: "gone-in-obsidian", record, noteMod: record.ankiMod },
                { kind: "gone-in-anki", card: cards[0] },
                { kind: "unlinked", reason: "needs-linking", card: cards[0] },
            ],
            options,
        );
        expect(result).toEqual({ done: [], failed: [], records: [], stamped: [], stampFailed: [] });
        expect(host.log).toEqual([]);
    });
});
