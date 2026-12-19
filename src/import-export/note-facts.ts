import { DeckNoteVault, deckTagOfNote, isDeckNotePath } from "src/import-export/deck-note";
import {
    DeckLine,
    findDeckLine,
    findGuids,
    startsWithTagLine,
} from "src/import-export/guid-comment";

/** What a note says that decides which deck it belongs to. */
export interface NoteFacts {
    path: string;
    /** The deck line on line 2, or null when the note has none. */
    line: DeckLine | null;
    /** The deck tag at the start of its first line, or null. */
    tag: string | null;
    /** The Anki guids recorded in it. */
    guids: string[];
    /** Whether line 1 is a tag line (only such a note can take a deck line); left out where it is not read. */
    tagLine?: boolean;
}

/** A vault that can list every note with what shows that it changed. */
export interface FactsVault extends DeckNoteVault {
    listAllNotes(): Promise<{ path: string; mtime: number; size: number }[]>;
}

interface Entry {
    key: string;
    facts: NoteFacts;
    /** Whether the note is a deck note: it has a deck line, or is named like its folder. */
    kept: boolean;
    /** A value worked out from the note's text (see `derived`), kept until the note changes. */
    memo?: { name: string; value: unknown };
}

/** How many notes a read goes through between two progress reports. */
const PROGRESS_EVERY = 50;

/** Reads the facts of every note in the vault, and reads again only the notes whose path, mtime or size changed. */
export class NoteFactsCache {
    private entries = new Map<string, Entry>();
    /** The flashcard tag the entries were read with: a tag is read against it, so another one starts over. */
    private tag: string | null = null;

    /** @param onProgress - Told how many of the vault's notes are done, every {@link PROGRESS_EVERY} notes and at the end (not for a vault with none). */
    async read(
        vault: FactsVault,
        flashcardTag: string,
        onProgress?: (done: number, total: number) => void,
        onUncachedText?: (text: string, path: string) => void,
    ): Promise<{
        facts: NoteFacts[];
        vaultGuids: Set<string>;
        /** The guids of every note that holds one, deck note or not, by path. */
        guidPaths: Map<string, string[]>;
        reads: number;
    }> {
        if (this.tag !== flashcardTag) this.entries = new Map();
        const next = new Map<string, Entry>();
        let reads = 0;
        const listed = await vault.listAllNotes();
        for (const [at, { path, mtime, size }] of listed.entries()) {
            if (at % PROGRESS_EVERY === 0) onProgress?.(at, listed.length);
            const key = `${mtime}:${size}`;
            const known = this.entries.get(path);
            if (known !== undefined && known.key === key) {
                next.set(path, known);
                continue;
            }
            // A note that cannot be read rejects the whole read, as a skipped one would drop its guids; the cache
            // is replaced only below, so the next read starts from what it had and tries the note again
            const text = await vault.readText(path);
            onUncachedText?.(text, path);
            reads++;
            const line = findDeckLine(text);
            next.set(path, {
                key,
                kept: line !== null || isDeckNotePath(path),
                facts: {
                    path,
                    line,
                    tag: deckTagOfNote(text, flashcardTag),
                    guids: findGuids(text),
                    tagLine: startsWithTagLine(text),
                },
            });
        }
        if (listed.length > 0) onProgress?.(listed.length, listed.length);
        this.entries = next;
        this.tag = flashcardTag;
        const all = Array.from(next.values());
        return {
            facts: all.filter((entry) => entry.kept).map((entry) => entry.facts),
            vaultGuids: new Set(all.flatMap((entry) => entry.facts.guids)),
            guidPaths: new Map(
                all.flatMap((entry): [string, string[]][] =>
                    entry.facts.guids.length === 0 ? [] : [[entry.facts.path, entry.facts.guids]],
                ),
            ),
            reads,
        };
    }

    /**
     * A value worked out from a note's text by `compute`, read and worked out again only when the note changed: it is
     * kept with the note's facts, which the next `read` drops when the note's mtime or size changes. `name` tells one
     * kind of value from another (and the settings it was worked out with); a note the last `read` did not list is
     * read every time.
     */
    async derived<T>(
        vault: Pick<FactsVault, "readText">,
        path: string,
        name: string,
        compute: (text: string) => T,
    ): Promise<T> {
        const entry = this.entries.get(path);
        if (entry?.memo !== undefined && entry.memo.name === name) return entry.memo.value as T;
        const value = compute(await vault.readText(path));
        if (entry !== undefined) entry.memo = { name, value };
        return value;
    }
}
