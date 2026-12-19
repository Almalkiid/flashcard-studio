/** @jest-environment node */
import { Collection, Deck, Note, Notetype, Package, RevlogRow } from "ankipack";
import type { SqlJsStatic } from "sql.js";

import { parse, parserOptionsFromSettings } from "src/cards/parse";
import { parseCommentMeta } from "src/data/card-meta";
import { readSchedules } from "src/data/data-store/schedule-comment";
import { ReviewLogStore } from "src/data/review-log/review-log-store";
import { SettingsManager } from "src/data/stored-data";
import { CURLY_CLOZE_PATTERN, saveCurlyClozePattern } from "src/import-export/anki-cloze";
import { importNotes, ImportOptions } from "src/import-export/anki-importer";
import { openAnkiPackage } from "src/import-export/anki-package-reader";
import { importedCardId, writeImportedReviews } from "src/import-export/anki-progress";
import { formatGuidComment } from "src/import-export/guid-comment";
import { loadSql } from "src/import-export/sql-loader";
import { FsrsState } from "src/scheduling/schedule/fsrs-state";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import { Sm2State } from "src/scheduling/schedule/sm2-state";
import { freshInstallSettings } from "src/settings/fresh-defaults";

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

test.each([false, true])(
    "mixed import preserves edited schedules and device logs (progress=%s)",
    async (progress) => {
        const host = new FakeHost();
        const pack = await openAnkiPackage(apkg, SQL, true);
        const context = { host, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" };
        await importNotes(
            pack.notes.filter((note) => note.guid === "guid-hola"),
            pack,
            {
                ...opts,
                migration: {
                    scheduler: SchedulerKind.FSRS,
                    preview: false,
                    logFolder: folder,
                    foldersAsDecks: false,
                },
            },
            context,
        );
        const previous = host.texts.get(path).replace("2024-03-20", "2032-03-25");
        host.texts.set(path, previous);
        const edited = previous.match(/<!--SR:.*?-->/)[0];
        expect(edited).toContain("2032-03-25");
        const oldHistory = host.texts.get(history);
        const ownFile = "Study log/2024-03 mac-p001.md";
        const deviceLog = oldHistory.replace("anki-import", "mac-p001");
        host.texts.set(ownFile, deviceLog);
        if (progress) await run(host);
        else {
            const plain = await openAnkiPackage(apkg, SQL);
            await importNotes(plain.notes, plain, opts, context);
        }
        expect(host.texts.get(path)).toContain(edited);
        expect(host.texts.get(path).split(formatGuidComment("guid-hola"))).toHaveLength(2);
        expect(host.texts.get(ownFile)).toBe(deviceLog);
        expect(host.texts.get(history).startsWith(oldHistory)).toBe(true);
        expect(ReviewLogStore.parseFile(host.texts.get(history))).toHaveLength(progress ? 4 : 2);
    },
);

test("a surviving schedule id prevents reimport even after the separate Anki comment is lost", async () => {
    const host = new FakeHost();
    await run(host);
    host.texts.set(path, host.texts.get(path).replace(formatGuidComment("guid-hola"), ""));
    const before = new Map(host.texts);
    for (const preview of [true, false]) {
        expect(await run(host, preview)).toMatchObject({
            duplicates: 6,
            cards: 0,
            migration: { schedules: 0, reviews: 0 },
        });
        expect(host.texts).toEqual(before);
    }
});

test.each([
    ["{{Back}}", "{{Front}}"],
    ["{{Front}}", "{{Front}}"],
    ["{{Front}}{{Back}}", "{{Back}}"],
])(
    "custom template %s → %s never transfers a schedule onto a different prompt",
    async (questionFormat, answerFormat) => {
        const notetype = new Notetype({
            name: "Custom",
            fields: [{ name: "Front" }, { name: "Back" }],
            templates: [{ name: "Custom", questionFormat, answerFormat }],
        });
        const deck = new Deck({ name: "Spanish" });
        deck.addNote(new Note({ notetype, fields: ["hola", "hello"], guid: "custom" }));
        const original = new Package();
        original.addDeck(deck);
        const collection = Collection.open(await original.toUint8Array(SQL), SQL);
        Object.assign(collection.data.cards[0], {
            type: 2,
            queue: 2,
            due: 30,
            ivl: 8,
            reps: 6,
            factor: 2300,
        });
        const host = new FakeHost();
        const imported = await run(
            host,
            false,
            SchedulerKind.FSRS,
            await collection.toUint8Array(SQL),
        );
        expect(imported).toMatchObject({
            cards: 1,
            migration: { schedules: 0, unsupported: 1, reviews: 0 },
        });
        expect(host.texts.get(path)).not.toContain("<!--SR:");
        expect(host.texts.get(path)).toContain("hola");
    },
);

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

test.each([
    [SchedulerKind.FSRS, false],
    [SchedulerKind.FSRS, true],
    [SchedulerKind.SM2, false],
    [SchedulerKind.SM2, true],
] as const)(
    "overdue reviews survive transfer to a newer Anki collection (%s, legacy=%s)",
    async (scheduler, legacy) => {
        const collection = Collection.open(apkg, SQL);
        // Anki rebases review days relative to the receiving collection's creation date.
        // Moving day zero forward 1025 days changes day 20 to -1005, still 2024-03-20.
        collection.data.col.crt += 1025 * 86400;
        for (const card of collection.data.cards) {
            if (card.type === 2) card.due -= 1025;
        }
        const current = await collection.toUint8Array(SQL);
        const bytes = legacy ? toLegacyLayout(current) : current;
        const host = new FakeHost();
        const preview = await run(host, true, scheduler, bytes);
        expect(host.texts.size).toBe(0);
        expect(preview.migration).toMatchObject({
            schedules: 3,
            reviews: 4,
            suspended: 1,
            unsupported: 1, // Only the fixture's custom three-field Vocab template.
        });
        expect((await run(host, false, scheduler, bytes)).migration).toEqual(preview.migration);
        const original = new FakeHost();
        await run(original, false, scheduler, legacy ? toLegacyLayout(apkg) : apkg);
        expect(host.texts).toEqual(original.texts);
        const basic = host.texts
            .get(path)
            .split("\n\n")
            .find((q) => q.includes("hola"));
        const [first] = readSchedules(basic);
        expect(first.dueDate.format("YYYY-MM-DD")).toBe("2024-03-20");
        expect(ReviewLogStore.parseFile(host.texts.get(history))).toHaveLength(4);
        const saved = new Map(host.texts);
        expect((await run(host, false, scheduler, bytes)).cards).toBe(0);
        expect(host.texts).toEqual(saved);
    },
);

test.each([
    { type: 1, queue: 1 },
    { odid: 10 },
    { due: 1_700_000_000 },
    { due: -1_700_000_000 },
    { due: -1.5 },
    { ord: 2 },
])(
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

test.each([false, true])(
    "a transient log write failure is retried once without duplicates (already saved=%s)",
    async (saved) => {
        const host = new FakeHost();
        const create = host.createText.bind(host);
        let fail = true;
        host.createText = async (p, text) => {
            if (p === history && fail) {
                fail = false;
                if (saved) await create(p, text);
                throw new Error("Temporary write failure");
            }
            await create(p, text);
        };
        expect((await run(host)).migration.reviews).toBe(4);
        const rows = ReviewLogStore.parseFile(host.texts.get(history));
        expect(rows).toHaveLength(4);
        expect(new Set(rows.map((r) => r.t)).size).toBe(4);
    },
);

test("content-only reimport honours a surviving imported schedule ID after the GUID comment is lost", async () => {
    const host = new FakeHost();
    await run(host);
    host.texts.set(path, host.texts.get(path).replace(formatGuidComment("guid-hola"), ""));
    const before = new Map(host.texts);
    const pack = await openAnkiPackage(apkg, SQL);
    const report = await importNotes(pack.notes, pack, opts, {
        host,
        htmlToMarkdown: simpleHtmlToMarkdown,
        flashcardTag: "#flashcards",
    });
    expect(report).toMatchObject({ duplicates: 6, cards: 0 });
    expect(host.texts).toEqual(before);
});

test.each([false, true])(
    "after a persistent log failure a fresh import can recover every answer (append=%s)",
    async (append) => {
        const host = new FakeHost();
        const create = host.createText.bind(host);
        const old = "#flashcards/Spanish\n<!--anki-deck:Spanish-->\n\nCapital::Madrid\n";
        if (append) host.texts.set(path, old);
        let failed = 0;
        host.createText = async (p, text) => {
            if (p === history) {
                failed++;
                throw new Error("Disk full");
            }
            await create(p, text);
        };
        await expect(run(host)).rejects.toThrow(/Spanish\.md.*retry.*Disk full/i);
        expect(failed).toBe(2);
        expect(host.texts.has(history)).toBe(false);
        expect(host.texts.has("Test/Spanish/Verbs/Verbs.md")).toBe(false);
        if (append) expect(host.texts.get(path)).toEqual(old);
        expect(host.texts.get(path)).not.toContain("hola");
        host.createText = create;
        const result = await run(host);
        expect(result).toMatchObject({ cards: 6, migration: { reviews: 4, schedules: 3 } });
        expect(ReviewLogStore.parseFile(host.texts.get(history))).toHaveLength(4);
        expect((await run(host)).cards).toBe(0);
        expect(ReviewLogStore.parseFile(host.texts.get(history))).toHaveLength(4);
    },
);

test("a failed history write cannot roll back intervening changes in the vault", async () => {
    const host = new FakeHost();
    const create = host.createText.bind(host);
    host.createText = async (p, text) => {
        if (p === history) {
            host.texts.set(path, host.texts.get(path) + "\nNew user text");
            throw new Error("Disk full");
        }
        await create(p, text);
    };
    await expect(run(host)).rejects.toThrow(/Spanish\.md.*backup.*Disk full/);
    expect(host.texts.get(path)).toContain("New user text");
    expect(host.texts.get(path)).toContain("hola");
});

test("an unavailable deck during recovery preserves the backup warning", async () => {
    const host = new FakeHost();
    const create = host.createText.bind(host);
    host.createText = async (p, text) => {
        if (p === history) throw new Error("Disk full");
        await create(p, text);
    };
    host.processText = async () => {
        throw new Error("Unavailable");
    };
    await expect(run(host)).rejects.toThrow(/Spanish\.md.*backup.*Disk full/);
    expect(host.texts.get(path)).toContain("hola");
    expect(host.texts.has(history)).toBe(false);
});

async function retryAfterFebruaryCommit() {
    const host = new FakeHost();
    const collection = Collection.open(apkg, SQL);
    collection.data.revlog.find((r) => r.id === time - 1000).id = Date.UTC(2024, 1, 20, 12);
    const bytes = await collection.toUint8Array(SQL);
    const earlier = "Study log/2024-02 anki-import.md";
    const create = host.createText.bind(host);
    host.createText = async (p, text) => {
        if (p === history) throw new Error("Disk full");
        await create(p, text);
    };
    await expect(run(host, false, SchedulerKind.FSRS, bytes)).rejects.toThrow("Disk full");
    host.createText = create;
    return { host, bytes, earlier };
}

test("a retry retains the card IDs of a previously saved month without duplicating answers", async () => {
    const { host, bytes, earlier } = await retryAfterFebruaryCommit();
    const saved = host.texts.get(earlier);
    const previous = ReviewLogStore.parseFile(saved);
    expect(previous).toHaveLength(1);
    expect(host.texts.get(path)).not.toContain("hola");
    expect((await run(host, false, SchedulerKind.FSRS, bytes)).migration.reviews).toBe(4);
    expect(host.texts.get(earlier)).toBe(saved);
    expect(parseCommentMeta(host.texts.get(path))[0].id).toBe(previous[0].c);
    const later = ReviewLogStore.parseFile(host.texts.get(history));
    expect(later).toHaveLength(3);
    expect(later[0].c).toBe(previous[0].c);
});

test.each([1, 2])(
    "content-only reimport recognises a lone cloze ordinal %i in a moved note",
    async (ord) => {
        const host = new FakeHost();
        const collection = Collection.open(apkg, SQL);
        const row = collection.data.notes.find((n) => n.guid === "guid-cloze");
        row.flds = "{{c" + (ord + 1) + "::word}}\u001f";
        collection.data.cards = collection.data.cards.filter(
            (c) => c.nid !== row.id || c.ord === 1,
        );
        collection.data.cards.find((c) => c.nid === row.id).ord = ord;
        const pack = await openAnkiPackage(await collection.toUint8Array(SQL), SQL);
        const note = pack.notes.find((n) => n.guid === row.guid);
        expect(note.study).toBeUndefined();
        expect(note.cardOrdinals).toEqual([ord]);
        const id = importedCardId(row.guid, ord);
        host.texts.set(
            "Elsewhere/Personal.md",
            "#flashcards/Moved\n\n==word==\n<!--SR:!2028-03-14,14,250,id=" + id + "-->\n",
        );
        const before = new Map(host.texts);
        const result = await importNotes([note], pack, opts, {
            host,
            htmlToMarkdown: simpleHtmlToMarkdown,
            flashcardTag: "#flashcards",
        });
        expect(result).toMatchObject({ duplicates: 1, cards: 0 });
        expect(host.texts).toEqual(before);
    },
);

test("an answer already written under the deck's old folder is the same answer", async () => {
    const host = new FakeHost();
    await run(host);
    const before = host.texts.get(history);
    const [entry] = ReviewLogStore.parseFile(before);
    const moved = { ...entry, f: "Moved/" + entry.f, dk: entry.dk + "/Moved" };
    await writeImportedReviews(host, folder, [moved]);
    expect(host.texts.get(history)).toEqual(before);
    await expect(
        writeImportedReviews(host, folder, [{ ...moved, r: entry.r === 4 ? 3 : 4 }]),
    ).rejects.toThrow("Conflicting review history");
});

async function movedAfterPartial() {
    const { host, bytes, earlier } = await retryAfterFebruaryCommit();
    const moved = "Test/Moved/Spanish.md";
    host.texts.set(moved, host.texts.get(path));
    host.texts.delete(path);
    host.log.length = 0;
    return { host, bytes, earlier, moved };
}

test("recovering a moved deck: preview, recover, retry, and verify all four answers", async () => {
    const { host, bytes, earlier, moved } = await movedAfterPartial();
    const before = new Map(host.texts);
    const media = new Map(host.binaries);
    const folders = new Set(host.folders);
    const preview = await run(host, true, SchedulerKind.FSRS, bytes);
    expect(preview).toMatchObject({ cards: 6, migration: { reviews: 4, schedules: 3 } });
    expect(host.log).toEqual([]);
    expect(host.texts).toEqual(before);
    expect(host.binaries).toEqual(media);
    expect(host.folders).toEqual(folders);
    const actual = await run(host, false, SchedulerKind.FSRS, bytes);
    expect(actual.migration).toEqual(preview.migration);
    expect(actual.notePaths).toContain(moved);
    expect(host.texts.has(path)).toBe(false);
    expect(host.texts.get(earlier)).toBe(before.get(earlier));
    const answers = (p: string) => ReviewLogStore.parseFile(host.texts.get(p));
    const rows = [...answers(earlier), ...answers(history)];
    expect(answers(earlier)).toHaveLength(1);
    expect(answers(history)).toHaveLength(3);
    expect(rows.map(({ c, t, r }) => [c, t, r])).toEqual([
        [importedCardId("guid-hola", 0), Date.UTC(2024, 1, 20, 12), 1],
        [importedCardId("guid-hola", 0), time, 3],
        [importedCardId("guid-gracias", 1), time + 1, 3],
        [importedCardId("guid-cloze", 1), time + 2, 3],
    ]);
    expect(rows[0].f).toBe(path);
    expect(rows[1].f).toBe(moved);
    for (const id of new Set(rows.map((e) => e.c))) {
        expect(
            actual.notePaths
                .map((p) => host.texts.get(p))
                .join("\n")
                .split("id=" + id),
        ).toHaveLength(2);
    }
    const after = new Map(host.texts);
    expect(await run(host, false, SchedulerKind.FSRS, bytes)).toMatchObject({
        cards: 0,
        duplicates: 6,
        migration: { reviews: 0, schedules: 0 },
    });
    expect(host.texts).toEqual(after);
});

test("recovering a moved deck: different rating on the earlier answer is a conflict", async () => {
    const { host, bytes, earlier } = await movedAfterPartial();
    host.texts.set(earlier, host.texts.get(earlier).replace('"r":1', '"r":4'));
    expect(ReviewLogStore.parseFile(host.texts.get(earlier))[0].r).toBe(4);
    const before = new Map(host.texts);
    for (const preview of [true, false]) {
        await expect(run(host, preview, SchedulerKind.FSRS, bytes)).rejects.toThrow(
            "Conflicting review history",
        );
        expect(host.texts).toEqual(before);
        expect(host.log).toEqual([]);
    }
});

test("recovering a moved deck: simulated Anki sync and another import do not duplicate answers", async () => {
    const { setup, settings } = await import("../anki-sync/sync-setup");
    const { unitTestSetupStandardDataStoreAlgorithm } = await import("../support/setup");
    const { CURLY_CLOZE_PATTERN } = await import("src/import-export/anki-cloze");
    const over = {
        algorithm: SchedulerKind.FSRS,
        clozePatterns: [...new Set([...settings.clozePatterns, CURLY_CLOZE_PATTERN])],
    };
    unitTestSetupStandardDataStoreAlgorithm({ ...settings, ...over });
    const { host, bytes, earlier, moved } = await movedAfterPartial();
    const written = await run(host, false, SchedulerKind.FSRS, bytes);
    const { vault, fake, runner, store, entries } = setup(Object.fromEntries(host.texts), over);
    vault.binaries = new Map(host.binaries);
    const pack = await openAnkiPackage(bytes, SQL, true);
    for (const note of pack.notes) {
        fake.addFakeNote({
            deck: note.deck,
            modelName: note.noteTypeName,
            fields: Object.fromEntries(note.fieldNames.map((n, i) => [n, note.fields[i]])),
        });
    }
    const rows = [earlier, history].flatMap((p) => ReviewLogStore.parseFile(host.texts.get(p)));
    entries.push(...rows.map((entry) => ({ device: "anki-import", entry })));
    const a = await runner.syncNow();
    const cold = setup({}, over, { vault, fake, store });
    cold.entries.push(...entries);
    const b = await cold.runner.syncNow();
    for (const report of [a, b]) {
        expect(report).toMatchObject({
            pulled: 0,
            pushed: 0,
            reviewsSent: 0,
            errors: [],
            conflicts: [],
        });
    }
    expect(fake.notes.size).toBe(6);
    expect(await run(vault, false, SchedulerKind.FSRS, bytes)).toMatchObject({
        cards: 0,
        duplicates: 6,
        migration: { reviews: 0 },
    });
    expect(vault.texts.has(path)).toBe(false);
    expect(vault.texts.has(moved)).toBe(true);
    expect([earlier, history].flatMap((p) => ReviewLogStore.parseFile(vault.texts.get(p)))).toEqual(
        rows,
    );
    for (const id of new Set(rows.map((e) => e.c))) {
        expect(
            written.notePaths
                .map((p) => vault.texts.get(p))
                .join("\n")
                .split("id=" + id),
        ).toHaveLength(2);
    }
}, 90000);

test.each([false, true])(
    "a lost deck acknowledgement still completes matching history (append=%s)",
    async (append) => {
        const host = new FakeHost();
        const create = host.createText.bind(host);
        const update = host.processText.bind(host);
        if (append)
            host.texts.set(
                path,
                "#flashcards/Spanish\n<!--anki-deck:Spanish-->\n\nCapital::Madrid\n",
            );
        const lost = () => {
            throw new Error("acknowledgement lost");
        };
        host.createText = async (p, text) => {
            await create(p, text);
            if (p === path) lost();
        };
        host.processText = async (p, modify) => {
            await update(p, modify);
            if (p === path) lost();
        };
        expect(await run(host)).toMatchObject({
            cards: 6,
            migration: { reviews: 4, schedules: 3 },
        });
        if (append) expect(host.texts.get(path)).toContain("Capital::Madrid");
        const saved = new Map(host.texts);
        const rows = ReviewLogStore.parseFile(saved.get(history));
        expect(rows).toHaveLength(4);
        expect(rows.filter((e) => e.c === importedCardId("guid-hola", 0))).toHaveLength(2);
        expect(await run(host)).toMatchObject({ cards: 0, duplicates: 6 });
        expect(host.texts).toEqual(saved);
    },
);

test.each(["edited", "unreadable", "history"])(
    "an unconfirmed deck write never rolls back another writer's note (%s)",
    async (failure) => {
        const host = new FakeHost();
        const create = host.createText.bind(host);
        const read = host.readText.bind(host);
        let saved: string;
        host.createText = async (p, text) => {
            if (p === history) throw new Error("history unavailable");
            await create(p, text);
            if (p !== path) return;
            saved = failure === "edited" ? text + "\nEdited elsewhere" : text;
            host.texts.set(path, saved);
            if (failure === "unreadable")
                host.readText = (file) =>
                    file === path ? Promise.reject(new Error("offline")) : read(file);
            throw new Error("acknowledgement lost");
        };
        await expect(run(host)).rejects.toThrow(/Spanish\.md.*backup/i);
        expect(host.texts.get(path)).toBe(saved);
        expect(host.texts.has(history)).toBe(false);
        expect(host.log).not.toContain("process " + path);
    },
);

test.each(["guid", "schedule", "both"])(
    "an incoming synced copy stops an atomic append by %s",
    async (identity) => {
        const host = new FakeHost();
        const source = new FakeHost();
        await run(source);
        host.texts.set(path, "#flashcards/Spanish\n<!--anki-deck:Spanish-->\n\nCapital::Madrid\n");
        let incoming = source.texts.get(path).split("\n\ngracias")[0] + "\n";
        if (identity === "guid") incoming = incoming.replace(/<!--SR:.*?-->/g, "");
        if (identity === "schedule")
            incoming = incoming.replace(formatGuidComment("guid-hola"), "");
        expect(incoming).toContain("hola");
        expect(incoming.includes(formatGuidComment("guid-hola"))).toBe(identity !== "schedule");
        expect(incoming.includes("id=" + importedCardId("guid-hola", 0))).toBe(identity !== "guid");
        const process = host.processText.bind(host);
        host.processText = async (p, transform) => {
            if (p === path) host.texts.set(path, incoming);
            await process(p, transform);
        };
        await expect(run(host)).rejects.toThrow(/Import verification failed.*Spanish\.md/);
        expect(host.texts.get(path)).toBe(incoming);
        expect(host.texts.has(history)).toBe(false);
    },
);

test("a concurrent unrelated edit is preserved when the deck append succeeds", async () => {
    const host = new FakeHost();
    host.texts.set(path, "#flashcards/Spanish\n<!--anki-deck:Spanish-->\n\nCapital::Madrid\n");
    const process = host.processText.bind(host);
    host.processText = async (p, transform) => {
        if (p === path) host.texts.set(path, host.texts.get(path) + "\nUser change\n");
        await process(p, transform);
    };
    expect(await run(host)).toMatchObject({ cards: 6, migration: { reviews: 4 } });
    expect(host.texts.get(path)).toContain("User change");
});

test.each([false, true])(
    "a failed deck write with no changes propagates the storage error (append=%s)",
    async (append) => {
        const host = new FakeHost();
        const old = "#flashcards/Spanish\n<!--anki-deck:Spanish-->\n\nCapital::Madrid\n";
        if (append) host.texts.set(path, old);
        const failure = new Error("deck not writable");
        host.createText = () => Promise.reject(failure);
        host.processText = async (p, fn) => {
            fn(await host.readText(p));
            throw failure;
        };
        await expect(run(host)).rejects.toBe(failure);
        expect(host.texts.get(path)).toBe(append ? old : undefined);
        expect(host.texts.has(history)).toBe(false);
    },
);

const februaryLog = "Study log/2024-02 anki-import.md";

function reopenVault(original: FakeHost): FakeHost {
    const host = new FakeHost();
    host.texts = new Map(original.texts);
    host.folders = new Set(original.folders);
    for (const [file, bytes] of original.binaries) host.binaries.set(file, bytes.slice());
    return host;
}

async function abandonImport(after: "create" | "append" | "first month", mediaCollision = false) {
    const host = new FakeHost();
    if (mediaCollision) host.binaries.set("Test/attachments/cat.png", new Uint8Array([99]));
    if (after === "append")
        host.texts.set(path, "#flashcards/Spanish\n<!--anki-deck:Spanish-->\n\nCapital::Madrid\n");
    const expected = reopenVault(host);
    const collection = Collection.open(apkg, SQL);
    collection.data.revlog.find((r) => r.id === time - 1000).id = Date.UTC(2024, 1, 20, 12);
    const bytes = await collection.toUint8Array(SQL);
    await run(expected, false, SchedulerKind.FSRS, bytes);

    // Leave the original write unsettled. Unlike throwing an I/O error, this
    // gives the import no chance to run its catch handlers before restart.
    const target = after === "first month" ? februaryLog : path;
    let snapshot: (disk: FakeHost) => void;
    const stopped = new Promise<FakeHost>((resolve) => {
        snapshot = resolve;
    });
    const freeze = (file: string) => {
        if (file !== target) return;
        snapshot(reopenVault(host));
        return new Promise<void>(() => {});
    };
    const create = host.createText.bind(host);
    const process = host.processText.bind(host);
    host.createText = async (file, text) => {
        await create(file, text);
        await freeze(file);
    };
    host.processText = async (file, transform) => {
        await process(file, transform);
        await freeze(file);
    };
    const fresh = await Promise.race([
        stopped,
        run(host, false, SchedulerKind.FSRS, bytes).then(() => {
            throw new Error("The import did not reach the selected crash point");
        }),
    ]);
    expect(fresh.texts.get(path)).toContain(formatGuidComment("guid-hola"));
    expect(fresh.texts.has(februaryLog)).toBe(after === "first month");
    expect(fresh.texts.has(history)).toBe(false);
    return { fresh, bytes, expected };
}

test.each(["create", "append", "first month"] as const)(
    "a hard stop after %s recovers all scheduled cards and answers exactly once on restart",
    async (after) => {
        const { fresh, bytes, expected } = await abandonImport(after);
        const before = reopenVault(fresh);
        const preview = await run(fresh, true, SchedulerKind.FSRS, bytes);
        expect(preview.resumingHistory).toBe(true);
        expect(fresh.log).toEqual([]);
        expect(fresh.texts).toEqual(before.texts);
        expect(fresh.folders).toEqual(before.folders);
        expect(fresh.binaries).toEqual(before.binaries);
        const resumed = await run(fresh, false, SchedulerKind.FSRS, bytes);
        expect(resumed.migration).toEqual(preview.migration);

        const answers = (disk: FakeHost) =>
            [februaryLog, history].flatMap((file) =>
                ReviewLogStore.parseFile(disk.texts.get(file) ?? ""),
            );
        expect(answers(expected)).toHaveLength(4);
        expect(answers(fresh)).toEqual(answers(expected));
        for (const file of [path, "Test/Spanish/Verbs/Verbs.md"])
            expect(fresh.texts.get(file)).toBe(expected.texts.get(file));
        expect(fresh.binaries).toEqual(expected.binaries);
        if (after === "first month")
            expect(fresh.texts.get(februaryLog)).toBe(before.texts.get(februaryLog));
        const again = reopenVault(fresh);
        expect(await run(again, false, SchedulerKind.FSRS, bytes)).toMatchObject({
            cards: 0,
            duplicates: 6,
            migration: { reviews: 0, schedules: 0 },
        });
        expect(again.texts).toEqual(fresh.texts);
        expect(again.binaries).toEqual(fresh.binaries);
    },
);

test("a hard stop followed by an edited saved answer blocks recovery before further writes", async () => {
    const { fresh, bytes } = await abandonImport("first month");
    fresh.texts.set(februaryLog, fresh.texts.get(februaryLog).replace('"r":1', '"r":4'));
    expect(ReviewLogStore.parseFile(fresh.texts.get(februaryLog))[0].r).toBe(4);
    const before = reopenVault(fresh);
    for (const preview of [true, false]) {
        await expect(run(fresh, preview, SchedulerKind.FSRS, bytes)).rejects.toThrow(
            /conflicting review history|backup/i,
        );
        expect(fresh.log).toEqual([]);
        expect(fresh.texts).toEqual(before.texts);
        expect(fresh.binaries).toEqual(before.binaries);
    }
});

test("a hard stop never authorizes recovery into an edited note or with different settings", async () => {
    const { fresh, bytes } = await abandonImport("create");
    const before = reopenVault(fresh);
    await expect(run(fresh, true, SchedulerKind.SM2, bytes)).rejects.toThrow(/backup/i);
    expect(fresh.texts).toEqual(before.texts);
    fresh.texts.set(path, fresh.texts.get(path).replace("hola", "changed"));
    const edited = reopenVault(fresh);
    await expect(run(fresh, false, SchedulerKind.FSRS, bytes)).rejects.toThrow(/backup/i);
    expect(fresh.texts).toEqual(edited.texts);
    expect(fresh.log).toEqual([]);
});

test("a finished import leaves no pending history and never recreates deliberately deleted answers", async () => {
    const host = new FakeHost();
    await run(host);
    expect(host.texts.get(path)).not.toContain("fs-anki-pending");
    host.texts.delete(history);
    const before = reopenVault(host);
    const retry = await run(host);
    expect(retry.resumingHistory).toBeUndefined();
    expect(retry.migration.reviews).toBe(0);
    expect(host.texts).toEqual(before.texts);
});

test("a completed cloze deck stays readable if a later basic deck is interrupted", async () => {
    const pack = await openAnkiPackage(apkg, SQL, true);
    const notes = pack.notes
        .filter((n) => n.guid === "guid-hola" || n.guid === "guid-cloze")
        .map((n) => (n.guid === "guid-cloze" ? { ...n, deck: "First" } : n));
    const host = new FakeHost();
    const first = "Test/First/First.md";
    let saved = freshInstallSettings();
    const save = jest.fn(async () => {
        expect(host.texts.has(first)).toBe(false);
        saved = { ...manager.settings };
    });
    const manager = new SettingsManager({ ...saved }, save);
    const attempt = (vault: FakeHost, preview: boolean) =>
        importNotes(
            notes,
            pack,
            {
                ...opts,
                migration: {
                    scheduler: SchedulerKind.FSRS,
                    preview,
                    logFolder: folder,
                    foldersAsDecks: false,
                },
            },
            {
                host: vault,
                htmlToMarkdown: simpleHtmlToMarkdown,
                flashcardTag: "#flashcards",
                beforeClozeWrite: async () => {
                    await saveCurlyClozePattern(manager);
                },
            },
        );

    const create = host.createText.bind(host);
    host.createText = async (file, text) => {
        if (file === path) throw new Error("deck write interrupted");
        await create(file, text);
    };
    await attempt(host, true);
    expect(save).not.toHaveBeenCalled();
    expect(manager.settings.clozePatterns).not.toContain(CURLY_CLOZE_PATTERN);
    await expect(attempt(host, false)).rejects.toThrow("deck write interrupted");
    expect(host.texts.get(first)).toContain("{{1;;hablo");
    const fresh = reopenVault(host);
    expect(await attempt(fresh, false)).toMatchObject({
        cards: 1,
        duplicates: 1,
        hasClozes: false,
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(parse(fresh.texts.get(first), parserOptionsFromSettings(saved))).toHaveLength(1);
});

test("a settings save failure stops a cloze import and can be retried in the same session", async () => {
    const pack = await openAnkiPackage(apkg, SQL, true);
    const notes = pack.notes.filter((n) => n.kind === "cloze");
    const host = new FakeHost();
    const save = jest
        .fn()
        .mockRejectedValueOnce(new Error("settings write failed"))
        .mockResolvedValue(undefined);
    const manager = new SettingsManager(freshInstallSettings(), save);
    const attempt = () =>
        importNotes(notes, pack, opts, {
            host,
            htmlToMarkdown: simpleHtmlToMarkdown,
            flashcardTag: "#flashcards",
            beforeClozeWrite: async () => {
                await saveCurlyClozePattern(manager);
            },
        });
    await expect(attempt()).rejects.toThrow("settings write failed");
    expect(host.log).toEqual([]);
    expect(manager.settings.clozePatterns).not.toContain(CURLY_CLOZE_PATTERN);
    expect(manager.settings.convertCurlyBracketsToClozes).toBe(false);
    expect((await attempt()).cards).toBe(1);
    expect(manager.settings.clozePatterns).toContain(CURLY_CLOZE_PATTERN);
    expect(manager.settings.convertCurlyBracketsToClozes).toBe(true);
    expect(await saveCurlyClozePattern(manager)).toBe(false);
    expect(save).toHaveBeenCalledTimes(2);
});

test.each(["question", "schedule", "review"] as const)(
    "after a restart, a different %s in the source with identical GUIDs must not authorize recovery",
    async (change) => {
        const { fresh, bytes } = await abandonImport("create");
        const pkg = Collection.open(bytes, SQL);
        const row = pkg.data.notes.find((n) => n.guid === "guid-hola");
        if (change === "question") row.flds = "adiós\u001fgoodbye";
        if (change === "schedule") pkg.data.cards.find((c) => c.nid === row.id).due += 10;
        if (change === "review") pkg.data.revlog.find((r) => r.id === time).ease = 1;
        const changed = await pkg.toUint8Array(SQL);
        const before = reopenVault(fresh);
        const attempt = run(fresh, false, SchedulerKind.FSRS, changed);
        await expect(attempt).rejects.toThrow(/backup|conflict|verify|different/i);
        expect(fresh.texts).toEqual(before.texts);
        expect(fresh.binaries).toEqual(before.binaries);
    },
);

test("after a restart, a second note holding an imported schedule ID without its GUID makes recovery ambiguous", async () => {
    const { fresh, bytes } = await abandonImport("create");
    const sr = fresh.texts.get(path).match(/<!--SR:.*?-->/)[0];
    expect(sr).toContain(importedCardId("guid-hola", 0));
    fresh.texts.set(
        "My copy.md",
        "#flashcards/Personal\n\nOther question::Other answer\n" + sr + "\n",
    );
    const before = reopenVault(fresh);
    await expect(run(fresh, false, SchedulerKind.FSRS, bytes)).rejects.toThrow(
        /backup|conflict|verify|different/i,
    );
    expect(fresh.texts).toEqual(before.texts);
});

test("after a restart, late cleanup that silently drops text must not report verified success", async () => {
    const { fresh, bytes } = await abandonImport("append");
    const update = fresh.processText.bind(fresh);
    fresh.processText = async (p, fn) => {
        await update(p, fn);
        if (p === path) fresh.texts.set(p, fresh.texts.get(p).slice(0, 28));
    };
    await expect(run(fresh, false, SchedulerKind.FSRS, bytes)).rejects.toThrow(
        /backup|verification/i,
    );
});

test.each(["before", "after"] as const)(
    "after a restart, a second crash %s marker cleanup recovers the entire package",
    async (when) => {
        const { fresh, bytes, expected } = await abandonImport("first month");
        const update = fresh.processText.bind(fresh);
        let snapshot: (h: FakeHost) => void;
        const stopped = new Promise<FakeHost>((resolve) => {
            snapshot = resolve;
        });
        fresh.processText = async (p, fn) => {
            if (p !== path) return update(p, fn);
            if (when === "after") await update(p, fn);
            snapshot(reopenVault(fresh));
            return new Promise<void>(() => {});
        };
        const again = await Promise.race([
            stopped,
            run(fresh, false, SchedulerKind.FSRS, bytes).then(() => {
                throw new Error("cleanup did not start");
            }),
        ]);
        expect(again.texts.get(path).includes("fs-anki-pending")).toBe(when === "before");
        await run(again, false, SchedulerKind.FSRS, bytes);
        expect(again.texts).toEqual(expected.texts);
        expect(again.binaries).toEqual(expected.binaries);
    },
);

test("after a restart, an old reviewed card survives a new append without resurrecting cleared answers", async () => {
    const original = new FakeHost();
    const pack = await openAnkiPackage(apkg, SQL, true);
    await importNotes(
        pack.notes.filter((n) => n.guid === "guid-hola"),
        pack,
        {
            ...opts,
            migration: {
                preview: false,
                scheduler: SchedulerKind.FSRS,
                logFolder: folder,
                foldersAsDecks: false,
            },
        },
        { host: original, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" },
    );
    original.texts.delete(history);
    const oldText = original.texts.get(path).replace("2024-03-20", "2032-08-30");
    expect(oldText).toContain("2032-08-30");
    original.texts.set(path, oldText);
    const update = original.processText.bind(original);
    let snapshot: (h: FakeHost) => void;
    const stopped = new Promise<FakeHost>((resolve) => {
        snapshot = resolve;
    });
    original.processText = async (p, fn) => {
        await update(p, fn);
        if (p !== path) return;
        snapshot(reopenVault(original));
        return new Promise<void>(() => {});
    };
    const again = await Promise.race([
        stopped,
        run(original).then(() => {
            throw new Error("deck append did not start");
        }),
    ]);
    await run(again);
    expect(again.texts.get(path).startsWith(oldText)).toBe(true);
    expect(again.texts.get(path).split(formatGuidComment("guid-hola"))).toHaveLength(2);
    const reviews = ReviewLogStore.parseFile(again.texts.get(history));
    expect(reviews).toHaveLength(2);
    expect(reviews.some((e) => e.c === importedCardId("guid-hola", 0))).toBe(false);
});

test("after a restart, changing the pending note itself prevents further writes", async () => {
    const { fresh, bytes } = await abandonImport("first month");
    fresh.texts.set(path, fresh.texts.get(path).replace("hola", "edited after restart"));
    const before = reopenVault(fresh);
    await expect(run(fresh, false, SchedulerKind.FSRS, bytes)).rejects.toThrow(/backup/i);
    expect(fresh.texts).toEqual(before.texts);
    expect(fresh.log).toEqual([]);
});

test("recovery preview resolves a renamed attachment without writing anything", async () => {
    const { fresh, bytes, expected } = await abandonImport("create", true);
    const before = reopenVault(fresh);
    expect(fresh.texts.get(path)).toContain("cat 2.png");
    const preview = await run(fresh, true, SchedulerKind.FSRS, bytes);
    expect(preview.resumingHistory).toBe(true);
    expect(fresh.log).toEqual([]);
    expect(fresh.texts).toEqual(before.texts);
    expect(fresh.binaries).toEqual(before.binaries);
    await run(fresh, false, SchedulerKind.FSRS, bytes);
    expect(fresh.texts).toEqual(expected.texts);
    expect(fresh.binaries).toEqual(expected.binaries);
});

test("a refused cloze deck leaves the parser settings alone", async () => {
    const pack = await openAnkiPackage(apkg, SQL, true);
    const notes = pack.notes
        .filter((n) => n.kind === "cloze")
        .map((n) => ({ ...n, deck: "Spanish" }));
    const host = new FakeHost();
    host.texts.set(path, "#flashcards/Spanish\n<!--anki-deck:Spanish-->\n\n```\nunclosed code\n");
    const beforeClozeWrite = jest.fn();
    const result = await importNotes(notes, pack, opts, {
        host,
        htmlToMarkdown: simpleHtmlToMarkdown,
        flashcardTag: "#flashcards",
        beforeClozeWrite,
    });
    expect(result.refusedDecks).toEqual(["Spanish"]);
    expect(beforeClozeWrite).not.toHaveBeenCalled();
});

const savedAnswers = (disk: FakeHost) =>
    [februaryLog, history].flatMap((file) => ReviewLogStore.parseFile(disk.texts.get(file) ?? ""));

test.each([
    ["text added below the pending marker", (text: string) => text + "\nmy note\n"],
    ["Windows line endings after a sync", (text: string) => text.replace(/\n/g, "\r\n")],
] as const)("a hard stop still recovers every answer exactly once after %s", async (_, change) => {
    const { fresh, bytes, expected } = await abandonImport("first month");
    const edited = change(fresh.texts.get(path));
    fresh.texts.set(path, edited);
    const preview = await run(fresh, true, SchedulerKind.FSRS, bytes);
    expect(preview.resumingHistory).toBe(true);
    expect(fresh.log).toEqual([]);
    const resumed = await run(fresh, false, SchedulerKind.FSRS, bytes);
    expect(resumed.migration).toEqual(preview.migration);
    expect(savedAnswers(expected)).toHaveLength(4);
    expect(savedAnswers(fresh)).toEqual(savedAnswers(expected));
    expect(fresh.texts.get(path)).not.toContain("fs-anki-pending");
    expect(fresh.texts.get(path).replace(/\r\n/g, "\n")).toBe(
        change(expected.texts.get(path)).replace(/\r\n/g, "\n"),
    );
    const again = reopenVault(fresh);
    expect(await run(again, false, SchedulerKind.FSRS, bytes)).toMatchObject({
        cards: 0,
        duplicates: 6,
        migration: { reviews: 0, schedules: 0 },
    });
    expect(again.texts).toEqual(fresh.texts);
});

test.each([["an added line", (text: string) => text + "\nmy note\n"]] as const)(
    "a hard stop with edited cards and %s is refused before any write",
    async (_, change) => {
        const { fresh, bytes } = await abandonImport("first month");
        fresh.texts.set(path, change(fresh.texts.get(path)).replace("hola", "changed"));
        const before = reopenVault(fresh);
        for (const preview of [true, false]) {
            await expect(run(fresh, preview, SchedulerKind.FSRS, bytes)).rejects.toThrow(/backup/i);
            expect(fresh.log).toEqual([]);
            expect(fresh.texts).toEqual(before.texts);
        }
    },
);

test("the pending marker tells a person who opens the note not to delete it", async () => {
    const { fresh } = await abandonImport("first month");
    expect(fresh.texts.get(path)).toMatch(
        /<!--fs-anki-pending:v[12]:\d+:[a-f0-9]+ Flashcard Studio: import not finished, do not delete this line-->\n/,
    );
});

test("recovery counts the cards already in the vault as existing, not as new", async () => {
    const { fresh, bytes, expected } = await abandonImport("first month");
    const guids = (disk: FakeHost) =>
        Array.from(disk.texts.values())
            .join("\n")
            .match(/<!--anki:/g)?.length ?? 0;
    const added = guids(expected) - guids(fresh); // cards the recovery really writes
    expect(added).toBeLessThan(6);
    const preview = await run(reopenVault(fresh), true, SchedulerKind.FSRS, bytes);
    expect(preview.resumingHistory).toBe(true);
    expect(preview).toMatchObject({ cards: added, duplicates: 6 - added });
    expect(preview.migration.reviews).toBeGreaterThan(0);
    const resumed = await run(fresh, false, SchedulerKind.FSRS, bytes);
    expect(resumed).toMatchObject({ cards: added, duplicates: 6 - added });
    expect(resumed.migration.reviews).toBeGreaterThan(0);
});

test("a refused retry says nothing changed and does not promise that a retry skips cards", async () => {
    const { fresh, bytes } = await abandonImport("create");
    const before = reopenVault(fresh);
    await expect(run(fresh, true, SchedulerKind.SM2, bytes)).rejects.toThrow(
        /cannot safely resume/i,
    );
    await expect(run(fresh, true, SchedulerKind.SM2, bytes)).rejects.not.toThrow(
        /normal retry skips/i,
    );
    expect(fresh.texts).toEqual(before.texts);
});
