import { browser, expect } from "@wdio/globals";
import * as fs from "fs";
import { after, before, describe, it } from "mocha";
import * as path from "path";
import { obsidianPage } from "wdio-obsidian-service";

// The .apkg export's own HTML rendering (pure: it needs no Obsidian), so the Anki notes below are what an export holds
import { markdownToHtml } from "../../../src/import-export/markdown-to-html";
import {
    answerEasy,
    cardText,
    openReview,
    pluginId,
    setSettings,
    showAnswer,
    waitForPlugin,
} from "../card-syntax-helpers";
import { isMobile } from "../settings-helpers";

// The two-way Anki sync against a real Anki desktop with AnkiConnect. It changes the Anki collection it talks to, so
// it only runs when ANKI_REAL_URL is set, and it must point at a throwaway Anki profile, never a collection in use:
//
//   ANKI_REAL_URL=http://127.0.0.1:8766 pnpm test:e2e --spec tests/e2e/specs/anki-sync-real.e2e.ts
//
// It makes the Anki deck "FS-E2E-Chemistry" and deletes it at the end. It refuses to run when that deck already
// exists with cards, and it never deletes a deck it did not make (only its own notes in it). The sync's timers are stopped after the first pass,
// so every later pass runs when the spec asks for it (an answer in the review would otherwise start one 5 s later).

const ANKI_URL = process.env.ANKI_REAL_URL;
const TAG = "#syntax";
const DECK_TAG = "#syntax/FS-E2E-Chemistry";
const ANKI_DECK = "FS-E2E-Chemistry";
const NOTE = "Chemistry.md";
const NOTE_TEXT = [
    DECK_TAG,
    "",
    "What is H2O?::Water",
    "",
    "What is NaCl?::Table salt",
    "",
    "Which gas do plants take in?::Carbon dioxide",
    "",
    "The symbol for gold is ==Au==.",
    "",
    "Which organ is in this picture? ![[Heart.png]]::The heart",
    "",
].join("\n");
const CARD_COUNT = 5;

const EXPORT_DECK = "FS-E2E-Export";
const EXPORT_NOTE = "Export.md";
const EXPORT_PIC = "ExportPic.png";
// A 1x1 PNG
const PIC_BASE64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
/**
 * The cards of the exported deck: [front, back, kind]. Each side is Markdown as the deck file holds it; the file text
 * is built from these, and the Anki notes are made from the same sides with the export's HTML rendering.
 */
const EXPORT_CARDS: [string, string, "basic" | "cloze"][] = [
    ["Area of a circle", "The area is $\\pi r^2$ here", "basic"],
    ["Value of $e^{i\\pi}$", "minus one", "basic"],
    ["Gauss integral", "So\n$$\\int e^{-x^2}dx$$\nholds", "basic"],
    ["Which picture is this?", `See ![[${EXPORT_PIC}]] above`, "basic"],
    ["Emphasis", "**bold** and *italic* text", "basic"],
    ["Name three", "- one\n- two\n- three", "basic"],
    ["Two lines", "first line\nsecond line", "basic"],
    ["The symbol for gold is {{c1::Au}}.", "", "cloze"],
];
const exportFileText = (): string =>
    [
        `#syntax/${EXPORT_DECK}`,
        "",
        ...EXPORT_CARDS.flatMap(([front, back, kind]) =>
            kind === "cloze"
                ? [front.replace("{{c1::Au}}", "==Au=="), ""]
                : back.includes("\n") || front.includes("::")
                  ? [front, "?", back, ""]
                  : [`${front}::${back}`, ""],
        ),
    ].join("\n");

interface Report {
    pushed: number;
    pulled: number;
    reviewsSent: number;
    conflicts: number;
    deletions: number;
    unlinked: number;
    notSynced: number;
    errors: string[];
    status: string | null;
}

interface AnkiReview {
    id: number;
    ease: number;
}

/** One AnkiConnect request to the real Anki; rejects on an AnkiConnect error. */
async function anki<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    const reply = await fetch(ANKI_URL as string, {
        method: "POST",
        body: JSON.stringify({ action, version: 6, params }),
    });
    const { result, error } = (await reply.json()) as { result: T; error: string | null };
    if (error !== null) throw new Error(`AnkiConnect ${action}: ${error}`);
    return result;
}

const deckQuery = `"deck:${ANKI_DECK}"`;

async function deckNoteIds(): Promise<number[]> {
    return anki<number[]>("findNotes", { query: deckQuery });
}

async function deckCardIds(): Promise<number[]> {
    return anki<number[]>("findCards", { query: deckQuery });
}

/** The review history of the cards, from Anki's revlog. The ids must be numbers: strings get [] back, silently. */
async function reviewsOf(cardIds: number[]): Promise<Record<string, AnkiReview[]>> {
    return anki<Record<string, AnkiReview[]>>("getReviewsOfCards", { cards: cardIds });
}

async function totalReviews(): Promise<number> {
    const history = await reviewsOf(await deckCardIds());
    return Object.values(history).reduce((sum, reviews) => sum + reviews.length, 0);
}

/** The Anki note whose first field (Front, or Text for a cloze) starts with `start`. */
async function noteStarting(
    start: string,
): Promise<{ noteId: number; cards: number[]; fields: Record<string, { value: string }> }> {
    const notes = await anki<
        {
            noteId: number;
            cards: number[];
            fields: Record<string, { value: string; order: number }>;
        }[]
    >("notesInfo", { notes: await deckNoteIds() });
    const found = notes.find((note) => {
        const first = Object.values(note.fields).find((field) => field.order === 0);
        return first !== undefined && first.value.startsWith(start);
    });
    if (found === undefined) throw new Error(`no Anki note starting with ${start}`);
    return found;
}

function readNote(): string {
    return fs.readFileSync(path.join(obsidianPage.getVaultPath(), NOTE), "utf8");
}

/** Path → mtime and size of every file of the vault outside its config folder. */
function vaultFiles(): Record<string, string> {
    const root = obsidianPage.getVaultPath();
    const out: Record<string, string> = {};
    const walk = (dir: string): void => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.name === ".obsidian") continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else {
                const stat = fs.statSync(full);
                out[path.relative(root, full)] = `${stat.mtimeMs}:${stat.size}`;
            }
        }
    };
    walk(root);
    return out;
}

/** Runs one sync pass now and returns what it did. */
async function syncPass(): Promise<Report> {
    return browser.executeObsidian(async ({ app }, id) => {
        type Runner = {
            status: string | null;
            syncNow(): Promise<{
                pushed: number;
                pulled: number;
                reviewsSent: number;
                conflicts: unknown[];
                deletions: unknown[];
                unlinked: unknown[];
                notSynced: number;
                errors: string[];
            }>;
        };
        const plugin = (
            app as unknown as {
                plugins: { plugins: Record<string, { ankiSyncRunner: Runner | null }> };
            }
        ).plugins.plugins[id];
        const runner = plugin.ankiSyncRunner;
        if (runner === null) throw new Error("the Anki sync is not running");
        const report = await runner.syncNow();
        return {
            pushed: report.pushed,
            pulled: report.pulled,
            reviewsSent: report.reviewsSent,
            conflicts: report.conflicts.length,
            deletions: report.deletions.length,
            unlinked: report.unlinked.length,
            notSynced: report.notSynced,
            errors: report.errors,
            status: runner.status,
        };
    }, pluginId);
}

/** The local date (YYYY-MM-DD) of a time. */
function localDay(time: Date): string {
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`;
}

/**
 * The local due day of a schedule comment's first segment: `!2026-12-14,...` (SM-2) or `!fsrs,<ISO time>,...` (FSRS,
 * whose due is the local start of the day as an ISO time).
 */
function dueDay(comment: string): string {
    const fields = /^<!--SR:!([^>]*)-->/.exec(comment)?.[1].split(",") ?? [];
    return fields[0] === "fsrs" ? localDay(new Date(fields[1])) : (fields[0] ?? "");
}

/** Answers the next card of the open review with Easy, and returns its front. */
async function answerNext(): Promise<string> {
    await showAnswer();
    const front = await cardText();
    await answerEasy();
    return front;
}

(ANKI_URL ? describe : describe.skip)("Anki sync with a real Anki (ANKI_REAL_URL)", function () {
    /** Set once the checks in `before` pass: only then does `after` clean up. */
    let checked = false;
    /** Whether the deck was there before the run (empty): then only the run's notes are deleted, not the deck. */
    let deckExisted = false;

    before(async function () {
        if (await isMobile()) this.skip();
        await waitForPlugin();
        deckExisted = (await anki<string[]>("deckNames")).includes(ANKI_DECK);
        if (deckExisted && (await deckCardIds()).length > 0)
            throw new Error(
                `The Anki deck "${ANKI_DECK}" already has cards: refusing to run. Point ANKI_REAL_URL at a throwaway Anki profile, or delete that deck there by hand.`,
            );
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
        if (!checked) return;
        if (!deckExisted) {
            if ((await anki<string[]>("deckNames")).includes(ANKI_DECK))
                await anki("deleteDecks", { decks: [ANKI_DECK], cardsToo: true });
        } else {
            // The deck was empty before the run, so every note in it now is the run's own
            const notes = await deckNoteIds();
            if (notes.length > 0) await anki("deleteNotes", { notes });
        }
    });

    it("links a deck, pulls an Anki edit, sends answers once, keeps Anki's state and settles", async function () {
        await obsidianPage.resetVault();
        // As in anki-sync.e2e.ts: the folder where the sync keeps its state
        await browser.executeObsidian(async ({ app }, id) => {
            const dir = `${app.vault.configDir}/plugins/${id}`;
            if (!(await app.vault.adapter.exists(dir))) await app.vault.adapter.mkdir(dir);
        }, pluginId);
        await setSettings({ flashcardTags: [TAG], ankiSyncEnabled: false, ankiLinkedDecks: [] });
        await obsidianPage.write(NOTE, NOTE_TEXT);
        await browser.waitUntil(
            () =>
                browser.executeObsidian(
                    ({ app }, notePath, tag) => {
                        const file = app.vault.getFileByPath(notePath);
                        const tags = file ? app.metadataCache.getFileCache(file)?.tags : undefined;
                        return (tags ?? []).some((cached) => cached.tag === tag);
                    },
                    NOTE,
                    DECK_TAG,
                ),
            { timeoutMsg: "Obsidian never indexed the deck tag of the note" },
        );

        // 1. Link the deck and sync: one Anki note per card, each card gets its anki comment
        await setSettings({
            ankiConnectUrl: ANKI_URL,
            ankiSyncEnabled: true,
            ankiLinkedDecks: ["syntax/FS-E2E-Chemistry"],
        });
        await browser.executeObsidian(async ({ app }, id) => {
            type Plugin = {
                dataManager: { sync(): Promise<void> };
                restartAnkiSync(): void;
                ankiSyncRunner: { idle(): Promise<void>; stop(): void } | null;
            };
            const plugin = (app as unknown as { plugins: { plugins: Record<string, Plugin> } })
                .plugins.plugins[id];
            await plugin.dataManager.sync();
            plugin.restartAnkiSync();
            // The first pass starts once the runner starts; wait for it, then stop the timers
            await new Promise((resolve) => window.setTimeout(resolve, 500));
            await plugin.ankiSyncRunner?.idle();
            plugin.ankiSyncRunner?.stop();
        }, pluginId);
        const first = await syncPass();
        expect(first.errors).toEqual([]);
        expect(first.status).toBe("synced");
        expect(first.notSynced).toBe(0);
        expect(await deckNoteIds()).toHaveLength(CARD_COUNT);
        expect(await deckCardIds()).toHaveLength(CARD_COUNT);
        const linked = readNote();
        const guids = linked.match(/<!--anki:[^>]+-->/g) ?? [];
        expect(guids).toHaveLength(CARD_COUNT);
        expect(new Set(guids).size).toBe(CARD_COUNT);
        // The cloze is a cloze note, and the picture went with its card
        expect((await noteStarting("The symbol for gold is")).fields.Text.value).toContain(
            "{{c1::Au}}",
        );
        const pictureNote = await noteStarting("Which organ is in this picture?");
        const src = /<img src="([^"]+)"/.exec(pictureNote.fields.Front.value)?.[1];
        expect(src).toBeDefined();
        expect(await anki<string[]>("getMediaFilesNames", { pattern: src })).toEqual([src]);

        // 2. An edit made in Anki comes into the card's line, and nothing else changes
        // Anki stamps a note's mod in whole seconds, and a note edited in the same second as the sync that wrote it
        // does not look newer to the next pass: wait past the second
        await new Promise((resolve) => setTimeout(resolve, 1200));
        const water = await noteStarting("What is H2O?");
        await anki("updateNoteFields", {
            note: { id: water.noteId, fields: { Back: "Water (H2O)" } },
        });
        const pulled = await syncPass();
        expect(pulled.errors).toEqual([]);
        expect(pulled.pulled).toBe(1);
        expect(pulled.pushed).toBe(0);
        expect(readNote()).toBe(
            linked.replace("What is H2O?::Water\n", "What is H2O?::Water (H2O)\n"),
        );

        // 3. Three cards answered in Flashcard Studio reach Anki's revlog, once each
        expect(await totalReviews()).toBe(0);
        await openReview();
        const answered = [await answerNext(), await answerNext(), await answerNext()];
        await browser.keys("Escape");
        const sent = await syncPass();
        expect(sent.errors).toEqual([]);
        expect(sent.reviewsSent).toBe(3);
        const history = await reviewsOf(await deckCardIds());
        const reviewed = Object.entries(history).filter(([, reviews]) => reviews.length > 0);
        expect(reviewed).toHaveLength(3);
        for (const [, reviews] of reviewed) expect(reviews).toHaveLength(1);
        for (const front of answered) {
            const start = front.split("\n").find((line) => line.trim() !== "") ?? front;
            const note = await noteStarting(start.trim().slice(0, 12));
            expect(history[String(note.cards[0])]).toHaveLength(1);
        }

        // 4. A card answered in Obsidian (Easy) and then in Anki (Again) before a sync: Anki's answer stands, the
        //    Obsidian one is not sent, and the note gets Anki's schedule (learning, so due today)
        await openReview();
        const both = await answerNext();
        await browser.keys("Escape");
        const bothStart = (both.split("\n").find((line) => line.trim() !== "") ?? both)
            .trim()
            .slice(0, 12);
        const bothNote = await noteStarting(bothStart);
        const bothCard = bothNote.cards[0];
        const easySchedule = readNote();
        // Easy on a new card is due on a later day, so a schedule due today can only be Anki's
        const easyLines = easySchedule.split("\n");
        const easyAt = easyLines.findIndex((line) => line.startsWith(bothStart));
        expect(dueDay(easyLines[easyAt + 1])).not.toBe(localDay(new Date()));
        expect(
            await anki<boolean[]>("answerCards", { answers: [{ cardId: bothCard, ease: 1 }] }),
        ).toEqual([true]);
        const kept = await syncPass();
        expect(kept.errors).toEqual([]);
        expect(kept.reviewsSent).toBe(0);
        const bothHistory = (await reviewsOf([bothCard]))[String(bothCard)];
        expect(bothHistory).toHaveLength(1);
        expect(bothHistory[0].ease).toBe(1);
        expect(await totalReviews()).toBe(4);
        const afterKept = readNote();
        expect(afterKept).not.toBe(easySchedule);
        // The card's schedule comment is the line after its card line (the anki comment follows it)
        const lines = afterKept.split("\n");
        const at = lines.findIndex((line) => line.startsWith(bothStart));
        expect(at).toBeGreaterThan(-1);
        expect(dueDay(lines[at + 1])).toBe(localDay(new Date()));

        // 5. A pass with nothing changed writes no file, and there are still no duplicates
        const before = vaultFiles();
        const quiet = await syncPass();
        expect(quiet.errors).toEqual([]);
        expect([quiet.pushed, quiet.pulled, quiet.reviewsSent]).toEqual([0, 0, 0]);
        expect([quiet.conflicts, quiet.deletions, quiet.unlinked]).toEqual([0, 0, 0]);
        expect(vaultFiles()).toEqual(before);
        expect(await deckNoteIds()).toHaveLength(CARD_COUNT);
    });

    it("links the notes of an earlier .apkg export (no FS id) without a duplicate or a back-differs", async function () {
        const exportQuery = `"deck:${EXPORT_DECK}"`;
        const exportNotes = () => anki<number[]>("findNotes", { query: exportQuery });
        const deckBefore = (await anki<string[]>("deckNames")).includes(EXPORT_DECK);
        if (deckBefore && (await exportNotes()).length > 0)
            throw new Error(
                `The Anki deck "${EXPORT_DECK}" already has cards: refusing to run. Use a throwaway Anki profile.`,
            );
        let madeNotes: number[] = [];
        try {
            await obsidianPage.resetVault();
            await browser.executeObsidian(
                async ({ app }, id, pic, base64) => {
                    const dir = `${app.vault.configDir}/plugins/${id}`;
                    if (!(await app.vault.adapter.exists(dir))) await app.vault.adapter.mkdir(dir);
                    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
                    await app.vault.createBinary(pic, bytes.buffer);
                },
                pluginId,
                EXPORT_PIC,
                PIC_BASE64,
            );
            await setSettings({
                flashcardTags: [TAG],
                ankiSyncEnabled: false,
                ankiLinkedDecks: [],
            });
            const text = exportFileText();
            await obsidianPage.write(EXPORT_NOTE, text);
            await browser.waitUntil(
                () =>
                    browser.executeObsidian(
                        ({ app }, notePath, tag) => {
                            const file = app.vault.getFileByPath(notePath);
                            const tags = file
                                ? app.metadataCache.getFileCache(file)?.tags
                                : undefined;
                            return (tags ?? []).some((cached) => cached.tag === tag);
                        },
                        EXPORT_NOTE,
                        `#syntax/${EXPORT_DECK}`,
                    ),
                { timeoutMsg: "Obsidian never indexed the deck tag of the export note" },
            );

            // The notes as an .apkg export holds them: the export's note types (text fields only, no FS id) and
            // the export's HTML for each side, with no guid link
            const models = await anki<string[]>("modelNames");
            const typeSpecs = [
                {
                    modelName: "Flashcard Studio Basic",
                    inOrderFields: ["Front", "Back"],
                    isCloze: false,
                    cardTemplates: [
                        {
                            Name: "Card 1",
                            Front: "{{Front}}",
                            Back: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}",
                        },
                    ],
                },
                {
                    modelName: "Flashcard Studio Cloze",
                    inOrderFields: ["Text", "Back Extra"],
                    isCloze: true,
                    cardTemplates: [
                        {
                            Name: "Cloze",
                            Front: "{{cloze:Text}}",
                            Back: "{{cloze:Text}}<br>\n{{Back Extra}}",
                        },
                    ],
                },
            ];
            for (const spec of typeSpecs)
                if (!models.includes(spec.modelName))
                    await anki("createModel", { ...spec, css: ".card { font-size: 20px; }" });
            await anki("createDeck", { deck: EXPORT_DECK });
            await anki("storeMediaFile", { filename: EXPORT_PIC, data: PIC_BASE64 });
            const html = (markdown: string): string =>
                markdownToHtml(markdown, { embed: (target) => target });
            for (const [front, back, kind] of EXPORT_CARDS) {
                const note = {
                    deckName: EXPORT_DECK,
                    modelName:
                        kind === "cloze" ? "Flashcard Studio Cloze" : "Flashcard Studio Basic",
                    fields:
                        kind === "cloze"
                            ? { Text: html(front), "Back Extra": html(back) }
                            : { Front: html(front), Back: html(back) },
                    options: { allowDuplicate: true },
                };
                madeNotes.push(await anki<number>("addNote", { note }));
            }
            const notesBefore = (await exportNotes()).length;
            expect(notesBefore).toBe(EXPORT_CARDS.length);

            // Turn the sync on for the deck and run one pass
            await setSettings({
                ankiConnectUrl: ANKI_URL,
                ankiSyncEnabled: true,
                ankiLinkedDecks: [`syntax/${EXPORT_DECK}`],
            });
            await browser.executeObsidian(async ({ app }, id) => {
                type Plugin = {
                    dataManager: { sync(): Promise<void> };
                    restartAnkiSync(): void;
                    ankiSyncRunner: { idle(): Promise<void>; stop(): void } | null;
                };
                const plugin = (app as unknown as { plugins: { plugins: Record<string, Plugin> } })
                    .plugins.plugins[id];
                await plugin.dataManager.sync();
                plugin.restartAnkiSync();
                await new Promise((resolve) => window.setTimeout(resolve, 500));
                await plugin.ankiSyncRunner?.idle();
                plugin.ankiSyncRunner?.stop();
            }, pluginId);
            const reasons = await browser.executeObsidian(async ({ app }, id) => {
                const plugin = (
                    app as unknown as {
                        plugins: {
                            plugins: Record<
                                string,
                                {
                                    ankiSyncRunner: {
                                        syncNow(): Promise<{
                                            errors: string[];
                                            conflicts: unknown[];
                                            unlinked: {
                                                reason?: string;
                                                card?: { front: string };
                                            }[];
                                        }>;
                                    };
                                }
                            >;
                        };
                    }
                ).plugins.plugins[id];
                const report = await plugin.ankiSyncRunner.syncNow();
                return {
                    errors: report.errors,
                    conflicts: report.conflicts.length,
                    unlinked: report.unlinked.map(
                        (entry) => `${entry.reason ?? "?"}:${entry.card?.front ?? ""}`,
                    ),
                };
            }, pluginId);
            console.log(`export pass report: ${JSON.stringify(reasons)}`);
            expect(reasons.errors).toEqual([]);
            expect(reasons.conflicts).toBe(0);
            // The earlier test's notes are no longer in a linked deck: only those may be listed
            expect(reasons.unlinked.filter((line) => !line.startsWith("file-missing:"))).toEqual(
                [],
            );

            // Every card is linked to its note (the note has its FS id), nothing was added, the text only gained comments
            expect((await exportNotes()).length).toBe(notesBefore);
            const infos = await anki<
                { noteId: number; fields: Record<string, { value: string }> }[]
            >("notesInfo", { notes: await exportNotes() });
            const fsIds = infos.map((info) => info.fields["FS id"]?.value ?? "");
            expect(fsIds.filter((id) => id === "")).toEqual([]);
            const after = fs.readFileSync(
                path.join(obsidianPage.getVaultPath(), EXPORT_NOTE),
                "utf8",
            );
            const comments = after.match(/<!--anki:[^>]+-->/g) ?? [];
            expect(comments).toHaveLength(EXPORT_CARDS.length);
            expect(after.replace(/^<!--anki:[^>]+-->\n/gm, "")).toBe(text);
            console.log(
                `export result: linked ${fsIds.length}/${EXPORT_CARDS.length}, notes ${notesBefore} -> ${(await exportNotes()).length}`,
            );
        } finally {
            if (madeNotes.length > 0) await anki("deleteNotes", { notes: madeNotes });
            if (!deckBefore && (await anki<string[]>("deckNames")).includes(EXPORT_DECK))
                await anki("deleteDecks", { decks: [EXPORT_DECK], cardsToo: true });
            await anki("deleteMediaFile", { filename: EXPORT_PIC });
        }
    });
});
