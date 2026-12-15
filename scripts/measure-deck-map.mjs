// Not shipped (not in the build or the package). Measures the resolver path of a sync pass over vaults of 1,000,
// 10,000 and 50,000 cards: NoteFactsCache.read + resolveDeckMap, cold then warm. Prints JSON.
//   npx tsx scripts/measure-deck-map.mjs [outDir]
// With `pass`, measures whole sync passes over a fake Anki instead (tests/unit/anki-sync/deck-map-measure.test.ts, run
// by jest): older notes in the pull folder that Anki cannot tell of, matched by text against as many Anki notes;
// cold, warm and again, with the vault reads and Anki calls of each. Prints JSON.
//   node scripts/measure-deck-map.mjs pass [notes,cardsPerNote ...]
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const SIZES = [1000, 10000, 50000];
const SHAPES = [50, 5]; // cards per deck note: a typical vault, and many small decks
const TAG = "#flashcards";

async function measure(cards, root, CARDS_PER_NOTE) {
    const { NoteFactsCache } = await import("../src/import-export/note-facts.ts");
    const { resolveDeckMap } = await import("../src/import-export/deck-map.ts");
    const notes = Math.ceil(cards / CARDS_PER_NOTE);
    const decks = [];
    for (let i = 0; i < notes; i++) {
        const deck = `Science::Topic${Math.floor(i / 10)}::Deck${i}`;
        decks.push(deck);
        const dir = path.join(root, "Anki", "Science", `Topic${Math.floor(i / 10)}`, `Deck${i}`);
        fs.mkdirSync(dir, { recursive: true });
        const body = [];
        for (let c = 0; c < CARDS_PER_NOTE && i * CARDS_PER_NOTE + c < cards; c++) {
            const g = `g${i}_${c}`;
            body.push(`What is item ${c} of deck ${i}?::Answer ${c}\n<!--anki:${g}-->\n`);
        }
        fs.writeFileSync(
            path.join(dir, `Deck${i}.md`),
            `${TAG}/Science/Topic${Math.floor(i / 10)}/Deck${i}\n<!--anki-deck:${deck}-->\n\n${body.join("\n")}`,
        );
    }
    // A few plain notes that are not deck notes
    for (let i = 0; i < Math.min(200, Math.ceil(notes / 5)); i++)
        fs.writeFileSync(path.join(root, `plain${i}.md`), `just text ${i}\n`);

    let reads = 0;
    const walk = (dir, out = []) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) walk(p, out);
            else if (e.name.endsWith(".md")) out.push(p);
        }
        return out;
    };
    const rel = (p) => path.relative(root, p).split(path.sep).join("/");
    const vault = {
        async listNotes() {
            return walk(root).map(rel);
        },
        async listAllNotes() {
            return walk(root).map((p) => {
                const s = fs.statSync(p);
                return { path: rel(p), mtime: s.mtimeMs, size: s.size };
            });
        },
        async readText(p) {
            reads++;
            return fs.readFileSync(path.join(root, p), "utf8");
        },
    };
    const cache = new NoteFactsCache();
    const run = async () => {
        const t0 = performance.now();
        const r = await cache.read(vault, TAG);
        const map = resolveDeckMap({
            folder: "Anki",
            flashcardTag: TAG,
            facts: r.facts,
            knownDecks: decks,
            evidence: new Map(),
            textMatches: new Map(),
            complete: true,
            ankiDecks: new Set(decks),
            vaultTags: [],
        });
        const ms = performance.now() - t0;
        const owned = [...map.notes.values()].filter((n) => n.outcome === "owned").length;
        return {
            ms: Math.round(ms),
            reads: r.reads,
            vaultReads: reads,
            owned,
            deckNotes: r.facts.length,
        };
    };
    const cold = await run();
    reads = 0;
    const warm = await run();
    return {
        cards,
        cardsPerNote: CARDS_PER_NOTE,
        notes,
        cold,
        warm,
        peakRssMB: Math.round(process.resourceUsage().maxRSS / 1024),
    };
}

const [mode, a, b] = process.argv.slice(2);
if (mode === "pass") {
    const shapes = process.argv.slice(3);
    const results = [];
    for (const shape of shapes.length > 0 ? shapes : ["20,50", "60,50"]) {
        const r = spawnSync(
            "npx",
            ["jest", "tests/unit/anki-sync/deck-map-measure.test.ts", "--coverage=false"],
            {
                encoding: "utf8",
                env: { ...process.env, MEASURE_DECK_MAP: shape },
                cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), ".."),
            },
        );
        const line = `${r.stdout}\n${r.stderr}`
            .split("\n")
            .find((text) => text.trim().startsWith("MEASURE "));
        if (r.status !== 0 || line === undefined)
            throw new Error(`${r.error ?? ""}\n${r.stdout}\n${r.stderr}`);
        results.push(JSON.parse(line.trim().slice("MEASURE ".length)));
    }
    console.log(JSON.stringify(results, null, 2));
} else if (mode === "child") {
    console.log(JSON.stringify(await measure(Number(a), b, Number(process.argv[5]))));
} else {
    const out = mode ?? fs.mkdtempSync(path.join(os.tmpdir(), "deck-map-"));
    const results = [];
    for (const per of SHAPES)
        for (const size of SIZES) {
            const root = path.join(out, `vault-${size}-${per}`);
            fs.rmSync(root, { recursive: true, force: true });
            fs.mkdirSync(root, { recursive: true });
            const r = spawnSync(
                process.execPath,
                ["--import", "tsx", process.argv[1], "child", String(size), root, String(per)],
                {
                    encoding: "utf8",
                },
            );
            if (r.status !== 0) throw new Error(r.stderr);
            results.push(JSON.parse(r.stdout.trim().split("\n").pop()));
        }
    console.log(JSON.stringify(results, null, 2));
}
