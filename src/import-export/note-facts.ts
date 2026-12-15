import { DeckNoteVault, deckTagOfNote, isDeckNotePath } from "src/import-export/deck-note";
import { DeckLine, findDeckLine, findGuids } from "src/import-export/guid-comment";

/** What a note says that decides which deck it belongs to. */
export interface NoteFacts {
    path: string;
    /** The deck line on line 2, or null when the note has none. */
    line: DeckLine | null;
    /** The deck tag at the start of its first line, or null. */
    tag: string | null;
    /** The Anki guids recorded in it. */
    guids: string[];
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
}

/** Reads the facts of every note in the vault, and reads again only the notes whose path, mtime or size changed. */
export class NoteFactsCache {
    private entries = new Map<string, Entry>();
    /** The flashcard tag the entries were read with: a tag is read against it, so another one starts over. */
    private tag: string | null = null;

    async read(
        vault: FactsVault,
        flashcardTag: string,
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
        for (const { path, mtime, size } of await vault.listAllNotes()) {
            const key = `${mtime}:${size}`;
            const known = this.entries.get(path);
            if (known !== undefined && known.key === key) {
                next.set(path, known);
                continue;
            }
            // A note that cannot be read rejects the whole read, as a skipped one would drop its guids; the cache
            // is replaced only below, so the next read starts from what it had and tries the note again
            const text = await vault.readText(path);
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
                },
            });
        }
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
}
