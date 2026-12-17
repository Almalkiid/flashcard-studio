import { ANKI_DECK_SEPARATOR } from "src/import-export/anki-types";
import { byText, deckKey, keyOf, layOutNewDecks } from "src/import-export/deck-map-paths";
import { deckLevels, deckNotePath, isDeckNotePath, joinPath } from "src/import-export/deck-note";
import { DeckLine } from "src/import-export/guid-comment";
import { NoteFacts } from "src/import-export/note-facts";

/** The decks of the Anki notes whose text exactly matches a card of a note (none when the list is empty). */
export interface TextMatch {
    guid: string;
    decks: string[];
}

export interface DeckMapInput {
    /** The folder being written. */
    folder: string;
    flashcardTag: string;
    /** Every note with a deck line in the vault, and every note named like its folder. */
    facts: NoteFacts[];
    /** Import: the batch's decks and the decks named by deck lines; sync: every Anki deck and those. */
    knownDecks: string[];
    /** Per guid, the decks of its Anki note's cards. */
    evidence: ReadonlyMap<string, readonly string[]>;
    /** Per note path, the text matches of its cards (read on sync only). */
    textMatches: ReadonlyMap<string, readonly TextMatch[]>;
    /** True on sync, where all of Anki is visible; false on import, where only the package is. */
    complete: boolean;
    /** The decks in Anki, on sync only. */
    ankiDecks?: ReadonlySet<string>;
    vaultTags: string[];
}

export type NoteOutcome =
    "owned" | "extra" | "unresolved" | "mixed" | "conflict" | "none" | "ignored";

export interface NoteResult {
    path: string;
    outcome: NoteOutcome;
    deck?: string;
    candidates: string[];
    evidenceDecks: string[];
    hintDecks: string[];
    reason?:
        | "two-owners"
        | "deck-not-in-anki"
        | "other-deck"
        | "several-decks"
        | "no-evidence"
        | "owner-has-note"
        | "text-short"
        | "moved-cards"
        | "held-by-other";
    bulk?: true;
}

/** Where a deck's cards go: its note's path and tag, and whether it has a note, gets one, or is held. */
export interface DeckEntry {
    deck: string;
    path: string | null;
    tag: string | null;
    status: "owned" | "new" | "held";
    heldBy?: string;
}

export interface DeckMap {
    notes: Map<string, NoteResult>;
    decks: Map<string, DeckEntry>;
    stamps: { path: string; line: DeckLine }[];
}

/** Sorted, one per deck key. */
function uniqueDecks(decks: Iterable<string>): string[] {
    const seen = new Map<string, string>();
    for (const deck of Array.from(decks).sort(byText)) {
        if (!seen.has(deckKey(deck))) seen.set(deckKey(deck), deck);
    }
    return Array.from(seen.values()).sort(byText);
}

function noLists(
    path: string,
): Pick<NoteResult, "path" | "candidates" | "evidenceDecks" | "hintDecks"> {
    return { path, candidates: [], evidenceDecks: [], hintDecks: [] };
}

/** A deck line that names a deck, or null for none, mixed, and an owner or extra line with an empty name. */
function namedLine(line: DeckLine | null): { kind: "owner" | "extra"; deck: string } | null {
    if (line === null || (line.kind !== "owner" && line.kind !== "extra")) return null;
    return line.deck.trim() === "" ? null : line;
}

/** Whether `deck` is `ancestor` or one of its subdecks (by deck key). */
export function isUnder(deck: string, ancestor: string): boolean {
    const [key, top] = [deckKey(deck), deckKey(ancestor)];
    return key === top || key.startsWith(`${top}${ANKI_DECK_SEPARATOR}`);
}

/**
 * Decides, for import and sync alike, which deck each deck note belongs to (rules 1 and 2 of the shared deck map
 * design): by its deck line, else, for an older note, by the Anki decks of its cards. Anything uncertain is left
 * unresolved for the user, never guessed. Then gives each deck its note (rules 3 and 4): the one it owns, a new one,
 * or none while a listed note holds it. Pure; the output does not depend on input order (rule 5).
 */
export function resolveDeckMap(input: DeckMapInput): DeckMap {
    const facts = input.facts.slice().sort((a, b) => byText(a.path, b.path));

    // One spelling per deck: the known one first, else the deck line's
    const names = new Map<string, string>();
    const known = new Set<string>();
    for (const deck of input.knownDecks.slice().sort(byText)) {
        known.add(deckKey(deck));
        if (!names.has(deckKey(deck))) names.set(deckKey(deck), deck);
    }
    for (const fact of facts) {
        const line = namedLine(fact.line);
        if (line !== null && !names.has(deckKey(line.deck)))
            names.set(deckKey(line.deck), line.deck);
    }
    const spelling = (deck: string): string => names.get(deckKey(deck)) ?? deck;
    const inAnki =
        input.complete && input.ankiDecks !== undefined
            ? new Set(Array.from(input.ankiDecks, deckKey))
            : null;

    const owners = new Map<string, number>();
    for (const fact of facts) {
        const line = namedLine(fact.line);
        if (line?.kind === "owner")
            owners.set(deckKey(line.deck), (owners.get(deckKey(line.deck)) ?? 0) + 1);
    }

    // The known decks of an Anki note's cards; a deck that is not known (a filtered deck) is no evidence
    const evidenceOf = (guid: string): string[] =>
        (input.evidence.get(guid) ?? []).filter((deck) => known.has(deckKey(deck))).map(spelling);

    const map: DeckMap = { notes: new Map(), decks: new Map(), stamps: [] };
    // Decks owned so far in this run: an older note whose path differs from another's only in case or Unicode form
    // has the same candidates, and the first in path order keeps the deck
    const ownedNow = new Set<string>();
    const own = (fact: NoteFacts, deck: string) => {
        ownedNow.add(deckKey(deck));
        map.decks.set(deck, { deck, path: fact.path, tag: fact.tag, status: "owned" });
    };
    const hasOwner = (deck: string): boolean =>
        (owners.get(deckKey(deck)) ?? 0) > 0 || ownedNow.has(deckKey(deck));

    for (const fact of facts) {
        const result = resolveNote(fact);
        map.notes.set(fact.path, result);
    }
    placeDecks();
    return map;

    /** Rules 3 and 4: which decks are held, and the path and tag of each deck that is not. */
    function placeDecks(): void {
        const owned = Array.from(map.decks.values());
        const ownedKeys = new Set(owned.map(({ deck }) => deckKey(deck)));

        // The decks each listed note holds, and the notes that hold nothing but their one candidate
        const holders = new Map<string, string[]>();
        const lone = new Map<string, string>();
        const heldDecks: string[] = [];
        for (const fact of facts) {
            const result = map.notes.get(fact.path);
            const listed =
                result.outcome === "unresolved" ||
                result.outcome === "conflict" ||
                (result.outcome === "mixed" && result.reason !== undefined);
            if (!listed) continue;
            // A hint holds a deck only when a card matches that deck alone; a subdeck of a candidate is the candidate
            const hints = (input.textMatches.get(fact.path) ?? [])
                .filter((match) => match.decks.length === 1)
                .map((match) => {
                    const deck = spelling(match.decks[0]);
                    return result.candidates.find((candidate) => isUnder(deck, candidate)) ?? deck;
                });
            const held = uniqueDecks([...result.candidates, ...result.evidenceDecks, ...hints])
                .map(spelling)
                .filter((deck) => !ownedKeys.has(deckKey(deck)));
            for (const deck of held) {
                holders.set(deckKey(deck), [...(holders.get(deckKey(deck)) ?? []), fact.path]);
                heldDecks.push(deck);
            }
            const older = result.reason !== "deck-not-in-anki" && result.reason !== "two-owners";
            if (
                result.outcome === "unresolved" &&
                older &&
                result.candidates.length === 1 &&
                held.length === 1 &&
                deckKey(held[0]) === deckKey(result.candidates[0])
            )
                lone.set(fact.path, deckKey(held[0]));
        }
        // A deck held by several notes is held by the first that holds more than it, else by the first
        const heldBy = (key: string): string | undefined => {
            const paths = holders.get(key);
            return paths?.find((path) => lone.get(path) !== key) ?? paths?.[0];
        };
        // An older note whose one candidate another note holds joins that note's entry
        for (const [path, key] of lone) {
            if (heldBy(key) === path) continue;
            const { bulk: _bulk, ...result } = map.notes.get(path);
            map.notes.set(path, { ...result, reason: "held-by-other" });
        }

        // Every deck: the known ones, those deck lines name, and those held
        const lineDecks = facts.flatMap((fact) => {
            const line = namedLine(fact.line);
            return line === null ? [] : [line.deck];
        });
        const decks = uniqueDecks(
            [...input.knownDecks, ...lineDecks, ...heldDecks].map(spelling),
        ).filter((deck) => !ownedKeys.has(deckKey(deck)));
        const entries = new Map<string, DeckEntry>(
            owned.map((entry) => [deckKey(entry.deck), entry]),
        );
        const newDecks: string[] = [];
        // Parents first, so a deck whose nearest parent with an entry is held is held too
        for (const deck of decks.sort(
            (a, b) => deckLevels(a).length - deckLevels(b).length || byText(a, b),
        )) {
            let by = heldBy(deckKey(deck));
            const levels = deckLevels(deck);
            for (let depth = levels.length - 1; by === undefined && depth >= 1; depth--) {
                const parent = entries.get(
                    deckKey(levels.slice(0, depth).join(ANKI_DECK_SEPARATOR)),
                );
                if (parent === undefined) continue;
                if (parent.status === "held") by = parent.heldBy;
                break;
            }
            if (by === undefined) newDecks.push(deck);
            entries.set(
                deckKey(deck),
                by === undefined
                    ? { deck, path: null, tag: null, status: "new" }
                    : { deck, path: null, tag: null, status: "held", heldBy: by },
            );
        }

        const layout = layOutNewDecks({
            folder: input.folder,
            flashcardTag: input.flashcardTag,
            newDecks,
            owned: owned.map(({ deck, path, tag }) => ({ deck, path: path, tag })),
            usedPaths: facts.map((fact) => fact.path),
            usedTags: [
                ...facts.flatMap((fact) => (fact.tag === null ? [] : [fact.tag])),
                ...input.vaultTags,
            ],
        });
        for (const [deck, { path, tag }] of layout)
            entries.set(deckKey(deck), { deck, path, tag, status: "new" });
        map.decks = new Map(
            Array.from(entries.values(), (entry): [string, DeckEntry] => [entry.deck, entry]).sort(
                ([a], [b]) => byText(a, b),
            ),
        );
    }

    function resolveNote(fact: NoteFacts): NoteResult {
        const base = noLists(fact.path);
        const line = namedLine(fact.line);
        if (line !== null) {
            const deck = spelling(line.deck);
            if (inAnki !== null && !inAnki.has(deckKey(deck))) {
                const evidenceDecks = uniqueDecks(fact.guids.flatMap(evidenceOf));
                return {
                    ...base,
                    outcome: "unresolved",
                    deck,
                    reason: "deck-not-in-anki",
                    candidates: [deck],
                    evidenceDecks,
                };
            }
            if (line.kind === "extra") return { ...base, outcome: "extra", deck };
            if ((owners.get(deckKey(deck)) ?? 0) > 1) {
                return {
                    ...base,
                    outcome: "conflict",
                    deck,
                    reason: "two-owners",
                    candidates: [deck],
                };
            }
            own(fact, deck);
            return { ...base, outcome: "owned", deck };
        }
        if (fact.line?.kind === "mixed") return { ...base, outcome: "mixed" };
        if (fact.line?.kind === "none") return { ...base, outcome: "none" };
        if (!isOlderNote(fact.path)) return { ...base, outcome: "ignored" };
        return resolveOlderNote(fact);
    }

    function isOlderNote(path: string): boolean {
        const folder = keyOf(joinPath(input.folder));
        return isDeckNotePath(path) && (folder === "" || keyOf(path).startsWith(`${folder}/`));
    }

    function resolveOlderNote(fact: NoteFacts): NoteResult {
        const guids = Array.from(new Set(fact.guids)).sort(byText);
        if (guids.length === 0) return { ...noLists(fact.path), outcome: "ignored" };

        const candidates = uniqueDecks(
            input.knownDecks.filter(
                (deck) => keyOf(deckNotePath(input.folder, deck)) === keyOf(fact.path),
            ),
        ).map(spelling);
        // A card in a subdeck of a candidate counts for that candidate (candidates share one path, so at most one
        // of them is an ancestor of a deck)
        const candidateOf = new Map(candidates.map((deck) => [deckKey(deck), deck]));
        const lift = (deck: string): string => {
            const levels = deckLevels(deck);
            for (let depth = 1; depth <= levels.length; depth++) {
                const found = candidateOf.get(
                    deckKey(levels.slice(0, depth).join(ANKI_DECK_SEPARATOR)),
                );
                if (found !== undefined) return found;
            }
            return spelling(deck);
        };

        const evidenced = guids.map((guid) => evidenceOf(guid).map(lift));
        const evidenceDecks = uniqueDecks(evidenced.flat());
        const base = { path: fact.path, candidates, evidenceDecks, hintDecks: [] as string[] };

        // Evidence {A, A::Sub} for a non-candidate A is two decks, so mixed, not other-deck
        if (evidenceDecks.length >= 2)
            return { ...base, outcome: "mixed", reason: "several-decks" };
        if (evidenceDecks.length === 1) {
            const deck = evidenceDecks[0];
            if (!candidateOf.has(deckKey(deck)))
                return { ...base, outcome: "unresolved", reason: "other-deck" };
            if (hasOwner(deck)) {
                return { ...base, outcome: "unresolved", reason: "owner-has-note" };
            }
            own(fact, deck);
            // An import sees only the package: it stamps the note only when it knows the deck of every card
            if (input.complete || evidenced.every((decks) => decks.length > 0)) {
                map.stamps.push({ path: fact.path, line: { kind: "owner", deck } });
            }
            return { ...base, outcome: "owned", deck };
        }

        // No evidence: an import cannot tell; a sync may decide by text only in the narrowest case
        if (!input.complete) return { ...base, outcome: "unresolved", reason: "no-evidence" };
        const matched = new Map<string, string[]>();
        for (const match of input.textMatches.get(fact.path) ?? []) {
            matched.set(match.guid, [...(matched.get(match.guid) ?? []), ...match.decks.map(lift)]);
        }
        const perCard = guids.map((guid) => matched.get(guid) ?? []);
        const hintDecks = uniqueDecks(perCard.flat());
        const hinted = { ...base, hintDecks };
        if (candidates.length !== 1)
            return { ...hinted, outcome: "unresolved", reason: "no-evidence" };
        const deck = candidates[0];
        if (perCard.some((decks) => decks.some((other) => deckKey(other) !== deckKey(deck)))) {
            return { ...hinted, outcome: "unresolved", reason: "moved-cards" };
        }
        if (perCard.some((decks) => decks.length !== 1)) {
            return { ...hinted, outcome: "unresolved", reason: "text-short", bulk: true };
        }
        if (hasOwner(deck)) {
            return { ...hinted, outcome: "unresolved", reason: "owner-has-note" };
        }
        own(fact, deck);
        map.stamps.push({ path: fact.path, line: { kind: "owner", deck } });
        return { ...hinted, outcome: "owned", deck };
    }
}
