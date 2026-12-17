/**
 * Not a check: a measurement of a whole sync pass's deck map (readDeckMap and what the pass does with it) over a fake
 * Anki, for `scripts/measure-deck-map.mjs pass`. Skipped unless MEASURE_DECK_MAP is set (to "notes,cards per note").
 * A 0.26 import-only user's first syncs: every older note in the pull folder has guid cards Anki cannot tell of, and
 * one card of each was edited in Anki, so every note waits in the bulk entry and is matched by text on every pass.
 */
import { SyncRunner } from "src/anki-sync/sync-runner";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { settings, setup } from "./sync-setup";

const IMPORTED = "Flashcards/Imported";
const shape = process.env.MEASURE_DECK_MAP;
const run = shape === undefined ? describe.skip : describe;

run("deck map pass measurement", () => {
    beforeAll(() => {
        unitTestSetupStandardDataStoreAlgorithm(settings);
    });

    test(
        "older notes, cold then warm",
        async () => {
            const [notes, perNote] = (shape ?? "60,50").split(",").map(Number);
            const files: Record<string, string> = {};
            for (let n = 0; n < notes; n++) {
                const cards: string[] = [];
                for (let c = 0; c < perNote; c++)
                    cards.push(`q${c} of deck ${n}::a${c}\n<!--anki:g${n}_${c}-->`);
                files[`${IMPORTED}/Deck${n}/Deck${n}.md`] =
                    `#flashcards/Deck${n}\n\n${cards.join("\n\n")}\n`;
            }
            const env = setup(files, { ankiLinkedDecks: ["flashcards/Other"] });
            for (let n = 0; n < notes; n++)
                for (let c = 0; c < perNote; c++)
                    env.fake.addFakeNote({
                        deck: `Deck${n}`,
                        fields: { Front: `q${c} of deck ${n}`, Back: c === 0 ? "edited" : `a${c}` },
                    });
            let reads = 0;
            const readText = env.vault.readText.bind(env.vault);
            env.vault.readText = (path: string) => {
                reads++;
                return readText(path);
            };
            const measurePass = async (runner: SyncRunner) => {
                reads = 0;
                const from = env.fake.calls.length;
                const started = performance.now();
                const report = await runner.syncNow();
                const ms = Math.round(performance.now() - started);
                const calls: Record<string, number> = {};
                for (const call of env.fake.calls.slice(from))
                    calls[call.action] = (calls[call.action] ?? 0) + 1;
                expect(report.errors).toEqual([]);
                return {
                    ms,
                    vaultReads: reads,
                    ankiCalls: calls,
                    deckNotes: report.deckNotes.length,
                };
            };
            const cold = await measurePass(env.runner);
            const warm = await measurePass(env.runner);
            const again = await measurePass(env.runner);
            console.log(
                `MEASURE ${JSON.stringify({ notes, perNote, cards: notes * perNote, ankiNotes: notes * perNote, cold, warm, again })}`,
            );
        },
        30 * 60_000,
    );
});
