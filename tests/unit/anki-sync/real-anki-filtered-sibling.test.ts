/**
 * A note of two cards, one in a filtered deck (a study session) and the other out of place, synced twice against a real
 * Anki. It only runs against a throwaway Anki with a way to make a filtered deck (AnkiConnect has no action for it):
 *
 *   ANKI_REAL_URL=http://127.0.0.1:8766 ANKI_REAL_FILTER_CMD=/folder/the/add-on/watches \
 *     npx jest tests/unit/anki-sync/real-anki-filtered-sibling.test.ts
 *
 * The add-on reads `filtered.json` ({name, cards}) in that folder, builds the filtered deck and writes `filtered.out`.
 * Only decks whose names start with FS-CMP- are touched.
 */
import * as fs from "fs";
import * as http from "http";
import * as path from "path";

import { AnkiConnect } from "src/anki-sync/anki-connect";
import { SyncRunner } from "src/anki-sync/sync-runner";
import { SyncStateStore } from "src/anki-sync/sync-state";
import { DeviceReviewEntry } from "src/data/review-log/review-log-store";

import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";
import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { assertThrowawayAnkiUrl } from "./real-anki-guard";
import { deckOf, linkedNotesOf, MemoryAdapter, MemoryVault, settings } from "./sync-setup";

const URL_ = process.env.ANKI_REAL_URL;
const CMD = process.env.ANKI_REAL_FILTER_CMD;
const real = URL_ !== undefined && CMD !== undefined ? describe : describe.skip;

const request = (p: { url: string; body: string }): Promise<{ status: number; text: string }> =>
    new Promise((resolve, reject) => {
        const req = http.request(p.url, { method: "POST" }, (res) => {
            let text = "";
            res.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
        });
        req.on("error", reject);
        req.end(p.body);
    });

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function makeFilteredDeck(name: string, cards: number[]): Promise<void> {
    const out = path.join(CMD ?? "", "filtered.out");
    fs.rmSync(out, { force: true });
    fs.writeFileSync(path.join(CMD ?? "", "filtered.json"), JSON.stringify({ name, cards }));
    for (let tries = 0; tries < 50 && !fs.existsSync(out); tries++) await wait(200);
    const answer = JSON.parse(fs.readFileSync(out, "utf8")) as { ok?: boolean; error?: string };
    if (answer.ok !== true) throw new Error(`filtered deck not made: ${answer.error}`);
}

real("a card in a real filtered deck stays there while its sibling goes back", () => {
    beforeAll(() => {
        assertThrowawayAnkiUrl(URL_ ?? "");
        unitTestSetupStandardDataStoreAlgorithm(settings);
    });

    test.each<[string, 0 | 1, string]>([["the stray card first", 1, "B"]])(
        "%s",
        async (_, protectedAt, letter) => {
            // Fresh names each run: the throwaway Anki keeps what earlier runs made
            const tag = `${letter}${Date.now().toString(36)}`;
            const study = `FS-CMP-Study${tag}`;
            const stray = `FS-CMP-Stray${tag}`;
            const session = `FS-CMP-Session${tag}`;
            const client = new AnkiConnect(URL_ ?? "", request);
            const over = { ...settings, ankiLinkedDecks: [`flashcards/${study}`] };
            const vault = new MemoryVault();
            vault.texts.set("Notes/a.md", `#flashcards/${study}\n\nhola${tag}:::hello${tag}\n`);
            const runner = new SyncRunner({
                client,
                settings: () => over,
                store: new SyncStateStore(
                    new MemoryAdapter() as unknown as ConstructorParameters<
                        typeof SyncStateStore
                    >[0],
                    ".obsidian/plugins/fs",
                    "mac",
                ),
                vault,
                deckRoot: () => deckOf(vault, over),
                indexReady: () => true,
                vaultPaths: () => [...vault.texts.keys(), ...vault.binaries.keys()],
                linkedNotePaths: () => linkedNotesOf(vault, over),
                reviewLog: () => ({
                    readAllWithDevice: () => Promise.resolve([] as DeviceReviewEntry[]),
                }),
                notesWritten: () => Promise.resolve(),
                htmlToMarkdown: simpleHtmlToMarkdown,
            });
            expect((await runner.syncNow()).errors).toEqual([]);

            const noteIds = await client.call<number[]>("findNotes", { query: `deck:"${study}"` });
            expect(noteIds).toHaveLength(1);
            const [info] = await client.call<{ cards: number[]; fields: unknown }[]>("notesInfo", {
                notes: noteIds,
            });
            expect(info.cards).toHaveLength(2);
            // Review history on both cards
            await client.call("answerCards", {
                answers: info.cards.map((cardId) => ({ cardId, ease: 3 })),
            });
            const [protectedId, strayId] =
                protectedAt === 0 ? [info.cards[0], info.cards[1]] : [info.cards[1], info.cards[0]];
            await client.call("createDeck", { deck: stray });
            await client.call("changeDeck", { cards: [strayId], deck: stray });
            await makeFilteredDeck(session, [protectedId]);

            const deckNames = async () => {
                const cards = await client.call<{ cardId: number; deckName: string }[]>(
                    "cardsInfo",
                    {
                        cards: info.cards,
                    },
                );
                return Object.fromEntries(cards.map((card) => [card.cardId, card.deckName]));
            };
            const history = () => client.call("getReviewsOfCards", { cards: info.cards });
            expect(await deckNames()).toEqual({ [protectedId]: session, [strayId]: stray });
            const reviews = await history();
            const fields = (
                await client.call<{ fields: unknown }[]>("notesInfo", { notes: noteIds })
            )[0].fields;

            expect((await runner.syncNow()).errors).toEqual([]);
            expect((await runner.syncNow()).errors).toEqual([]);

            expect(await deckNames()).toEqual({ [protectedId]: session, [strayId]: study });
            expect(
                await client.call("findCards", { query: `cid:${protectedId} deck:filtered` }),
            ).toEqual([protectedId]);
            const after = await client.call<{ cards: number[]; fields: unknown }[]>("notesInfo", {
                notes: noteIds,
            });
            expect(after[0].cards).toEqual(info.cards);
            expect(after[0].fields).toEqual(fields);
            expect(await history()).toEqual(reviews);
        },
    );
});
