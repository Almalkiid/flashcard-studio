import { browser } from "@wdio/globals";
import { Deck, Note, Notetype, Package } from "ankipack";
import { spawnSync } from "child_process";
import * as fs from "fs";
import { after, before, describe, it } from "mocha";
import * as path from "path";
import initSqlJs from "sql.js";
import { obsidianPage } from "wdio-obsidian-service";

import { assertThrowawayAnkiUrl } from "../../unit/anki-sync/real-anki-guard";
import {
    answerEasy,
    openReview,
    pluginId,
    setSettings,
    showAnswer,
    waitForPlugin,
} from "../card-syntax-helpers";
import { isMobile } from "../settings-helpers";

// A measured scenario of the Anki import and the two-way sync against a real Anki, the same for every plugin of a
// comparison. It records numbers and what each step did; it asserts nothing about them. It changes the Anki it talks
// to, so it only runs when ANKI_REAL_URL is set (a throwaway Anki, see assertThrowawayAnkiUrl), and it only makes,
// moves and deletes decks and notes whose deck starts with "FS-CMP-".
//
//   ANKI_REAL_URL=http://127.0.0.1:8766 ANKI_COMPARE_PHASE=small ANKI_COMPARE_OUT=/path/small.json \
//     npx wdio run ./wdio.conf.mts --spec anki-compare-scenario
//
// ANKI_COMPARE_PHASE: small (steps 1-10, 2 decks of 20 cards), big (5,000 cards: first sync, warm sync, sync after
// editing 10 cards), kill (5,000 cards; Anki is killed during the first sync, started again, and synced again: needs
// ANKI_COMPARE_PID of the throwaway Anki and ANKI_COMPARE_BASE, its base folder, to start it again).
// Step 6 renames an Anki deck, which AnkiConnect cannot do: a throwaway add-on in the throwaway profile does it from
// the command file ANKI_COMPARE_CMD/rename.json (see renameDeck below).

const ANKI_URL = process.env.ANKI_REAL_URL;
const PHASE = process.env.ANKI_COMPARE_PHASE ?? "small";
const OUT = process.env.ANKI_COMPARE_OUT ?? "";
const CMD_DIR = process.env.ANKI_COMPARE_CMD ?? "";
const PREFIX = "FS-CMP-";
// How Anki starts the first sync: "package" holds the same notes as the package (an Anki user's own deck), "empty-decks"
// has the two decks with no notes (the plugin pushes them). MODEL is the note type of the package's notes.
const START = process.env.ANKI_COMPARE_START ?? "package";
const MODEL = process.env.ANKI_COMPARE_MODEL ?? "Basic";
const TAG = "#cmp";
const FOLDER = "Flashcards/Imported";

const CHEMISTRY: [string, string][] = [
    ["Symbol for hydrogen", "H"],
    ["Symbol for helium", "He"],
    ["Symbol for sodium", "Na"],
    ["Symbol for iron", "Fe"],
    ["Symbol for gold", "Au"],
    ["Symbol for silver", "Ag"],
    ["Symbol for potassium", "K"],
    ["Chemical formula of water", "H2O"],
    ["Chemical formula of table salt", "NaCl"],
    ["Chemical formula of carbon dioxide", "CO2"],
    ["Atomic number of carbon", "6"],
    ["Atomic number of oxygen", "8"],
    ["Atomic number of nitrogen", "7"],
    ["pH of pure water at 25 C", "7"],
    ["Lightest element", "Hydrogen"],
    ["Most abundant gas in Earth's air", "Nitrogen"],
    ["Noble gas used in balloons", "Helium"],
    ["Particle with negative charge in an atom", "Electron"],
    ["Particle with positive charge in an atom", "Proton"],
    ["Bond formed by sharing electrons", "Covalent bond"],
];
const CELLS: [string, string][] = [
    ["Organelle that makes most of the cell's ATP", "Mitochondrion"],
    ["Organelle that holds the DNA", "Nucleus"],
    ["Site of protein synthesis", "Ribosome"],
    ["Organelle of photosynthesis", "Chloroplast"],
    ["Barrier around the cell", "Cell membrane"],
    ["Rigid outer layer of a plant cell", "Cell wall"],
    ["Organelle that packages and ships proteins", "Golgi apparatus"],
    ["Network of membranes with ribosomes", "Rough endoplasmic reticulum"],
    ["Organelle that digests waste", "Lysosome"],
    ["Fluid that fills the cell", "Cytoplasm"],
    ["Storage compartment of a plant cell", "Vacuole"],
    ["Cell division that makes two identical cells", "Mitosis"],
    ["Cell division that makes gametes", "Meiosis"],
    ["Molecule that carries genetic information", "DNA"],
    ["Molecule that carries the message to the ribosome", "mRNA"],
    ["Cells without a nucleus", "Prokaryotes"],
    ["Cells with a nucleus", "Eukaryotes"],
    ["Process of a cell taking in material by engulfing it", "Endocytosis"],
    ["Movement of water across a membrane", "Osmosis"],
    ["Scientist who named the cell", "Robert Hooke"],
];

interface Card {
    deck: string;
    guid: string;
    front: string;
    back: string;
}

function smallCards(): Card[] {
    const make = (deck: string, tag: string, list: [string, string][]): Card[] =>
        list.map(([front, back], i) => ({
            deck,
            guid: `cmp-${tag}-${String(i + 1).padStart(3, "0")}`,
            front,
            back,
        }));
    return [
        ...make(`${PREFIX}Chemistry`, "chem", CHEMISTRY),
        ...make(`${PREFIX}Biology::Cells`, "cell", CELLS),
    ];
}

/** `decks` decks of `perDeck` generated arithmetic cards. */
function bigCards(decks: number, perDeck: number): Card[] {
    const cards: Card[] = [];
    for (let d = 1; d <= decks; d++)
        for (let n = 1; n <= perDeck; n++)
            cards.push({
                deck: `${PREFIX}Big${d}`,
                guid: `cmp-big-${d}-${String(n).padStart(4, "0")}`,
                front: `Deck ${d} item ${n}: what is ${n} times ${d + 1}?`,
                back: String(n * (d + 1)),
            });
    return cards;
}

async function buildPackage(cards: Card[]): Promise<Uint8Array> {
    const SQL = await initSqlJs();
    const basic =
        MODEL === "Basic"
            ? Notetype.basic()
            : new Notetype({
                  name: MODEL,
                  fields: [{ name: "Front" }, { name: "Back" }],
                  templates: [
                      {
                          name: "Card 1",
                          questionFormat: "{{Front}}",
                          answerFormat: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}",
                      },
                  ],
              });
    const decks = new Map<string, Deck>();
    for (const card of cards) {
        let deck = decks.get(card.deck);
        if (deck === undefined) {
            deck = new Deck({ name: card.deck });
            decks.set(card.deck, deck);
        }
        deck.addNote(
            new Note({ notetype: basic, fields: [card.front, card.back], guid: card.guid }),
        );
    }
    const pack = new Package();
    for (const deck of decks.values()) pack.addDeck(deck);
    return pack.toUint8Array(SQL);
}

// ---- Anki (AnkiConnect) ----

async function anki<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    const reply = await fetch(ANKI_URL as string, {
        method: "POST",
        body: JSON.stringify({ action, version: 6, params }),
    });
    const { result, error } = (await reply.json()) as { result: T; error: string | null };
    if (error !== null) throw new Error(`AnkiConnect ${action}: ${error}`);
    return result;
}

interface NoteInfo {
    noteId: number;
    mod: number;
    cards: number[];
    fields: Record<string, { value: string }>;
}

async function notesInfo(ids: number[]): Promise<NoteInfo[]> {
    const out: NoteInfo[] = [];
    for (let i = 0; i < ids.length; i += 500)
        out.push(...(await anki<NoteInfo[]>("notesInfo", { notes: ids.slice(i, i + 500) })));
    return out;
}

const ours = `"deck:${PREFIX}*"`;

/** Every note of a deck the run made, with its deck. */
async function ankiNotes(): Promise<(NoteInfo & { deck: string; front: string })[]> {
    const ids = await anki<number[]>("findNotes", { query: ours });
    const infos = await notesInfo(ids);
    const cardIds = infos.flatMap((info) => info.cards);
    const cards: { cardId: number; deckName: string }[] = [];
    for (let i = 0; i < cardIds.length; i += 1000)
        cards.push(
            ...(await anki<{ cardId: number; deckName: string }[]>("cardsInfo", {
                cards: cardIds.slice(i, i + 1000),
            })),
        );
    const deckOf = new Map(cards.map((card) => [card.cardId, card.deckName]));
    return infos.map((info) => ({
        ...info,
        deck: deckOf.get(info.cards[0]) ?? "?",
        front: stripHtml(info.fields.Front?.value ?? ""),
    }));
}

function stripHtml(html: string): string {
    return html
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .trim();
}

/** Deletes only what the run made: notes in FS-CMP- decks, then those decks. */
async function clearOurDecks(): Promise<void> {
    const notes = await anki<number[]>("findNotes", { query: ours });
    for (let i = 0; i < notes.length; i += 500)
        await anki("deleteNotes", { notes: notes.slice(i, i + 500) });
    const decks = (await anki<string[]>("deckNames")).filter((name) => name.startsWith(PREFIX));
    // One at a time: deleting a parent deck deletes its subdecks, which are then no longer there
    for (const deck of decks)
        if ((await anki<string[]>("deckNames")).includes(deck))
            await anki("deleteDecks", { decks: [deck], cardsToo: true });
}

async function ourDeckNames(): Promise<string[]> {
    return (await anki<string[]>("deckNames")).filter((name) => name.startsWith(PREFIX)).sort();
}

async function renameDeck(oldName: string, newName: string): Promise<{ ok: boolean }> {
    if (CMD_DIR === "") throw new Error("ANKI_COMPARE_CMD is not set");
    if (!oldName.startsWith(PREFIX) || !newName.startsWith(PREFIX))
        throw new Error("only FS-CMP- decks are renamed");
    const out = path.join(CMD_DIR, "rename.out");
    fs.rmSync(out, { force: true });
    fs.writeFileSync(
        path.join(CMD_DIR, "rename.json"),
        JSON.stringify({ old: oldName, new: newName }),
    );
    const started = Date.now();
    while (!fs.existsSync(out) && Date.now() - started < 15000)
        await new Promise((resolve) => setTimeout(resolve, 200));
    if (!fs.existsSync(out)) throw new Error("the rename add-on did not answer");
    return JSON.parse(fs.readFileSync(out, "utf8")) as { ok: boolean };
}

async function reviewCounts(cardIds: number[]): Promise<Record<string, number[]>> {
    const history = await anki<Record<string, { id: number }[]>>("getReviewsOfCards", {
        cards: cardIds,
    });
    return Object.fromEntries(
        Object.entries(history).map(([card, reviews]) => [card, reviews.map((r) => r.id)]),
    );
}

/** The days from today that each card is due on (review cards only), through Anki's own search. */
async function dueOffsets(cardIds: number[]): Promise<Record<string, number | null>> {
    const out: Record<string, number | null> = Object.fromEntries(
        cardIds.map((id) => [String(id), null]),
    );
    if (cardIds.length === 0) return out;
    const list = cardIds.map((id) => `cid:${id}`).join(" OR ");
    for (let day = 0; day <= 30; day++) {
        const found = await anki<number[]>("findCards", { query: `(${list}) prop:due=${day}` });
        for (const id of found) out[String(id)] = day;
    }
    return out;
}

// ---- the vault ----

const vaultPath = (relative: string): string => path.join(obsidianPage.getVaultPath(), relative);

function walk(dir: string, out: string[] = []): string[] {
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (entry.name.endsWith(".md")) out.push(full);
    }
    return out;
}

interface VaultCard {
    file: string;
    front: string;
    guid: string;
    block: string;
}

/** The cards of the notes under Flashcards/Imported: a card is a blank-line separated block with an anki comment. */
function vaultCards(): VaultCard[] {
    const root = vaultPath(FOLDER);
    const cards: VaultCard[] = [];
    for (const file of walk(root)) {
        const text = fs.readFileSync(file, "utf8");
        for (const block of text.split(/\n[ \t]*\n/)) {
            const guid = /<!--anki:([^>]+)-->/.exec(block)?.[1];
            if (guid === undefined) continue;
            cards.push({
                file: path.relative(obsidianPage.getVaultPath(), file),
                front: (block.split("\n").find((line) => line.trim() !== "") ?? "").trim(),
                guid,
                block,
            });
        }
    }
    return cards;
}

function vaultFilesMeta(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const file of walk(obsidianPage.getVaultPath())) {
        if (file.includes(`${path.sep}.obsidian${path.sep}`)) continue;
        const stat = fs.statSync(file);
        out[path.relative(obsidianPage.getVaultPath(), file)] = `${stat.mtimeMs}:${stat.size}`;
    }
    return out;
}

/** The text of every note with the comments the sync writes removed, to see whether card text was damaged. */
function vaultBareText(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const file of walk(vaultPath(FOLDER)))
        out[path.relative(obsidianPage.getVaultPath(), file)] = fs
            .readFileSync(file, "utf8")
            .replace(/<!--(anki|SR):[^>]*-->\n?/g, "");
    return out;
}

const dupFronts = (fronts: string[]): number => fronts.length - new Set(fronts).size;

function localDay(time: Date): string {
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`;
}

/** The local due day of a schedule comment's first segment (SM-2 `!date,...` or FSRS `!fsrs,<ISO time>,...`). */
function dueDay(block: string): string | null {
    const fields = /<!--SR:!([^>]*)-->/.exec(block)?.[1].split(",");
    if (fields === undefined) return null;
    return fields[0] === "fsrs" ? localDay(new Date(fields[1])) : fields[0];
}

function daysFromToday(day: string | null): number | null {
    if (day === null) return null;
    const [y, m, d] = day.split("-").map(Number);
    const today = new Date();
    return Math.round(
        (Date.UTC(y, m - 1, d) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) /
            86400000,
    );
}

// ---- the plugin ----

interface Report {
    ms: number;
    pushed: number;
    pulled: number;
    reviewsSent: number;
    conflicts: string[];
    deletions: string[];
    unlinked: string[];
    previews: string[];
    deckNotes: string[];
    movedBack: string[];
    fileInTheWay: number;
    notSynced: number;
    errors: string[];
    status: string | null;
}

/** Starts the sync (its first pass runs at once), waits for that pass and stops the timers. */
async function firstPass(): Promise<Report> {
    return browser.executeObsidian(async ({ app }, id) => {
        type Action = { kind: string; reason?: string };
        type Pass = {
            pushed: number;
            pulled: number;
            reviewsSent: number;
            conflicts: Action[];
            deletions: Action[];
            unlinked: Action[];
            previews: Action[];
            deckNotes: Action[];
            movedBack: { deck: string; front: string }[];
            fileInTheWay: unknown[];
            notSynced: number;
            errors: string[];
        };
        type Runner = {
            status: string | null;
            onReport(listener: (report: Pass) => void): () => void;
            idle(): Promise<void>;
            stop(): void;
        };
        type Plugin = { restartAnkiSync(): void; ankiSyncRunner: Runner | null };
        const plugin = (app as unknown as { plugins: { plugins: Record<string, Plugin> } }).plugins
            .plugins[id];
        const t0 = performance.now();
        plugin.restartAnkiSync();
        const runner = plugin.ankiSyncRunner;
        if (runner === null) throw new Error("the Anki sync did not start");
        let first: Pass | null = null;
        runner.onReport((report) => (first ??= report));
        while (first === null && performance.now() - t0 < 1_200_000)
            await new Promise((resolve) => window.setTimeout(resolve, 50));
        const ms = performance.now() - t0;
        await runner.idle();
        runner.stop();
        const report = first as Pass | null;
        if (report === null) throw new Error("the first pass never reported");
        const tag = (a: Action): string => `${a.kind}:${a.reason ?? ""}`;
        return {
            ms,
            pushed: report.pushed,
            pulled: report.pulled,
            reviewsSent: report.reviewsSent,
            conflicts: report.conflicts.map(tag),
            deletions: report.deletions.map(tag),
            unlinked: report.unlinked.map(tag),
            previews: report.previews.map(tag),
            deckNotes: report.deckNotes.map(tag),
            movedBack: report.movedBack.map((m) => `${m.deck}|${m.front}`),
            fileInTheWay: report.fileInTheWay.length,
            notSynced: report.notSynced,
            errors: report.errors,
            status: runner.status,
        };
    }, pluginId);
}

/**
 * The result of the job the page started (window.__cmpJob): polled, because the driver gives up on a single request
 * that takes minutes.
 */
async function pollJob<T>(): Promise<T> {
    for (;;) {
        const job = await browser.execute(
            () =>
                (
                    window as unknown as {
                        __cmpJob?: { done: boolean; value?: unknown; error?: string };
                    }
                ).__cmpJob,
        );
        if (job?.done) {
            if (job.error !== undefined) throw new Error(job.error);
            return job.value as T;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
}

/** One pass now, timed in the page. */
async function syncPass(): Promise<Report> {
    await browser.executeObsidian(({ app }, id) => {
        const w = window as unknown as {
            __cmpJob?: { done: boolean; value?: unknown; error?: string };
        };
        w.__cmpJob = { done: false };
        void (async () => {
            type Action = { kind: string; reason?: string };
            type Pass = {
                pushed: number;
                pulled: number;
                reviewsSent: number;
                conflicts: Action[];
                deletions: Action[];
                unlinked: Action[];
                previews: Action[];
                deckNotes: Action[];
                movedBack: { deck: string; front: string }[];
                fileInTheWay: unknown[];
                notSynced: number;
                errors: string[];
            };
            type Runner = { status: string | null; syncNow(): Promise<Pass> };
            const plugin = (
                app as unknown as {
                    plugins: { plugins: Record<string, { ankiSyncRunner: Runner | null }> };
                }
            ).plugins.plugins[id];
            const runner = plugin.ankiSyncRunner;
            if (runner === null) throw new Error("the Anki sync is not running");
            const t0 = performance.now();
            const report = await runner.syncNow();
            const ms = performance.now() - t0;
            const tag = (a: Action): string => `${a.kind}:${a.reason ?? ""}`;
            return {
                ms,
                pushed: report.pushed,
                pulled: report.pulled,
                reviewsSent: report.reviewsSent,
                conflicts: report.conflicts.map(tag),
                deletions: report.deletions.map(tag),
                unlinked: report.unlinked.map(tag),
                previews: report.previews.map(tag),
                deckNotes: report.deckNotes.map(tag),
                movedBack: report.movedBack.map((m) => `${m.deck}|${m.front}`),
                fileInTheWay: report.fileInTheWay.length,
                notSynced: report.notSynced,
                errors: report.errors,
                status: runner.status,
            };
        })().then(
            (value) => (w.__cmpJob = { done: true, value }),
            (error) => (w.__cmpJob = { done: true, error: String(error) }),
        );
    }, pluginId);
    return pollJob();
}

async function indexed(file: string, tag: string): Promise<void> {
    await browser.waitUntil(
        () =>
            browser.executeObsidian(
                ({ app }, notePath, wanted) => {
                    const f = app.vault.getFileByPath(notePath);
                    const tags = f ? app.metadataCache.getFileCache(f)?.tags : undefined;
                    return (tags ?? []).some((cached) => cached.tag.startsWith(wanted));
                },
                file,
                tag,
            ),
        { timeout: 60000, timeoutMsg: `Obsidian never indexed ${file}` },
    );
}

/** Imports the package that is at `file` in the vault with the import dialog; returns the dialog's text and seconds. */
async function importPackage(file: string): Promise<{ text: string; seconds: number }> {
    await browser.executeObsidianCommand(`${pluginId}:import-anki-deck`);
    await browser.$(".fs-anki-modal").waitForDisplayed({ timeoutMsg: "the dialog never opened" });
    await browser.waitUntil(
        async () => (await browser.$(`.fs-anki-modal select option[value="${file}"]`)).isExisting(),
        { timeoutMsg: `the dialog never listed ${file}` },
    );
    const selects = await browser.$$(".fs-anki-modal select.dropdown:not(.is-measuring)");
    await selects[0].selectByAttribute("value", file);
    const button = browser.$(".fs-anki-modal .fs-anki-buttons button.mod-cta");
    await button.waitForEnabled();
    const started = Date.now();
    await browser.execute((target: HTMLElement) => target.click(), await button);
    const headline = browser.$(".fs-anki-modal .fs-anki-result-headline");
    await headline.waitForDisplayed({ timeout: 900000, timeoutMsg: "the dialog showed no result" });
    const seconds = (Date.now() - started) / 1000;
    const lines = [await headline.getText()];
    for (const detail of await browser.$$(".fs-anki-modal .fs-anki-result-details li"))
        lines.push(await detail.getText());
    await browser.keys("Escape");
    await browser.waitUntil(async () => !(await browser.$(".fs-anki-modal").isExisting()));
    return { text: lines.join("\n"), seconds };
}

async function prepareVault(cards: Card[]): Promise<void> {
    await obsidianPage.resetVault();
    await browser.executeObsidian(async ({ app }, id) => {
        const dir = `${app.vault.configDir}/plugins/${id}`;
        if (!(await app.vault.adapter.exists(dir))) await app.vault.adapter.mkdir(dir);
    }, pluginId);
    await setSettings({ flashcardTags: [TAG], ankiSyncEnabled: false, ankiLinkedDecks: [] });
    fs.mkdirSync(vaultPath("Anki"), { recursive: true });
    fs.writeFileSync(vaultPath("Anki/cmp.apkg"), await buildPackage(cards));
}

/** The deck of each top-level Anki deck of the cards, as the settings list it: the tag root, a slash, the deck. */
const linkedDecksOf = (cards: Card[]): string[] =>
    Array.from(new Set(cards.map((card) => `cmp/${card.deck.split("::")[0]}`)));

async function enableSync(linkedDecks: string[]): Promise<void> {
    await setSettings({
        ankiConnectUrl: ANKI_URL,
        ankiSyncEnabled: true,
        ankiLinkedDecks: linkedDecks,
    });
}

type PlanAction = { kind: string; reason?: string };
type SendRunner = {
    lastReport: { unlinked: PlanAction[] } | null;
    resolveAll(actions: PlanAction[], choice: string): Promise<{ error: Error }[]>;
};

/** Chooses "Send to Anki" for every card the last pass listed under needs-linking; waits for it. */
async function sendAll(): Promise<{ ms: number; entries: number; failed: string[] }> {
    await browser.executeObsidian(({ app }, id) => {
        const w = window as unknown as {
            __cmpJob?: { done: boolean; value?: unknown; error?: string };
        };
        w.__cmpJob = { done: false };
        void (async () => {
            const runner = (
                app as unknown as {
                    plugins: { plugins: Record<string, { ankiSyncRunner: SendRunner }> };
                }
            ).plugins.plugins[id].ankiSyncRunner;
            const actions = (runner.lastReport?.unlinked ?? []).filter(
                (a) => a.reason === "needs-linking",
            );
            const t0 = performance.now();
            const failed = await runner.resolveAll(actions, "send-to-anki");
            return {
                ms: performance.now() - t0,
                entries: actions.length,
                failed: failed.map((f) => String(f.error)),
            };
        })().then(
            (value) => (w.__cmpJob = { done: true, value }),
            (error) => (w.__cmpJob = { done: true, error: String(error) }),
        );
    }, pluginId);
    return pollJob();
}

/** Starts the same choice and returns at once; the outcome is read from window.__cmpSend. */
async function startSendAll(): Promise<void> {
    await browser.executeObsidian(({ app }, id) => {
        const w = window as unknown as {
            __cmpSend?: { done: boolean; ms?: number; failed?: number; error?: string };
        };
        const runner = (
            app as unknown as {
                plugins: { plugins: Record<string, { ankiSyncRunner: SendRunner }> };
            }
        ).plugins.plugins[id].ankiSyncRunner;
        const actions = (runner.lastReport?.unlinked ?? []).filter(
            (a) => a.reason === "needs-linking",
        );
        const t0 = performance.now();
        w.__cmpSend = { done: false };
        void runner.resolveAll(actions, "send-to-anki").then(
            (failed) =>
                (w.__cmpSend = { done: true, ms: performance.now() - t0, failed: failed.length }),
            (error) => (w.__cmpSend = { done: true, error: String(error) }),
        );
    }, pluginId);
}

/** Anki before the first sync: holding the package's notes, or just the decks. */
async function prepareAnki(cards: Card[]): Promise<{ seconds: number }> {
    const started = Date.now();
    if (START === "package")
        await anki<boolean>("importPackage", { path: vaultPath("Anki/cmp.apkg") });
    else for (const deck of new Set(cards.map((c) => c.deck))) await anki("createDeck", { deck });
    return { seconds: (Date.now() - started) / 1000 };
}

const results: Record<string, unknown> = {};
const note = (key: string, value: unknown): void => {
    results[key] = value;
    console.log(`CMP ${key}: ${JSON.stringify(value)}`);
};

(ANKI_URL ? describe : describe.skip)(`Anki comparison scenario (${PHASE})`, function () {
    this.timeout(14_400_000);
    let checked = false;

    before(async function () {
        if (await isMobile()) this.skip();
        assertThrowawayAnkiUrl(ANKI_URL ?? "");
        await waitForPlugin();
        // A pass over thousands of cards runs longer than the driver's default script time
        await browser.setTimeout({ script: 14_400_000 });
        if ((await ourDeckNames()).length > 0) await clearOurDecks();
        checked = true;
    });

    after(async function () {
        if (await isMobile()) return;
        await browser.executeObsidian(({ app }, id) => {
            const plugin = (
                app as unknown as {
                    plugins: {
                        plugins: Record<string, { ankiSyncRunner: { stop(): void } | null }>;
                    };
                }
            ).plugins.plugins[id];
            plugin.ankiSyncRunner?.stop();
        }, pluginId);
        await setSettings({
            ankiSyncEnabled: false,
            ankiLinkedDecks: [],
            flashcardTags: ["#flashcards"],
        });
        if (checked) {
            try {
                await clearOurDecks();
                note("leftover FS-CMP decks", await ourDeckNames());
            } catch (error) {
                note("cleanup failed", String(error));
            }
            if (OUT !== "") fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
        }
    });

    if (PHASE === "small") {
        const cards = smallCards();
        const chemistry = cards.filter((c) => c.deck === `${PREFIX}Chemistry`);
        const planned: {
            moved1?: string;
            moved5?: string[];
            edited?: string;
            delAnki?: string;
            delVault?: string;
        } = {};

        it("1. import the package: 40 cards, files, time", async function () {
            await prepareVault(cards);
            const { text, seconds } = await importPackage("Anki/cmp.apkg");
            const found = vaultCards();
            note("1 import", {
                dialog: text,
                seconds,
                cardsInVault: found.length,
                files: Array.from(new Set(found.map((c) => c.file))),
                allNotes: walk(vaultPath(FOLDER)).length,
            });
            const decks = new Set(found.map((c) => c.file));
            for (const file of decks) await indexed(file, TAG);
        });

        it("2. import the same package again: duplicates", async function () {
            const before = vaultBareText();
            const { text, seconds } = await importPackage("Anki/cmp.apkg");
            const found = vaultCards();
            note("2 re-import", {
                dialog: text,
                seconds,
                cardsInVault: found.length,
                duplicateFronts: dupFronts(found.map((c) => c.front)),
                duplicateGuids: dupFronts(found.map((c) => c.guid)),
                noteFiles: walk(vaultPath(FOLDER)).length,
                textUnchanged: JSON.stringify(before) === JSON.stringify(vaultBareText()),
            });
        });

        it("3a. first sync against an Anki that does not have the decks", async function () {
            await enableSync(linkedDecksOf(cards));
            const report = await firstPass();
            const notes = await ankiNotes();
            note("3a sync, decks not in Anki", {
                report,
                ankiNotes: notes.length,
                ankiDecks: await ourDeckNames(),
            });
        });

        it("3. first sync to Anki that holds the same package: notes, duplicates, link ids", async function () {
            // The package an Anki user exports and imports is in Anki too: load the same file into Anki
            let loaded = false;
            if (START === "package")
                loaded = await anki<boolean>("importPackage", {
                    path: vaultPath("Anki/cmp.apkg"),
                });
            else
                for (const deck of new Set(cards.map((c) => c.deck)))
                    await anki("createDeck", { deck });
            note("3 Anki before the first sync", {
                start: START,
                model: MODEL,
                loaded,
                ankiNotes: (await ankiNotes()).length,
            });
            const report = await firstPass();
            const notes = await ankiNotes();
            const perDeck: Record<string, number> = {};
            for (const n of notes) perDeck[n.deck] = (perDeck[n.deck] ?? 0) + 1;
            const found = vaultCards();
            const ankiIds = new Set(notes.map((n) => n.fields["FS id"]?.value ?? ""));
            note("3 first sync", {
                report,
                ankiNotes: notes.length,
                perDeck,
                duplicateFrontsInAnki: dupFronts(notes.map((n) => n.front)),
                notesWithFsId: notes.filter((n) => (n.fields["FS id"]?.value ?? "") !== "").length,
                distinctFsIds: ankiIds.size,
                vaultAnkiComments: found.length,
                vaultCardsWithoutAnkiNote: found.filter(
                    (c) => !notes.some((n) => n.front === c.front),
                ).length,
                ankiDecks: await ourDeckNames(),
            });
        });

        if (START === "empty-decks")
            it("3b. choose Send to Anki for every card the first sync listed under needs-linking", async function () {
                const sent = await sendAll();
                const report = await syncPass();
                const notes = await ankiNotes();
                const perDeck: Record<string, number> = {};
                for (const n of notes) perDeck[n.deck] = (perDeck[n.deck] ?? 0) + 1;
                note("3b send to Anki", {
                    sent,
                    reportAfter: report,
                    ankiNotes: notes.length,
                    perDeck,
                    duplicateFrontsInAnki: dupFronts(notes.map((n) => n.front)),
                    notesWithFsId: notes.filter((n) => (n.fields["FS id"]?.value ?? "") !== "")
                        .length,
                    noteTypes: Array.from(
                        new Set(notes.map((n) => (n as { modelName?: string }).modelName)),
                    ),
                    vaultCards: vaultCards().length,
                });
            });

        let baseline: { files: Record<string, string>; mods: Record<number, number> };
        it("4. second sync, nothing changed: writes and time", async function () {
            const notes = await ankiNotes();
            baseline = {
                files: vaultFilesMeta(),
                mods: Object.fromEntries(notes.map((n) => [n.noteId, n.mod])),
            };
            const report = await syncPass();
            const after = await ankiNotes();
            note("4 second sync", {
                report,
                vaultFilesChanged: Object.keys(vaultFilesMeta()).filter(
                    (f) => vaultFilesMeta()[f] !== baseline.files[f],
                ).length,
                ankiNotesModified: after.filter((n) => baseline.mods[n.noteId] !== n.mod).length,
                ankiNotes: after.length,
            });
        });

        const biology = `${PREFIX}Biology::Cells`;
        const renamed = `${PREFIX}Biology::CellBiology`;
        it("5. review 5 in the plugin and 5 in Anki, sync: history kept, due dates equal", async function () {
            const notesBefore = await ankiNotes();
            await openReview();
            // Several decks: the list comes first. Open the Chemistry deck
            const rows = browser.$$(".fs-view .fs-deck-container:not(.fs-is-hidden) .fs-home-deck");
            await browser.waitUntil(async () => (await rows.length) > 0, {
                timeoutMsg: "the deck list never showed",
            });
            for (const row of await rows) {
                if ((await row.$(".fs-home-deck-name").getText()).includes("Chemistry")) {
                    await browser.execute((el: HTMLElement) => el.click(), row);
                    break;
                }
            }
            const answered: string[] = [];
            for (let i = 0; i < 5; i++) {
                const shown = await showAnswer();
                answered.push(
                    (shown.front.split("\n").find((l) => l.trim() !== "") ?? "")
                        .replace(/Press Space to reveal$/, "")
                        .trim(),
                );
                await answerEasy();
            }
            await browser.keys("Escape");
            const pluginCards = notesBefore.filter((n) => answered.includes(n.front));
            const ankiCards = notesBefore.filter((n) => !answered.includes(n.front)).slice(0, 5);
            const ankiAnswers = await anki<boolean[]>("answerCards", {
                answers: ankiCards.map((n) => ({ cardId: n.cards[0], ease: 4 })),
            });
            const ankiIds = ankiCards.map((n) => n.cards[0]);
            const pluginIds = pluginCards.map((n) => n.cards[0]);
            const before = await reviewCounts([...ankiIds, ...pluginIds]);
            const report = await syncPass();
            const after = await reviewCounts([...ankiIds, ...pluginIds]);
            const offsets = await dueOffsets([...ankiIds, ...pluginIds]);
            const found = vaultCards();
            const compare = [...ankiCards, ...pluginCards].map((n) => {
                const card = found.find((c) => c.front === n.front);
                const vault = daysFromToday(card === undefined ? null : dueDay(card.block));
                return {
                    front: n.front,
                    side: ankiCards.includes(n) ? "anki" : "plugin",
                    ankiDueInDays: offsets[String(n.cards[0])],
                    vaultDueInDays: vault,
                };
            });
            note("5 reviews", {
                pluginAnswered: answered,
                ankiAnswerOk: ankiAnswers,
                report,
                reviewsBeforeSync: Object.values(before).flat().length,
                reviewsAfterSync: Object.values(after).flat().length,
                ankiOwnReviewIdsUnchanged: ankiIds.every(
                    (id) =>
                        JSON.stringify(after[String(id)]) === JSON.stringify(before[String(id)]),
                ),
                perCardReviewsAfter: Object.fromEntries(
                    Object.entries(after).map(([k, v]) => [k, v.length]),
                ),
                dueDates: compare,
                dueEqual: compare.filter((c) => c.ankiDueInDays === c.vaultDueInDays).length,
            });
        });

        const inDeck = async (name: string) => (await ankiNotes()).filter((n) => n.deck === name);

        it("7. move 1 card Chemistry -> Biology in Anki, sync", async function () {
            const target = (await ourDeckNames()).includes(renamed) ? renamed : biology;
            const pick = (await inDeck(`${PREFIX}Chemistry`)).find((n) =>
                chemistry.some((c) => c.front === n.front),
            );
            if (pick === undefined) throw new Error("no Chemistry card to move");
            planned.moved1 = pick.front;
            await anki("changeDeck", { cards: pick.cards, deck: target });
            const report = await syncPass();
            const after = (await ankiNotes()).find((n) => n.front === pick.front);
            note("7 move 1", {
                card: pick.front,
                movedTo: target,
                report,
                deckAfterSync: after?.deck,
                movedBackWithoutAsking: after?.deck === `${PREFIX}Chemistry`,
                asked:
                    report.unlinked.length + report.conflicts.length + report.deckNotes.length > 0,
                reported: report.movedBack.length > 0,
            });
        });

        it("8. move 5 cards Chemistry -> Biology in Anki, sync (whole-note rule)", async function () {
            const target = (await ourDeckNames()).includes(renamed) ? renamed : biology;
            const picks = (await inDeck(`${PREFIX}Chemistry`))
                .filter((n) => n.front !== planned.moved1)
                .slice(0, 5);
            planned.moved5 = picks.map((n) => n.front);
            await anki("changeDeck", { cards: picks.flatMap((n) => n.cards), deck: target });
            const report = await syncPass();
            const now = await ankiNotes();
            note("8 move 5", {
                cards: planned.moved5,
                report,
                deckAfterSync: Object.fromEntries(
                    planned.moved5.map((f) => [f, now.find((n) => n.front === f)?.deck]),
                ),
                movedBack: planned.moved5.filter(
                    (f) => now.find((n) => n.front === f)?.deck === `${PREFIX}Chemistry`,
                ).length,
                asked:
                    report.unlinked.length + report.conflicts.length + report.deckNotes.length > 0,
                reported: report.movedBack.length > 0,
            });
        });

        it("9a. control: one card edited only in the vault, another only in Anki, sync", async function () {
            const notes = await ankiNotes();
            const free = notes.filter(
                (n) =>
                    n.deck === `${PREFIX}Chemistry` &&
                    !(planned.moved5 ?? []).includes(n.front) &&
                    n.front !== planned.moved1,
            );
            const vaultPick = free[free.length - 1];
            const ankiPick = free[free.length - 2];
            const card = vaultCards().find((c) => c.front === vaultPick.front);
            if (card === undefined) throw new Error("card not in the vault");
            const lines = card.block.split("\n");
            const backAt = lines.findIndex((l) => l.trim() === "?") + 1;
            await obsidianPage.write(
                card.file,
                fs
                    .readFileSync(vaultPath(card.file), "utf8")
                    .replace(
                        card.block,
                        [...lines.slice(0, backAt), "VAULT ONLY", ...lines.slice(backAt + 1)].join(
                            "\n",
                        ),
                    ),
            );
            await anki("updateNoteFields", {
                note: { id: ankiPick.noteId, fields: { Back: "ANKI ONLY" } },
            });
            await new Promise((resolve) => setTimeout(resolve, 1500));
            const report = await syncPass();
            const ankiNow = await ankiNotes();
            note("9a single-side edits", {
                vaultEditedCard: vaultPick.front,
                ankiEditedCard: ankiPick.front,
                report,
                ankiBackOfVaultEdited: stripHtml(
                    ankiNow.find((n) => n.noteId === vaultPick.noteId)?.fields.Back?.value ?? "",
                ),
                vaultBlockOfAnkiEdited: vaultCards().find((c) => c.front === ankiPick.front)?.block,
            });
            planned.edited = undefined;
        });

        it("9. edit the same card in Anki and in the vault, sync", async function () {
            const notes = await ankiNotes();
            const pick = notes.find(
                (n) =>
                    n.deck === `${PREFIX}Chemistry` &&
                    !(planned.moved5 ?? []).includes(n.front) &&
                    n.front !== planned.moved1,
            );
            if (pick === undefined) throw new Error("no card to edit");
            planned.edited = pick.front;
            const card = vaultCards().find((c) => c.front === pick.front);
            if (card === undefined) throw new Error("card not in the vault");
            const lines = card.block.split("\n");
            const backAt = lines.findIndex((l) => l.trim() === "?") + 1;
            const original = fs.readFileSync(vaultPath(card.file), "utf8");
            await obsidianPage.write(
                card.file,
                original.replace(
                    card.block,
                    [...lines.slice(0, backAt), "VAULT EDIT", ...lines.slice(backAt + 1)].join(
                        "\n",
                    ),
                ),
            );
            await anki("updateNoteFields", {
                note: { id: pick.noteId, fields: { Back: "ANKI EDIT" } },
            });
            await new Promise((resolve) => setTimeout(resolve, 1500));
            const report = await syncPass();
            const ankiAfter = (await ankiNotes()).find((n) => n.noteId === pick.noteId);
            const vaultAfter = vaultCards().find((c) => c.front === pick.front);
            note("9 edit both", {
                card: pick.front,
                report,
                ankiBack: stripHtml(ankiAfter?.fields.Back?.value ?? ""),
                vaultBlock: vaultAfter?.block,
                asked: report.conflicts.length > 0,
                bothEditsPresentSomewhere:
                    (ankiAfter?.fields.Back?.value ?? "").includes("ANKI EDIT") ||
                    (vaultAfter?.block ?? "").includes("ANKI EDIT"),
            });
        });

        it("10. delete one card in Anki and a different one in the vault, sync", async function () {
            const notes = await ankiNotes();
            const free = notes.filter(
                (n) =>
                    n.deck === `${PREFIX}Chemistry` &&
                    !(planned.moved5 ?? []).includes(n.front) &&
                    n.front !== planned.moved1 &&
                    n.front !== planned.edited,
            );
            const ankiVictim = free[0];
            const vaultVictim = free[1];
            planned.delAnki = ankiVictim.front;
            planned.delVault = vaultVictim.front;
            await anki("deleteNotes", { notes: [ankiVictim.noteId] });
            const card = vaultCards().find((c) => c.front === vaultVictim.front);
            if (card === undefined) throw new Error("card not in the vault");
            await obsidianPage.write(
                card.file,
                fs
                    .readFileSync(vaultPath(card.file), "utf8")
                    .replace(card.block, "")
                    .replace(/\n{3,}/g, "\n\n"),
            );
            await new Promise((resolve) => setTimeout(resolve, 1500));
            const report = await syncPass();
            const ankiNow = await ankiNotes();
            const vaultNow = vaultCards();
            note("10 delete", {
                ankiDeleted: ankiVictim.front,
                vaultDeleted: vaultVictim.front,
                report,
                ankiHasAnkiVictim: ankiNow.some((n) => n.front === ankiVictim.front),
                vaultHasAnkiVictim: vaultNow.some((c) => c.front === ankiVictim.front),
                ankiHasVaultVictim: ankiNow.some((n) => n.front === vaultVictim.front),
                vaultHasVaultVictim: vaultNow.some((c) => c.front === vaultVictim.front),
                asked: report.deletions.length > 0,
                ankiNotes: ankiNow.length,
                vaultCards: vaultNow.length,
            });
        });

        it("6. (last) rename Biology::Cells to Biology::CellBiology in Anki, sync", async function () {
            const renameResult = await renameDeck(biology, renamed);
            const decksAfterRename = await ourDeckNames();
            const filesBefore = walk(vaultPath(FOLDER)).length;
            const report = await syncPass();
            const notes = await ankiNotes();
            const perDeck: Record<string, number> = {};
            for (const n of notes) perDeck[n.deck] = (perDeck[n.deck] ?? 0) + 1;
            const found = vaultCards();
            const deckLines = walk(vaultPath(FOLDER)).map(
                (f) =>
                    `${path.basename(f)}: ${fs.readFileSync(f, "utf8").split("\n").slice(0, 3).join(" | ")}`,
            );
            note("6 rename", {
                renameResult,
                decksAfterRename,
                report,
                ankiDecksAfterSync: await ourDeckNames(),
                perDeck,
                ankiNotes: notes.length,
                duplicateFrontsInAnki: dupFronts(notes.map((n) => n.front)),
                vaultCards: found.length,
                duplicateFrontsInVault: dupFronts(found.map((c) => c.front)),
                noteFilesBeforeAfter: [filesBefore, walk(vaultPath(FOLDER)).length],
                deckNoteHeads: deckLines,
            });
        });
    }

    if (PHASE === "big" || PHASE === "kill") {
        const cards = bigCards(10, 500);

        it("imports 5,000 cards", async function () {
            await prepareVault(cards);
            const { text, seconds } = await importPackage("Anki/cmp.apkg");
            const found = vaultCards();
            note("big import", { dialog: text, seconds, cardsInVault: found.length });
            for (const file of new Set(found.map((c) => c.file))) await indexed(file, TAG);
        });

        if (PHASE === "big") {
            it("first sync, warm sync, sync after editing 10 cards", async function () {
                note("big Anki before the first sync", {
                    start: START,
                    ...(await prepareAnki(cards)),
                });
                await enableSync(linkedDecksOf(cards));
                const first = await firstPass();
                note("big first sync", { report: first });
                if (START === "empty-decks") {
                    const sent = await sendAll();
                    const after = await syncPass();
                    note("big send to Anki", { sent, reportAfter: after });
                }
                const afterFirst = await ankiNotes();
                note("big Anki after the first sync", {
                    ankiNotes: afterFirst.length,
                    duplicateFrontsInAnki: dupFronts(afterFirst.map((n) => n.front)),
                    notesWithFsId: afterFirst.filter((n) => (n.fields["FS id"]?.value ?? "") !== "")
                        .length,
                });
                const warm = await syncPass();
                note("big warm sync", { report: warm });
                // Edit 10 cards in the vault: the back line of the first 10 cards
                const found = vaultCards().slice(0, 10);
                const files = new Map<string, string>();
                for (const card of found) {
                    const text =
                        files.get(card.file) ?? fs.readFileSync(vaultPath(card.file), "utf8");
                    const lines = card.block.split("\n");
                    const backAt = lines.findIndex((l) => l.trim() === "?") + 1;
                    const edited = [
                        ...lines.slice(0, backAt),
                        `${lines[backAt]} edited`,
                        ...lines.slice(backAt + 1),
                    ].join("\n");
                    files.set(card.file, text.replace(card.block, edited));
                }
                for (const [file, text] of files) await obsidianPage.write(file, text);
                await new Promise((resolve) => setTimeout(resolve, 2000));
                const editedVault = await syncPass();
                note("big sync after editing 10 in the vault", { report: editedVault });
                const targets = afterFirst.slice(-10);
                for (const n of targets)
                    await anki("updateNoteFields", {
                        note: {
                            id: n.noteId,
                            fields: { Back: `${stripHtml(n.fields.Back?.value ?? "")} edited` },
                        },
                    });
                const editedAnki = await syncPass();
                note("big sync after editing 10 in Anki", { report: editedAnki });
                const warm2 = await syncPass();
                note("big warm sync again", { report: warm2 });
            });
        } else {
            it("kills Anki while the cards are sent, starts it again, syncs again", async function () {
                const pid = Number(process.env.ANKI_COMPARE_PID);
                const base = process.env.ANKI_COMPARE_BASE ?? "";
                if (!Number.isInteger(pid) || pid < 2 || base === "")
                    throw new Error("ANKI_COMPARE_PID and ANKI_COMPARE_BASE are needed");
                if (START !== "empty-decks")
                    throw new Error("the kill phase sends cards: START=empty-decks");
                await prepareAnki(cards);
                await enableSync(linkedDecksOf(cards));
                const first = await firstPass();
                note("kill: first pass", { report: first });
                const bare = vaultBareText();
                await startSendAll();
                const started = Date.now();
                let seen = 0;
                while (seen < 1500 && Date.now() - started < 600000) {
                    await new Promise((resolve) => setTimeout(resolve, 300));
                    seen = (await anki<number[]>("findNotes", { query: ours })).length;
                }
                process.kill(pid, "SIGKILL");
                const killedAt = Date.now() - started;
                const settled = await browser
                    .waitUntil(
                        async () =>
                            browser.execute(
                                () =>
                                    (window as unknown as { __cmpSend?: { done: boolean } })
                                        .__cmpSend?.done === true,
                            ),
                        { timeout: 300000, interval: 500, timeoutMsg: "the send never settled" },
                    )
                    .then(() => true)
                    .catch(() => false);
                const outcome = await browser.execute(
                    () => (window as unknown as { __cmpSend?: unknown }).__cmpSend,
                );
                note("kill", {
                    notesInAnkiWhenKilled: seen,
                    killedAfterMs: killedAt,
                    sendSettled: settled,
                    outcome,
                });

                // Start the same Anki again
                spawnSync("open", ["-n", "-a", "/Applications/Anki.app", "--args", "-b", base]);
                const upAt = Date.now();
                for (;;) {
                    try {
                        await anki("version");
                        break;
                    } catch {
                        if (Date.now() - upAt > 90000) throw new Error("Anki did not come back");
                        await new Promise((resolve) => setTimeout(resolve, 1000));
                    }
                }
                const pgrep = spawnSync("pgrep", ["-lf", `aqt.run\\(\\) -b ${base}`])
                    .stdout.toString()
                    .trim();
                note("relaunched processes", pgrep);
                if (CMD_DIR !== "") fs.writeFileSync(path.join(CMD_DIR, "new-pids.txt"), pgrep);
                const survivors = await ankiNotes();
                note("notes in Anki after restart", {
                    notes: survivors.length,
                    duplicateFronts: dupFronts(survivors.map((n) => n.front)),
                });
                // Sync again: the pass lists what Anki does not have, the choice sends it
                const again = await syncPass();
                note("sync after restart: pass", { report: again });
                const resent = await sendAll();
                const last = await syncPass();
                const notes = await ankiNotes();
                const found = vaultCards();
                const vaultFronts = new Set(found.map((c) => c.front));
                const ankiFronts = new Set(notes.map((n) => n.front));
                note("sync after restart", {
                    resent,
                    reportAfter: last,
                    ankiNotes: notes.length,
                    duplicateFrontsInAnki: dupFronts(notes.map((n) => n.front)),
                    ankiNotesWithoutVaultCard: notes.filter((n) => !vaultFronts.has(n.front))
                        .length,
                    vaultCardsWithoutAnkiNote: found.filter((c) => !ankiFronts.has(c.front)).length,
                    notesWithoutFsId: notes.filter((n) => (n.fields["FS id"]?.value ?? "") === "")
                        .length,
                    vaultCards: found.length,
                    vaultTextDamaged: JSON.stringify(bare) !== JSON.stringify(vaultBareText()),
                });
            });
        }
    }
});
