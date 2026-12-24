import { Platform } from "obsidian";

import {
    AnkiConnect,
    AnkiUnreachableError,
    checkConnection,
    ConnectionStatus,
} from "src/anki-sync/anki-connect";
import { ankiReviewsSince, emptyAnkiHistory } from "src/anki-sync/anki-history";
import {
    AnkiApplyOptions,
    ankiMediaFetcher,
    ankiMediaLookup,
    ankiNotesStamp,
    applyToAnki,
    assignGuids,
    errorText,
    guidDecksOf,
    MarkdownCache,
    readAnkiNotes,
    typeChangesLosing,
} from "src/anki-sync/apply-anki";
import {
    applyScheduleUpdates,
    applyToNotes,
    guidCardsOf,
    guidLineOf,
    NotesApplyOptions,
} from "src/anki-sync/apply-notes";
import { cardHash, looseFrontKey, looseHash } from "src/anki-sync/card-text";
import { cloudBeforeLocal, resetCloudTracking } from "src/anki-sync/cloud-sync";
import { ensureNoteTypes, kindOfNote } from "src/anki-sync/note-types";
import {
    AnkiNoteView,
    clearAcceptedDecks,
    matchAcrossDecks,
    planSync,
    shapeOf,
    SyncAction,
} from "src/anki-sync/plan-sync";
import { Resolution, resolveAction, resolveSendAll } from "src/anki-sync/resolve";
import {
    AnkiReadCache,
    cardOrd,
    cardStateKey,
    describeHeld,
    linkSegments,
    pullSchedules,
    sendReviews,
    syncStates,
    withoutSharedIds,
} from "src/anki-sync/review-sync";
import {
    clearRechecks,
    PULL_VERSION,
    recordPendingAdds,
    settlePendingAdds,
    storeRecords,
    SyncState,
    SyncStateStore,
} from "src/anki-sync/sync-state";
import { Deck } from "src/data/decks/deck";
import { ReviewLogStore } from "src/data/review-log/review-log-store";
import { StudioSettings } from "src/data/settings-model";
import { ensureCurlyClozePattern } from "src/import-export/anki-cloze";
import { ExportMediaHost } from "src/import-export/anki-exporter";
import { ImportHost, startsWithTagLine, vaultFlashcardTags } from "src/import-export/anki-importer";
import { writeImportedReviews } from "src/import-export/anki-progress";
import { DeckMap, isUnder, resolveDeckMap, TextMatch } from "src/import-export/deck-map";
import { byText, deckKey, keyOf } from "src/import-export/deck-map-paths";
import {
    deckLevels,
    deckNotePath,
    deckTags,
    isDeckNotePath,
    tagLevel,
} from "src/import-export/deck-note";
import {
    ankiDeckName,
    collectLinkedCards,
    linkedAnkiDeckNames,
    LinkedCard,
    NotSynced,
} from "src/import-export/export-collector";
import { FactsVault, NoteFacts, NoteFactsCache } from "src/import-export/note-facts";

/** How long after the last change to a linked note the sync runs. */
export const NOTE_CHANGE_DELAY_MS = 5_000;
/** How often the sync runs while it is on. */
export const SYNC_INTERVAL_MS = 60_000;
/**
 * Where cards new in Anki are written: the folder the Anki import offers by default (`DEFAULT_TARGET_FOLDER` in the
 * import dialog), so pulled decks land where imported ones do. There is no setting for it.
 */
export const PULL_TARGET_FOLDER = "Flashcards/Imported";

/**
 * What the sync is doing, for the status bar.
 * - `synced` / `error`: the last pass ended, without or with failures (see the report's `errors`).
 * - `paused-profile`: Anki has another profile open than the one this device syncs with; nothing is changed.
 * - `no-profile`: Anki is open with no profile (its profile chooser); nothing is changed.
 * - `not-running`, `not-ankiconnect`, `too-old`: the connection check's answer.
 */
export type RunnerStatus =
    | "syncing"
    | "synced"
    | "cloud-pending"
    | "error"
    | "paused-profile"
    | "no-profile"
    | "not-running"
    | "not-ankiconnect"
    | "too-old";

/** What one pass did, for the panel. */
export interface SyncReport {
    /** Cards added or updated in Anki. */
    pushed: number;
    /** Cards written into notes from Anki (new or updated). */
    pulled: number;
    reviewsSent: number;
    conflicts: SyncAction[];
    /** Cards or notes deleted on one side (`gone-in-obsidian`, `gone-in-anki`): listed until the user confirms. */
    deletions: SyncAction[];
    /** Cards and notes that need the user to link them (every `unlinked` reason). */
    unlinked: SyncAction[];
    /** New Anki notes of a released or hinted deck, listed for the user before any is pulled (`pull-preview`). */
    previews: SyncAction[];
    /** Deck notes the shared deck map does not settle, for the user to settle in Fix by hand (`deck-note`). */
    deckNotes: SyncAction[];
    /** Notes moved to another deck in Anki that this pass moved back to their card's deck: noted, nothing to do. */
    movedBack: { deck: string; front: string }[];
    /**
     * Decks whose new Anki notes were not pulled because a different file is where the deck's new note would go: per
     * deck, that file and how many notes wait. Nothing is written into the file; renaming or moving it frees the place.
     */
    fileInTheWay: { deck: string; path: string; notes: number }[];
    /** Cards that cannot be synced (image occlusion, image cloze, a cloze that cannot be read). */
    notSynced: number;
    /** Where those cards are. */
    notSyncedCards: NotSynced[];
    /** Cards the user unlinked in the panel: left out of the sync until "Sync again" (`syncAgain`). */
    ignoredCards: LinkedCard[];
    errors: string[];
    /** Why local sync is waiting for the native AnkiWeb operation. */
    cloudWaiting?: string;
    /** Anki reviews brought into the statistics this pass ("Anki reviews in statistics"). */
    reviewsImported?: number;
}

/** What the runner needs from the plugin; tests pass in-memory ones. */
/**
 * Sync jobs (passes and the panel's choices), one at a time. The plugin gives every runner it makes the same lock, so
 * a runner made when the settings change never syncs while an older runner's pass still runs.
 */
export class SyncLock {
    private tail: Promise<void> = Promise.resolve();

    /** Runs `job` after every job given before it. */
    run<T>(job: () => Promise<T>): Promise<T> {
        const result = this.tail.then(job);
        const settle = (): void => undefined;
        this.tail = result.then(settle, settle);
        return result;
    }

    /** Settles when the jobs given so far have ended. */
    idle(): Promise<void> {
        return this.tail;
    }
}

/** Where the lock is kept: on the window, so a plugin loaded again (turned off and on, or updated) finds it. */
const SHARED_LOCK = Symbol.for("flashcard-studio.anki-sync-lock");

/** The lock every Anki sync runner of this window syncs under, made on first use. */
export function sharedSyncLock(): SyncLock {
    const holder = window as unknown as Record<symbol, SyncLock | undefined>;
    return (holder[SHARED_LOCK] ??= new SyncLock());
}

export interface SyncRunnerHost {
    /** Shared by the runners that sync the same vault; a runner without one has its own. */
    lock?: SyncLock;
    client: AnkiConnect;
    settings(): StudioSettings;
    store: Pick<
        SyncStateStore,
        "load" | "save" | "linkedProfile" | "setLinkedProfile" | "loadCloud" | "saveCloud"
    >;
    vault: ImportHost & ExportMediaHost & FactsVault;
    /** The deck tree, up to date with the notes in the vault. */
    deckRoot(): Promise<Deck>;
    /** False until the deck index is built: then nothing is reported as gone. */
    indexReady(): boolean;
    /** The path of every file in the vault. */
    vaultPaths(): string[];
    /**
     * The notes that are still in a linked deck (by their tag or folder, see `noteInLinkedDecks`): a link whose note is
     * not among them was unlinked (deck tag removed, deck unlinked, file renamed), not deleted.
     */
    linkedNotePaths(): string[];
    reviewLog(): Pick<ReviewLogStore, "readAllWithDevice">;
    /** Told the notes a pass wrote, before they are collected again (the plugin waits for Obsidian to index them). */
    notesWritten?(paths: string[]): Promise<void>;
    /** Saves the settings and tells the user, after the sync turned on the cloze style that cards from Anki need. */
    clozesTurnedOn?(settings: StudioSettings): Promise<void>;
    /** Obsidian's `registerInterval`, so the timer is also cleared when the plugin unloads. */
    registerInterval?(id: number): number;
    /** Obsidian's `htmlToMarkdown` (the default); tests pass a stand-in. */
    htmlToMarkdown?: (html: string) => string;
}

function emptyReport(): SyncReport {
    return {
        pushed: 0,
        pulled: 0,
        reviewsSent: 0,
        conflicts: [],
        deletions: [],
        unlinked: [],
        previews: [],
        deckNotes: [],
        movedBack: [],
        fileInTheWay: [],
        notSynced: 0,
        notSyncedCards: [],
        ignoredCards: [],
        errors: [],
    };
}

function connectionStatus(status: ConnectionStatus): RunnerStatus {
    return typeof status === "object" ? "error" : (status as RunnerStatus);
}

/**
 * The Anki deck each deck name read from Obsidian stands for, for the cards of a study note (a deck note's cards
 * take their deck from the deck map, see {@link ankiDeckResolver}). A card's deck name comes from its tag
 * (`#flashcards/Spanish/Irregular-Verbs` is "Spanish::Irregular-Verbs"), and a tag cannot hold every character a deck
 * name can: an Anki deck whose tag, as the importer makes it ({@link deckTags}), gives that name is the deck meant
 * ("Spanish::Irregular Verbs"). A name Anki has as it is stays; one no deck gives stays too (a deck to create).
 *
 * @param existing - The tags on the deck notes earlier imports and pulls made (see `existingDeckTags`), so two Anki
 *        decks of one tag are numbered as the import numbered them.
 */
export function tagDeckResolver(
    ankiDecks: string[],
    flashcardTags: string[],
    existing: ReadonlyMap<string, string> = new Map(),
    reserved: string[] = [],
): (deck: string) => string {
    const exact = new Set(ankiDecks);
    const byName = new Map<string, string>();
    const tags = deckTags(flashcardTags[0] ?? "#flashcards", ankiDecks, existing, reserved);
    for (const deck of [...ankiDecks].sort()) {
        const tag = tags.get(deck);
        if (tag === undefined) continue;
        const name = ankiDeckName(tag.replace(/^#/, "").split("/"), flashcardTags);
        if (!byName.has(name)) byName.set(name, deck);
    }
    return (deck) => (exact.has(deck) ? deck : (byName.get(deck) ?? deck));
}

/**
 * The Anki deck of a deck note's cards, from the shared deck map: the owner's deck for an owned or extra note, and
 * null for every other outcome (unresolved, mixed, conflict, none, ignored) and for a note not in the map. The note's
 * line-1 tag is not read: a retag moves nothing in Anki.
 */
export function ankiDeckResolver(deckMap: DeckMap): (notePath: string) => string | null {
    return (notePath) => {
        const result = deckMap.notes.get(notePath);
        return result !== undefined &&
            (result.outcome === "owned" || result.outcome === "extra") &&
            result.deck !== undefined
            ? result.deck
            : null;
    };
}

/**
 * The Anki deck of the cards of every deck note the deck map knows, by note path (see `PlanInput.noteDecks`). An
 * `ignored` note (a study note named like its folder, or an older note with no guid card) is left out: its cards'
 * deck stays their tag's, as for any study note.
 */
function deckNoteDecks(deckMap: DeckMap): Map<string, string | null> {
    const deckOf = ankiDeckResolver(deckMap);
    const decks = new Map<string, string | null>();
    for (const result of deckMap.notes.values())
        if (result.outcome !== "ignored") decks.set(result.path, deckOf(result.path));
    return decks;
}

/** The one line for every failure whose cause is that Anki could not be reached (Anki closed mid-pass). */
export const ANKI_UNREACHABLE = "Anki can't be reached";

/** The most cards one batch of "Send to Anki" sends (the state is saved after each batch). */
const SEND_BATCH = 50;

/** Adds an error line to a report; the line that Anki can't be reached only once. */
function addError(report: SyncReport, line: string): void {
    if (line !== ANKI_UNREACHABLE || !report.errors.includes(line)) report.errors.push(line);
}

/** Where a card is, for an error: its note and line. */
const placeOf = (card: LinkedCard): string => `${card.sourcePath}:${card.firstLine + 1}`;

/** What an action is about, for an error. */
const subjectOf = (action: SyncAction): string =>
    action.kind === "pull-preview"
        ? `deck ${action.deck}`
        : "card" in action
          ? placeOf(action.card)
          : "note" in action
            ? `Anki note ${action.note.noteId}`
            : "noteId" in action
              ? `Anki note ${action.noteId}`
              : "record" in action
                ? action.record.path
                : action.path;

/** The shared deck map as one pass reads it, and what the pass needs from it besides. */
interface PassDeckMap {
    map: DeckMap;
    facts: NoteFacts[];
    /** The guids of every note of the vault that holds one, by path. */
    guidPaths: Map<string, string[]>;
    /** Per guid, the Anki decks of its note's cards, as the deck map read them. */
    evidence: ReadonlyMap<string, readonly string[]>;
    /** Per older note no guid tells of, the text matches of its cards. */
    textMatches: ReadonlyMap<string, readonly TextMatch[]>;
    /** Every deck Anki has (filtered decks too). */
    ankiDecks: string[];
    /** Anki's filtered decks (read once for the pass). */
    filtered: Set<string>;
    /** The decks a mixed or none deck line releases, by deck key: their first new cards are listed, not pulled. */
    released: Set<string>;
    /**
     * The decks the text of a note waiting in Fix by hand points to, by deck key, with the question keys
     * (`cardHash(front, "")`) of that note's cards: a new card of the deck with one of those questions is listed.
     */
    hinted: Map<string, Set<string>>;
    /** The tag of each deck's cards and the tags no deck takes, for {@link tagDeckResolver}. */
    tags: Map<string, string>;
    reserved: string[];
}

type GoneInObsidian = Extract<SyncAction, { kind: "gone-in-obsidian" }>;

/** A cloze as the import and the sync write it (`{{1;;answer}}`), and not any `{{text}}`. */
const CURLY_CLOZE = /\{\{[^{};]+;;/;

/** Whether a path is an older note's place: named like its folder, under the folder new decks go to. */
const inPullFolder = (path: string): boolean =>
    isDeckNotePath(path) && keyOf(path).startsWith(`${keyOf(PULL_TARGET_FOLDER)}/`);

/** The decks whose plain path (see `deckNotePath`) a note is at. */
const plainPathDecks = (path: string, decks: string[]): string[] =>
    decks.filter((deck) => keyOf(deckNotePath(PULL_TARGET_FOLDER, deck)) === keyOf(path));

/**
 * A note other than `path` that owns `deck`, by deck key, or undefined: the deck's owned note in the deck map, or a
 * note whose deck line says it is the deck's (two such notes are a conflict, and the map holds the deck instead), as
 * the deck map's own rule counts owners.
 */
function otherOwner(
    deckNotes: Pick<PassDeckMap, "map" | "facts">,
    deck: string,
    path: string,
): string | undefined {
    const key = deckKey(deck);
    for (const entry of deckNotes.map.decks.values())
        if (entry.status === "owned" && deckKey(entry.deck) === key && entry.path !== path)
            return entry.path ?? undefined;
    return deckNotes.facts.find(
        (fact) =>
            fact.path !== path && fact.line?.kind === "owner" && deckKey(fact.line.deck) === key,
    )?.path;
}

/** A whole-note move with the decks of its cards that another note owns (`owned`): those take the note only as an extra. */
function withOwnedDecks(
    action: SyncAction,
    deckNotes: Pick<PassDeckMap, "map" | "facts">,
): SyncAction {
    if (action.kind !== "unlinked" || action.reason !== "whole-note-move") return action;
    const owned = [...new Set(action.cards.map(({ deck }) => deck))]
        .filter((deck) => otherOwner(deckNotes, deck, action.path) !== undefined)
        .sort(byText);
    return owned.length === 0 ? action : { ...action, owned };
}

/** The deck a choice makes a note the owner of, or null for a choice that makes no owner. */
function ownerChosen(action: SyncAction, choice: Resolution): string | null {
    if (choice.startsWith("this-deck:")) return choice.slice("this-deck:".length);
    if (choice.startsWith("make-note-deck:")) return choice.slice("make-note-deck:".length);
    if (choice === "confirm-all" && action.kind === "deck-note")
        return action.decks[0]?.deck ?? null;
    return null;
}

/**
 * The deck notes the deck map does not settle, as Fix by hand lists them (one `deck-note` each, in path order): the
 * unresolved and conflict notes, and the notes mixed by their cards' decks (a note the user keeps as mixed is not
 * listed). Each has its guid cards with their Anki decks, the decks it can be made the note of with their cards here
 * (a deck Anki does not have is left out), the decks its cards' text points to, and, for a conflict, the other notes.
 */
export async function listDeckNotes(
    deckNotes: Pick<PassDeckMap, "map" | "facts" | "evidence" | "textMatches" | "ankiDecks">,
    vault: Pick<ImportHost, "readText">,
    links: SyncState["links"] = {},
): Promise<SyncAction[]> {
    const { map, evidence, textMatches } = deckNotes;
    const inAnki = new Set(deckNotes.ankiDecks.map(deckKey));
    const listed: SyncAction[] = [];
    for (const fact of [...deckNotes.facts].sort((a, b) => byText(a.path, b.path))) {
        const result = map.notes.get(fact.path);
        if (result === undefined) continue;
        const { outcome } = result;
        if (
            outcome !== "unresolved" &&
            outcome !== "conflict" &&
            !(outcome === "mixed" && result.reason !== undefined)
        )
            continue;
        const cards = fact.guids.map((guid) => {
            const accepted = links[guid]?.acceptedDeck;
            return {
                guid,
                decks: [...(evidence.get(guid) ?? [])],
                ...(accepted === undefined ? {} : { acceptedDeck: accepted }),
            };
        });
        const candidates = new Set(result.candidates.map(deckKey));
        // A card in a subdeck of a candidate counts for the candidate, as the deck map counts it
        const countOf = (deck: string): number =>
            cards.filter((card) =>
                card.decks.some((from) =>
                    candidates.has(deckKey(deck))
                        ? isUnder(from, deck)
                        : deckKey(from) === deckKey(deck),
                ),
            ).length;
        const seen = new Set<string>();
        const decks = [...result.candidates, ...result.evidenceDecks]
            .filter((deck) => {
                const key = deckKey(deck);
                if (seen.has(key) || !inAnki.has(key)) return false;
                seen.add(key);
                return true;
            })
            .map((deck) => ({
                deck,
                cards: countOf(deck),
                owned: otherOwner(deckNotes, deck, fact.path) !== undefined,
            }))
            .sort((a, b) => b.cards - a.cards || byText(a.deck, b.deck));
        const hinted = new Map<string, { deck: string; cards: number }>();
        for (const match of textMatches.get(fact.path) ?? []) {
            if (match.decks.length !== 1) continue;
            const hint = hinted.get(deckKey(match.decks[0])) ?? { deck: match.decks[0], cards: 0 };
            hint.cards++;
            hinted.set(deckKey(match.decks[0]), hint);
        }
        const claimed = result.candidates[0];
        const others =
            outcome === "conflict" && claimed !== undefined
                ? [...map.notes.values()]
                      .filter(
                          (other) =>
                              other.path !== fact.path &&
                              other.outcome === "conflict" &&
                              other.candidates.some((deck) => deckKey(deck) === deckKey(claimed)),
                      )
                      .map((other) => other.path)
                      .sort(byText)
                : [];
        // A note of the bulk entry whose deck has a note already can only be an extra note of it: it is listed as such,
        // never confirmed with the others (Confirm all would fail on it)
        const bulkOwned =
            result.bulk === true &&
            result.candidates.length === 1 &&
            otherOwner(deckNotes, result.candidates[0], fact.path) !== undefined;
        const reason = bulkOwned ? "owner-has-note" : result.reason;
        listed.push({
            kind: "deck-note",
            path: fact.path,
            outcome,
            ...(reason === undefined ? {} : { reason }),
            ...(result.bulk === true && !bulkOwned ? { bulk: true as const } : {}),
            line: fact.line,
            tagLine: fact.tagLine ?? startsWithTagLine(await vault.readText(fact.path)),
            cards,
            decks,
            hints: [...hinted.values()].sort((a, b) => b.cards - a.cards || byText(a.deck, b.deck)),
            others,
        });
    }
    return listed;
}

/**
 * Runs the two-way sync with Anki: one pass at a time, on connecting (`start`), 5 s after a linked note changes, every
 * 60 s, and when asked (`syncNow`). A sync asked for while one runs makes exactly one more pass after it.
 *
 * A pass: connection and profile check, the note types (once per connection), cards and notes compared
 * (`planSync`), the notes written first and then Anki (only the adds the notes side finished), answers sent, and
 * Anki's schedules, suspends and flags written into the notes. The sync state is saved after each step, so a pass that
 * stops halfway keeps what it finished and the next pass does the rest.
 */
export class SyncRunner {
    private readonly listeners = new Set<(status: RunnerStatus) => void>();
    private readonly reportListeners = new Set<(report: SyncReport) => void>();
    /** Passes and the panel's choices, one at a time: each waits for the one before, in any runner on this lock. */
    private readonly lock: SyncLock;
    private running: Promise<SyncReport> | null = null;
    private queued: Promise<SyncReport> | null = null;
    private started = false;
    /** Set by `stop` until `start`: a pass that was waiting for the running one is then not made. */
    private stopped = false;
    private interval: number | null = null;
    private debounce: number | null = null;
    /** The notes that held linked cards at the last pass: a change to one of them starts a sync. */
    private linkedPaths = new Set<string>();
    /** Whether the note types were made since Anki was last reached. */
    private noteTypesReady = false;
    /** Anki notes as Markdown from earlier passes, by note id and `mod` (see `readAnkiNotes`). */
    private readonly converted: MarkdownCache = new Map();
    /** What every note of the vault says of its deck, read again only for the notes that changed. */
    private readonly noteFacts = new NoteFactsCache();
    /** Anki's filtered decks, read again when Anki's list of decks changes (`key`). */
    private filtered: { key: string; decks: Set<string> } | null = null;
    /** Anki's notes as read for the text matches of older notes, with the cards and Anki stamp they were read for. */
    private matchNotes: { key: string; notes: AnkiNoteView[] } | null = null;
    /** The text matches made from `matchNotes`, with its key and the claimed note ids they were made for. */
    private matches: { key: string; found: Map<string, TextMatch[]> } | null = null;
    /**
     * Per guid, what `guidDecksOf` told of it (its decks, or that its linked note is gone) and the link it was asked
     * with, valid while Anki's stamp (see `ankiNotesStamp`) is `stamp`: a card moved, a note added, edited or deleted,
     * or a deck renamed changes the stamp, and the guids are asked again.
     */
    private guidDecks: {
        stamp: string;
        byGuid: Map<string, { link: number | null; decks: string[] | null; gone: boolean }>;
    } | null = null;

    /** The guid cards of a note (see `guidCardsOf`), read again only when the note changed. */
    private guidCards(
        path: string,
        settings: StudioSettings,
    ): Promise<{ guid: string; front: string; back: string }[]> {
        return this.noteFacts.derived(
            this.host.vault,
            path,
            `guid-cards ${JSON.stringify(settings)}`,
            (text) => guidCardsOf(text, settings),
        );
    }

    /**
     * `guidDecksOf` for `guids`, asking Anki only of the guids not asked since Anki's stamp last changed (or whose link
     * changed since): the same answers as asking for all, as nothing that changes them leaves the stamp the same.
     */
    private async cachedGuidDecks(
        guids: string[],
        links: SyncState["links"],
        stamp: string,
        gone: Set<string>,
    ): Promise<Map<string, string[]>> {
        if (this.guidDecks?.stamp !== stamp) this.guidDecks = { stamp, byGuid: new Map() };
        const { byGuid } = this.guidDecks;
        const linkOf = (guid: string): number | null => links[guid]?.noteId ?? null;
        const unique = [...new Set(guids)];
        const ask = unique.filter((guid) => byGuid.get(guid)?.link !== linkOf(guid));
        if (ask.length > 0) {
            const lost = new Set<string>();
            const found = await guidDecksOf(this.host.client, ask, links, lost);
            for (const guid of ask)
                byGuid.set(guid, {
                    link: linkOf(guid),
                    decks: found.get(guid) ?? null,
                    gone: lost.has(guid),
                });
        }
        const evidence = new Map<string, string[]>();
        for (const guid of unique) {
            const told = byGuid.get(guid);
            if (told?.decks != null) evidence.set(guid, told.decks);
            if (told?.gone === true) gone.add(guid);
        }
        return evidence;
    }

    /** The report of the last pass that ended, less the entries the user dealt with in the panel since. */
    lastReport: SyncReport | null = null;
    /** When the last pass ended, epoch ms (0 before the first). */
    lastReportAt = 0;
    status: RunnerStatus | null = null;

    constructor(private readonly host: SyncRunnerHost) {
        this.lock = host.lock ?? new SyncLock();
    }

    /** Calls `listener` on every status change; returns the function that stops it. */
    onStatus(listener: (status: RunnerStatus) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** Calls `listener` with the report when a pass ends or an entry is dealt with; returns the function that stops it. */
    onReport(listener: (report: SyncReport) => void): () => void {
        this.reportListeners.add(listener);
        return () => this.reportListeners.delete(listener);
    }

    /** Starts the timers and a first pass, on the desktop app with sync turned on; otherwise does nothing. */
    start(): void {
        if (this.started || !Platform.isDesktopApp || !this.host.settings().ankiSyncEnabled) return;
        this.started = true;
        this.stopped = false;
        const id = window.setInterval((): void => void this.syncNow(), SYNC_INTERVAL_MS);
        this.interval = this.host.registerInterval?.(id) ?? id;
        void this.syncNow();
    }

    /** Stops the timers. A pass already running ends normally. */
    stop(): void {
        this.started = false;
        this.stopped = true;
        if (this.interval !== null) window.clearInterval(this.interval);
        if (this.debounce !== null) window.clearTimeout(this.debounce);
        this.interval = null;
        this.debounce = null;
    }

    /** Settles when no pass is running or waiting to run (a replaced runner's passes end before the new one starts). */
    async idle(): Promise<void> {
        // A pass that failed has still ended
        await Promise.allSettled([this.running, this.queued, this.lock.idle()]);
    }

    /** A note was changed: if it holds linked cards, a pass runs 5 s after its last change. */
    noteModified(path: string): void {
        if (!this.started || !this.linkedPaths.has(path)) return;
        if (this.debounce !== null) window.clearTimeout(this.debounce);
        this.debounce = window.setTimeout((): void => {
            this.debounce = null;
            void this.syncNow();
        }, NOTE_CHANGE_DELAY_MS);
    }

    /** Runs a pass now, or once more after the one running (every call meanwhile shares that one). */
    syncNow(): Promise<SyncReport> {
        if (this.running === null) {
            this.running = this.exclusive(() => this.runPass()).finally(() => {
                this.running = null;
            });
            return this.running;
        }
        if (this.queued === null) {
            this.queued = this.running.then((report) => {
                this.queued = null;
                // A stopped runner (sync turned off, or replaced by a new one) makes no more passes of its own
                return this.stopped ? report : this.syncNow();
            });
        }
        return this.queued;
    }

    /**
     * Carries out the user's choice for one entry of the last report (see `resolveAction`), after any pass running,
     * and takes the entry off the report. Rejects with words for the user, changing nothing, when Anki cannot be
     * reached, has another profile open, or a side changed since the entry was listed.
     */
    resolve(action: SyncAction, choice: Resolution): Promise<void> {
        return this.exclusive(async () => {
            const [failed] = await this.resolveNow([action], choice);
            if (failed !== undefined) throw failed.error;
        });
    }

    /**
     * Carries out one choice for several entries (the panel's "Confirm all" and its selections), one after another as
     * `resolve` does, with Anki's connection checked and the deck map read once for all of them. Each entry done is
     * taken off the report; returns the entries that failed, with why. Never rejects for one entry's failure.
     */
    resolveAll(
        actions: SyncAction[],
        choice: Resolution,
    ): Promise<{ action: SyncAction; error: Error }[]> {
        return this.exclusive(() => this.resolveNow(actions, choice));
    }

    private exclusive<T>(job: () => Promise<T>): Promise<T> {
        return this.lock.run(job);
    }

    /**
     * Puts a card the user unlinked back into the sync (takes its guid off the ignore list); the next pass deals with
     * it as with any card. Rejects as `resolve` does.
     */
    syncAgain(guid: string): Promise<void> {
        return this.exclusive(async () => {
            await this.withLinkedState(async (state) => {
                if (state.ignored !== undefined)
                    state.ignored.guids = state.ignored.guids.filter((ignored) => ignored !== guid);
            });
            const last = this.lastReport;
            if (last !== null) {
                this.lastReport = {
                    ...last,
                    ignoredCards: last.ignoredCards.filter((card) => card.guid !== guid),
                };
                this.tellReport(this.lastReport);
            }
        });
    }

    /** Loads the state of the linked profile open in Anki, lets `change` change it, and saves it whatever happens. */
    private async withLinkedState(
        change: (state: SyncState) => Promise<void>,
        recovery = false,
    ): Promise<void> {
        const { client, store } = this.host;
        const connection = await checkConnection(client);
        if (connection.status !== "connected")
            throw new Error(
                typeof connection.status === "object"
                    ? connection.status.error
                    : `Anki can't be reached (${connection.status})`,
            );
        const profile = connection.profile;
        if (profile === undefined || profile === null || profile === "")
            throw new Error("Anki has no open profile");
        const linkedProfile = await store.linkedProfile();
        if (linkedProfile !== profile)
            throw new Error(
                `Anki has the profile "${profile}" open; this vault syncs with "${linkedProfile ?? ""}"`,
            );
        // Recovery is the way out of a damaged or stuck journal, so it does not read it here.
        const cloud = recovery ? null : await store.loadCloud(profile);
        if (cloud?.pending || cloud?.refreshRequired)
            throw new Error(
                "Complete AnkiWeb sync and refresh the local sync report before resolving cards.",
            );
        const state = await store.load(profile);
        try {
            await change(state);
        } finally {
            await store.save(state);
        }
    }

    /** Called only after the user confirms that Anki itself is idle. */
    recoverCloudSync(): Promise<void> {
        return this.exclusive(() =>
            this.withLinkedState(
                (state) => resetCloudTracking(this.host.client, this.host.store, state.profile),
                true,
            ),
        );
    }

    private async resolveNow(
        actions: SyncAction[],
        choice: Resolution,
    ): Promise<{ action: SyncAction; error: Error }[]> {
        const { client, vault, store } = this.host;
        const settings = this.host.settings();
        const failed: { action: SyncAction; error: Error }[] = [];
        const asError = (error: unknown): Error =>
            error instanceof Error ? error : new Error(errorText(error));
        const done = new Set<SyncAction>();
        try {
            await this.withLinkedState(async (state) => {
                // Clozes these choices bring in are written as `{{1;;answer}}`, which the settings must read (see `pass`)
                const broughtIn = actions.flatMap((action) => {
                    if (choice === "bring-into-obsidian" && "note" in action) return [action.note];
                    return choice === "add-preview" && action.kind === "pull-preview"
                        ? action.notes
                        : [];
                });
                if (
                    broughtIn.some((note) => kindOfNote(shapeOf(note)) === "cloze") &&
                    ensureCurlyClozePattern(settings)
                )
                    await this.host.clozesTurnedOn?.(settings);
                // Send to Anki: the cards go to Anki SEND_BATCH at a time (one request per batch, not per card), each
                // as when chosen on its own; the state is saved after each batch (the last as the state is let go)
                if (choice === "send-to-anki") {
                    for (let from = 0; from < actions.length; from += SEND_BATCH) {
                        const batch = actions.slice(from, from + SEND_BATCH);
                        const errors = await resolveSendAll(
                            {
                                client,
                                vault,
                                state,
                                ...this.options(settings),
                                savePending: () => store.save(state),
                            },
                            batch,
                        );
                        batch.forEach((action, at) => {
                            const error = errors[at];
                            if (error === null) done.add(action);
                            else failed.push({ action, error });
                        });
                        if (from + SEND_BATCH < actions.length) await store.save(state);
                    }
                    return;
                }
                // Read once for the owner checks of the whole batch; the decks this batch makes owners are added to it
                let owners: PassDeckMap | null = null;
                const chosen = new Set<string>();
                for (const action of actions) {
                    try {
                        const options = this.options(settings);
                        // A choice never makes a second owner: the deck must have no other note now, not only when it
                        // was listed
                        const owner = ownerChosen(action, choice);
                        if (owner !== null && "path" in action) {
                            owners ??= await this.readDeckMap(state, settings, options.ankiOptions);
                            if (
                                chosen.has(deckKey(owner)) ||
                                otherOwner(owners, owner, action.path) !== undefined
                            )
                                throw new Error(
                                    `${owner} has a note already. Make this one an extra note of it, or sync again.`,
                                );
                        }
                        // A note brought in from Anki goes where the deck map puts its deck's cards, as in a pass; read
                        // for each, as the one before may have made the deck's note
                        if (action.kind === "unlinked" && action.reason === "orphan-note")
                            options.notesOptions.deckMap = (
                                await this.readDeckMap(state, settings, options.ankiOptions)
                            ).map;
                        // Previewed notes too, but with no deck lines: the choice writes the cards it adds and nothing
                        // else
                        if (action.kind === "pull-preview")
                            options.notesOptions.deckMap = {
                                ...(await this.readDeckMap(state, settings, options.ankiOptions))
                                    .map,
                                stamps: [],
                            };
                        // Taken before the choice is carried out: it may write the owner line and then fail (a move
                        // in Anki), and a later entry must not make the deck's second owner
                        if (owner !== null) chosen.add(deckKey(owner));
                        await resolveAction({ client, vault, state, ...options }, action, choice);
                        done.add(action);
                    } catch (error) {
                        failed.push({ action, error: asError(error) });
                    }
                    // Saved after each entry, as when each was chosen on its own (the last as the state is let go)
                    if (action !== actions[actions.length - 1]) await store.save(state);
                }
            });
        } catch (error) {
            for (const action of actions)
                if (!done.has(action) && !failed.some((entry) => entry.action === action))
                    failed.push({ action, error: asError(error) });
        }
        const last = this.lastReport;
        if (last !== null && done.size > 0) {
            const drop = (list: SyncAction[]) => list.filter((entry) => !done.has(entry));
            this.lastReport = {
                ...last,
                conflicts: drop(last.conflicts),
                deletions: drop(last.deletions),
                unlinked: drop(last.unlinked),
                previews: drop(last.previews),
                deckNotes: drop(last.deckNotes),
            };
            this.tellReport(this.lastReport);
        }
        return failed;
    }

    /** The executors' options, as a pass and the panel's choices give them. */
    private options(settings: StudioSettings): {
        ankiOptions: AnkiApplyOptions;
        notesOptions: NotesApplyOptions;
    } {
        const media = ankiMediaLookup(this.host.vaultPaths());
        const ankiOptions = { htmlToMarkdown: this.host.htmlToMarkdown, ankiMediaToVault: media };
        const notesOptions: NotesApplyOptions = {
            settings,
            targetFolder: PULL_TARGET_FOLDER,
            flashcardTag: settings.flashcardTags[0] ?? "#flashcards",
            htmlToMarkdown: this.host.htmlToMarkdown,
            retrieveMedia: ankiMediaFetcher(this.host.client),
            ankiMediaToVault: media,
        };
        return { ankiOptions, notesOptions };
    }

    private tellReport(report: SyncReport): void {
        for (const listener of this.reportListeners) listener(report);
    }

    private setStatus(status: RunnerStatus): void {
        this.status = status;
        for (const listener of this.listeners) listener(status);
    }

    /**
     * The names of Anki's filtered decks (the decks of the cards `deck:filtered` finds). The card ids are found every
     * pass, as a filtered deck is emptied and rebuilt with its name unchanged; their decks are read when the ids change.
     */
    private async filteredDecks(): Promise<Set<string>> {
        const { client } = this.host;
        const ids = await client.call<number[]>("findCards", { query: "deck:filtered" });
        const key = [...ids].sort((a, b) => a - b).join(",");
        if (this.filtered?.key === key) return this.filtered.decks;
        const decks = new Set<string>();
        if (ids.length > 0) {
            const cards = await client.call<{ deckName?: string }[]>("cardsInfo", { cards: ids });
            for (const card of cards) if (card.deckName !== undefined) decks.add(card.deckName);
        }
        this.filtered = { key, decks };
        return decks;
    }

    /**
     * The shared deck map for this pass (see `resolveDeckMap`), with all of Anki in view: the known decks are Anki's
     * (filtered decks left out) and those deck lines name; the evidence is the Anki decks of the guids the map reads
     * (older notes in the pull folder, notes whose deck line names a deck not in Anki, mixed and none notes), less the
     * guids whose linked Anki note is gone; the text matches are read only for older, mixed and none notes no guid
     * tells of. Throws when Anki fails: then no deck is placed and nothing is written.
     */
    private async readDeckMap(
        state: SyncState,
        settings: StudioSettings,
        conversion: AnkiApplyOptions,
    ): Promise<PassDeckMap> {
        const { client, vault } = this.host;
        const flashcardTag = settings.flashcardTags[0] ?? "#flashcards";
        // Decks as Anki names them, so a deck name with spaces or punctuation is found, not made again
        const ankiDecks = await client.call<string[]>("deckNames");
        const filtered = await this.filteredDecks();
        const { facts: read, guidPaths } = await this.noteFacts.read(vault, flashcardTag);
        const inAnki = new Set(ankiDecks.map(deckKey));
        const named = (fact: NoteFacts): string | null =>
            fact.line !== null && (fact.line.kind === "owner" || fact.line.kind === "extra")
                ? fact.line.deck
                : null;
        const lineDecks = read.flatMap((fact): string[] => {
            const deck = named(fact);
            return deck === null ? [] : [deck];
        });
        const knownDecks = [...ankiDecks.filter((deck) => !filtered.has(deck)), ...lineDecks];
        const isOlder = (fact: NoteFacts): boolean => fact.line === null && inPullFolder(fact.path);
        const releases = (fact: NoteFacts): boolean =>
            fact.line?.kind === "mixed" || fact.line?.kind === "none";

        // The resolver reads a guid's decks only for these notes; a deck line naming a deck in Anki settles its note
        const evidenced = read.filter((fact) => {
            const deck = named(fact);
            return isOlder(fact) || releases(fact) || (deck !== null && !inAnki.has(deckKey(deck)));
        });
        const gone = new Set<string>();
        // Anki's stamp, read once for the pass: the guids' decks and the text matches are asked again only when it
        // changed (the notes waiting in Fix by hand, and those kept as mixed or none, are asked of on every pass)
        const evidencedGuids = evidenced.flatMap((fact) => fact.guids);
        const { ids, stamp } =
            evidencedGuids.length === 0
                ? { ids: [], stamp: "" }
                : await ankiNotesStamp(client, ankiDecks);
        const evidence =
            evidencedGuids.length === 0
                ? new Map<string, string[]>()
                : await this.cachedGuidDecks(evidencedGuids, state.links, stamp, gone);
        // A linked card whose Anki note was deleted tells nothing of its note's deck
        const facts = read.map((fact) =>
            fact.guids.some((guid) => gone.has(guid))
                ? { ...fact, guids: fact.guids.filter((guid) => !gone.has(guid)) }
                : fact,
        );

        // Exact text matches, for the older notes none of whose guids Anki can tell of (a 0.26 import, never synced),
        // and for the mixed and none notes none of whose guids Anki can tell of: their matches' decks are released (R2)
        const textMatches = new Map<string, TextMatch[]>();
        const questionsOf = new Map<string, Set<string>>();
        const untold = facts.filter(
            (fact) =>
                (isOlder(fact) || releases(fact)) &&
                fact.guids.length > 0 &&
                fact.guids.every((guid) => (evidence.get(guid) ?? []).length === 0),
        );
        const releasedByText = new Set<string>();
        if (untold.length > 0) {
            const cards: { path: string; guid: string; front: string; back: string }[] = [];
            for (const fact of untold)
                for (const card of await this.guidCards(fact.path, settings))
                    cards.push({ path: fact.path, ...card });
            for (const card of cards) {
                const questions = questionsOf.get(card.path) ?? new Set<string>();
                questions.add(cardHash(card.front, ""));
                questionsOf.set(card.path, questions);
            }
            // Read in full only when the older notes' cards or Anki's notes changed: an older note can wait for weeks
            const key = JSON.stringify([cards, stamp]);
            if (this.matchNotes?.key !== key)
                this.matchNotes = {
                    key,
                    notes: await readAnkiNotes(client, [], {
                        ...conversion,
                        converted: this.converted,
                        noteIds: ids,
                    }),
                };
            const { notes } = this.matchNotes;
            const claimed = new Set(Object.values(state.links).map((link) => link.noteId));
            const settled = new Set(untold.filter(releases).map((fact) => fact.path));
            // Matched again only when the cards, Anki's notes or the links changed: the same inputs give the same matches
            const matchKey = JSON.stringify([key, [...claimed].sort((a, b) => a - b)]);
            if (this.matches?.key !== matchKey)
                this.matches = { key: matchKey, found: matchAcrossDecks(cards, notes, claimed) };
            // A card sitting in a filtered deck tells nothing of where it lives
            for (const [path, matches] of this.matches.found) {
                const told = matches.map(({ guid, decks }) => ({
                    guid,
                    decks: decks.filter((deck) => !filtered.has(deck)),
                }));
                if (!settled.has(path)) textMatches.set(path, told);
                else
                    for (const { decks } of told)
                        for (const deck of decks) releasedByText.add(deckKey(deck));
            }
        }

        // A deck's own tag, as its name gives it, is that deck's even when a note elsewhere has it (C8)
        const natural = new Set<string>();
        for (const deck of knownDecks) {
            const levels = deckLevels(deck).map(tagLevel);
            levels.forEach((_, at) =>
                natural.add([flashcardTag, ...levels.slice(0, at + 1)].join("/")),
            );
        }
        const vaultTags = (
            await vaultFlashcardTags(vault, PULL_TARGET_FOLDER, flashcardTag)
        ).filter((tag) => !natural.has(tag));
        const map = resolveDeckMap({
            folder: PULL_TARGET_FOLDER,
            flashcardTag,
            facts,
            knownDecks,
            evidence,
            textMatches,
            complete: true,
            ankiDecks: new Set(ankiDecks),
            vaultTags,
        });

        const released = new Set<string>(releasedByText);
        for (const fact of facts.filter(releases)) {
            for (const guid of fact.guids)
                for (const deck of evidence.get(guid) ?? []) released.add(deckKey(deck));
            for (const deck of plainPathDecks(fact.path, knownDecks)) released.add(deckKey(deck));
        }
        const hinted = new Map<string, Set<string>>();
        for (const result of map.notes.values())
            if (result.outcome === "unresolved")
                for (const deck of result.hintDecks) {
                    const questions = hinted.get(deckKey(deck)) ?? new Set<string>();
                    for (const question of questionsOf.get(result.path) ?? [])
                        questions.add(question);
                    hinted.set(deckKey(deck), questions);
                }

        // The tags cards are read with: a deck's note's tag, and, while an older note is not settled, its tag stays
        // its plain path's deck's as before the deck map (which deck its cards go to is settled with the note)
        const tags = new Map<string, string>();
        for (const entry of map.decks.values())
            if (entry.status === "owned" && entry.tag !== null) tags.set(entry.deck, entry.tag);
        const sorted = [...new Set(knownDecks)].sort(byText);
        for (const fact of facts) {
            if (!isOlder(fact) || fact.tag === null) continue;
            if (map.notes.get(fact.path)?.outcome === "owned") continue;
            for (const deck of plainPathDecks(fact.path, sorted))
                if (!tags.has(deck)) tags.set(deck, fact.tag);
        }
        for (const entry of map.decks.values())
            if (entry.status === "new" && entry.tag !== null && !tags.has(entry.deck))
                tags.set(entry.deck, entry.tag);
        const taken = new Set(tags.values());
        const reserved = [
            ...vaultTags,
            ...facts.flatMap((fact) =>
                fact.tag !== null && !taken.has(fact.tag) ? [fact.tag] : [],
            ),
        ];
        return {
            map,
            facts,
            guidPaths,
            evidence,
            textMatches,
            ankiDecks,
            filtered,
            released,
            hinted,
            tags,
            reserved,
        };
    }

    /**
     * The plan with its `pull-add`s placed by the deck map. A note whose deck is held, has no entry, or whose new
     * note's path has a file in it is not pulled (its deck waits in Fix by hand). A note whose text is exactly that of
     * a guid card in the vault that is not linked is listed (`already-in-vault`), never pulled. The new notes of a deck
     * a mixed or none line released (while the deck has no note of its own) are listed as one `pull-preview` per deck,
     * and so are the new notes of a deck a waiting note's text points to that have the question of one of its cards;
     * every other new note of an owned deck is pulled.
     *
     * @param collected - The cards of the linked decks, ignored ones too.
     * @param fileInTheWay - Filled with the decks whose new notes a file where their note would go keeps out.
     */
    private async placePullAdds(
        actions: SyncAction[],
        deckNotes: PassDeckMap,
        state: SyncState,
        collected: LinkedCard[],
        fileInTheWay: SyncReport["fileInTheWay"],
    ): Promise<SyncAction[]> {
        if (!actions.some((action) => action.kind === "pull-add")) return actions;
        const entries = new Map(
            Array.from(deckNotes.map.decks.values(), (entry) => [deckKey(entry.deck), entry]),
        );
        const fileThere = new Map<string, boolean>();
        const placeable = async (note: AnkiNoteView): Promise<boolean> => {
            const entry = entries.get(deckKey(note.deck));
            if (entry === undefined || entry.status === "held" || entry.path === null) return false;
            if (entry.status === "owned") return true;
            if (!fileThere.has(entry.path))
                fileThere.set(entry.path, await this.host.vault.exists(entry.path));
            return fileThere.get(entry.path) === false;
        };
        const placed: Extract<SyncAction, { kind: "pull-add" }>[] = [];
        for (const action of actions)
            if (action.kind === "pull-add" && (await placeable(action.note))) placed.push(action);
        // Not pulled because of a file in the way: listed, so that nothing waits unseen
        const blocked = new Map<string, SyncReport["fileInTheWay"][number]>();
        for (const action of actions) {
            if (action.kind !== "pull-add") continue;
            const entry = entries.get(deckKey(action.note.deck));
            if (
                entry?.status !== "new" ||
                entry.path === null ||
                fileThere.get(entry.path) !== true
            )
                continue;
            const listed = blocked.get(deckKey(entry.deck)) ?? {
                deck: entry.deck,
                path: entry.path,
                notes: 0,
            };
            listed.notes++;
            blocked.set(deckKey(entry.deck), listed);
        }
        fileInTheWay.push(...[...blocked.values()].sort((a, b) => byText(a.deck, b.deck)));
        const settings = this.host.settings();

        // The vault's cards: the linked decks', and the guid cards of any note, anywhere, that holds a guid not linked
        const vaultCards: {
            path: string;
            guid: string | null;
            front: string;
            back: string;
            card?: LinkedCard;
        }[] = collected.map((card) => ({
            path: card.sourcePath,
            guid: card.guid,
            front: card.front,
            back: card.back,
            card,
        }));
        if (placed.length > 0) {
            const seen = new Set(
                collected.flatMap((card): string[] => (card.guid === null ? [] : [card.guid])),
            );
            const unlinked = (guid: string) => state.links[guid] === undefined && !seen.has(guid);
            for (const [path, guids] of deckNotes.guidPaths) {
                if (!guids.some(unlinked)) continue;
                for (const card of await this.guidCards(path, settings))
                    if (unlinked(card.guid)) vaultCards.push({ path, ...card });
            }
        }
        // A card whose linked Anki note was deleted is linked to nothing: a note made again with its text is its twin
        const gone = new Set(
            actions.flatMap((action): string[] =>
                action.kind === "gone-in-anki" && action.card.guid !== null
                    ? [action.card.guid]
                    : [],
            ),
        );
        // Each vault card hashed once: its question for `sameQuestion`, its text for the twin of a new note
        // An exact twin first; else a loose one (R22 tier 2: the importer's adjusted text), listed all the same
        const fronts = new Set<string>();
        const twins = new Map<string, { path: string; card?: LinkedCard }>();
        const looseTwins = new Map<string, { path: string; card?: LinkedCard }>();
        for (const card of [...vaultCards].sort((a, b) => byText(a.path, b.path))) {
            const front = cardHash(card.front, "");
            fronts.add(front);
            if (
                card.guid === null ||
                (state.links[card.guid] !== undefined && !gone.has(card.guid))
            )
                continue;
            const key = `${front}\u0000${cardHash(card.front, card.back)}`;
            if (!twins.has(key)) twins.set(key, { path: card.path, card: card.card });
            const loose = `${looseFrontKey(card.front)}\u0000${looseHash(card.front, card.back)}`;
            if (!looseTwins.has(loose)) looseTwins.set(loose, { path: card.path, card: card.card });
        }

        const out = new Map<SyncAction, SyncAction | null>();
        const previews = new Map<string, { deck: string; notes: AnkiNoteView[] }>();
        const frontOf = new Map<AnkiNoteView, string>();
        for (const action of placed) {
            const { note } = action;
            const { front: noteFront, back: noteBack } = note.fieldsMarkdown;
            const front = cardHash(noteFront, "");
            frontOf.set(note, front);
            const exact = twins.get(`${front}\u0000${cardHash(noteFront, noteBack)}`);
            const twin =
                exact ??
                looseTwins.get(
                    `${looseFrontKey(noteFront)}\u0000${looseHash(noteFront, noteBack)}`,
                );
            if (twin !== undefined) {
                out.set(action, {
                    kind: "unlinked",
                    reason: "already-in-vault",
                    note,
                    path: twin.path,
                    ...(twin.card === undefined ? {} : { card: twin.card }),
                    ...(exact === undefined ? { differs: true as const } : {}),
                });
                continue;
            }
            const key = deckKey(note.deck);
            const entry = entries.get(key);
            // A waiting note's hint is about its own questions: the deck's other new cards are pulled
            if (
                (deckNotes.released.has(key) && entry.status === "new") ||
                deckNotes.hinted.get(key)?.has(front) === true
            ) {
                const preview = previews.get(key) ?? { deck: entry.deck, notes: [] };
                preview.notes.push(note);
                previews.set(key, preview);
                out.set(action, null);
                continue;
            }
            out.set(action, action);
        }
        const kept = actions.flatMap((action) => {
            if (action.kind !== "pull-add") return [action];
            const replaced = out.get(action);
            return replaced === undefined || replaced === null ? [] : [replaced];
        });
        for (const { deck, notes } of [...previews.values()].sort((a, b) =>
            byText(a.deck, b.deck),
        )) {
            const sortedNotes = [...notes].sort((a, b) => a.noteId - b.noteId);
            kept.push({
                kind: "pull-preview",
                deck,
                notes: sortedNotes,
                sameQuestion: sortedNotes.filter((note) => fronts.has(frontOf.get(note) ?? "")),
            });
        }
        return kept;
    }

    /**
     * The "deleted in Obsidian" entries whose card still has its hidden line in some note, with where that is: the card is
     * there, only not read as a card of a linked deck now, so deleting its Anki note must not be offered. `curly`: the
     * lines it ends have a `{{1;;cloze}}`, which the settings may not read.
     */
    private async stillInNote(
        actions: SyncAction[],
        guidPaths: ReadonlyMap<string, string[]>,
    ): Promise<Map<GoneInObsidian, { path: string; line: number; curly: boolean }>> {
        const found = new Map<GoneInObsidian, { path: string; line: number; curly: boolean }>();
        const gone = actions.filter((action) => action.kind === "gone-in-obsidian");
        if (gone.length === 0) return found;
        const pathOf = new Map<string, string>();
        for (const [path, guids] of guidPaths) for (const guid of guids) pathOf.set(guid, path);
        const texts = new Map<string, string>();
        for (const action of gone) {
            const { guid, path: recorded } = action.record;
            for (const path of new Set([recorded, pathOf.get(guid) ?? recorded])) {
                const text = texts.get(path) ?? (await this.host.vault.readText(path));
                texts.set(path, text);
                const line = guidLineOf(text, guid);
                if (line < 0) continue;
                const above = text.split("\n").slice(0, line).join("\n");
                const block = above.split(/\n\s*\n/).pop() ?? "";
                found.set(action, { path, line, curly: CURLY_CLOZE.test(block) });
                break;
            }
        }
        return found;
    }

    private async runPass(): Promise<SyncReport> {
        const report = emptyReport();
        this.setStatus("syncing");
        let status: RunnerStatus;
        try {
            status = await this.pass(report);
        } catch (error) {
            addError(
                report,
                error instanceof AnkiUnreachableError ? ANKI_UNREACHABLE : errorText(error),
            );
            status = "error";
        }
        this.lastReport = report;
        this.lastReportAt = Date.now();
        this.setStatus(status === "synced" && report.errors.length > 0 ? "error" : status);
        this.tellReport(report);
        return report;
    }

    private async pass(report: SyncReport): Promise<RunnerStatus> {
        const { client, store, vault } = this.host;
        const settings = this.host.settings();

        const connection = await checkConnection(client);
        if (connection.status !== "connected") {
            this.noteTypesReady = false;
            this.converted.clear();
            if (typeof connection.status === "object") report.errors.push(connection.status.error);
            return connectionStatus(connection.status);
        }
        const profile = connection.profile;
        if (profile === undefined || profile === null || profile === "") {
            // Nothing to link to: a profile recorded now would pause every later sync
            report.errors.push("Anki has no open profile");
            return "no-profile";
        }
        const linkedProfile = await store.linkedProfile();
        if (linkedProfile === null) await store.setLinkedProfile(profile);
        else if (linkedProfile !== profile) return "paused-profile";
        const cloud = await cloudBeforeLocal(
            client,
            store,
            profile,
            settings.ankiAutoCloudSync && settings.ankiLinkedDecks.length > 0,
        );
        if (cloud.waiting) {
            report.cloudWaiting = cloud.waiting;
            return "cloud-pending";
        }
        if (cloud.failed) report.errors.push(cloud.failed);
        if (cloud.journal?.refreshRequired) {
            this.noteTypesReady = false;
            this.converted.clear();
            this.filtered = null;
            this.matchNotes = null;
            this.matches = null;
            this.guidDecks = null;
        }
        if (!this.noteTypesReady) {
            await ensureNoteTypes(client);
            this.noteTypesReady = true;
        }

        const state = await store.load(profile);
        const save = () => store.save(state);
        // The state as loaded, but for the time of the last pass: a pass that changed nothing else keeps that time, so
        // it writes nothing
        const unchanged = (now: SyncState): string => JSON.stringify({ ...now, lastSyncAt: 0 });
        const loaded = unchanged(state);
        if (cloud.journal?.refreshRequired) {
            for (const link of Object.values(state.links)) link.recheck = true;
            if (state.pulledCardMods) {
                state.pulledCardMods.mods = {};
                state.pulledCardMods.schedules = {};
            }
        }
        const ignoredGuids = new Set(state.ignored?.guids ?? []);
        const ignoredNotes = new Set(state.ignored?.noteIds ?? []);
        const { ankiOptions: conversion, notesOptions } = this.options(settings);
        // Which note each deck's new cards go to, and which decks wait for the user, before anything is compared. A
        // failed Anki call here stops the pass: nothing is written, as no deck can be placed without the evidence
        const deckNotes = await this.readDeckMap(state, settings, conversion);
        report.deckNotes = await listDeckNotes(deckNotes, vault, state.links);
        const ankiDeck = tagDeckResolver(
            deckNotes.ankiDecks,
            settings.flashcardTags,
            deckNotes.tags,
            deckNotes.reserved,
        );
        // A deck note's cards are in its owner's deck (none for a note with no single deck); a study note's, its tag's
        const noteDecks = deckNoteDecks(deckNotes.map);
        // The cards with no link in a note with no single deck, as the plan lists them (kept when cards are collected again)
        let noSingleDeck: NotSynced[] = [];
        // The linked cards that are not read as cards, though their hidden line is still in the note (never "deleted")
        let unreadable: NotSynced[] = [];
        const collect = async (): Promise<LinkedCard[]> => {
            const collected = await collectLinkedCards(
                await this.host.deckRoot(),
                settings,
                settings.ankiLinkedDecks,
            );
            report.notSyncedCards = [...collected.notSynced, ...noSingleDeck, ...unreadable];
            report.notSynced = report.notSyncedCards.length;
            this.linkedPaths = new Set(collected.cards.map((card) => card.sourcePath));
            // Cards the user unlinked in the panel are left out of the sync, and listed so they can be put back
            const ignored = (card: LinkedCard) => card.guid !== null && ignoredGuids.has(card.guid);
            report.ignoredCards = collected.cards.filter(ignored);
            return collected.cards
                .filter((card) => !ignored(card))
                .map((card) => {
                    const owner = noteDecks.get(card.sourcePath);
                    return {
                        ...card,
                        deck: typeof owner === "string" ? owner : ankiDeck(card.deck),
                    };
                });
        };

        // Compare
        let cards = await collect();
        // What this pass reads of Anki, shared by its steps so each card is read once
        const cache: AnkiReadCache = { cards: new Map(), noteCards: new Map() };
        // The linked decks, as their tags name them, and the owner deck of each deck note with cards in the sync (where
        // its cards' twins are). New notes are pulled only from the linked decks and the decks of the owned notes synced:
        // a deck read only for an extra note's twins is not pulled from, as its owner note is not synced
        const linkedDecks = linkedAnkiDeckNames(
            settings.ankiLinkedDecks,
            settings.flashcardTags,
        ).map(ankiDeck);
        const syncedPaths = new Set(cards.map((card) => card.sourcePath));
        const ownerDecks: string[] = [];
        const pullDecks = [...linkedDecks];
        for (const [path, deck] of noteDecks) {
            if (deck === null || !syncedPaths.has(path)) continue;
            ownerDecks.push(deck);
            if (deckNotes.map.notes.get(path)?.outcome === "owned") pullDecks.push(deck);
        }
        const pullable = (deck: string): boolean => pullDecks.some((top) => isUnder(deck, top));
        const notes = await readAnkiNotes(client, [...new Set([...linkedDecks, ...ownerDecks])], {
            ...conversion,
            noteIds: Object.values(state.links).map((link) => link.noteId),
            cache,
            converted: this.converted,
            // Records a sync write made: their notes are read again whatever their `mod`
            fresh: new Set(
                Object.values(state.links)
                    .filter((link) => link.recheck === true)
                    .map((link) => link.noteId),
            ),
        });
        // A native full sync can replace the collection, so a numeric note ID alone is not enough:
        // never apply cards or reviews to a linked note that now carries another card's FS id.
        // Notes sharing an FS id (such as a copy made in Anki) are handled by the plan as before.
        if (cloud.journal?.refreshRequired) {
            const byId = new Map(notes.map((note) => [note.noteId, note]));
            for (const link of Object.values(state.links)) {
                const note = byId.get(link.noteId);
                if (note?.fsId != null && note.fsId !== link.guid)
                    throw new Error(
                        `Linked Anki note ${link.noteId} now carries another card's id. Check that note in Anki's browser before syncing.`,
                    );
            }
        }
        const plan = async (): Promise<SyncAction[]> => {
            const planned = assignGuids(
                planSync({
                    cards,
                    notes,
                    state,
                    indexReady: this.host.indexReady(),
                    knownPaths: new Set(this.host.linkedNotePaths()),
                    notSyncedGuids: new Set(
                        report.notSyncedCards.flatMap((card) =>
                            card.guid === undefined ? [] : [card.guid],
                        ),
                    ),
                    noteDecks,
                    filteredDecks: deckNotes.filtered,
                }).filter(
                    (action) =>
                        !(
                            action.kind === "pull-add" ||
                            (action.kind === "unlinked" && action.reason === "orphan-note")
                        ) || pullable(action.note.deck),
                ),
            );
            clearAcceptedDecks(state, cards, notes, noteDecks, deckNotes.filtered);
            // New notes from Anki only where the deck map puts them; a note already in the vault, and the first new
            // notes of a released or hinted deck, are listed instead
            report.fileInTheWay = [];
            return this.placePullAdds(
                planned,
                deckNotes,
                state,
                [...cards, ...report.ignoredCards],
                report.fileInTheWay,
            );
        };
        let actions = await plan();
        let stillThere = await this.stillInNote(actions, deckNotes.guidPaths);
        // Whether each changed type can be changed from here, or only in Anki
        const waitingForType = new Set<string | null>();
        const markByHand = async (): Promise<void> => {
            const waiting = actions.filter(
                (action) => action.kind === "unlinked" && action.reason === "type-changed",
            );
            for (const { card } of waiting) waitingForType.add(card.guid);
            const losing = await typeChangesLosing(
                client,
                waiting.map(({ card, note }) => ({ card, noteId: note.noteId })),
            );
            for (const action of waiting) if (losing.has(action.note.noteId)) action.byHand = true;
        };
        // A cloze from Anki is written as `{{1;;answer}}`: the settings must read it before it is in a note, as after an
        // import. One that an earlier version left unreadable is read again the same way
        const clozeNotes = new Set(
            notes
                .filter((note) => kindOfNote(shapeOf(note)) === "cloze")
                .map((note) => note.noteId),
        );
        const needsCurly = actions.some(
            (action) =>
                (action.kind === "pull-add" && clozeNotes.has(action.note.noteId)) ||
                (action.kind === "gone-in-obsidian" &&
                    stillThere.get(action)?.curly === true &&
                    clozeNotes.has(action.record.noteId)),
        );
        if (needsCurly && ensureCurlyClozePattern(settings)) {
            await this.host.clozesTurnedOn?.(settings);
            cards = await collect();
            actions = await plan();
            stillThere = await this.stillInNote(actions, deckNotes.guidPaths);
        }
        await markByHand();
        // The kind each card has while it fits its note, for a type whose name does not tell (see `kindFits`). A copied
        // card has its original's guid: which of them is the linked one is not known
        const copies = new Set(
            actions.flatMap((action) =>
                action.kind === "unlinked" && action.reason === "duplicate-guid"
                    ? [action.card.guid]
                    : [],
            ),
        );
        for (const card of cards) {
            if (card.guid === null || waitingForType.has(card.guid) || copies.has(card.guid))
                continue;
            const record = state.links[card.guid];
            if (record !== undefined) record.kind = card.kind;
        }
        unreadable = [...stillThere].map(([{ record }, { path, line }]) => ({
            path,
            line,
            guid: record.guid,
            reason: "unreadable",
        }));
        actions = actions.filter(
            (action) => action.kind !== "gone-in-obsidian" || !stillThere.has(action),
        );
        report.conflicts = actions.filter((action) => action.kind === "conflict");
        report.deletions = actions.filter(
            (action) => action.kind === "gone-in-anki" || action.kind === "gone-in-obsidian",
        );
        // Notes the user chose to ignore in the panel are not listed again
        report.unlinked = actions
            .filter(
                (action) =>
                    action.kind === "unlinked" &&
                    action.reason !== "no-single-deck" &&
                    !(action.reason === "orphan-note" && ignoredNotes.has(action.note.noteId)),
            )
            .map((action) => withOwnedDecks(action, deckNotes));
        // Cards with no link in a note with no single deck are not sent to Anki: listed under Not synced
        noSingleDeck = actions.flatMap((action): NotSynced[] =>
            action.kind === "unlinked" && action.reason === "no-single-deck"
                ? [
                      {
                          path: action.card.sourcePath,
                          line: action.card.firstLine,
                          ...(action.card.guid === null ? {} : { guid: action.card.guid }),
                          reason: "no-single-deck",
                      },
                  ]
                : [],
        );
        report.notSyncedCards = [...report.notSyncedCards, ...noSingleDeck, ...unreadable];
        report.notSynced = report.notSyncedCards.length;
        report.previews = actions.filter((action) => action.kind === "pull-preview");
        // A record is rechecked once: unless an action still stands for its card (a conflict waits for the user, a
        // failed pull is tried again), the flag is cleared now that the pass has compared the note
        const standing = new Set(
            actions.flatMap((action) => {
                if ("card" in action && action.card.guid !== null) return [action.card.guid];
                if ("record" in action) return [action.record.guid];
                return [];
            }),
        );
        clearRechecks(state, standing, Date.now());
        recordPendingAdds(state, actions);
        await save();

        // The notes first, with the deck lines the deck map settled
        const onNotes = await applyToNotes(vault, actions, {
            ...notesOptions,
            deckMap: deckNotes.map,
        });
        storeRecords(state, onNotes.records);
        settlePendingAdds(state, onNotes.records);
        await save();
        for (const { action, error, unreachable } of onNotes.failed)
            addError(report, unreachable ? ANKI_UNREACHABLE : `${subjectOf(action)}: ${error}`);
        for (const { path, error } of onNotes.stampFailed) addError(report, `${path}: ${error}`);
        report.pulled = onNotes.done.filter(
            (action) => action.kind === "pull-update" || action.kind === "pull-add",
        ).length;

        // Then Anki, with only the adds and comment-writing relinks and matches the notes side finished
        const notesDone = new Set(onNotes.done);
        const forAnki = actions.filter((action) =>
            action.kind === "push-add" ||
            action.kind === "pull-add" ||
            ((action.kind === "relink" || action.kind === "match-imported") &&
                action.card.guidLine === null)
                ? notesDone.has(action)
                : true,
        );
        const onAnki = await applyToAnki(client, forAnki, vault, conversion);
        // A note written here may have new cards (a cloze number added): its cards are read again
        for (const record of onAnki.records) cache.noteCards.delete(record.noteId);
        storeRecords(state, onAnki.records);
        settlePendingAdds(state, onAnki.records);
        await save();
        for (const { action, error, unreachable } of onAnki.failed)
            addError(report, unreachable ? ANKI_UNREACHABLE : `${subjectOf(action)}: ${error}`);
        const noteOf = new Map(notes.map((note) => [note.noteId, note]));
        for (const action of onAnki.done)
            if (action.kind === "move-back")
                report.movedBack.push({
                    deck: action.deck,
                    front: noteOf.get(action.noteId)?.fieldsMarkdown.front ?? "",
                });
        report.pushed = onAnki.done.filter(
            (action) => action.kind === "push-add" || action.kind === "push-update",
        ).length;

        // The notes written are read again, so the schedules go to the cards' lines as they are now
        const written = new Set<string>();
        for (const action of onNotes.done)
            if ("card" in action) written.add(action.card.sourcePath);
        for (const record of onNotes.records) written.add(record.path);
        for (const path of onNotes.stamped) written.add(path);
        if (written.size > 0) {
            await this.host.notesWritten?.([...written]);
            cards = await collect();
        }

        // Answers to Anki, then Anki's schedules, suspends and flags into the notes
        // (not for a card whose type waits: its Anki cards are another kind's, so its answers wait too)
        const { linked: allLinked } = await linkSegments(
            client,
            cards.filter((card) => !waitingForType.has(card.guid) || card.guid === null),
            state.links,
            cache,
        );
        // Which card each answer's `id=` token belongs to, kept whichever decks are ticked; an entry goes with its record
        // (an id whose link record is gone stays until after `sendReviews`, which drops its waiting answers)
        const cardIds = (state.cardIds ??= {});
        const guidCount = new Map<string, number>();
        for (const card of cards)
            if (card.guid !== null) guidCount.set(card.guid, (guidCount.get(card.guid) ?? 0) + 1);
        const refreshed = new Set(
            cards.flatMap((card) =>
                card.guid !== null && state.links[card.guid] && guidCount.get(card.guid) === 1
                    ? [card.guid]
                    : [],
            ),
        );
        for (const [id, guid] of Object.entries(cardIds))
            if (refreshed.has(guid)) delete cardIds[id];
        for (const card of cards)
            if (card.guid !== null && refreshed.has(card.guid))
                for (const { cardId } of card.segments) if (cardId) cardIds[cardId] = card.guid;
        // Anki's schedule, suspend and flag are pulled for the cards whose `id=` token is their own
        const linked = withoutSharedIds(allLinked);
        const reviewLog = await this.host.reviewLog().readAllWithDevice();
        // Anki reviews brought into the statistics: started the first time the option is on
        if (settings.ankiReviewHistory) state.ankiHistory ??= emptyAnkiHistory(Date.now());
        const history = settings.ankiReviewHistory ? state.ankiHistory : undefined;
        const sent = await sendReviews(client, reviewLog, allLinked, {
            beforeAnswer: async (cardId) => {
                if (history === undefined) return;
                history.windows.push({ card: cardId, from: Date.now() });
                await save();
            },
            afterAnswer: (cardId, taken) => {
                if (history === undefined || taken) return;
                // Refused: no review was made in Anki
                const index = history.windows.findLastIndex((w) => w.card === cardId);
                if (index >= 0) history.windows.splice(index, 1);
            },
            lastSentReviewT: state.lastSentReviewT,
            refusedReviews: (state.refusedReviews ??= []),
            cardIds,
            skipIds: new Set([
                ...report.notSyncedCards.flatMap((card) => card.cardIds ?? []),
                ...report.ignoredCards.flatMap((card) =>
                    card.segments.flatMap(({ cardId }) => (cardId ? [cardId] : [])),
                ),
            ]),
            cards,
            links: state.links,
            indexReady: this.host.indexReady(),
            onSent: async (device, t) => {
                state.lastSentReviewT[device] = t;
                await save();
            },
        });
        for (const [id, guid] of Object.entries(cardIds))
            if (!state.links[guid]) delete cardIds[id];
        await save(); // the retried entries given up (card no longer linked) leave the list
        report.reviewsSent = sent.sent;
        if (history !== undefined) {
            const { entries, next } = await ankiReviewsSince(
                client,
                linked,
                history,
                reviewLog,
                settings.flashcardTags,
            );
            // The log first: a stop before the state is saved writes the same entries again, which the log skips
            await writeImportedReviews(this.host.vault, settings.reviewLogFolder, entries);
            state.ankiHistory = next;
            await save();
            report.reviewsImported = entries.length;
        }
        for (const { error } of sent.refused) report.errors.push(`answer not taken: ${error}`);
        if (sent.expired > 0)
            report.errors.push(
                `${sent.expired} answer${sent.expired === 1 ? "" : "s"} dropped: their cards were not found for 30 days`,
            );
        if (sent.unlinked > 0)
            report.errors.push(
                `${sent.unlinked} answer${sent.unlinked === 1 ? "" : "s"} dropped: ${sent.unlinked === 1 ? "its card is" : "their cards are"} no longer linked`,
            );
        if (sent.ambiguous > 0)
            report.errors.push(
                `${sent.ambiguous} answer${sent.ambiguous === 1 ? "" : "s"} given while two cards had the same card id ${sent.ambiguous === 1 ? "was" : "were"} not sent to Anki: it isn't known which card they were for`,
            );
        // Answers to a card whose type waits are no error: the card itself is listed
        const held = sent.held.filter(({ entry }) => {
            const guid = cardIds[entry.c];
            return guid === undefined || !waitingForType.has(guid);
        });
        for (const line of describeHeld(held, cards)) report.errors.push(line);

        // Cards answered here changed in Anki; a card whose answer was dropped has Anki's schedule to take back
        for (const id of sent.cardIds) cache.cards.delete(id);
        const seen: {
            mods: Record<string, number>;
            schedules?: Record<string, string>;
            fromAnki?: Record<string, true>;
        } =
            state.pulledCardMods?.scheduler === (settings.algorithm as string) &&
            state.pulledCardMods.version === PULL_VERSION
                ? state.pulledCardMods
                : { mods: {}, schedules: {} };
        // A schedule changed only in Obsidian (a reschedule, a hand edit) is pulled too: Anki keeps the schedule
        const seenSchedules = seen.schedules ?? {};
        const scheduleOf = ({ card, segment }: (typeof linked)[number]) =>
            card.segments[segment]?.schedule;
        const force = new Set(sent.cardIds);
        for (const segment of linked)
            if (scheduleOf(segment) !== seenSchedules[String(segment.ankiCardId)])
                force.add(segment.ankiCardId);
        const notPulled = new Set<number>();
        const schedules = await pullSchedules(client, linked, {
            filteredDecks: deckNotes.filtered,
            notPulled,
            scheduler: settings.algorithm,
            cardInfos: cache.cards,
            seenMods: seen.mods,
            force,
            previouslyPulled: new Set(
                Object.keys(state.pulledCardMods?.fromAnki ?? {}).map(Number),
            ),
        });
        const states = await syncStates(client, linked, {
            cardStates: state.cardStates,
            cardInfos: cache.cards,
        });
        for (const { cardId, error } of states.failed)
            report.errors.push(`Anki card ${cardId}: ${error}`);
        const onSchedules = await applyScheduleUpdates(vault, [...schedules, ...states.updates], {
            settings,
        });
        // A card whose note could not be written keeps its old base, so it is compared again next time
        const notWritten = new Set<string>();
        for (const { update, error } of onSchedules.failed) {
            report.errors.push(`${placeOf(update.card)}: ${error}`);
            for (const segment of linked)
                if (segment.card === update.card && segment.segment === update.segment)
                    notPulled.add(segment.ankiCardId);
            const ord = cardOrd(update.card, update.segment);
            if (update.card.guid !== null && ord !== null)
                notWritten.add(cardStateKey(update.card.guid, ord));
        }
        for (const [key, value] of Object.entries(states.cardStates))
            if (!notWritten.has(key)) state.cardStates[key] = value;
        // The `mod` each card's schedule was written at, and the schedule its segment has now (as written, or as it
        // was when nothing was written); a card not written is pulled again next time
        const writtenSchedule = new Map<string, string>();
        for (const [update, schedule] of onSchedules.written)
            writtenSchedule.set(
                `${update.card.sourcePath}:${update.card.firstLine}:${update.segment}`,
                schedule,
            );
        const mods: Record<string, number> = {};
        const pulledSchedules: Record<string, string> = {};
        for (const segment of linked) {
            const id = segment.ankiCardId;
            const mod = cache.cards.get(id)?.mod;
            if (mod === undefined || notPulled.has(id)) continue;
            mods[String(id)] = mod;
            const schedule =
                writtenSchedule.get(
                    `${segment.card.sourcePath}:${segment.card.firstLine}:${segment.segment}`,
                ) ?? scheduleOf(segment);
            if (schedule !== undefined) pulledSchedules[String(id)] = schedule;
        }
        // The cards whose schedule is pulled from Anki while it is not new: if one is new in Anki later, it was reset
        // there. A card now new in Anki is forgotten once its note is cleared (or kept, when that failed).
        const fromAnki: Record<string, true> = {};
        // Whichever scheduler, and whichever decks are ticked now: a card is forgotten only when its link record is gone
        const liveCards = new Set(
            Object.values(state.links).flatMap((link) => cache.noteCards.get(link.noteId) ?? []),
        );
        for (const key of Object.keys(state.pulledCardMods?.fromAnki ?? {}))
            if (liveCards.has(Number(key))) fromAnki[key] = true;
        for (const segment of linked) {
            const key = String(segment.ankiCardId);
            const type = cache.cards.get(segment.ankiCardId)?.type;
            const failed = notPulled.has(segment.ankiCardId);
            if (
                (typeof type === "number" && type !== 0 && !failed) ||
                ((typeof type !== "number" || failed) &&
                    state.pulledCardMods?.fromAnki?.[key] === true)
            )
                fromAnki[key] = true;
            else if (typeof type === "number" && type === 0 && !failed) delete fromAnki[key];
        }
        state.pulledCardMods = {
            scheduler: settings.algorithm,
            version: PULL_VERSION,
            mods,
            schedules: pulledSchedules,
            fromAnki,
        };

        if (unchanged(state) !== loaded) state.lastSyncAt = Date.now();
        await save();
        if (cloud.journal?.refreshRequired) {
            cloud.journal.refreshRequired = false;
            await store.saveCloud(profile, cloud.journal);
        }
        return "synced";
    }
}
