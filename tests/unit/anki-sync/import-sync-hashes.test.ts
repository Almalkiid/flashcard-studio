/**
 * Whether a card an Anki import wrote hashes as the sync reads the same Anki note (spec "Tests" 5, Review Focus 1). In
 * the plugin both sides convert with Obsidian's `htmlToMarkdown` (the import dialog passes it in; the sync uses it by
 * default) through the same `fieldToMarkdown`, and the importer's conversion is the one 0.26 shipped (card-builder,
 * anki-cloze and field-to-markdown convert the same since 0.26.0). So the converter here is a deterministic stand-in
 * and what is pinned is what lies around it: the card the importer builds and the parser reads back, and the media
 * names each side gives. A card that does not match goes to the bulk entry on its note's first sync, not stamped.
 */
import { AnkiConnect } from "src/anki-sync/anki-connect";
import { ankiMediaLookup, readAnkiNotes } from "src/anki-sync/apply-anki";
import { guidCardsOf } from "src/anki-sync/apply-notes";
import { cardHash, looseFrontKey, looseHash } from "src/anki-sync/card-text";
import { DEFAULT_SETTINGS, StudioSettings } from "src/data/settings-model";
import { CURLY_CLOZE_PATTERN } from "src/import-export/anki-cloze";
import { importNotes, MediaSource, NO_MEDIA } from "src/import-export/anki-importer";
import { AnkiNote, NoteKind } from "src/import-export/anki-types";

import { FakeHost } from "../import-export/helpers/fake-host";
import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";
import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeAnki } from "./fake-anki";

const settings: StudioSettings = {
    ...DEFAULT_SETTINGS,
    // What the import dialog asks the user to add when a package has clozes
    clozePatterns: [...DEFAULT_SETTINGS.clozePatterns, CURLY_CLOZE_PATTERN],
};

beforeAll(() => {
    unitTestSetupStandardDataStoreAlgorithm(settings);
});

const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

/** The card the importer writes for one Anki note, and the same note as the sync reads it: equal hashes or not. */
async function bothSides(
    kind: NoteKind,
    fields: [string, string],
    media: MediaSource = NO_MEDIA,
    vault: Record<string, Uint8Array> = {},
): Promise<{
    imported: { front: string; back: string };
    synced: { front: string; back: string };
    same: boolean;
    matches: boolean;
}> {
    const host = new FakeHost();
    for (const [path, data] of Object.entries(vault)) host.binaries.set(path, data);
    const note: AnkiNote = {
        guid: "g1",
        deck: "Geo",
        kind,
        noteTypeName: kind === "cloze" ? "Cloze" : "Basic",
        fieldNames: kind === "cloze" ? ["Text", "Back Extra"] : ["Front", "Back"],
        fields: [...fields],
        tags: [],
    };
    await importNotes(
        [note],
        media,
        { targetFolder: "Flashcards/Imported", basicStyle: "multi", keepTags: true },
        { host, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" },
    );
    const [card] = guidCardsOf(host.texts.get("Flashcards/Imported/Geo/Geo.md") ?? "", settings);

    const fake = new FakeAnki();
    fake.addFakeNote({
        deck: "Geo",
        modelName: note.noteTypeName,
        fields: Object.fromEntries(note.fieldNames.map((name, at) => [name, fields[at]])),
    });
    const [view] = await readAnkiNotes(
        new AnkiConnect("http://127.0.0.1:8765", fake.request),
        ["Geo"],
        {
            htmlToMarkdown: simpleHtmlToMarkdown,
            ankiMediaToVault: ankiMediaLookup([...host.texts.keys(), ...host.binaries.keys()]),
        },
    );
    const synced = view.fieldsMarkdown;
    return {
        imported: { front: card.front, back: card.back },
        synced,
        same:
            cardHash(card.front, "") === cardHash(synced.front, "") &&
            cardHash(card.front, card.back) === cardHash(synced.front, synced.back),
        // The loose key (R22 tier 2): text evidence and a listing, never a link (the stored hashes are `same`'s)
        matches:
            looseFrontKey(card.front) === looseFrontKey(synced.front) &&
            looseHash(card.front, card.back) === looseHash(synced.front, synced.back),
    };
}

describe("a 0.26-imported card and the same Anki note read by the sync", () => {
    test("basic card with formatting and line breaks: same hashes", async () => {
        const found = await bothSides("basic", [
            "<b>Capital</b> of <i>France</i>?",
            "Paris<br>on the Seine",
        ]);
        expect(found.same).toBe(true);
    });

    test("basic card with an image: same hashes (both embed the file by its name)", async () => {
        const found = await bothSides("basic", ['Flag? <img src="flag.png">', "France"], {
            mediaNames: ["flag.png"],
            readMedia: () => PNG,
        });
        expect(found.imported.front).toContain("![[flag.png]]");
        expect(found.same).toBe(true);
    });

    test("cloze with two deletions, a hint and a back extra: same hashes", async () => {
        const found = await bothSides("cloze", [
            "{{c1::Paris}} is the capital of {{c2::France::country}}",
            "<i>Europe</i>",
        ]);
        expect(found.imported.front).toBe(
            "{{c1::Paris}} is the capital of {{c2::France::country}}",
        );
        expect(found.same).toBe(true);
    });

    test("cloze with an image in the text: same hashes", async () => {
        const found = await bothSides("cloze", ['{{c1::Paris}} <img src="map.png">', ""], {
            mediaNames: ["map.png"],
            readMedia: () => PNG,
        });
        expect(found.same).toBe(true);
    });

    // Where the texts differ: the importer's own adjustments to the file name or the card text. The stored hashes
    // (`cardHash`, each side its own) still differ and decide links; the loose key (R22 tier 2) agrees, so the note is
    // owned by its text and the card is listed for the user to link

    test("an image whose name a different vault file has: the importer writes it under another name; the loose key matches (listed to link, never linked)", async () => {
        const found = await bothSides(
            "basic",
            ['Flag? <img src="flag.png">', "France"],
            { mediaNames: ["flag.png"], readMedia: () => PNG },
            { "Flashcards/Imported/attachments/flag.png": new Uint8Array([9, 9]) },
        );
        expect(found.imported.front).toContain("![[flag 2.png]]");
        expect(found.synced.front).toContain("![[flag.png]]");
        expect(found.same).toBe(false);
        expect(found.matches).toBe(true);
    });

    test("an image referred to percent-encoded: the importer names the package's file, the sync the reference; the loose key matches (listed to link, never linked)", async () => {
        const found = await bothSides("basic", ['Flag? <img src="my%20flag.png">', "France"], {
            mediaNames: ["my flag.png"],
            readMedia: () => PNG,
        });
        expect(found.imported.front).toContain("![[my flag.png]]");
        expect(found.same).toBe(false);
        expect(found.matches).toBe(true);
    });

    test("a card text with the card separator in it: the importer protects it; the loose key matches (listed to link, never linked)", async () => {
        const found = await bothSides("basic", ["a::b", "c"]);
        expect(found.imported.front).not.toBe(found.synced.front);
        expect(found.same).toBe(false);
        expect(found.matches).toBe(true);
    });
});
