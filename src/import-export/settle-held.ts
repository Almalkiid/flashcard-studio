import { writeDeckLine } from "src/anki-sync/resolve";
import { ImportHost, ImportResult, startsWithTagLine } from "src/import-export/anki-importer";
import { deckKey } from "src/import-export/deck-map-paths";
import { DeckLine, findDeckLine } from "src/import-export/guid-comment";
import { FactsVault, NoteFactsCache } from "src/import-export/note-facts";
import { t } from "src/lang/translate";

/** What the import dialog lets the user write on line 2 of a held deck note. */
export type HeldChoice = `this-deck:${string}` | `extra:${string}` | "mixed" | "none";

export interface HeldOption {
    choice: HeldChoice;
    /** Set when the choice cannot be made, and why. */
    disabled?: "no-tag-line";
}

/** A note that holds decks of an import, with what the user can write on its line 2. */
export interface HeldNote {
    path: string;
    /** The held decks that wait for this note. */
    decks: string[];
    /** Line 2 as it was when the note was listed; a write checks that it is still so. */
    line: DeckLine | null;
    options: HeldOption[];
}

/**
 * The held notes of an import with their choices, one note once however many decks wait for it. A deck with no note,
 * or whose note's place is taken by a different note, has none: nothing there can be settled from here. A deck that
 * another note owns can only be taken as an extra, so two notes never own one deck.
 */
export async function heldNotes(
    host: ImportHost & FactsVault,
    held: ImportResult["held"],
    flashcardTag: string,
): Promise<HeldNote[]> {
    const byPath = new Map<string, ImportResult["held"]>();
    for (const entry of held) {
        if (entry.notePath === "" || entry.collision === true) continue;
        byPath.set(entry.notePath, [...(byPath.get(entry.notePath) ?? []), entry]);
    }
    if (byPath.size === 0) return [];
    const { facts } = await new NoteFactsCache().read(host, flashcardTag);
    const notes: HeldNote[] = [];
    for (const [path, entries] of byPath) {
        const text = await host.readText(path);
        const decks = new Map<string, string>();
        // The note can be any of its candidates' and, for a deck renamed in Anki, of its cards' decks
        for (const entry of entries)
            for (const deck of [...entry.candidates, ...(entry.evidenceDecks ?? [])])
                if (!decks.has(deckKey(deck))) decks.set(deckKey(deck), deck);
        const disabled = startsWithTagLine(text) ? {} : { disabled: "no-tag-line" as const };
        // The deck map says a deck has an owner by reason, which also covers an older note with no deck line
        const owned = (deck: string): boolean =>
            entries.some(
                (entry) =>
                    (entry.reason === "owner-has-note" &&
                        entry.candidates.some(
                            (candidate) => deckKey(candidate) === deckKey(deck),
                        )) ||
                    (entry.owned ?? []).some((other) => deckKey(other) === deckKey(deck)),
            ) ||
            facts.some(
                (fact) =>
                    fact.path !== path &&
                    fact.line?.kind === "owner" &&
                    deckKey(fact.line.deck) === deckKey(deck),
            );
        const choices: HeldChoice[] = [
            ...[...decks.values()].map((deck): HeldChoice =>
                owned(deck) ? `extra:${deck}` : `this-deck:${deck}`,
            ),
            "mixed",
            "none",
        ];
        notes.push({
            path,
            decks: entries.map((entry) => entry.deck),
            line: findDeckLine(text),
            options: choices.map((choice) => ({ choice, ...disabled })),
        });
    }
    return notes;
}

/** The line a choice writes. */
function lineOf(choice: HeldChoice): DeckLine {
    if (choice === "mixed" || choice === "none") return { kind: choice };
    if (choice.startsWith("extra:")) return { kind: "extra", deck: choice.slice("extra:".length) };
    return { kind: "owner", deck: choice.slice("this-deck:".length) };
}

/**
 * Writes the choice on line 2 of the note, and nothing else. Rejects, writing nothing, when the choice is not one of
 * the note's options, when line 1 is not a tag line, or when line 2 is not as it was listed.
 */
export async function settleHeld(
    host: ImportHost,
    note: HeldNote,
    choice: HeldChoice,
): Promise<void> {
    const option = note.options.find((candidate) => candidate.choice === choice);
    if (option === undefined) throw new Error(`"${choice}" is not a choice for this note`);
    await writeDeckLine(host, note.path, note.line, lineOf(choice));
}

/** The text of a choice's button: the sync panel's words, so the dialog, the panel and the guide agree. */
export function heldLabel(choice: HeldChoice): string {
    if (choice === "mixed") return t("ANKI_KEEP_MIXED");
    if (choice === "none") return t("ANKI_NOT_A_DECK");
    if (choice.startsWith("extra:"))
        return t("ANKI_EXTRA_OF", { deck: choice.slice("extra:".length) });
    return t("ANKI_THIS_DECK", { deck: choice.slice("this-deck:".length) });
}
