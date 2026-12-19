/**
 * The sync runner's test setup, shared by the sync runner's tests and the deck map's sequence tests: an in-memory vault
 * and sync state, a fake Anki, and a runner over them.
 */
import { DataAdapter } from "obsidian";

import { AnkiConnect } from "src/anki-sync/anki-connect";
import { RunnerStatus, SyncLock, SyncRunner } from "src/anki-sync/sync-runner";
import { SyncStateStore } from "src/anki-sync/sync-state";
import { Deck } from "src/data/decks/deck";
import { TopicPath } from "src/data/decks/topic-path";
import { DeviceReviewEntry } from "src/data/review-log/review-log-store";
import { DEFAULT_SETTINGS, SettingsUtil, StudioSettings } from "src/data/settings-model";
import { ExportMediaHost } from "src/import-export/anki-exporter";
import { noteInLinkedDecks } from "src/import-export/export-collector";
import { Note } from "src/note-review/note";
import { TextDirection } from "src/utils/text";

import { FakeHost } from "../import-export/helpers/fake-host";
import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";
import { UnitTestNoteFile } from "../support/memory-note";
import { createTestNoteQuestionParser } from "../support/sample-decks";
import { FakeAnki } from "./fake-anki";

export const settings: StudioSettings = {
    ...DEFAULT_SETTINGS,
    ankiSyncEnabled: true,
    // As the settings keep it: a Flashcard Studio deck path, with the flashcard tag first
    ankiLinkedDecks: ["flashcards/Spanish"],
};

/** An in-memory vault: notes and files by path, embeds found by file name, and writes that can be made to fail. */
export class MemoryVault extends FakeHost implements ExportMediaHost {
    failWrites = false;

    resolve(target: string): string | null {
        for (const path of [...this.binaries.keys(), ...this.texts.keys()])
            if (path === target || path.endsWith("/" + target)) return path;
        return null;
    }

    read(path: string): Promise<Uint8Array> {
        return this.readBinary(path);
    }

    async processText(path: string, transform: (text: string) => string): Promise<void> {
        if (this.failWrites) throw new Error("disk full");
        return super.processText(path, transform);
    }
}

export class MemoryAdapter {
    files = new Map<string, string>();
    async exists(p: string) {
        return this.files.has(p);
    }
    async read(p: string) {
        const t = this.files.get(p);
        if (t === undefined) throw new Error("ENOENT " + p);
        return t;
    }
    async write(p: string, t: string) {
        this.files.set(p, t);
    }
    async remove(p: string) {
        this.files.delete(p);
    }
    async rename(from: string, to: string) {
        this.files.set(to, await this.read(from));
        this.files.delete(from);
    }
}

/**
 * The deck tree of every note in the vault, read as the plugin's scan reads it (`VaultCore.processFile`): the note's
 * deck from its tag or folder, and no cards from a note with an ignored tag.
 */
export async function deckOf(
    vault: MemoryVault,
    current: StudioSettings = settings,
): Promise<Deck> {
    const deck = new Deck("Root", null);
    for (const [path, text] of vault.texts) {
        if (!path.endsWith(".md")) continue;
        const file = new UnitTestNoteFile(text, path);
        const topicPath = TopicPath.getTopicPathOfFile(file, current);
        if (
            !topicPath.hasPath ||
            SettingsUtil.isAnyTagIgnoredForFlashcards(current, file.getAllTagsFromCache())
        )
            continue;
        const questions = await createTestNoteQuestionParser(current).createQuestionList(
            file,
            TextDirection.Ltr,
            topicPath,
            true,
        );
        new Note(file, questions).appendCardsToDeck(deck);
    }
    return deck;
}

/** The notes whose deck is linked, read from their tags as the plugin reads them from Obsidian's cache. */
export function linkedNotesOf(vault: MemoryVault, current: StudioSettings): string[] {
    return [...vault.texts.entries()]
        .filter(
            ([path, text]) =>
                path.endsWith(".md") &&
                noteInLinkedDecks(
                    new UnitTestNoteFile(text, path),
                    current,
                    current.ankiLinkedDecks,
                ),
        )
        .map(([path]) => path);
}

/**
 * A runner over a fake Anki, an in-memory vault holding `files` and an in-memory sync state. With `reuse`, over that
 * Anki, vault and sync state instead (a restart: the new runner's caches start cold).
 */
export function setup(
    files: Record<string, string>,
    over: Partial<StudioSettings> = {},
    reuse?: { fake: FakeAnki; vault: MemoryVault; store: SyncStateStore; lock?: SyncLock },
) {
    const fake = reuse?.fake ?? new FakeAnki();
    const vault = reuse?.vault ?? new MemoryVault();
    for (const [path, text] of Object.entries(files)) vault.texts.set(path, text);
    const store =
        reuse?.store ??
        new SyncStateStore(
            new MemoryAdapter() as unknown as DataAdapter,
            ".obsidian/plugins/fs",
            "mac",
        );
    const entries: DeviceReviewEntry[] = [];
    const written: string[][] = [];
    let conversions = 0;
    const runner = new SyncRunner({
        lock: reuse?.lock,
        client: new AnkiConnect("http://127.0.0.1:8765", fake.request),
        settings: () => ({ ...settings, ...over }),
        store,
        vault,
        deckRoot: () => deckOf(vault, { ...settings, ...over }),
        indexReady: () => true,
        vaultPaths: () => [...vault.texts.keys(), ...vault.binaries.keys()],
        linkedNotePaths: () => linkedNotesOf(vault, { ...settings, ...over }),
        reviewLog: () => ({ readAllWithDevice: () => Promise.resolve(entries) }),
        notesWritten: (paths) => {
            written.push(paths);
            return Promise.resolve();
        },
        clozesTurnedOn: (changed) => {
            over.clozePatterns = changed.clozePatterns;
            over.convertCurlyBracketsToClozes = changed.convertCurlyBracketsToClozes;
            return Promise.resolve();
        },
        htmlToMarkdown: (html) => {
            conversions++;
            return simpleHtmlToMarkdown(html);
        },
    });
    const statuses: RunnerStatus[] = [];
    runner.onStatus((status) => statuses.push(status));
    const passes = () => fake.calls.filter((call) => call.action === "version").length;
    return {
        fake,
        vault,
        store,
        runner,
        statuses,
        passes,
        written,
        over,
        entries,
        conversions: () => conversions,
    };
}
