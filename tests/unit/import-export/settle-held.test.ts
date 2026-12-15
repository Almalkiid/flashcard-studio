/**
 * @jest-environment node
 */
import { importNotes, ImportOptions, NO_MEDIA } from "src/import-export/anki-importer";
import { AnkiNote } from "src/import-export/anki-types";
import { heldLabel, heldNotes, settleHeld } from "src/import-export/settle-held";

import { FakeHost } from "./helpers/fake-host";
import { simpleHtmlToMarkdown } from "./helpers/simple-html-to-markdown";

const options: ImportOptions = {
    targetFolder: "Flashcards/Imported",
    basicStyle: "multi",
    keepTags: true,
};
const ankiNote = (guid: string, deck: string, front: string): AnkiNote => ({
    guid,
    deck,
    kind: "basic",
    noteTypeName: "Basic",
    fieldNames: ["Front", "Back"],
    fields: [front, "answer"],
    tags: [],
});
const context = (host: FakeHost) => ({
    host,
    htmlToMarkdown: simpleHtmlToMarkdown,
    flashcardTag: "#flashcards",
});
const OLD = "Flashcards/Imported/C-/C-.md";
const oldNote = (host: FakeHost): void => {
    host.texts.set(OLD, "#flashcards/C\n\nQ\n?\nA\n<!--anki:old-->\n");
};

describe("settling a held deck in the import dialog", () => {
    test("choosing a deck in the import dialog writes its line", async () => {
        const host = new FakeHost();
        oldNote(host);
        const before = host.texts.get(OLD) ?? "";
        const first = await importNotes(
            [ankiNote("g1", "C#", "one")],
            NO_MEDIA,
            options,
            context(host),
        );
        expect(first.held.map((held) => held.deck)).toEqual(["C#"]);

        const [note] = await heldNotes(host, first.held, "#flashcards");
        expect(note.path).toBe(OLD);
        expect(note.options.map((option) => option.choice)).toEqual([
            "this-deck:C#",
            "mixed",
            "none",
        ]);
        await settleHeld(host, note, "this-deck:C#");

        const after = host.texts.get(OLD) ?? "";
        expect(after.split("\n")[1]).toBe("<!--anki-deck:C%23-->");
        expect(after.split("\n").filter((_, i) => i !== 1)).toEqual(before.split("\n"));
    });

    test("a deck renamed in Anki: the older note's evidence deck is offered too, and choosing it writes its line", async () => {
        const host = new FakeHost();
        const spanish = "Flashcards/Imported/Spanish/Spanish.md";
        host.texts.set(
            spanish,
            "#flashcards/Spanish\n\nhola\n?\nhello\n<!--anki:s1-->\n\nadios\n?\nbye\n<!--anki:s2-->\n",
        );
        // Spanish renamed Español in Anki: the package has the note's cards under the new name, and one new card
        const first = await importNotes(
            [
                ankiNote("s1", "Español", "hola"),
                ankiNote("s2", "Español", "adios"),
                ankiNote("s3", "Español", "gracias"),
            ],
            NO_MEDIA,
            options,
            context(host),
        );
        expect(first.held).toMatchObject([
            { deck: "Español", notePath: spanish, reason: "other-deck" },
        ]);

        const [note] = await heldNotes(host, first.held, "#flashcards");
        expect(note.path).toBe(spanish);
        expect(note.options.map((option) => option.choice)).toEqual([
            "this-deck:Español",
            "mixed",
            "none",
        ]);
        await settleHeld(host, note, "this-deck:Español");
        expect(host.texts.get(spanish)?.split("\n")[1]).toBe("<!--anki-deck:Espa%C3%B1ol-->");
    });

    test("an evidence deck another note owns is offered only as an extra note", async () => {
        const host = new FakeHost();
        const spanish = "Flashcards/Imported/Spanish/Spanish.md";
        host.texts.set(spanish, "#flashcards/Spanish\n\nhola\n?\nhello\n<!--anki:s1-->\n");
        host.texts.set(
            "Elsewhere/Espanol.md",
            "#flashcards/Espanol\n<!--anki-deck:Espa%C3%B1ol-->\n\nsi\n?\nyes\n<!--anki:e1-->\n",
        );
        // The note's card is in Español, which a note owns; the package also has a deck at the note's own path
        const first = await importNotes(
            [ankiNote("s1", "Español", "hola"), ankiNote("n1", "Spanish", "nuevo")],
            NO_MEDIA,
            options,
            context(host),
        );
        expect(first.held).toMatchObject([{ deck: "Spanish", notePath: spanish }]);
        const [note] = await heldNotes(host, first.held, "#flashcards");
        expect(note.options.map((option) => option.choice)).toEqual([
            "this-deck:Spanish",
            "extra:Español",
            "mixed",
            "none",
        ]);
    });

    test("then re-running the import imports that deck's cards, once", async () => {
        const host = new FakeHost();
        oldNote(host);
        const notes = [ankiNote("g1", "C#", "one"), ankiNote("g2", "C#", "two")];
        const first = await importNotes(notes, NO_MEDIA, options, context(host));
        const [note] = await heldNotes(host, first.held, "#flashcards");
        await settleHeld(host, note, "this-deck:C#");

        const second = await importNotes(notes, NO_MEDIA, options, context(host));
        expect(second).toMatchObject({ cards: 2, held: [] });
        const text = host.texts.get(OLD) ?? "";
        expect(text).toContain("one");
        expect(text).toContain("two");
        const third = await importNotes(notes, NO_MEDIA, options, context(host));
        expect(third).toMatchObject({ cards: 0, duplicates: 2 });
        expect((host.texts.get(OLD) ?? "").match(/one\n\?/g)).toHaveLength(1);
    });

    test("a deck that has an owner line elsewhere is offered as an extra note, not as a second owner", async () => {
        const host = new FakeHost();
        oldNote(host);
        host.texts.set(
            "Flashcards/Imported/Owner/Owner.md",
            "#flashcards/Owner\n<!--anki-deck:C%23-->\n\nQ\n?\nA\n<!--anki:own-->\n",
        );
        const [note] = await heldNotes(
            host,
            [{ deck: "C#", notePath: OLD, reason: "owner-has-note", candidates: ["C#"] }],
            "#flashcards",
        );
        expect(note.options.map((option) => option.choice)).toEqual(["extra:C#", "mixed", "none"]);
        await settleHeld(host, note, "extra:C#");
        expect((host.texts.get(OLD) ?? "").split("\n")[1]).toBe("<!--anki-deck-extra:C%23-->");
    });

    test("a note whose line 1 is not a tag line has every choice disabled and is not written", async () => {
        const host = new FakeHost();
        const text = "---\ntitle: x\n---\n\nQ\n?\nA\n<!--anki:old-->\n";
        host.texts.set(OLD, text);
        const [note] = await heldNotes(
            host,
            [{ deck: "C#", notePath: OLD, reason: "no-evidence", candidates: ["C#"] }],
            "#flashcards",
        );
        expect(note.options.every((option) => option.disabled === "no-tag-line")).toBe(true);
        await expect(settleHeld(host, note, "none")).rejects.toThrow(/tag line/);
        expect(host.texts.get(OLD)).toBe(text);
    });

    test("writes nothing when line 2 changed since the dialog listed the note", async () => {
        const host = new FakeHost();
        oldNote(host);
        const [note] = await heldNotes(
            host,
            [{ deck: "C#", notePath: OLD, reason: "no-evidence", candidates: ["C#"] }],
            "#flashcards",
        );
        const edited = (host.texts.get(OLD) ?? "").replace("\n\n", "\n<!--anki-deck-none-->\n\n");
        host.texts.set(OLD, edited);
        await expect(settleHeld(host, note, "this-deck:C#")).rejects.toThrow();
        expect(host.texts.get(OLD)).toBe(edited);
    });

    test("a held deck with no note to settle, or a file in the way, has no choices", async () => {
        const host = new FakeHost();
        const notes = await heldNotes(
            host,
            [
                { deck: "A", notePath: "", reason: "held-by-other", candidates: ["A"] },
                {
                    deck: "B",
                    notePath: OLD,
                    reason: "other-deck",
                    candidates: ["B"],
                    collision: true,
                },
            ],
            "#flashcards",
        );
        expect(notes).toEqual([]);
    });

    test("a held entry whose reason is owner-has-note offers only extra, though no owner line shows it", async () => {
        const host = new FakeHost();
        // An older note owned through its cards' decks: frontmatter, never stamped with a deck line
        host.texts.set(
            "Flashcards/Imported/Owner/Owner.md",
            "---\ntitle: x\n---\n\nQ\n?\nA\n<!--anki:own-->\n",
        );
        oldNote(host);
        const [note] = await heldNotes(
            host,
            [{ deck: "C#", notePath: OLD, reason: "owner-has-note", candidates: ["C#"] }],
            "#flashcards",
        );
        expect(note.options.map((option) => option.choice)).toEqual(["extra:C#", "mixed", "none"]);
    });

    test("the dialog's option labels are the sync panel's button labels", () => {
        expect(heldLabel("this-deck:Biology")).toBe("This note is Biology's");
        expect(heldLabel("extra:Biology")).toBe("Extra note of Biology");
        expect(heldLabel("mixed")).toBe("Keep as mixed");
        expect(heldLabel("none")).toBe("Not an Anki deck's note");
    });
});
