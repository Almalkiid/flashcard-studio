/** @jest-environment node */
import { Collection } from "ankipack";
import type { SqlJsStatic } from "sql.js";

import { emptyCardMeta } from "src/data/card-meta";
import { readSchedules } from "src/data/data-store/schedule-comment";
import { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import { ReviewLogStore } from "src/data/review-log/review-log-store";
import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { buildApkg, buildTextExport } from "src/import-export/anki-exporter";
import { importNotes } from "src/import-export/anki-importer";
import { openAnkiPackage } from "src/import-export/anki-package-reader";
import { collectExportNotes, ExportNote } from "src/import-export/export-collector";
import { loadSql } from "src/import-export/sql-loader";
import { FsrsState } from "src/scheduling/schedule/fsrs-state";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import { Sm2State } from "src/scheduling/schedule/sm2-state";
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

const reviewedAt = Date.UTC(2024, 2, 11, 9);
const entry: ReviewLogEntry = {
    t: reviewedAt,
    c: "alpha",
    r: 3,
    k: 1,
    ivl: 7,
    li: 1 / 1440,
    ms: 2400,
    dk: "personal",
    f: "Private note.md",
};
const host = { resolve: (): string | null => null, read: async () => new Uint8Array() };
const segment = new FsrsState(moment("2024-03-18"), 7, 4.5, 8, 2, 12, 2, 0, moment(reviewedAt), {
    stability: 5,
    stabilityFast: 2,
});
const note: ExportNote = {
    guid: "unique",
    kind: "reversed",
    deck: "Spanish",
    front: "one",
    back: "uno",
    tags: [],
    sourcePath: "Private note.md",
    progress: [
        { meta: emptyCardMeta(), schedule: null },
        { meta: { ...emptyCardMeta(), id: "alpha", suspended: true, flag: 5 }, schedule: segment },
    ],
};

test("progress is absent by default, even if the caller already has the schedule metadata", async () => {
    const out = await buildApkg([note], host, SQL);
    const collection = Collection.open(out.bytes, SQL);
    expect(collection.data.cards.every((c) => c.type === 0 && c.queue === 0)).toBe(true);
    expect(collection.data.revlog).toEqual([]);
    expect(buildTextExport([note], host).text).not.toContain("alpha");
});

test("a personal package round trip keeps the dates, ratings and suspension of the right sibling", async () => {
    const out = await buildApkg([note], host, SQL, [
        entry,
        { ...entry, c: "elsewhere", t: reviewedAt + 1 },
    ]);
    expect(out.summary.migration).toMatchObject({
        schedules: 1,
        suspended: 1,
        reviews: 1,
        estimated: 1,
    });
    const collection = Collection.open(out.bytes, SQL);
    expect(collection.data.revlog).toHaveLength(1);
    expect(collection.data.revlog[0]).toMatchObject({
        id: reviewedAt,
        ease: 3,
        lastIvl: -60,
        cid: collection.data.cards.find((c) => c.ord === 1).id,
    });
    const pack = await openAnkiPackage(out.bytes, SQL, true);
    const vault = new FakeHost();
    const imported = await importNotes(
        pack.notes,
        pack,
        {
            basicStyle: "single",
            targetFolder: "Test",
            keepTags: false,
            migration: {
                scheduler: SchedulerKind.FSRS,
                preview: false,
                foldersAsDecks: false,
                logFolder: "History",
            },
        },
        { host: vault, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" },
    );
    const source = vault.texts.get(imported.notePaths[0]);
    expect(source).toContain("one:::uno");
    const dates = readSchedules(source);
    expect(dates[0]).toBe(null);
    expect(dates[1].dueDate.format("YYYY-MM-DD")).toBe("2024-03-18");
    expect(dates[1]).toMatchObject({ reps: 12, lapses: 2, stability: 8, difficulty: 4.5 });
    expect(
        ReviewLogStore.parseFile(vault.texts.get("History/2024-03 anki-import.md"))[0],
    ).toMatchObject({ t: reviewedAt, li: 1 / 1440, r: 3 });
});

test("the export collector includes schedule data only by request", async () => {
    const root = await deckFromText(
        "#flashcards/Spanish\n\nuno::one\n<!--SR:" +
            segment.formatScheduleAsComment() +
            ",id=alpha-->\n",
        settings,
    );
    expect((await collectExportNotes(root, settings)).notes[0].progress).toBeUndefined();
    const collected = await collectExportNotes(root, settings, true);
    expect(collected.notes[0].progress[0].meta.id).toBe("alpha");
    const out = await buildApkg(collected.notes, host, SQL, [entry]);
    expect(out.summary.migration).toMatchObject({ schedules: 1, reviews: 1 });
});

test("no answers can be attributed to two cards sharing an id", async () => {
    const out = await buildApkg([note, { ...note, guid: "other" }], host, SQL, [entry]);
    expect(out.summary.migration).toMatchObject({ unsupported: 2, reviews: 0 });
    expect(Collection.open(out.bytes, SQL).data.revlog).toEqual([]);
});

test("SM-2 exports delay and ease, and reports same-millisecond or manual rows", async () => {
    const copy: ExportNote = {
        ...note,
        kind: "basic",
        progress: [
            {
                meta: { ...emptyCardMeta(), id: "alpha" },
                schedule: new Sm2State(moment("2023-09-14"), 10, 245),
            },
        ],
    };
    const out = await buildApkg([copy], host, SQL, [
        entry,
        entry,
        { ...entry, t: reviewedAt + 1, r: 0, k: 4 },
    ]);
    expect(Collection.open(out.bytes, SQL).data.cards[0]).toMatchObject({
        factor: 2450,
        type: 2,
        queue: 2,
        ivl: 10,
        reps: 1,
    });
    expect(out.summary.migration).toMatchObject({ omittedRows: 2, reviews: 1 });
});

test("learning steps and unsupported masks never get a made-up due day", async () => {
    const learning = new FsrsState(moment("2024-03-18"), 0, 3, 3, 1, 1, 0, 0, moment(reviewedAt));
    const copy: ExportNote = {
        ...note,
        kind: "basic",
        progress: [{ meta: { ...emptyCardMeta(), id: "alpha" }, schedule: learning }],
    };
    const out = await buildApkg(
        [copy, { ...note, guid: "mask", kind: "basic", progress: undefined }],
        host,
        SQL,
        [entry],
    );
    expect(out.summary.migration).toMatchObject({
        unsupported: 2,
        schedules: 0,
        reviews: 0,
        omittedRows: 1,
    });
    expect(Collection.open(out.bytes, SQL).data.cards.every((c) => c.type === 0)).toBe(true);
});

test("a copied id outside the chosen deck still excludes the ambiguous history", async () => {
    const comment = "<!--SR:" + segment.formatScheduleAsComment() + ",id=alpha-->";
    const root = await deckFromText(
        "#flashcards\n\n#flashcards/A uno::one\n" +
            comment +
            "\n\n#flashcards/B dos::two\n" +
            comment +
            "\n",
        settings,
    );
    const selected = root.subdecks[0].subdecks[0];
    const collected = await collectExportNotes(selected, settings, true);
    expect(collected.notes).toHaveLength(1);
    expect(collected.notes[0].progress).toBeUndefined();
});
