import { cardHash, looseFrontKey, looseHash } from "src/anki-sync/card-text";
import { kindFits, NoteShape, tellsKind } from "src/anki-sync/note-types";
import { LinkRecord, SyncState } from "src/anki-sync/sync-state";
import { isUnder, NoteResult, TextMatch } from "src/import-export/deck-map";
import { deckKey } from "src/import-export/deck-map-paths";
import { LinkedCard } from "src/import-export/export-collector";
import { DeckLine } from "src/import-export/guid-comment";

/** One Anki note as the sync sees it: its fields already converted to Markdown. */
export interface AnkiNoteView {
    noteId: number;
    /** The note's "FS id" field, or null for a note that has none (made in Anki, or imported). */
    fsId: string | null;
    deck: string;
    modelName: string;
    fieldsMarkdown: { front: string; back: string };
    /** The same two fields as Anki holds them (HTML), to find the media a pulled note needs. */
    fieldsHtml?: { front: string; back: string };
    tags: string[];
    mod: number;
}

/**
 * The exact text matches of vault cards against Anki notes in ANY deck: the evidence of which Anki deck a deck note
 * belongs to. A match means what it means for imported cards in `planSync` (same front, same text) without the deck
 * having to be the card's. Only notes with no FS id that no card claimed. Keyed by the card's note path; per card,
 * `decks` has one entry per matching Anki note (empty when none match). A card with no exact match takes its loose
 * matches (the importer's adjusted text, see `looseHash`; R22): evidence only, a loose pair is never linked.
 */
export function matchAcrossDecks(
    cards: { path: string; guid: string; front: string; back: string }[],
    notes: AnkiNoteView[],
    claimed: ReadonlySet<number>,
): Map<string, TextMatch[]> {
    // Each free note hashed once, by front key and text (exact and loose), in the notes' order: one lookup per card
    const decksOf = new Map<string, string[]>();
    const looseDecksOf = new Map<string, string[]>();
    const push = (map: Map<string, string[]>, key: string, deck: string): void => {
        const decks = map.get(key);
        if (decks === undefined) map.set(key, [deck]);
        else decks.push(deck);
    };
    for (const note of notes) {
        if (note.fsId !== null || claimed.has(note.noteId)) continue;
        const { front, back } = note.fieldsMarkdown;
        push(decksOf, `${frontKey(front)}\u0000${cardHash(front, back)}`, note.deck);
        push(looseDecksOf, `${looseFrontKey(front)}\u0000${looseHash(front, back)}`, note.deck);
    }
    const byPath = new Map<string, TextMatch[]>();
    for (const card of cards) {
        const exact = decksOf.get(
            `${frontKey(card.front)}\u0000${cardHash(card.front, card.back)}`,
        );
        const loose = looseDecksOf.get(
            `${looseFrontKey(card.front)}\u0000${looseHash(card.front, card.back)}`,
        );
        const decks = [...(exact ?? loose ?? [])];
        const matches = byPath.get(card.path);
        if (matches === undefined) byPath.set(card.path, [{ guid: card.guid, decks }]);
        else matches.push({ guid: card.guid, decks });
    }
    return byPath;
}

/** A note's shape (see `kindOfNote`). */
export const shapeOf = (note: AnkiNoteView): NoteShape => ({
    modelName: note.modelName,
    front: note.fieldsMarkdown.front,
});

/** A linked card whose kind is no longer its Anki note's (see `SyncAction`, `type-changed`). */
export interface TypeChanged {
    kind: "unlinked";
    reason: "type-changed";
    card: LinkedCard;
    note: AnkiNoteView;
    byHand?: true;
}

/**
 * What one sync should do. The planner only decides; nothing is changed here. Deleting is never an action: the
 * `gone-*` and `unlinked` kinds only put a card or note on a list for the user.
 *
 * - `push-add`: a card with no guid; add a note to Anki and write the guid comment.
 * - `push-update`: Obsidian changed since the last sync; write the card into the note.
 * - `pull-update`: Anki changed since the last sync; write the note into the card's lines.
 * - `pull-add`: a note with no FS id that no card owns; add it to the deck's file, as the importer does. Its `guid`
 *   (for the card's comment and the note's FS id) is filled by `assignGuids` before the executors run.
 * - `conflict`: both sides changed (or, with no record, the texts differ); neither side is touched.
 * - `relink`: card and note (by FS id) agree but no record exists (lost state), or both sides changed to the same
 *   text; write a LinkRecord from both hashes.
 * - `match-imported`: an imported card, or a card with no guid (a deck sent earlier with the .apkg export), matched
 *   once, by deck, front and back, to a note with no FS id. A card with no guid gets one from `assignGuids`. A card in
 *   a note with no single deck (unresolved, mixed, conflict or none) is never matched by its text.
 * - `move-back`: the note is in another deck in Anki; move it back to the card's deck. In a deck note (see
 *   `PlanInput.noteDecks`) only out of the owner's deck tree, never for a note with no single deck, and only under the
 *   whole-note rule (see `whole-note-move`).
 * - `gone-in-obsidian` / `gone-in-anki`: one side deleted; listed until the user confirms.
 * - `unlinked`, by reason:
 *   - `file-missing`: a record's file was renamed or lost its deck tag (carries the record);
 *   - `ambiguous-match`: an imported card fits 2+ notes, or a note fits 2+ cards (carries the card and note ids);
 *   - `back-differs`: an imported card (or one with no guid) and a note with no FS id have the same deck and front but
 *     not the same back, so they are not linked; the user makes one side match (carries the card and the note id; `taken` when
 *     another card is being linked to that note). Never for a card in a note with no single deck;
 *   - `needs-linking`: an imported card (guid, no record, no note with that FS id) that fits no note (carries the card);
 *   - `shared-id`: two or more linked cards have the same `id=` token (a copied card keeps the original's); each is
 *     listed (carries the card). Answers cannot tell them apart, so they wait and Anki's schedule is not pulled;
 *   - `duplicate-guid`: two or more cards share one guid; each copy is listed and skipped (carries the card);
 *   - `orphan-note`: a note with an FS id that no card and no record has (carries the note);
 *   - `already-in-vault`: a note new in Anki whose text is exactly that of one card in the vault that is not linked
 *     yet (`path` is that card's note; `card`, the card, when it is in a linked deck): never pulled, so the card is
 *     not written twice; the user links it. With `differs`, the texts are the same only by the loose key (R22).
 *   - `whole-note-move`: more than 3 of an owned or extra note's linked cards, or more than half of them, are in Anki
 *     outside the owner's deck tree (moved in Anki, or the deck line edited to another deck): none is moved until the
 *     user confirms (`cards`: each stray card's guid and Anki deck). The note's other actions carry on;
 *   - `type-changed`: the card's kind is no longer its Anki note's (a basic card made a cloze; see `kindFits`): neither
 *     text is written and its answers wait until the note's type is changed. `byHand`: the sync can't change it, as an
 *     Anki card or a field would be lost (see `typeChangesLosing`; set by the sync, never by the planner);
 *   - `no-single-deck`: a card with no link in a note with no single deck (unresolved, mixed, conflict, none): never
 *     sent to Anki, so no card is added to a deck the note may not be (the sync lists it under Not synced).
 * - `pull-preview`: the new notes of a deck released by a mixed or none deck line, or pointed to by the text of a note
 *   that waits in Fix by hand, listed instead of pulled (`sameQuestion`: those whose front is a vault card's front).
 *   Made by the sync from the `pull-add`s, never by the planner.
 * - `deck-note`: a deck note the shared deck map does not settle (unresolved, mixed by its cards' decks, or a
 *   conflict), listed in Fix by hand for the user. Made by the sync from the deck map, never by the planner.
 */
export type SyncAction =
    | { kind: "push-add"; card: LinkedCard }
    /** `noteMod`: the Anki note's `mod` when this was planned, so a note edited in Anki meanwhile is not overwritten. */
    | {
          kind: "push-update";
          card: LinkedCard;
          noteId: number;
          noteMod: number;
          /** The note's front and back as the planner read them: an edit in the same second as `noteMod` shows here. */
          noteHtml?: { front: string; back: string };
          /** Gives the note the plugin's type for the card's kind too: the user's choice for a `type-changed` card. */
          changeType?: true;
      }
    | { kind: "pull-update"; card: LinkedCard; note: AnkiNoteView }
    | { kind: "pull-add"; note: AnkiNoteView; guid?: string }
    | { kind: "conflict"; card: LinkedCard; note: AnkiNoteView }
    | { kind: "move-back"; noteId: number; deck: string }
    /** `noteMod`: the Anki note's `mod` when this was planned, so "Delete in Anki" deletes only the note listed. */
    | { kind: "gone-in-obsidian"; record: LinkRecord; noteMod: number }
    | { kind: "gone-in-anki"; card: LinkedCard }
    | { kind: "unlinked"; reason: "file-missing"; record: LinkRecord }
    | { kind: "unlinked"; reason: "ambiguous-match"; card: LinkedCard; noteIds: number[] }
    | { kind: "unlinked"; reason: "needs-linking"; card: LinkedCard }
    | { kind: "unlinked"; reason: "back-differs"; card: LinkedCard; noteId: number; taken?: true }
    | { kind: "unlinked"; reason: "duplicate-guid"; card: LinkedCard }
    | TypeChanged
    | { kind: "unlinked"; reason: "shared-id"; card: LinkedCard }
    | { kind: "unlinked"; reason: "orphan-note"; note: AnkiNoteView }
    | {
          kind: "unlinked";
          reason: "already-in-vault";
          note: AnkiNoteView;
          path: string;
          card?: LinkedCard;
          /** The texts are the same only by the loose key (the importer adjusted the card's text; R22): check, then link. */
          differs?: true;
      }
    | {
          kind: "unlinked";
          reason: "whole-note-move";
          path: string;
          ownerDeck: string;
          cards: { guid: string; deck: string }[];
          /** The decks of `cards` that another note owns already (set by the sync): the note can only be their extra. */
          owned?: string[];
      }
    | { kind: "unlinked"; reason: "no-single-deck"; card: LinkedCard }
    | { kind: "pull-preview"; deck: string; notes: AnkiNoteView[]; sameQuestion: AnkiNoteView[] }
    | { kind: "relink"; card: LinkedCard; note: AnkiNoteView }
    | { kind: "match-imported"; card: LinkedCard; noteId: number }
    | {
          kind: "deck-note";
          path: string;
          outcome: "unresolved" | "mixed" | "conflict";
          reason?: NoteResult["reason"];
          bulk?: true;
          /** Line 2 when the note was listed (null for none): a note whose line changed since is not written. */
          line: DeckLine | null;
          /** False when line 1 is not a tag line: then no deck line can be written. */
          tagLine: boolean;
          /**
           * Each guid card, with the Anki decks of its note's cards (none when Anki tells nothing of it), and the deck
           * the user chose to leave it in, if any (`LinkRecord.acceptedDeck`).
           */
          cards: { guid: string; decks: string[]; acceptedDeck?: string }[];
          /**
           * The decks the note can be made the note of (its candidates and evidence decks that Anki has), most cards
           * first: per deck, its cards in this note; `owned`, when another note is that deck's already.
           */
          decks: { deck: string; cards: number; owned: boolean }[];
          /** Decks a card's text matches alone, with how many cards look like that deck's. */
          hints: { deck: string; cards: number }[];
          /** For a conflict: the other notes that say they are this deck's. */
          others: string[];
      };

export interface PlanInput {
    cards: LinkedCard[];
    /** The notes in the linked decks, plus the notes of every record (wherever they are now). */
    notes: AnkiNoteView[];
    state: SyncState;
    /** False until the deck index is built: then no card or note is reported as gone. */
    indexReady: boolean;
    /** The files that exist and are still in a linked deck. A record whose file is not here is "unlinked". */
    knownPaths: Set<string>;
    /**
     * Guids of cards that are still in their notes but are not read for the sync (now an image cloze, or a cloze the
     * cloze patterns no longer read): their records are left alone, never listed as deleted in Obsidian.
     */
    notSyncedGuids?: Set<string>;
    /**
     * The Anki deck of each deck note's cards, by note path, from the deck map (see `ankiDeckResolver`): the owner's
     * deck for an owned or extra note, null for a note with no single deck (unresolved, mixed, conflict, none). A note
     * not here is a study note: its cards' deck is their tag's (`card.deck`).
     */
    noteDecks?: ReadonlyMap<string, string | null>;
    /**
     * Anki's filtered decks. A card sitting in one reports it as its deck (`cardsInfo` reads the card's current deck),
     * which says nothing of where the card lives: such a card is in place (never moved back, never a stray).
     */
    filteredDecks?: ReadonlySet<string>;
}

const noteHash = (note: AnkiNoteView): string =>
    cardHash(note.fieldsMarkdown.front, note.fieldsMarkdown.back);
const frontKey = (front: string): string => cardHash(front, "");

/** A key that orders the actions the same way every time: card actions by guid, then new notes by note id. */
function cardKey(card: LinkedCard): string {
    return card.guid ?? `￿${card.sourcePath}\u0000${String(card.firstLine).padStart(9, "0")}`;
}

/**
 * Decides what a sync does, from Obsidian's cards, Anki's notes and what was true at the last sync.
 *
 * - "Obsidian changed": the card's hash differs from the record's. "Anki changed": the note's `mod` is newer than the
 *   record's AND its Markdown hash differs. Both: conflict, neither side is touched.
 * - A card with a guid and no record whose note (by FS id) is still in Anki is re-linked after lost state: `relink`
 *   when the texts match, `conflict` when they differ (there is no evidence of which side is newer).
 * - An imported card (guid, no record, no note with that FS id) is matched once by deck, front and back to a note with
 *   no FS id. Two or more possible pairings are not guessed ("ambiguous-match"); no pairing is "needs-linking". A
 *   card with no guid is matched the same way before it is added: no pairing is "push-add". Where only the back
 *   differs, nothing is linked or added ("back-differs"), so the two backs are not silently recorded as in sync.
 * - Cards sharing a guid are each "duplicate-guid" and take part in no other rule.
 * - Only notes with no FS id are pulled as new; an unowned note with an FS id is an "orphan-note".
 */
export function planSync(input: PlanInput): SyncAction[] {
    const { cards, notes, state, indexReady, knownPaths } = input;
    const notSyncedGuids = input.notSyncedGuids ?? new Set<string>();
    const keyed: { key: string; group: number; action: SyncAction }[] = [];
    const add = (key: string, action: SyncAction, group = 0) => keyed.push({ key, group, action });

    const noteDecks = input.noteDecks ?? new Map<string, string | null>();
    const filtered = input.filteredDecks ?? new Set<string>();
    const notesById = new Map(notes.map((note) => [note.noteId, note]));

    // Moves: a study note's card goes back to its tag's deck; a deck note's cards are weighed per note (whole-note rule)
    const strays = new Map<
        string,
        { owner: string; linked: number; cards: { guid: string; noteId: number; deck: string }[] }
    >();
    const placeCard = (card: LinkedCard, guid: string, note: AnkiNoteView): void => {
        // A card in a filtered deck is on loan there (its deck is the filtered deck's while it is): in place
        const onLoan = filtered.has(note.deck);
        if (!noteDecks.has(card.sourcePath)) {
            if (!onLoan && note.deck !== card.deck)
                add(guid, { kind: "move-back", noteId: note.noteId, deck: card.deck });
            return;
        }
        const owner = noteDecks.get(card.sourcePath);
        if (owner === null || owner === undefined) return;
        const group = strays.get(card.sourcePath) ?? { owner, linked: 0, cards: [] };
        strays.set(card.sourcePath, group);
        group.linked++;
        const accepted = state.links[guid]?.acceptedDeck;
        if (
            onLoan ||
            isUnder(note.deck, owner) ||
            (accepted !== undefined && deckKey(accepted) === deckKey(note.deck))
        )
            return;
        group.cards.push({ guid, noteId: note.noteId, deck: note.deck });
    };
    /** Whether a card's note has no single deck: its new cards are never sent to Anki. */
    const noSingleDeck = (card: LinkedCard): boolean =>
        noteDecks.has(card.sourcePath) && noteDecks.get(card.sourcePath) === null;
    const notesByFsId = new Map<string, AnkiNoteView>();
    for (const note of notes)
        if (note.fsId !== null && !notesByFsId.has(note.fsId)) notesByFsId.set(note.fsId, note);

    // Notes that belong to a card already, so they are never pulled as new.
    const claimed = new Set<number>();
    for (const record of Object.values(state.links)) claimed.add(record.noteId);

    const cardGuids = new Set<string>();
    const importedCards: LinkedCard[] = [];
    const newCards: LinkedCard[] = [];
    const pendingAdds = state.pendingAdds ?? {};

    // An add whose note was made in Anki but whose guid never reached the card: the card (same file, deck and front,
    // with no guid) gets the pending guid back and is re-linked, instead of being added a second time.
    const resumed = new Map<LinkedCard, string>();
    const allGuids = new Set(cards.flatMap((card) => (card.guid === null ? [] : [card.guid])));
    for (const guid of Object.keys(pendingAdds).sort()) {
        const note = notesByFsId.get(guid);
        if (note === undefined || allGuids.has(guid) || state.links[guid] !== undefined) continue;
        const { path, deck } = pendingAdds[guid];
        const found = cards.filter(
            (card) =>
                card.guid === null &&
                !resumed.has(card) &&
                card.sourcePath === path &&
                card.deck === deck &&
                frontKey(card.front) === frontKey(note.fieldsMarkdown.front),
        );
        if (found.length === 1) resumed.set(found[0], guid);
    }

    // A guid on two or more cards (a copied card) is not guessed at: each copy is listed and skipped.
    const guidCount = new Map<string, number>();
    for (const card of cards)
        if (card.guid !== null) guidCount.set(card.guid, (guidCount.get(card.guid) ?? 0) + 1);
    const byPlace = (a: LinkedCard, b: LinkedCard): number =>
        a.sourcePath < b.sourcePath
            ? -1
            : a.sourcePath > b.sourcePath
              ? 1
              : a.firstLine - b.firstLine;

    for (const card of [...cards].sort(byPlace)) {
        if (card.guid === null) {
            const guid = resumed.get(card);
            if (guid !== undefined) {
                const note = notesByFsId.get(guid);
                claimed.add(note.noteId);
                cardGuids.add(guid);
                add(guid, { kind: "relink", card: { ...card, guid }, note });
                placeCard(card, guid, note);
            } else {
                // Matched by deck and front first (a deck sent with the .apkg export has notes with no FS id), and
                // added only when nothing fits
                newCards.push(card);
            }
            continue;
        }
        cardGuids.add(card.guid);
        const record = state.links[card.guid];
        const byFsId = notesByFsId.get(card.guid);
        if (byFsId !== undefined) claimed.add(byFsId.noteId);

        if ((guidCount.get(card.guid) ?? 0) > 1) {
            add(card.guid, { kind: "unlinked", reason: "duplicate-guid", card });
            continue;
        }

        if (record === undefined) {
            const isPending = pendingAdds[card.guid] !== undefined;
            if (byFsId !== undefined) {
                // Re-link after lost state: the note is still in Anki with this card's FS id. A pending add's note
                // was made from this card, so a difference is only the conversion, not an edit.
                if (!kindFits(card.kind, shapeOf(byFsId))) {
                    add(card.guid, {
                        kind: "unlinked",
                        reason: "type-changed",
                        card,
                        note: byFsId,
                    });
                } else if (isPending || cardHash(card.front, card.back) === noteHash(byFsId)) {
                    add(card.guid, { kind: "relink", card, note: byFsId });
                } else {
                    add(card.guid, { kind: "conflict", card, note: byFsId });
                }
                placeCard(card, card.guid, byFsId);
            } else if (isPending && noSingleDeck(card)) {
                add(card.guid, { kind: "unlinked", reason: "no-single-deck", card });
            } else if (isPending) {
                // The guid reached the card, but the note never reached Anki: add it again
                add(card.guid, { kind: "push-add", card });
            } else {
                importedCards.push(card);
            }
            continue;
        }

        const note = notesById.get(record.noteId) ?? byFsId;
        if (note === undefined) {
            if (indexReady) add(card.guid, { kind: "gone-in-anki", card });
            continue;
        }
        claimed.add(note.noteId);
        // A link from before kinds were recorded: an unedited card has the kind it was linked with
        const linkedKind =
            record.kind ??
            (!tellsKind(note.modelName) && cardHash(card.front, card.back) === record.obsidianHash
                ? card.kind
                : undefined);
        if (!kindFits(card.kind, shapeOf(note), linkedKind)) {
            add(card.guid, { kind: "unlinked", reason: "type-changed", card, note });
            placeCard(card, card.guid, note);
            continue;
        }
        const obsidianChanged = cardHash(card.front, card.back) !== record.obsidianHash;
        // A record a sync write made is compared whatever the note's `mod`: an Anki edit in the same second as that write
        // keeps it (see `LinkRecord.recheck`)
        const ankiChanged =
            (note.mod > record.ankiMod || record.recheck === true) &&
            noteHash(note) !== record.ankiMarkdownHash;
        // The same edit on both sides (or a pull-update written before its record was saved): nothing to merge
        if (obsidianChanged && ankiChanged && cardHash(card.front, card.back) === noteHash(note))
            add(card.guid, { kind: "relink", card, note });
        else if (obsidianChanged && ankiChanged) add(card.guid, { kind: "conflict", card, note });
        else if (obsidianChanged)
            add(card.guid, {
                kind: "push-update",
                card,
                noteId: note.noteId,
                noteMod: note.mod,
                ...(note.fieldsHtml === undefined ? {} : { noteHtml: note.fieldsHtml }),
            });
        else if (ankiChanged) add(card.guid, { kind: "pull-update", card, note });
        placeCard(card, card.guid, note);
    }

    // The whole-note rule: a few stray cards go back to the owner's deck; more than 3, or more than half of the note's
    // linked cards, wait for the user (a deck line edited, or cards moved in Anki on purpose)
    for (const [path, { owner, linked, cards: stray }] of strays) {
        if (stray.length === 0) continue;
        if (stray.length > 3 || stray.length * 2 > linked) {
            add(path, {
                kind: "unlinked",
                reason: "whole-note-move",
                path,
                ownerDeck: owner,
                cards: stray
                    .map(({ guid, deck }) => ({ guid, deck }))
                    .sort((a, b) => (a.guid < b.guid ? -1 : a.guid > b.guid ? 1 : 0)),
            });
        } else {
            for (const { guid, noteId } of stray)
                add(guid, { kind: "move-back", noteId, deck: owner });
        }
    }

    // Imported cards and cards with no guid: match once by deck, front and back to a note with no FS id that no card
    // owns (a deck note's card: in its owner's deck or a subdeck of it, which count as in place). `sameFront` also
    // holds the notes whose back differs: they are never linked.
    const inCardDeck = (note: AnkiNoteView, card: LinkedCard): boolean =>
        filtered.has(note.deck) ||
        (typeof noteDecks.get(card.sourcePath) === "string"
            ? isUnder(note.deck, card.deck)
            : note.deck === card.deck);
    const candidates = new Map<LinkedCard, AnkiNoteView[]>();
    const sameFront = new Map<LinkedCard, AnkiNoteView[]>();
    const suitors = new Map<number, number>();
    // The notes a card can match, hashed once and grouped by front, in the notes' order: one lookup per card
    const byFront = new Map<string, { note: AnkiNoteView; hash: string }[]>();
    for (const note of notes) {
        if (note.fsId !== null || claimed.has(note.noteId)) continue;
        const { front, back } = note.fieldsMarkdown;
        const key = frontKey(front);
        const bucket = byFront.get(key);
        const entry = { note, hash: cardHash(front, back) };
        if (bucket === undefined) byFront.set(key, [entry]);
        else bucket.push(entry);
    }
    for (const card of [...importedCards, ...newCards]) {
        // A note with no single deck has no deck to match in: the deck its cards are read with is a guess (S1b)
        const sameFrontEntries = noSingleDeck(card)
            ? []
            : (byFront.get(frontKey(card.front)) ?? []).filter(({ note }) =>
                  inCardDeck(note, card),
              );
        const sameFrontNotes = sameFrontEntries.map(({ note }) => note);
        const hash = cardHash(card.front, card.back);
        const found = sameFrontEntries
            .filter((entry) => entry.hash === hash)
            .map(({ note }) => note);
        sameFront.set(card, sameFrontNotes);
        candidates.set(card, found);
        for (const note of found) suitors.set(note.noteId, (suitors.get(note.noteId) ?? 0) + 1);
    }
    // R22 tier 2: an imported card with no exact or same-front note may meet a free note by the loose key (the
    // importer's adjusted text: a renamed or percent-encoded picture, a protected separator). That pair is never
    // linked: when it is one card and one note, the note is listed for the user to link (`already-in-vault`), not
    // pulled; otherwise the card is listed as needing a link, as before
    const exactlyTaken = new Set<number>();
    for (const card of [...importedCards, ...newCards])
        for (const note of [...(candidates.get(card) ?? []), ...(sameFront.get(card) ?? [])])
            exactlyTaken.add(note.noteId);
    const byLoose = new Map<string, AnkiNoteView[]>();
    for (const entries of byFront.values())
        for (const { note } of entries) {
            if (exactlyTaken.has(note.noteId)) continue;
            const { front, back } = note.fieldsMarkdown;
            const key = `${looseFrontKey(front)}\u0000${looseHash(front, back)}`;
            byLoose.set(key, [...(byLoose.get(key) ?? []), note]);
        }
    const looseOf = new Map<LinkedCard, AnkiNoteView[]>();
    const looseSuitors = new Map<number, number>();
    for (const card of importedCards) {
        if (noSingleDeck(card) || (candidates.get(card) ?? []).length > 0) continue;
        if ((sameFront.get(card) ?? []).length > 0) continue;
        const key = `${looseFrontKey(card.front)}\u0000${looseHash(card.front, card.back)}`;
        const found = (byLoose.get(key) ?? []).filter((note) => inCardDeck(note, card));
        looseOf.set(card, found);
        for (const note of found)
            looseSuitors.set(note.noteId, (looseSuitors.get(note.noteId) ?? 0) + 1);
    }

    for (const card of [...importedCards, ...newCards]) {
        const found = candidates.get(card) ?? [];
        const guid = cardKey(card);
        const other = sameFront.get(card) ?? [];
        const loose = looseOf.get(card) ?? [];
        if (found.length === 0 && other.length === 0 && loose.length === 1) {
            if (looseSuitors.get(loose[0].noteId) === 1) {
                claimed.add(loose[0].noteId);
                add(guid, {
                    kind: "unlinked",
                    reason: "already-in-vault",
                    note: loose[0],
                    path: card.sourcePath,
                    card,
                    differs: true,
                });
                continue;
            }
        }
        if (found.length === 0 && other.length === 1) {
            // Linked to another card only when that card is the note's one suitor and fits no other note
            const taken = [...candidates.values()].some(
                (exact) =>
                    exact.length === 1 &&
                    exact[0].noteId === other[0].noteId &&
                    suitors.get(exact[0].noteId) === 1,
            );
            add(guid, {
                kind: "unlinked",
                reason: "back-differs",
                card,
                noteId: other[0].noteId,
                ...(taken ? { taken: true as const } : {}),
            });
        } else if (found.length === 0 && other.length > 1) {
            const noteIds = other.map((note) => note.noteId).sort((a, b) => a - b);
            add(guid, { kind: "unlinked", reason: "ambiguous-match", card, noteIds });
        } else if (found.length === 0) {
            if (noSingleDeck(card)) add(guid, { kind: "unlinked", reason: "no-single-deck", card });
            else if (card.guid === null) add(guid, { kind: "push-add", card });
            else add(guid, { kind: "unlinked", reason: "needs-linking", card });
        } else if (found.length === 1 && suitors.get(found[0].noteId) === 1) {
            add(guid, { kind: "match-imported", card, noteId: found[0].noteId });
        } else {
            const noteIds = found.map((note) => note.noteId).sort((a, b) => a - b);
            add(guid, { kind: "unlinked", reason: "ambiguous-match", card, noteIds });
        }
    }
    // The notes a card pairs with (or, when none is exact, the same-front notes it is listed against) are not pulled as
    // new; a same-front note with another back stays free when the card links to an exact one
    for (const [card, exact] of candidates)
        for (const note of exact.length > 0 ? exact : (sameFront.get(card) ?? []))
            claimed.add(note.noteId);

    // Linked cards (one guid, a record) whose `id=` token another linked card has too: listed for the user to fix
    const linkedCards = cards.filter(
        (card) =>
            card.guid !== null &&
            state.links[card.guid] !== undefined &&
            guidCount.get(card.guid) === 1 &&
            notesById.has(state.links[card.guid].noteId),
    );
    const idCount = new Map<string, number>();
    for (const card of linkedCards)
        for (const { cardId } of card.segments)
            if (cardId) idCount.set(cardId, (idCount.get(cardId) ?? 0) + 1);
    for (const card of linkedCards)
        if (card.segments.some(({ cardId }) => cardId && (idCount.get(cardId) ?? 0) > 1))
            add(card.guid, { kind: "unlinked", reason: "shared-id", card });

    // Records whose card is no longer collected.
    if (indexReady) {
        for (const record of Object.values(state.links)) {
            if (cardGuids.has(record.guid) || notSyncedGuids.has(record.guid)) continue;
            if (!knownPaths.has(record.path)) {
                add(record.guid, { kind: "unlinked", reason: "file-missing", record });
            } else {
                const note = notesById.get(record.noteId) ?? notesByFsId.get(record.guid);
                if (note !== undefined)
                    add(record.guid, { kind: "gone-in-obsidian", record, noteMod: note.mod });
            }
        }
    }

    // Notes new in Anki. Only a note with no FS id is new; one with an FS id nobody has is an orphan (a deletion
    // or lost state), and pulling it would silently undo that.
    for (const note of notes) {
        if (claimed.has(note.noteId)) continue;
        const key = String(note.noteId).padStart(16, "0");
        if (note.fsId === null) {
            add(key, { kind: "pull-add", note }, 1);
        } else if (!cardGuids.has(note.fsId) && state.links[note.fsId] === undefined) {
            add(key, { kind: "unlinked", reason: "orphan-note", note }, 1);
        }
    }

    return keyed
        .map((entry, at) => ({ ...entry, at }))
        .sort((a, b) => a.group - b.group || (a.key < b.key ? -1 : a.key > b.key ? 1 : a.at - b.at))
        .map((entry) => entry.action);
}

/**
 * Clears the accepted deck (see `LinkRecord.acceptedDeck`) of each linked card of an owned or extra note that is back
 * in the owner's deck tree, or that was moved in Anki to another deck than the one accepted. A card whose Anki note
 * was not read, or that is in no deck note, keeps it.
 */
export function clearAcceptedDecks(
    state: SyncState,
    cards: LinkedCard[],
    notes: AnkiNoteView[],
    noteDecks: ReadonlyMap<string, string | null>,
    filteredDecks: ReadonlySet<string> = new Set(),
): void {
    const notesById = new Map(notes.map((note) => [note.noteId, note]));
    for (const card of cards) {
        const record = card.guid === null ? undefined : state.links[card.guid];
        const owner = noteDecks.get(card.sourcePath);
        if (record?.acceptedDeck === undefined || owner === null || owner === undefined) continue;
        const note = notesById.get(record.noteId);
        if (note === undefined) continue;
        // A card on loan in a filtered deck tells nothing of where it lives: its accepted deck stays
        if (filteredDecks.has(note.deck)) continue;
        if (isUnder(note.deck, owner) || deckKey(note.deck) !== deckKey(record.acceptedDeck))
            delete record.acceptedDeck;
    }
}
