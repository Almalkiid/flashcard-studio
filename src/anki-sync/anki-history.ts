import type { AnkiConnect } from "src/anki-sync/anki-connect";
import type { LinkedSegment } from "src/anki-sync/review-sync";
import type { Rating, ReviewKind, ReviewLogEntry } from "src/data/review-log/review-log-entry";
import { ANKI_IMPORT_DEVICE, type DeviceReviewEntry } from "src/data/review-log/review-log-store";

/**
 * What the sync keeps to bring the reviews done in Anki into Flashcard Studio's statistics
 * (`SyncState.ankiHistory`).
 *
 * - `since`: when the option was first on for this profile. Only Anki reviews after it are brought in: earlier
 *   ones may be answers this sync sent before it kept track of them, which would count twice.
 * - `seen`: per Anki card id, the newest review id already dealt with.
 * - `sent`: the Anki reviews this sync created by sending an answer from Flashcard Studio, as `card:review id`.
 *   They are already in the review log as the original answer, so they are never brought in.
 * - `windows`: an answer being sent, saved before the request: after a stop between the send and the record, the
 *   review it made is still found (the card's first review from `from` on, within `SEND_WINDOW_MS`).
 */
export interface AnkiHistoryState {
    since: number;
    seen: Record<string, number>;
    sent: string[];
    windows: { card: number; from: number }[];
}

/** How long after an answer was sent the review it made can appear in Anki. */
export const SEND_WINDOW_MS = 60_000;

/** One review of `getReviewsOfCards`. `ivl` and `lastIvl` are negative seconds for learning steps. */
export interface AnkiRevlogRow {
    id: number;
    ease: number;
    type: number;
    ivl?: number;
    lastIvl?: number;
    time?: number;
}

export function emptyAnkiHistory(now: number): AnkiHistoryState {
    return { since: now, seen: {}, sent: [], windows: [] };
}

export function isAnkiHistoryState(value: unknown): value is AnkiHistoryState {
    if (typeof value !== "object" || value === null) return false;
    const v = value as Partial<AnkiHistoryState>;
    return (
        typeof v.since === "number" &&
        Number.isFinite(v.since) &&
        typeof v.seen === "object" &&
        v.seen !== null &&
        Object.values(v.seen).every((t) => typeof t === "number" && Number.isFinite(t)) &&
        Array.isArray(v.sent) &&
        v.sent.every((key) => typeof key === "string") &&
        Array.isArray(v.windows) &&
        v.windows.every(
            (w) =>
                typeof w === "object" &&
                w !== null &&
                Number.isSafeInteger(w.card) &&
                Number.isFinite(w.from),
        )
    );
}

const intervalDays = (value: number): number => (value < 0 ? -value / 86_400 : value);
const isCount = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) <= 2_147_483_647;

/** A real answer (Again to Easy, learn, review, relearn or filtered), not a reset or a reschedule. */
function isAnswer(row: AnkiRevlogRow, now: number): boolean {
    return (
        Number.isSafeInteger(row.id) &&
        row.id > 0 &&
        row.id <= now &&
        Number.isInteger(row.ease) &&
        row.ease >= 1 &&
        row.ease <= 4 &&
        Number.isInteger(row.type) &&
        row.type >= 0 &&
        row.type <= 3
    );
}

/** The deck path Flashcard Studio writes in the review log (a tag path) for an Anki deck name of a card. */
export function logDeckPath(deck: string, flashcardTags: string[]): string {
    const root = (flashcardTags[0] ?? "#flashcards").replace(/^#/, "").split("/")[0];
    const levels = deck === "Default" || deck === "" ? [] : deck.split("::");
    return [root, ...levels].join("/");
}

export interface HistoryImport {
    entries: ReviewLogEntry[];
    /** The state to save once `entries` are written. */
    next: AnkiHistoryState;
}

/**
 * The reviews done in Anki on the linked cards since the last pass, as review-log entries for the
 * `anki-import` log (which statistics read and which the sync never sends back to Anki).
 *
 * @param linked - The linked segments whose `id=` token is their own (`withoutSharedIds`).
 * @param log - The review log, for the deck and note path a card's own answers were written with.
 */
export async function ankiReviewsSince(
    client: AnkiConnect,
    linked: LinkedSegment[],
    state: AnkiHistoryState,
    log: DeviceReviewEntry[],
    flashcardTags: string[],
    now = Date.now(),
): Promise<HistoryImport> {
    const next: AnkiHistoryState = {
        since: state.since,
        seen: { ...state.seen },
        sent: [...state.sent],
        windows: [],
    };
    const segmentOf = new Map<number, LinkedSegment>();
    for (const segment of linked)
        if (segment.card.segments[segment.segment]?.cardId && !segmentOf.has(segment.ankiCardId))
            segmentOf.set(segment.ankiCardId, segment);
    const ids = [...new Set([...segmentOf.keys(), ...state.windows.map((w) => w.card)])];
    if (ids.length === 0) return { entries: [], next };
    const history = await client.call<Record<string, AnkiRevlogRow[] | undefined>>(
        "getReviewsOfCards",
        { cards: ids },
    );
    const rowsOf = (card: number): AnkiRevlogRow[] =>
        (history[String(card)] ?? []).slice().sort((a, b) => a.id - b.id);

    // An answer sent with no record of the review it made: its card's first review in the window is it
    const sent = new Set(next.sent);
    for (const window of state.windows) {
        const made = rowsOf(window.card).find(
            (row) =>
                row.id >= window.from &&
                row.id < window.from + SEND_WINDOW_MS &&
                !sent.has(`${window.card}:${row.id}`),
        );
        if (made !== undefined) sent.add(`${window.card}:${made.id}`);
        else if (now < window.from + SEND_WINDOW_MS) next.windows.push(window);
    }

    // Where each card's own answers were written, so the entries brought in count in the same deck
    const placeOf = new Map<string, { dk: string; f: string }>();
    for (const { device, entry } of log)
        if (device !== ANKI_IMPORT_DEVICE) placeOf.set(entry.c, { dk: entry.dk, f: entry.f });

    const entries: ReviewLogEntry[] = [];
    for (const [card, segment] of segmentOf) {
        const id = segment.card.segments[segment.segment].cardId;
        const after = Math.max(state.since, state.seen[String(card)] ?? 0, segment.linkedAt);
        let newest = state.seen[String(card)] ?? 0;
        let previous: AnkiRevlogRow | null = null;
        for (const row of rowsOf(card)) {
            if (row.id <= after) {
                previous = row;
                continue;
            }
            // A review still inside an open send window may be the one that answer makes: wait for it
            if (next.windows.some((w) => w.card === card && row.id >= w.from)) break;
            newest = Math.max(newest, row.id);
            if (sent.has(`${card}:${row.id}`) || !isAnswer(row, now)) {
                previous = row;
                continue;
            }
            const place = placeOf.get(id) ?? {
                dk: logDeckPath(segment.card.deck, flashcardTags),
                f: segment.card.sourcePath,
            };
            const entry: ReviewLogEntry = {
                t: row.id,
                c: id,
                r: row.ease as Rating,
                k: row.type as ReviewKind,
                ivl: isCount(row.ivl) ? intervalDays(row.ivl) : 0,
                li: isCount(row.lastIvl) ? intervalDays(row.lastIvl) : 0,
                ms: isCount(row.time) && row.time >= 0 ? row.time : 0,
                dk: place.dk,
                f: place.f,
            };
            if (previous === null && row.type === 0 && (row.lastIvl ?? 0) === 0) entry.n = 1;
            entries.push(entry);
            previous = row;
        }
        if (newest > 0) next.seen[String(card)] = newest;
    }
    // A sent review older than its card's newest seen review is never looked at again
    next.sent = [...sent].filter((key) => {
        const [card, review] = key.split(":").map(Number);
        const seen = next.seen[String(card)];
        return seen === undefined || review > seen;
    });
    return { entries, next };
}
