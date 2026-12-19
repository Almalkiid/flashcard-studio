/** @jest-environment node */
import type { SqlJsStatic } from "sql.js";

import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { buildApkg } from "src/import-export/anki-exporter";
import { importNotes } from "src/import-export/anki-importer";
import { openAnkiPackage } from "src/import-export/anki-package-reader";
import { collectExportNotes } from "src/import-export/export-collector";
import { loadSql } from "src/import-export/sql-loader";
import { FsrsState } from "src/scheduling/schedule/fsrs-state";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import { moment } from "src/utils/moment-en";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { deckFromText } from "./helpers/deck-from-text";
import { FakeHost } from "./helpers/fake-host";
import { simpleHtmlToMarkdown } from "./helpers/simple-html-to-markdown";

let SQL: SqlJsStatic;
const settings = { ...DEFAULT_SETTINGS, algorithm: SchedulerKind.FSRS };
beforeAll(async () => {
    SQL = await loadSql();
    unitTestSetupStandardDataStoreAlgorithm(settings);
});

const studied = new FsrsState(moment("2024-03-18"), 7, 4.5, 8, 2, 3, 0, 0, moment("2024-03-11"), {
    stability: 8,
    stabilityFast: 3,
});
// Cards of several kinds, none with an Anki id comment: one studied, the others new
const path = "Languages/Spanish.md";
const source =
    "#flashcards/Spanish\n\n" +
    `perro::dog\n<!--SR:${studied.formatScheduleAsComment()},id=studied1-->\n\n` +
    "gato:::cat\n\n" +
    "What is the capital of Spain?\n?\nMadrid\n\n" +
    "The plural of ==luz== is luces.\n";

async function exported(progress: boolean): Promise<Uint8Array> {
    const deck = await deckFromText(source, settings, path);
    const { notes } = await collectExportNotes(deck, settings, progress);
    const entry = {
        t: Date.UTC(2024, 2, 11),
        c: "studied1",
        r: 3 as const,
        k: 1 as const,
        ivl: 7,
        li: 1,
        ms: 1000,
        dk: "flashcards/Spanish",
        f: path,
    };
    const resolve = { resolve: (): string | null => null, read: async () => new Uint8Array() };
    return (await buildApkg(notes, resolve, SQL, progress ? [entry] : undefined)).bytes;
}

async function importInto(vault: FakeHost, bytes: Uint8Array, progress: boolean) {
    const pack = await openAnkiPackage(bytes, SQL, progress);
    return importNotes(
        pack.notes,
        pack,
        {
            basicStyle: "single",
            targetFolder: "Imported",
            keepTags: false,
            migration: progress
                ? {
                      preview: false,
                      scheduler: SchedulerKind.FSRS,
                      foldersAsDecks: false,
                      logFolder: "History",
                  }
                : undefined,
        },
        { host: vault, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" },
    );
}

test.each([true, false])(
    "importing a deck's own export back into the vault adds nothing (progress %s)",
    async (progress) => {
        const vault = new FakeHost(settings);
        vault.texts.set(path, source);
        const before = new Map(vault.texts);
        const result = await importInto(vault, await exported(progress), progress);
        expect(result.cards).toBe(0);
        expect(vault.texts).toEqual(before);
        expect(vault.log).toEqual([]);
    },
);

test("the same package does add the cards to a vault without them", async () => {
    const vault = new FakeHost(settings);
    const result = await importInto(vault, await exported(true), true);
    expect(result.cards).toBeGreaterThanOrEqual(4);
});
