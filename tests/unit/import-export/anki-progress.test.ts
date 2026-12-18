/** @jest-environment node */
import { Collection, RevlogRow } from "ankipack";
import type { SqlJsStatic } from "sql.js";

import { parseCommentMeta } from "src/data/card-meta";
import { readSchedules } from "src/data/data-store/schedule-comment";
import { ReviewLogStore } from "src/data/review-log/review-log-store";
import { importNotes, ImportOptions } from "src/import-export/anki-importer";
import { openAnkiPackage } from "src/import-export/anki-package-reader";
import { writeImportedReviews } from "src/import-export/anki-progress";
import { loadSql } from "src/import-export/sql-loader";
import { FsrsState } from "src/scheduling/schedule/fsrs-state";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import { Sm2State } from "src/scheduling/schedule/sm2-state";

import { buildSyntheticApkg, toLegacyLayout } from "./helpers/build-apkg";
import { FakeHost } from "./helpers/fake-host";
import { simpleHtmlToMarkdown } from "./helpers/simple-html-to-markdown";

let SQL: SqlJsStatic;
let apkg: Uint8Array;
const folder = "Study log";
const time = Date.UTC(2024, 2, 13, 12);
const path = "Test/Spanish/Spanish.md";
const history = "Study log/2024-03 anki-import.md";

beforeAll(async () => {
    SQL = await loadSql();
    const collection = Collection.open(await buildSyntheticApkg(SQL), SQL);
    const { data } = collection;
    data.col.crt = Date.UTC(2024, 1, 28, 23) / 1000;
    data.config.push({
        key: "creationOffset",
        val: new TextEncoder().encode("-180"),
        mtimeSecs: 1,
        usn: -1,
    });
    const identified = (guid: string, ord = 0) =>
        data.cards.find(
            (c) => c.ord === ord && c.nid === data.notes.find((n) => n.guid === guid).id,
        );
    const basic = identified("guid-hola");
    const reversed = identified("guid-gracias", 1);
    const cloze = identified("guid-cloze", 1);
    for (const card of [basic, reversed, cloze]) {
        Object.assign(card, {
            type: 2,
            queue: 2,
            ivl: 7,
            reps: 2,
            lapses: 1,
            flags: 3,
            due: 20,
            factor: 2300,
            data: JSON.stringify({ s: 8.7, d: 4.6 }),
        });
    }
    reversed.queue = -1;
    cloze.data = "older";
    const review: RevlogRow = {
        id: time,
        cid: basic.id,
        ease: 3,
        type: 1,
        ivl: 7,
        lastIvl: 3,
        time: 1350,
        usn: -1,
        factor: 2300,
    };
    data.revlog.push(
        review,
        { ...review, id: time - 1000, type: 0, ease: 1, ivl: -30, lastIvl: 0 },
        { ...review, id: time + 1, cid: reversed.id },
        { ...review, id: time + 2, cid: cloze.id },
        { ...review, id: time + 3, ease: 0, type: 4 },
    );
    apkg = await collection.toUint8Array(SQL);
});

const opts: ImportOptions = { targetFolder: "Test", basicStyle: "multi", keepTags: true };
const run = async (
    host: FakeHost,
    preview = false,
    scheduler = SchedulerKind.FSRS,
    bytes = apkg,
) => {
    const pack = await openAnkiPackage(bytes, SQL, true);
    return importNotes(
        pack.notes,
        pack,
        { ...opts, migration: { scheduler, preview, logFolder: folder, foldersAsDecks: false } },
        { host, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" },
    );
};

test("the old package path never loads or writes review metadata", async () => {
    const pack = await openAnkiPackage(apkg, SQL);
    expect(pack.notes.every((n) => n.study === undefined)).toBe(true);
    const host = new FakeHost();
    await importNotes(pack.notes, pack, opts, {
        host,
        htmlToMarkdown: simpleHtmlToMarkdown,
        flashcardTag: "#flashcards",
    });
    expect(host.texts.get(path)).not.toContain("<!--SR:");
    expect(host.texts.has(history)).toBe(false);
});

test("a migration preview runs the import checks without touching notes, logs or media", async () => {
    const host = new FakeHost();
    const preview = await run(host, true);
    expect(preview.migration).toMatchObject({
        schedules: 3,
        reviews: 4,
        estimated: 1,
        suspended: 1,
        omittedRows: 1,
    });
    expect(preview.cards).toBe(6);
    expect(host.log).toEqual([]);
    expect(host.folders.size).toBe(0);
    expect(host.texts.size).toBe(0);
    expect(host.binaries.size).toBe(0);
    const written = await run(host);
    expect(written.migration).toEqual(preview.migration);
});

test.each([false, true])(
    "package reviews and ordinals survive re-reading and repeat import (legacy=%s)",
    async (legacy) => {
        const bytes = legacy ? toLegacyLayout(apkg) : apkg;
        const host = new FakeHost();
        const result = await run(host, false, SchedulerKind.FSRS, bytes);
        expect(result.refusedDecks).toEqual([]);
        const questions = host.texts.get(path).split("\n\n");
        const basic = questions.find((q) => q.includes("hola"));
        const reversed = questions.find((q) => q.includes("gracias"));
        const cloze = host.texts.get("Test/Spanish/Verbs/Verbs.md");
        const [first] = readSchedules(basic) as FsrsState[];
        expect(first).toMatchObject({
            interval: 7,
            reps: 2,
            lapses: 1,
            stability: 8.7,
            difficulty: 4.6,
        });
        expect(first.dueDate.format("YYYY-MM-DD")).toBe("2024-03-20");
        expect(first.lastReview.valueOf()).toBe(time);
        expect(readSchedules(reversed)).toEqual([null, expect.any(FsrsState)]);
        expect(parseCommentMeta(reversed)[1]).toMatchObject({ suspended: true, flag: 3 });
        expect(readSchedules(cloze)).toEqual([null, expect.any(FsrsState)]);
        const entries = ReviewLogStore.parseFile(host.texts.get(history));
        expect(entries).toHaveLength(4);
        expect(entries[0]).toMatchObject({
            c: parseCommentMeta(basic)[0].id,
            k: 0,
            n: 1,
            ivl: 30 / 86400,
            f: path,
            dk: "flashcards/Spanish",
        });
        expect(entries[1]).toMatchObject({ t: time, r: 3, k: 1, ms: 1350 });
        expect(entries[2].c).toBe(parseCommentMeta(reversed)[1].id);
        expect(entries[3].c).toBe(parseCommentMeta(cloze)[1].id);
        const before = new Map(host.texts);
        expect((await run(host)).migration).toMatchObject({ reviews: 0, schedules: 0 });
        expect(host.texts).toEqual(before);
    },
);

test("an SM-2 vault receives the Anki interval and ease as well as past answers", async () => {
    const host = new FakeHost();
    await run(host, false, SchedulerKind.SM2);
    const [first] = readSchedules(host.texts.get(path));
    expect(first).toBeInstanceOf(Sm2State);
    expect(first).toMatchObject({ interval: 7, latestEase: 230 });
    expect(ReviewLogStore.parseFile(host.texts.get(history))).toHaveLength(4);
});

test.each([{ type: 1, queue: 1 }, { odid: 10 }, { due: 1_700_000_000 }, { ord: 2 }])(
    "unsupported schedules import as content only, without misplacing history %p",
    async (change) => {
        const host = new FakeHost();
        const pack = await openAnkiPackage(apkg, SQL, true);
        const one = pack.notes.find((n) => n.guid === "guid-hola");
        Object.assign(one.study.cards[0].card, change);
        const result = await importNotes(
            [one],
            pack,
            {
                ...opts,
                migration: {
                    scheduler: SchedulerKind.FSRS,
                    logFolder: folder,
                    preview: false,
                    foldersAsDecks: false,
                },
            },
            { host, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" },
        );
        expect(result.migration).toMatchObject({
            schedules: 0,
            reviews: 0,
            unsupported: 1,
            omittedRows: 3,
        });
        expect(host.texts.get(path)).not.toContain("<!--SR:");
        expect(host.texts.has(history)).toBe(false);
    },
);

test("existing unrelated files in the history folder are never overwritten", async () => {
    const host = new FakeHost();
    host.texts.set(history, "personal notes");
    await expect(run(host, true)).rejects.toThrow("Unexpected review log");
    expect(host.log).toHaveLength(0);
    await expect(run(host)).rejects.toThrow("Unexpected review log");
    expect(host.texts.has(path)).toBe(false);
    expect(host.texts.get(history)).toBe("personal notes");
});

test("a second batch never duplicates historical answers", async () => {
    const host = new FakeHost();
    await run(host);
    const before = host.texts.get(history);
    await writeImportedReviews(host, folder, ReviewLogStore.parseFile(before));
    expect(host.texts.get(history)).toEqual(before);
});

test("a conflicting answer on the same card and timestamp is refused before an append", async () => {
    const host = new FakeHost();
    await run(host);
    const before = host.texts.get(history);
    const [entry] = ReviewLogStore.parseFile(before);
    await expect(writeImportedReviews(host, folder, [{ ...entry, r: 4 }])).rejects.toThrow(
        "Conflicting review history",
    );
    expect(host.texts.get(history)).toBe(before);
});

test("a read-back mismatch stops before writing answers for a damaged note", async () => {
    const host = new FakeHost();
    const save = host.createText.bind(host);
    host.createText = (p, text) => save(p, p === path ? text.slice(0, 3) : text);
    await expect(run(host)).rejects.toThrow("Import verification failed");
    expect(host.texts.has(history)).toBe(false);
});

test("a rejected log write cannot be reported as verified", async () => {
    const host = new FakeHost();
    const save = host.createText.bind(host);
    host.createText = (p, text) =>
        save(p, p === history ? ReviewLogStore.header("anki-import") : text);
    await expect(run(host)).rejects.toThrow("Could not verify review history");
});
