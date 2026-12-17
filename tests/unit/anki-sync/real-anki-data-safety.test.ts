/**
 * Due dates during a study session, a changed card type and cards made in Anki, synced against a real Anki. It runs only
 * against a throwaway Anki, set up as `real-anki-filtered-sibling.test.ts` says:
 *
 *   ANKI_REAL_URL=http://127.0.0.1:8766 ANKI_REAL_FILTER_CMD=/folder/the/add-on/watches \
 *     npx jest tests/unit/anki-sync/real-anki-data-safety.test.ts
 *
 * Only decks whose names start with FS-SAFE- are touched.
 */
import * as fs from "fs";
import * as http from "http";
import * as path from "path";

import { modelFor } from "src/anki-sync/note-types";
import { decodeGuid } from "src/import-export/guid-comment";
import { moment } from "src/utils/moment-en";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeAnki } from "./fake-anki";
import { assertThrowawayAnkiUrl } from "./real-anki-guard";
import { settings, setup } from "./sync-setup";

const URL_ = process.env.ANKI_REAL_URL;
const CMD = process.env.ANKI_REAL_FILTER_CMD;
const real = URL_ !== undefined && CMD !== undefined ? describe : describe.skip;

const request = (p: { url: string; body: string }): Promise<{ status: number; text: string }> =>
    new Promise((resolve, reject) => {
        const url = p.url.replace("http://127.0.0.1:8765", URL_ ?? "");
        const req = http.request(url, { method: "POST", agent: false }, (res) => {
            let text = "";
            res.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
        });
        req.on("error", reject);
        req.end(p.body);
    });

async function anki<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    const body = JSON.stringify({ action, version: 6, params });
    const reply = JSON.parse((await request({ url: URL_ ?? "", body })).text) as {
        result: T;
        error: string | null;
    };
    if (reply.error !== null) throw new Error(`${action}: ${reply.error}`);
    return reply.result;
}

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** Builds (or, with no cards, empties) a filtered deck with the add-on. */
async function filteredDeck(name: string, cards: number[]): Promise<void> {
    const out = path.join(CMD ?? "", "filtered.out");
    fs.rmSync(out, { force: true });
    fs.writeFileSync(path.join(CMD ?? "", "filtered.json"), JSON.stringify({ name, cards }));
    for (let tries = 0; tries < 50 && !fs.existsSync(out); tries++) await wait(200);
    const answer = JSON.parse(fs.readFileSync(out, "utf8")) as { ok?: boolean; error?: string };
    if (answer.ok !== true) throw new Error(`filtered deck not made: ${answer.error}`);
}

const day = (n: number) => moment().startOf("day").add(n, "days").format("YYYY-MM-DD");
const A = "Notes/a.md";
type Note = {
    cards: number[];
    modelName: string;
    tags: string[];
    fields: Record<string, { value: string }>;
};

real("sync data safety against a real Anki", () => {
    beforeAll(() => {
        assertThrowawayAnkiUrl(URL_ ?? "");
        unitTestSetupStandardDataStoreAlgorithm(settings);
    });

    async function start(cards: string) {
        const deck = `FS-SAFE-${Date.now().toString(36)}`;
        const fake = new FakeAnki();
        Object.assign(fake, { request });
        const base = setup({});
        const made = setup(
            { [A]: `#flashcards/${deck}\n\n${cards}\n` },
            { ankiLinkedDecks: [`flashcards/${deck}`] },
            { fake, vault: base.vault, store: base.store },
        );
        await anki("createDeck", { deck });
        const sync = async () => {
            // Anki stamps a card's changes in whole seconds: a change is made in another second than the sync before it
            await wait(1100);
            const report = await made.runner.syncNow();
            await wait(1100);
            expect(made.runner.status).toBe("synced");
            expect(report.errors).toEqual([]);
            return report;
        };
        const noteOf = async (front: string): Promise<{ id: number } & Note> => {
            const text = made.vault.texts.get(A);
            const at = text.indexOf(front);
            const guid = decodeGuid(/<!--anki:([^>]+)-->/.exec(text.slice(at))[1]);
            const [id] = await anki<number[]>("findNotes", { query: `"FS id:${guid}"` });
            return { id, ...(await anki<Note[]>("notesInfo", { notes: [id] }))[0] };
        };
        const edit = (from: string, to: string) =>
            made.vault.texts.set(A, made.vault.texts.get(A).replace(from, to));
        return { ...made, deck, sync, noteOf, edit };
    }

    test("a study session changes no date, and its end brings the new ones", async () => {
        const { vault, sync, noteOf, deck } = await start("aa::1\n\nbb::2\n\ncc::3");
        await sync();
        const ids = [];
        for (const front of ["aa", "bb", "cc"]) ids.push((await noteOf(front)).cards[0]);
        for (const [at, id] of ids.entries())
            await anki("setDueDate", { cards: [id], days: `${5 + at}!` });
        await sync();
        expect(vault.texts.get(A)).toMatch(new RegExp(`aa::1\\n<!--SR:!${day(5)},`));
        const session = `${deck}-session`;
        await filteredDeck(session, ids.slice(0, 2));
        await anki("setDueDate", { cards: [ids[2]], days: "20!" });
        await sync();
        const during = vault.texts.get(A);
        expect(during).toMatch(new RegExp(`aa::1\\n<!--SR:!${day(5)},`));
        expect(during).toMatch(new RegExp(`bb::2\\n<!--SR:!${day(6)},`));
        expect(during).toMatch(new RegExp(`cc::3\\n<!--SR:!${day(20)},`));
        await filteredDeck(session, []);
        await anki("setDueDate", { cards: [ids[0]], days: "30!" });
        await sync();
        expect(vault.texts.get(A)).toMatch(new RegExp(`aa::1\\n<!--SR:!${day(30)},`));
    });

    test.each([
        ["hola::hello", "The capital is ==Madrid==", "cloze", 1],
        ["hola::hello", "hola:::hello", "reversed", 2],
        ["The capital is ==Madrid==", "hola::hello", "basic", 1],
    ] as const)(
        "%s made %s: waits, then changes with its history",
        async (from, to, kind, count) => {
            const { vault, sync, noteOf, edit, runner } = await start(`${from}\n\nplain::card`);
            await sync();
            const before = await noteOf(from);
            await anki("addTags", { notes: [before.id], tags: "made-in-anki" });
            await anki("answerCards", { answers: [{ cardId: before.cards[0], ease: 3 }] });
            await sync();
            const history = await anki("getReviewsOfCards", { cards: [before.cards[0]] });
            edit(from, to);
            const text = vault.texts.get(A);
            const report = await sync();
            expect(report.pushed).toBe(0);
            expect(vault.texts.get(A)).toBe(text);
            expect(report.unlinked).toMatchObject([{ reason: "type-changed" }]);
            await runner.resolve(report.unlinked[0], "change-type");
            const after = await noteOf(to);
            expect(after.id).toBe(before.id);
            expect(after.modelName).toBe(modelFor(kind));
            expect(after.tags).toContain("made-in-anki");
            expect(after.cards).toHaveLength(count);
            expect(after.cards).toContain(before.cards[0]);
            expect(await anki("getReviewsOfCards", { cards: [before.cards[0]] })).toEqual(history);
            const last = await sync();
            expect([last.pushed, last.pulled, last.unlinked]).toEqual([0, 0, []]);
        },
    );

    test("a reversed card made basic has no button", async () => {
        const { sync, edit, noteOf } = await start("hola:::hello");
        await sync();
        edit("hola:::hello", "hola::hello");
        expect((await sync()).unlinked).toMatchObject([{ reason: "type-changed", byHand: true }]);
        expect((await noteOf("hola")).modelName).toBe(modelFor("reversed"));
    });

    test("cards made in Anki are not rewritten there, and a cloze can be read", async () => {
        const { vault, sync, deck, over } = await start("plain::card");
        await sync();
        const fields = {
            Front: "what is std::cout",
            Back: '<span style="color: red">a stream</span>',
        };
        const options = { allowDuplicate: true };
        const cloze = { Text: "{{c1::Paris}} is in France", "Back Extra": "" };
        const made = [
            await anki<number>("addNote", {
                note: { deckName: deck, modelName: "Basic", fields, options },
            }),
            await anki<number>("addNote", {
                note: { deckName: deck, modelName: "Cloze", fields: cloze, options },
            }),
        ];
        const read = async () =>
            (await anki<Note[]>("notesInfo", { notes: made })).map((note) =>
                Object.fromEntries(Object.entries(note.fields).map(([k, v]) => [k, v.value])),
            );
        for (let pass = 0; pass < 3; pass++) {
            const report = await sync();
            expect([report.pushed, report.deletions]).toEqual([0, []]);
        }
        expect(await read()).toEqual([fields, cloze]);
        expect([...vault.texts.values()].join("\n")).toContain("{{1;;Paris}} is in France");
        expect(over.clozePatterns).toHaveLength(2);
    });
});
