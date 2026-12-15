/** @jest-environment node */
import { CardFrontBackUtil } from "src/cards/expand";
import { parse, parserOptionsFromSettings } from "src/cards/parse";
import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { importNotes, NO_MEDIA } from "src/import-export/anki-importer";
import { AnkiNote } from "src/import-export/anki-types";
import { buildCard } from "src/import-export/card-builder";
import { parseTextFile, textFileToNotes } from "src/import-export/text-file-parser";

import { FakeHost } from "./helpers/fake-host";
import { simpleHtmlToMarkdown } from "./helpers/simple-html-to-markdown";

const note = (guid: string, deck = "D", fields = [guid, "Answer"]): AnkiNote => ({
    guid,
    deck,
    fields,
    kind: "basic",
    noteTypeName: "Basic",
    fieldNames: ["Front", "Back"],
    tags: [],
});
const options = { targetFolder: "Imports", basicStyle: "multi" as const, keepTags: true };
const runImport = (host: FakeHost, notes: AnkiNote[], markers?: { start: string; end: string }) =>
    importNotes(notes, NO_MEDIA, options, {
        host,
        htmlToMarkdown: simpleHtmlToMarkdown,
        flashcardTag: "#flashcards",
        markers,
    });

describe("independent audit: import preserves card/deck identity", () => {
    test("distinct deck names whose filenames sanitize identically stay in distinct deck notes", async () => {
        const host = new FakeHost();
        const result = await runImport(host, [note("one", "C#"), note("two", "C?")]);
        expect(result.cards).toBe(2);
        expect(new Set(result.notePaths).size).toBe(2);
    });

    test("separate imports reserve existing deck tags", async () => {
        const host = new FakeHost();
        await runImport(host, [note("one", "C")]);
        await runImport(host, [note("two", "C++")]);
        const tags = [...host.texts.values()].map((text) => text.split("\n")[0]);
        expect(new Set(tags).size).toBe(2);
    });

    test.each([
        ["end marker", "", "+++"],
        ["paired region markers", "+++", "+++"],
    ])("cards import and remain distinct with configured %s", async (_label, start, end) => {
        const host = new FakeHost();
        const result = await runImport(host, [note("one"), note("two")], { start, end });
        const text = [...host.texts.values()][0];
        const settings = {
            ...DEFAULT_SETTINGS,
            multilineCardStartMarker: start,
            multilineCardEndMarker: end,
        };
        expect(result.cards).toBe(2);
        expect(parse(text, parserOptionsFromSettings(settings))).toHaveLength(2);
    });

    test("literal syntax inside fenced code is not rewritten into visible HTML entities", () => {
        const front = "Example:\n```cpp\nstd::vector<int> v;\n```";
        const built = buildCard("basic", [front, "A container"], "multi");
        if ("skipped" in built) throw new Error(built.skipped);
        const parsed = parse(built.markdown, parserOptionsFromSettings(DEFAULT_SETTINGS));
        expect(parsed).toHaveLength(1);
        expect(
            CardFrontBackUtil.expand(parsed[0].cardType, parsed[0].text, DEFAULT_SETTINGS)[0].front,
        ).toBe(front);
    });

    test("diagnostic: CSV records with the same first field currently deduplicate despite different backs", async () => {
        const host = new FakeHost();
        const notes = textFileToNotes(
            parseTextFile("#separator:tab\nLead\ta metal\nLead\tto guide"),
            "English",
        );
        const result = await runImport(host, notes);
        expect(result.cards).toBe(1);
        expect(result.duplicates).toBe(1);
    });

    test("control: a single-line separator in a multi-line answer is safe", () => {
        const built = buildCard("basic", ["Container", "std::vector"], "multi");
        if ("skipped" in built) throw new Error(built.skipped);
        const parsed = parse(built.markdown, parserOptionsFromSettings(DEFAULT_SETTINGS));
        expect(parsed).toHaveLength(1);
        expect(
            CardFrontBackUtil.expand(parsed[0].cardType, parsed[0].text, DEFAULT_SETTINGS)[0].back,
        ).toBe("std::vector");
    });
});
