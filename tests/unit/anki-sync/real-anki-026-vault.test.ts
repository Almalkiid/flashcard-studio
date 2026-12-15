/**
 * @jest-environment node
 *
 * A vault imported by Flashcard Studio 0.26 (a folder of its notes), synced by this branch against a real Anki that holds
 * the same package (spec, Review Focus 1: today's text conversion must give 0.26's hashes, or every deck note would fall
 * to Fix by hand). It talks to a real Anki, so it only runs when both are set, and ANKI_REAL_URL must be a throwaway Anki:
 *
 *   ANKI_REAL_URL=http://127.0.0.1:8766 ANKI_REAL_026_VAULT=/path/to/vault npx jest tests/unit/anki-sync/real-anki-026-vault.test.ts
 *
 * The vault folder is only read: the sync runs over an in-memory copy of it. Set ANKI_REAL_026_OUT to a folder to get
 * the copy after the first pass and the report as JSON.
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
const VAULT = process.env.ANKI_REAL_026_VAULT;
const OUT = process.env.ANKI_REAL_026_OUT;
const real = URL_ !== undefined && VAULT !== undefined ? describe : describe.skip;

const linked = { ...settings, ankiLinkedDecks: ["flashcards"] };

function readVault(root: string, vault: MemoryVault): void {
    const walk = (dir: string): void => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else {
                const rel = path.relative(root, full).split(path.sep).join("/");
                if (entry.name.endsWith(".md")) vault.texts.set(rel, fs.readFileSync(full, "utf8"));
                else vault.binaries.set(rel, new Uint8Array(fs.readFileSync(full)));
            }
        }
    };
    walk(root);
}

real("a vault imported by 0.26, synced with a real Anki that holds the same package", () => {
    beforeAll(() => {
        assertThrowawayAnkiUrl(URL_ ?? "");
        unitTestSetupStandardDataStoreAlgorithm(linked);
    });

    test("every unedited deck note is owned and nothing waits in Fix by hand", async () => {
        const vault = new MemoryVault();
        readVault(VAULT, vault);
        const before = new Map(vault.texts);
        const request = (p: {
            url: string;
            body: string;
        }): Promise<{ status: number; text: string }> =>
            new Promise((resolve, reject) => {
                const req = http.request(p.url, { method: "POST" }, (res) => {
                    let text = "";
                    res.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
                    res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
                });
                req.on("error", reject);
                req.end(p.body);
            });
        const store = new SyncStateStore(
            new MemoryAdapter() as unknown as ConstructorParameters<typeof SyncStateStore>[0],
            ".obsidian/plugins/fs",
            "mac",
        );
        const entries: DeviceReviewEntry[] = [];
        const runner = new SyncRunner({
            client: new AnkiConnect(URL_, request),
            settings: () => linked,
            store,
            vault,
            deckRoot: () => deckOf(vault, linked),
            indexReady: () => true,
            vaultPaths: () => [...vault.texts.keys(), ...vault.binaries.keys()],
            linkedNotePaths: () => linkedNotesOf(vault, linked),
            reviewLog: () => ({ readAllWithDevice: () => Promise.resolve(entries) }),
            notesWritten: () => Promise.resolve(),
            htmlToMarkdown: simpleHtmlToMarkdown,
        });
        const first = await runner.syncNow();
        const changed = [...vault.texts]
            .filter(([p, text]) => before.get(p) !== text)
            .map(([p, text]) => ({ path: p, head: text.split("\n").slice(0, 3) }));
        const added = [...vault.texts.keys()].filter((p) => !before.has(p));
        const second = await runner.syncNow();
        if (OUT !== undefined) {
            fs.mkdirSync(OUT, { recursive: true });
            fs.writeFileSync(
                path.join(OUT, "report.json"),
                JSON.stringify({ first, second, changed, added }, null, 2),
            );
            for (const [p, text] of vault.texts) {
                fs.mkdirSync(path.dirname(path.join(OUT, "vault-after", p)), { recursive: true });
                fs.writeFileSync(path.join(OUT, "vault-after", p), text);
            }
        }
        expect(first.errors).toEqual([]);
        expect(first.deckNotes).toEqual([]);
        expect(first.unlinked).toEqual([]);
        expect(first.conflicts).toEqual([]);
        expect(second).toMatchObject({ pushed: 0, pulled: 0, deckNotes: [], unlinked: [] });
    });
});
