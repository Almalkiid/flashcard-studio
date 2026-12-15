/**
 * @jest-environment node
 */
import type { SqlJsStatic } from "sql.js";

import { parse, parserOptionsFromSettings } from "src/cards/parse";
import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { ensureCurlyClozePattern } from "src/import-export/anki-cloze";
import {
    importNotes,
    ImportOptions,
    ImportResult,
    NO_MEDIA,
    sanitizeMediaName,
} from "src/import-export/anki-importer";
import { openAnkiPackage } from "src/import-export/anki-package-reader";
import { AnkiNote } from "src/import-export/anki-types";
import { findGuids } from "src/import-export/guid-comment";
import { loadSql } from "src/import-export/sql-loader";

import { AUDIO_BYTES, buildSyntheticApkg, IMAGE_BYTES } from "./helpers/build-apkg";
import { FakeHost } from "./helpers/fake-host";
import { simpleHtmlToMarkdown } from "./helpers/simple-html-to-markdown";

let SQL: SqlJsStatic;
let apkg: Uint8Array;

beforeAll(async () => {
    SQL = await loadSql();
    apkg = await buildSyntheticApkg(SQL);
});

const options: ImportOptions = {
    targetFolder: "Flashcards/Imported",
    basicStyle: "multi",
    keepTags: true,
};

async function runImport(
    host: FakeHost,
    overrides: Partial<ImportOptions> = {},
): Promise<ImportResult> {
    const pack = await openAnkiPackage(apkg, SQL);
    return importNotes(
        pack.notes,
        pack,
        { ...options, ...overrides },
        {
            host,
            htmlToMarkdown: simpleHtmlToMarkdown,
            flashcardTag: "#flashcards",
        },
    );
}

describe("importNotes of a package", () => {
    test("writes one note per deck in folders that follow the deck hierarchy, with tags and guids", async () => {
        const host = new FakeHost();
        const result = await runImport(host);

        expect(result).toMatchObject({
            cards: 6,
            decks: 2,
            mediaFiles: 2,
            duplicates: 0,
            skipped: 0,
            hasClozes: true,
            missingMedia: [],
        });
        expect(result.notePaths).toEqual([
            "Flashcards/Imported/Spanish/Spanish.md",
            "Flashcards/Imported/Spanish/Verbs/Verbs.md",
        ]);

        const spanish = host.texts.get("Flashcards/Imported/Spanish/Spanish.md");
        expect(spanish.split("\n")[0]).toBe("#flashcards/Spanish #greetings #week1");
        expect(spanish).toContain("hola\n?\n**hello**\n(a greeting)\n<!--anki:guid%2Dhola-->");
        expect(spanish).toContain("gracias\n??\nthanks\n<!--anki:guid%2Dgracias-->");
        expect(spanish).toContain(
            "What is this?\n![[cat.png]]\n?\nA cat ![[meow.mp3]]\n<!--anki:guid%2Dmedia-->",
        );

        const verbs = host.texts.get("Flashcards/Imported/Spanish/Verbs/Verbs.md");
        expect(verbs.split("\n")[0]).toBe("#flashcards/Spanish/Verbs #grammar/verbs");
        expect(verbs).toContain("Yo {{1;;hablo;;hablar}} y tu {{2;;hablas}}\n<br>\nPresent tense");
        expect(verbs).toContain("comer\n?\nto eat\n<br>\nYo como pan");
        expect(verbs).toContain("std:&#58;vector is a\n?\ncontainer");
    });

    test("writes the media into an attachments folder in the target folder", async () => {
        const host = new FakeHost();
        await runImport(host);
        expect(host.binaries.get("Flashcards/Imported/attachments/cat.png")).toEqual(IMAGE_BYTES);
        expect(host.binaries.get("Flashcards/Imported/attachments/meow.mp3")).toEqual(AUDIO_BYTES);
    });

    test("skips notes already imported, by guid, and imports only the new ones on a second run", async () => {
        const host = new FakeHost();
        await runImport(host);
        const before = new Map(host.texts);

        const again = await runImport(host);
        expect(again).toMatchObject({ cards: 0, decks: 0, duplicates: 6, mediaFiles: 0 });
        expect(host.texts).toEqual(before);
    });

    test("adds new notes to a deck's note that exists, and their tags to its tag line", async () => {
        const host = new FakeHost();
        const pack = await openAnkiPackage(apkg, SQL);
        const first = pack.notes.filter((note) => note.guid !== "guid-hola");
        const context = { host, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" };
        await importNotes(first, pack, options, context);
        const hola = pack.notes.find((note) => note.guid === "guid-hola");

        const result = await importNotes(pack.notes, pack, options, context);
        expect(result).toMatchObject({ cards: 1, duplicates: 5, decks: 1 });
        const spanish = host.texts.get("Flashcards/Imported/Spanish/Spanish.md");
        expect(spanish.split("\n")[0]).toBe("#flashcards/Spanish #greetings #week1");
        expect(findGuids(spanish)).toContain(hola.guid);
        expect(findGuids(spanish)).toHaveLength(3);
        expect(host.log.filter((entry) => entry.startsWith("process"))).toEqual([
            "process Flashcards/Imported/Spanish/Spanish.md",
        ]);
    });

    test("finds notes imported earlier anywhere in the target folder", async () => {
        const host = new FakeHost();
        host.texts.set(
            "Flashcards/Imported/Moved/elsewhere.md",
            "hola\n?\nhello\n<!--anki:guid-hola-->\n",
        );
        const result = await runImport(host);
        expect(result.duplicates).toBe(1);
        expect(result.cards).toBe(5);
    });

    test("keeps a media file that is already there, and renames one that differs", async () => {
        const host = new FakeHost();
        host.binaries.set("Flashcards/Imported/attachments/cat.png", IMAGE_BYTES);
        host.binaries.set("Flashcards/Imported/attachments/meow.mp3", new Uint8Array([1]));
        const result = await runImport(host);

        expect(result.mediaFiles).toBe(1);
        expect(host.binaries.get("Flashcards/Imported/attachments/meow 2.mp3")).toEqual(
            AUDIO_BYTES,
        );
        const spanish = host.texts.get("Flashcards/Imported/Spanish/Spanish.md");
        expect(spanish).toContain("![[cat.png]]");
        expect(spanish).toContain("![[meow 2.mp3]]");
    });

    test("writes basic notes on one line when asked, and leaves tags out when asked", async () => {
        const host = new FakeHost();
        await runImport(host, { basicStyle: "single", keepTags: false });
        const spanish = host.texts.get("Flashcards/Imported/Spanish/Spanish.md");
        expect(spanish.split("\n")[0]).toBe("#flashcards/Spanish");
        expect(spanish).toContain("gracias:::thanks\n");
        // A back with a line break does not fit on one line
        expect(spanish).toContain("hola\n?\n**hello**\n(a greeting)");
    });

    test("reports progress through every phase", async () => {
        const host = new FakeHost();
        const pack = await openAnkiPackage(apkg, SQL);
        const phases = new Set<string>();
        await importNotes(pack.notes, pack, options, {
            host,
            htmlToMarkdown: simpleHtmlToMarkdown,
            flashcardTag: "#flashcards",
            onProgress: (phase) => phases.add(phase),
        });
        expect([...phases]).toEqual(["media", "converting", "writing"]);
    });

    test("uses the tag from the settings for the tag line", async () => {
        const host = new FakeHost();
        const pack = await openAnkiPackage(apkg, SQL);
        await importNotes(pack.notes, pack, options, {
            host,
            htmlToMarkdown: simpleHtmlToMarkdown,
            flashcardTag: "#cards",
        });
        expect(host.texts.get("Flashcards/Imported/Spanish/Spanish.md")?.split("\n")[0]).toMatch(
            /^#cards\/Spanish/,
        );
    });
});

describe("importNotes edge cases", () => {
    const note = (fields: string[], overrides: Partial<AnkiNote> = {}): AnkiNote => ({
        guid: `g-${fields[0]}`,
        deck: "D",
        kind: "basic",
        noteTypeName: "Basic",
        fieldNames: ["Front", "Back"],
        fields,
        tags: [],
        ...overrides,
    });
    const context = (host: FakeHost) => ({
        host,
        htmlToMarkdown: simpleHtmlToMarkdown,
        flashcardTag: "#flashcards",
    });

    test("counts a note repeated in one batch once, and empty notes as skipped", async () => {
        const host = new FakeHost();
        const result = await importNotes(
            [note(["a", "b"]), note(["a", "b"]), note(["", "b"]), note(["c", ""], { guid: "x" })],
            NO_MEDIA,
            options,
            context(host),
        );
        expect(result).toMatchObject({ cards: 1, duplicates: 1, skipped: 2 });
    });

    test("reports media the package lacks, but not for a text file", async () => {
        const host = new FakeHost();
        const withImage = note(['<img src="gone.png">', "b"]);
        const missing = await importNotes(
            [withImage],
            { mediaNames: ["other.png"], readMedia: () => null },
            options,
            context(host),
        );
        expect(missing.missingMedia).toEqual(["gone.png"]);

        const unreadable = await importNotes(
            [note(['<img src="x.png">', "b"], { guid: "y" })],
            { mediaNames: ["x.png"], readMedia: () => null },
            options,
            context(new FakeHost()),
        );
        expect(unreadable.missingMedia).toEqual(["x.png"]);

        const textFile = await importNotes(
            [note(['<img src="local.png">', "b"], { guid: "z" })],
            NO_MEDIA,
            options,
            context(new FakeHost()),
        );
        expect(textFile.missingMedia).toEqual([]);
    });

    test("finds media by a percent-encoded reference and leaves web images alone", async () => {
        const host = new FakeHost();
        const result = await importNotes(
            [note(['<img src="my%20cat.png"> <img src="https://x.org/a.png">', "b"])],
            { mediaNames: ["my cat.png"], readMedia: () => IMAGE_BYTES },
            options,
            { ...context(host), htmlToMarkdown: simpleHtmlToMarkdown },
        );
        expect(result.mediaFiles).toBe(1);
        expect(host.binaries.has("Flashcards/Imported/attachments/my cat.png")).toBe(true);
        const text = host.texts.get("Flashcards/Imported/D/D.md");
        expect(text).toContain("![[my cat.png]]");
        expect(text).toContain("![](https://x.org/a.png)");
    });

    test("finds media given with a stray percent sign", async () => {
        const host = new FakeHost();
        const result = await importNotes(
            [note(['<img src="100%.png">', "b"])],
            { mediaNames: ["100%.png"], readMedia: () => IMAGE_BYTES },
            options,
            context(host),
        );
        expect(result.mediaFiles).toBe(1);
    });

    test("gives decks whose names make the same tag different tags, and a deck note made again its tag", async () => {
        const host = new FakeHost();
        const notes = ["C", "C++", "C#"].map((deck) => note([`about ${deck}`, "b"], { deck }));
        const result = await importNotes(notes, NO_MEDIA, options, context(host));
        expect(result.decks).toBe(3);
        const firstLine = (path: string) => host.texts.get(path)?.split("\n")[0];
        expect(firstLine("Flashcards/Imported/C/C.md")).toBe("#flashcards/C");
        expect(firstLine("Flashcards/Imported/C-/C-.md")).toBe("#flashcards/C-2");
        expect(firstLine("Flashcards/Imported/C++/C++.md")).toBe("#flashcards/C-3");

        // A deck note made again, while the other decks have nothing new, gets the tag it had
        host.texts.delete("Flashcards/Imported/C++/C++.md");
        await importNotes(notes, NO_MEDIA, options, context(host));
        expect(firstLine("Flashcards/Imported/C++/C++.md")).toBe("#flashcards/C-3");
    });

    test("does not give a new deck the tag of a deck that has a note from an earlier import", async () => {
        const host = new FakeHost();
        const firstLine = (path: string) => host.texts.get(path)?.split("\n")[0];
        const first = ["C", "C++"].map((deck) => note([`about ${deck}`, "b"], { deck }));
        await importNotes(first, NO_MEDIA, options, context(host));
        expect(firstLine("Flashcards/Imported/C++/C++.md")).toBe("#flashcards/C-2");

        // The collection again, with a new deck that comes before C++
        const result = await importNotes(
            [...first, note(["about C#", "b"], { deck: "C#" })],
            NO_MEDIA,
            options,
            context(host),
        );
        expect(result).toMatchObject({ cards: 1, decks: 1, duplicates: 2 });
        expect(firstLine("Flashcards/Imported/C/C.md")).toBe("#flashcards/C");
        expect(firstLine("Flashcards/Imported/C++/C++.md")).toBe("#flashcards/C-2");
        expect(firstLine("Flashcards/Imported/C-/C-.md")).toBe("#flashcards/C-3");
    });

    test("decks whose names make the same file name get a note each", async () => {
        const host = new FakeHost();
        const result = await importNotes(
            [note(["one", "a"], { deck: "C#" }), note(["two", "b"], { deck: "C?" })],
            NO_MEDIA,
            options,
            context(host),
        );
        expect(result.cards).toBe(2);
        expect(Array.from(new Set(result.notePaths)).sort()).toEqual([
            "Flashcards/Imported/C- 2/C- 2.md",
            "Flashcards/Imported/C-/C-.md",
        ]);
        expect(host.texts.get("Flashcards/Imported/C-/C-.md")).toContain("one");
        expect(host.texts.get("Flashcards/Imported/C- 2/C- 2.md")).toContain("two");
    });

    test("a later import does not take a deck tag a note in the vault has", async () => {
        const host = new FakeHost();
        await importNotes([note(["one", "a"], { deck: "C" })], NO_MEDIA, options, context(host));
        await importNotes([note(["two", "b"], { deck: "C++" })], NO_MEDIA, options, context(host));
        const firstLine = (path: string) => host.texts.get(path).split("\n")[0];
        expect(firstLine("Flashcards/Imported/C/C.md")).toBe("#flashcards/C");
        expect(firstLine("Flashcards/Imported/C++/C++.md")).toBe("#flashcards/C-2");
    });

    test.each([
        ["an end marker", "", "+++"],
        ["region markers", "+++", "+++"],
        ["different start and end markers", "<<<", ">>>"],
    ])("with %s set, the cards written read back as the same cards", async (_label, start, end) => {
        const host = new FakeHost();
        const cloze = note(["{{c1::one}} two", ""], { kind: "cloze", guid: "g-cloze" });
        const result = await importNotes(
            [note(["one", "a"]), note(["two", "b"]), cloze],
            NO_MEDIA,
            options,
            { ...context(host), markers: { start, end } },
        );
        expect(result.cards).toBe(3);
        const text = [...host.texts.values()][0];
        const settings = {
            ...DEFAULT_SETTINGS,
            clozePatterns: [...DEFAULT_SETTINGS.clozePatterns],
            multilineCardStartMarker: start,
            multilineCardEndMarker: end,
        };
        ensureCurlyClozePattern(settings);
        expect(parse(text, parserOptionsFromSettings(settings))).toHaveLength(3);
    });

    test("a later import of a deck with the same file name gets a note and a tag of its own", async () => {
        const host = new FakeHost();
        const first = await importNotes(
            [note(["one", "a"], { deck: "C#" })],
            NO_MEDIA,
            options,
            context(host),
        );
        const second = await importNotes(
            [note(["two", "b"], { deck: "C?" })],
            NO_MEDIA,
            options,
            context(host),
        );
        expect(first.notePaths).toEqual(["Flashcards/Imported/C-/C-.md"]);
        expect(second.notePaths).toEqual(["Flashcards/Imported/C- 2/C- 2.md"]);
        const firstLine = (path: string) => host.texts.get(path).split("\n")[0];
        expect(firstLine(first.notePaths[0])).toBe("#flashcards/C");
        expect(firstLine(second.notePaths[0])).toBe("#flashcards/C-2");
        expect(host.texts.get(first.notePaths[0])).not.toContain("two");
    });

    test("two decks of one import whose names differ only in case get a note each", async () => {
        const host = new FakeHost();
        const result = await importNotes(
            [note(["one", "a"], { deck: "cats" }), note(["two", "b"], { deck: "Cats" })],
            NO_MEDIA,
            options,
            context(host),
        );
        expect(result.notePaths.map((path) => path.toLowerCase()).sort()).toEqual([
            "flashcards/imported/cats 2/cats 2.md",
            "flashcards/imported/cats/cats.md",
        ]);
    });

    test("a deck renamed in Anki by case only still adds to its note", async () => {
        const host = new FakeHost();
        await importNotes(
            [note(["one", "a"], { deck: "Spanish" })],
            NO_MEDIA,
            options,
            context(host),
        );
        const again = await importNotes(
            [note(["two", "b"], { deck: "spanish" })],
            NO_MEDIA,
            options,
            context(host),
        );
        expect(again.notePaths).toEqual(["Flashcards/Imported/Spanish/Spanish.md"]);
        expect(host.texts.get("Flashcards/Imported/Spanish/Spanish.md")).toContain("two");
    });

    test("the same deck imported again adds to its note", async () => {
        const host = new FakeHost();
        await importNotes([note(["one", "a"], { deck: "C#" })], NO_MEDIA, options, context(host));
        const again = await importNotes(
            [note(["two", "b"], { deck: "C#" })],
            NO_MEDIA,
            options,
            context(host),
        );
        expect(again.notePaths).toEqual(["Flashcards/Imported/C-/C-.md"]);
        expect(host.texts.get("Flashcards/Imported/C-/C-.md")).toContain("two");
    });

    test("a deck tag on a note outside the target folder is not given again", async () => {
        const host = new FakeHost();
        host.texts.set("Elsewhere/C.md", "#flashcards/C\n\nQ::A\n");
        const result = await importNotes(
            [note(["one", "a"], { deck: "C" })],
            NO_MEDIA,
            options,
            context(host),
        );
        expect(host.texts.get(result.notePaths[0]).split("\n")[0]).toBe("#flashcards/C-2");
    });

    test("cards added to a note whose last card an end marker would extend are closed off from it", async () => {
        const host = new FakeHost();
        await importNotes([note(["one", "a"])], NO_MEDIA, options, context(host));
        const markers = { start: "", end: "+++" };
        const result = await importNotes(
            [note(["two", "b"]), note(["three", "c"])],
            NO_MEDIA,
            options,
            { ...context(host), markers },
        );
        expect(result).toMatchObject({ cards: 2, refusedDecks: [] });
        const settings = { ...DEFAULT_SETTINGS, multilineCardEndMarker: "+++" };
        const text = host.texts.get("Flashcards/Imported/D/D.md");
        expect(parse(text, parserOptionsFromSettings(settings))).toHaveLength(3);
    });

    test("a deck whose cards would not read back in its note is left out and said so", async () => {
        const host = new FakeHost();
        host.texts.set("Flashcards/Imported/D/D.md", "#flashcards/D\n\n```\nunclosed code\n");
        const result = await importNotes([note(["one", "a"])], NO_MEDIA, options, context(host));
        expect(result).toMatchObject({ cards: 0, decks: 0, refusedDecks: ["D"] });
        expect(host.texts.get("Flashcards/Imported/D/D.md")).toBe(
            "#flashcards/D\n\n```\nunclosed code\n",
        );
    });

    describe("a note an earlier version wrote, which does not name its deck", () => {
        const legacy = (host: FakeHost, path: string, tag: string, guid: string) =>
            host.texts.set(path, `${tag}\n\nQ\n?\nA\n<!--anki:${guid}-->\n`);

        test("a deck imported again adds to its note, which then names the deck", async () => {
            const host = new FakeHost();
            legacy(host, "Flashcards/Imported/C-/C-.md", "#flashcards/C", "g-one");
            const result = await importNotes(
                [note(["one", "a"], { deck: "C#" }), note(["two", "b"], { deck: "C#" })],
                NO_MEDIA,
                options,
                context(host),
            );
            expect(result.notePaths).toEqual(["Flashcards/Imported/C-/C-.md"]);
            const text = host.texts.get("Flashcards/Imported/C-/C-.md");
            expect(text).toContain("two");
            expect(text.split("\n")[1]).toBe("<!--anki-deck:C%23-->");
        });

        test("a deck with a new note and no guid in common is known by its tag", async () => {
            const host = new FakeHost();
            legacy(
                host,
                "Flashcards/Imported/Spanish- Verbs/Spanish- Verbs.md",
                "#flashcards/Spanish-Verbs",
                "old",
            );
            const result = await importNotes(
                [note(["new", "b"], { deck: "Spanish: Verbs" })],
                NO_MEDIA,
                options,
                context(host),
            );
            expect(result.notePaths).toEqual([
                "Flashcards/Imported/Spanish- Verbs/Spanish- Verbs.md",
            ]);
        });

        test("an older note at the deck's own path is its deck's, whatever tag it has, and is left unmarked", async () => {
            const host = new FakeHost();
            legacy(host, "Flashcards/Imported/C-/C-.md", "#flashcards/Other", "old");
            const result = await importNotes(
                [note(["new", "b"], { deck: "C#" })],
                NO_MEDIA,
                options,
                context(host),
            );
            expect(result.notePaths).toEqual(["Flashcards/Imported/C-/C-.md"]);
            const text = host.texts.get("Flashcards/Imported/C-/C-.md");
            expect(text.split("\n")[0]).toBe("#flashcards/Other");
            expect(text).not.toContain("anki-deck");
        });

        test("importing only the deck whose older note has a numbered tag adds to that note and keeps the tag", async () => {
            const host = new FakeHost();
            legacy(host, "Flashcards/Imported/C/C.md", "#flashcards/C", "c1");
            legacy(host, "Flashcards/Imported/C++/C++.md", "#flashcards/C-2", "p1");
            const result = await importNotes(
                [note(["p2", "b"], { deck: "C++" })],
                NO_MEDIA,
                options,
                context(host),
            );
            expect(result.notePaths).toEqual(["Flashcards/Imported/C++/C++.md"]);
            const text = host.texts.get("Flashcards/Imported/C++/C++.md");
            expect(text.split("\n")[0]).toBe("#flashcards/C-2");
            expect(text).toContain("p2");
            expect([...host.texts.keys()]).toHaveLength(2);
        });

        test("an older C# note, then C? alone, then C# again stay in one note, never marked by a guess", async () => {
            const host = new FakeHost();
            legacy(host, "Flashcards/Imported/C-/C-.md", "#flashcards/C", "old");
            const first = await importNotes(
                [note(["q1", "a"], { deck: "C?" })],
                NO_MEDIA,
                options,
                context(host),
            );
            const second = await importNotes(
                [note(["h1", "b"], { deck: "C#" })],
                NO_MEDIA,
                options,
                context(host),
            );
            expect([...first.notePaths, ...second.notePaths]).toEqual([
                "Flashcards/Imported/C-/C-.md",
                "Flashcards/Imported/C-/C-.md",
            ]);
            expect([...host.texts.keys()]).toEqual(["Flashcards/Imported/C-/C-.md"]);
            expect(host.texts.get("Flashcards/Imported/C-/C-.md")).not.toContain("anki-deck");
        });

        test("with an end marker, an older note taken by its path alone is still not marked", async () => {
            const host = new FakeHost();
            legacy(host, "Flashcards/Imported/C-/C-.md", "#flashcards/C", "old");
            await importNotes([note(["q1", "a"], { deck: "C?" })], NO_MEDIA, options, {
                ...context(host),
                markers: { start: "", end: "+++" },
            });
            const text = host.texts.get("Flashcards/Imported/C-/C-.md");
            expect(text).toContain("q1");
            expect(text).not.toContain("anki-deck");
        });

        test("an older note holding the guid of another deck of the batch (C# renamed Csharp) is not C?'s: C? is numbered, nothing is marked", async () => {
            const host = new FakeHost();
            legacy(host, "Flashcards/Imported/C-/C-.md", "#flashcards/C", "g-old");
            const result = await importNotes(
                [
                    note(["old", "a"], { guid: "g-old", deck: "Csharp" }),
                    note(["q1", "b"], { deck: "C?" }),
                ],
                NO_MEDIA,
                options,
                context(host),
            );
            // Csharp's card is in the vault already, so only C? has a note to write
            expect(result.notePaths).toEqual(["Flashcards/Imported/C- 2/C- 2.md"]);
            const older = host.texts.get("Flashcards/Imported/C-/C-.md");
            expect(older).not.toContain("q1");
            expect(older).not.toContain("anki-deck");
            expect(host.texts.get("Flashcards/Imported/C- 2/C- 2.md")).toContain("anki-deck:C%3F");
        });

        test("an older note that holds a guid of the deck is marked with the deck", async () => {
            const host = new FakeHost();
            legacy(host, "Flashcards/Imported/C-/C-.md", "#flashcards/C", "g-old");
            await importNotes(
                [note(["old", "a"], { deck: "C#" }), note(["new", "b"], { deck: "C#" })],
                NO_MEDIA,
                options,
                context(host),
            );
            expect(host.texts.get("Flashcards/Imported/C-/C-.md").split("\n")[1]).toBe(
                "<!--anki-deck:C%23-->",
            );
        });

        test("when two decks have the path of an older note, the one whose guid it holds owns it", async () => {
            const host = new FakeHost();
            legacy(host, "Flashcards/Imported/C-/C-.md", "#flashcards/C", "g-old");
            const result = await importNotes(
                [
                    note(["new", "a"], { deck: "C#" }),
                    note(["old", "b"], { deck: "C?" }),
                    note(["x2", "c"], { deck: "C?" }),
                ],
                NO_MEDIA,
                options,
                context(host),
            );
            expect(result.notePaths.sort()).toEqual([
                "Flashcards/Imported/C- 2/C- 2.md",
                "Flashcards/Imported/C-/C-.md",
            ]);
            expect(host.texts.get("Flashcards/Imported/C-/C-.md")).toContain("anki-deck:C%3F");
        });
    });

    test("imports plain text as text when asked", async () => {
        const host = new FakeHost();
        await importNotes(
            [note(["a <b> c", "b & d"])],
            NO_MEDIA,
            { ...options, plainText: true },
            context(host),
        );
        expect(host.texts.get("Flashcards/Imported/D/D.md")).toContain("a <b> c\n?\nb & d");
    });
});

describe("sanitizeMediaName", () => {
    test.each([
        ["cat.png", "cat.png"],
        ["my cat #1.png", "my cat -1.png"],
        ["folder/sub\\a.jpg", "a.jpg"],
        ["noextension", "noextension"],
        ["archive.tar.gz", "archive.tar.gz"],
        ["weird.p?g", "weird.pg"],
        [".hidden", "_hidden"],
    ])("%p becomes %p", (name, expected) => {
        expect(sanitizeMediaName(name)).toBe(expected);
    });
});

describe("importNotes: decks that already have notes", () => {
    const ankiNote = (guid: string, deck: string, front: string): AnkiNote => ({
        guid,
        deck,
        kind: "basic",
        noteTypeName: "Basic",
        fieldNames: ["Front", "Back"],
        fields: [front, "answer"],
        tags: [],
    });
    const run = (host: FakeHost, notes: AnkiNote[]) =>
        importNotes(
            notes,
            NO_MEDIA,
            { ...options },
            { host, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" },
        );

    test("a new card of C? joins the note C? has, when C# comes in with it", async () => {
        const host = new FakeHost();
        await run(host, [ankiNote("g1", "C?", "first")]);
        const note = [...host.texts.keys()];
        expect(note).toEqual(["Flashcards/Imported/C-/C-.md"]);
        await run(host, [
            ankiNote("g1", "C?", "first"),
            ankiNote("g2", "C?", "second"),
            ankiNote("g3", "C#", "third"),
        ]);
        expect(host.texts.get("Flashcards/Imported/C-/C-.md")).toContain("second");
        expect(host.texts.get("Flashcards/Imported/C-/C-.md")).not.toContain("third");
        expect(host.texts.get("Flashcards/Imported/C- 2/C- 2.md")).toContain("third");
    });

    test("a child deck is tagged under the tag its parent's note has", async () => {
        const host = new FakeHost();
        await run(host, [ankiNote("g1", "Spanish", "uno")]);
        await run(host, [ankiNote("g2", "Spanish::Verbs", "comer")]);
        expect(host.texts.get("Flashcards/Imported/Spanish/Verbs/Verbs.md")?.split("\n")[0]).toBe(
            "#flashcards/Spanish/Verbs",
        );
    });
});
