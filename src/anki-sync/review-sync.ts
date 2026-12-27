import type { Moment } from "moment";

import { AnkiConnect, AnkiConnectError, AnkiRpcMissingError } from "src/anki-sync/anki-connect";
import type { CardState, LinkRecord, WaitingReview } from "src/anki-sync/sync-state";
import type { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import { ANKI_IMPORT_DEVICE, type DeviceReviewEntry } from "src/data/review-log/review-log-store";
import type { LinkedCard } from "src/import-export/export-collector";
import { easeToDifficulty, FsrsState } from "src/scheduling/schedule/fsrs-state";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import { Sm2State } from "src/scheduling/schedule/sm2-state";
import { globalDateProvider } from "src/utils/clock";
import { moment } from "src/utils/moment-en";

/**
 * The Anki card (`ord`) of a schedule segment of a linked card, or null when Anki has no card for that segment.
 *
 * - Basic: segment 0 is ord 0.
 * - Reversed: segment 0 is ord 0, segment 1 is ord 1.
 * - Cloze: segment n is cloze number n + 1, which is ord n. The parser makes one card per number up to the highest
 *   (clozecraft's `numCards` is the largest number), so with `c1` and `c3` the question has three segments and the
 *   middle one is an empty card that Anki does not make: segments 0 and 2 are ords 0 and 2, segment 1 has none. A
 *   cloze without numbers is numbered 1, 2, ... in the order of its cards (see `convertClozesToAnki`), so the same
 *   rule holds.
 */
export function cardOrd(card: LinkedCard, segment: number): number | null {
    if (!Number.isInteger(segment) || segment < 0) return null;
    if (card.kind === "cloze") return card.clozeNumbers.includes(segment + 1) ? segment : null;
    if (card.kind === "reversed") return segment <= 1 ? segment : null;
    return segment === 0 ? 0 : null;
}

/** One schedule segment of a linked card, with the Anki card it is. */
export interface LinkedSegment {
    card: LinkedCard;
    segment: number;
    ankiCardId: number;
    /** When the card was linked (`LinkRecord.linkedAt`, 0 when unknown): earlier answers are not sent. */
    linkedAt: number;
}

/** The `id=` tokens that two or more of the linked segments have (a copied card keeps the original's). */
export function sharedIdsOf(linked: LinkedSegment[]): Set<string> {
    const seen = new Set<string>();
    const shared = new Set<string>();
    for (const { card, segment } of linked) {
        const id = card.segments[segment]?.cardId;
        if (!id) continue;
        if (seen.has(id)) shared.add(id);
        seen.add(id);
    }
    return shared;
}

/** The linked segments that are not on a shared `id=` token: Anki's schedule, suspend and flag go to these only. */
export function withoutSharedIds(linked: LinkedSegment[]): LinkedSegment[] {
    const shared = sharedIdsOf(linked);
    return linked.filter(({ card, segment }) => !shared.has(card.segments[segment]?.cardId ?? ""));
}

/**
 * A change to one segment of a card's `<!--SR:...-->` comment, carried out by `applyScheduleUpdates`.
 *
 * @property srSegment - The new schedule, `!` and its fixed fields only (`!2026-12-19,5,250` or `!fsrs,...`); the
 *           metadata tokens (`id=`, `susp`, `flag=`, unknown ones) are kept from the note. Null keeps the schedule.
 * @property keepFields - Fields of `srSegment` (by index after the `!`, `fsrs` being 0) to take from the note's
 *           current segment instead, when that segment is in the same format: what Anki did not report.
 * @property toNew - Make the segment a never-reviewed card's (a card reset to new in Anki): `srSegment` is null, the
 *           metadata tokens are kept.
 * @property meta - Suspended and flag to set (from `syncStates`); left out, they stay as they are.
 */
export interface ScheduleUpdate {
    card: LinkedCard;
    segment: number;
    srSegment: string | null;
    keepFields?: number[];
    toNew?: true;
    meta?: { suspended?: boolean; flag?: number };
}

/** What `cardsInfo` reports of a card; `{}` for a card Anki does not have. */
export interface AnkiCardInfo {
    cardId?: number;
    note?: number;
    deckName?: string;
    ord?: number;
    /** 0 new, 1 learning, 2 review, 3 relearning. */
    type?: number;
    /** -1 suspended, -2/-3 buried, 0 new, 1 learning, 2 review, 3 day learning, 4 preview. */
    queue?: number;
    /** A day number for review and day-learning cards, epoch seconds for learning cards, a position for new ones. */
    due?: number;
    interval?: number;
    /** Ease in permille (2500 = 250%). */
    factor?: number;
    reps?: number;
    lapses?: number;
    /** Epoch seconds. */
    mod?: number;
    /** Only in newer AnkiConnect versions. */
    flags?: number;
}

interface AnkiReview {
    id: number;
    ease: number;
    type: number;
}

const unique = (ids: number[]): number[] => [...new Set(ids)];

/**
 * The `cardsInfo` of each card id. With `known` (the infos a pass has read already), only the cards it lacks are
 * asked for, and they are added to it: one pass reads each card once.
 */
export async function cardInfos(
    client: AnkiConnect,
    ids: number[],
    known?: Map<number, AnkiCardInfo>,
): Promise<Map<number, AnkiCardInfo>> {
    const list = unique(ids);
    const missing = known === undefined ? list : list.filter((id) => !known.has(id));
    const read = new Map<number, AnkiCardInfo>();
    if (missing.length > 0) {
        const infos = await client.call<AnkiCardInfo[]>("cardsInfo", { cards: missing });
        missing.forEach((id, at) => {
            read.set(id, infos[at] ?? {});
            known?.set(id, infos[at] ?? {});
        });
    }
    if (known === undefined) return read;
    return new Map(list.map((id) => [id, known.get(id) ?? {}]));
}

/**
 * What a pass has read of Anki already, shared by its steps so the collection is read once: card infos by card id,
 * and the cards of each note by note id. Steps add what they read; the runner drops what its writes made stale.
 */
export interface AnkiReadCache {
    cards: Map<number, AnkiCardInfo>;
    noteCards: Map<number, number[]>;
}

/**
 * Finds the Anki card of every schedule segment of the linked cards: the note from the card's link record, then the
 * note's card of the segment's ord (see `cardOrd`).
 *
 * @param cards - All the collected cards; those sharing a guid with another card are left out.
 * @param links - The sync state's link records, by guid.
 * @returns The segments with their Anki card, and the segments that should have a card in Anki but have none.
 */
export async function linkSegments(
    client: AnkiConnect,
    cards: LinkedCard[],
    links: Record<string, LinkRecord>,
    cache?: AnkiReadCache,
): Promise<{ linked: LinkedSegment[]; unmatched: { card: LinkedCard; segment: number }[] }> {
    // A guid on two or more cards (a copied card) is not guessed at, as in `planSync`: none of them is linked
    const guidCount = new Map<string, number>();
    for (const card of cards)
        if (card.guid !== null) guidCount.set(card.guid, (guidCount.get(card.guid) ?? 0) + 1);
    const known = cards.filter(
        (card) =>
            card.guid !== null && links[card.guid] !== undefined && guidCount.get(card.guid) === 1,
    );
    const noteIds = unique(known.map((card) => links[card.guid].noteId));
    if (noteIds.length === 0) return { linked: [], unmatched: [] };

    const missing = noteIds.filter((id) => !cache?.noteCards.has(id));
    const notes =
        missing.length === 0
            ? []
            : await client.call<{ noteId?: number; cards?: number[] }[]>("notesInfo", {
                  notes: missing,
              });
    missing.forEach((id, at) => cache?.noteCards.set(id, notes[at]?.cards ?? []));
    const cardIds = cache
        ? noteIds.flatMap((id) => cache.noteCards.get(id) ?? [])
        : notes.flatMap((note) => note.cards ?? []);
    const infos = await cardInfos(client, cardIds, cache?.cards);
    const cardOf = new Map<string, number>(); // `${noteId}:${ord}` → card id
    for (const [id, info] of infos) {
        if (typeof info.note === "number" && typeof info.ord === "number")
            cardOf.set(`${info.note}:${info.ord}`, id);
    }

    const linked: LinkedSegment[] = [];
    const unmatched: { card: LinkedCard; segment: number }[] = [];
    for (const card of known) {
        const { noteId, linkedAt = 0 } = links[card.guid];
        for (let segment = 0; segment < card.srSegments; segment++) {
            const ord = cardOrd(card, segment);
            if (ord === null) continue;
            const ankiCardId = cardOf.get(`${noteId}:${ord}`);
            if (ankiCardId === undefined) unmatched.push({ card, segment });
            else linked.push({ card, segment, ankiCardId, linkedAt });
        }
    }
    return { linked, unmatched };
}

/** The review history of each card, by card id. */
async function reviewsOf(client: AnkiConnect, ids: number[]): Promise<Map<number, AnkiReview[]>> {
    const list = unique(ids);
    if (list.length === 0) return new Map();
    const history = await client.call<Record<string, AnkiReview[] | undefined>>(
        "getReviewsOfCards",
        { cards: list },
    );
    return new Map(list.map((id) => [id, history[String(id)] ?? []]));
}

const RATINGS = ["again", "hard", "good", "easy"] as const;
/** `/api/v1` errors that mean Anki refuses this card's answer, not that the request failed. */
const REFUSALS = new Set(["notFound", "invalidState", "vetoed"]);
const NOT_TAKEN = "Anki did not take the answer (the card is missing, suspended or buried)";

/**
 * Answers one card in Anki: `/api/v1` `scheduling.predict` for a state token, then `scheduling.answer` with the time
 * taken; when the address has no `/api/v1`, the classic `answerCards` (and the rest of the session uses it too). As
 * card-walk's `answerCard` (MatsuriMW/cognitive-map `src/anki.js`). Neither can backdate the answer: Anki counts it
 * at the time it is sent.
 *
 * @returns null when Anki took the answer, else why Anki refused the card. Rejects when the request itself failed.
 */
async function answerCard(
    client: AnkiConnect,
    cardId: number,
    entry: ReviewLogEntry,
): Promise<string | null> {
    if (!client.rpcMissing) {
        let answerSubmitted = false;
        try {
            const { stateToken } = await client.rpc<{ stateToken: string }>("scheduling.predict", {
                cardId: String(cardId),
            });
            if (typeof stateToken !== "string" || !stateToken)
                throw new AnkiConnectError(
                    "Anki returned no scheduling prediction token",
                    "protocol",
                );
            // A missing/malformed reply after a mutating answer can mean Anki already recorded it.
            // Only probe/fallback during the read-only prediction; never send a second answer here.
            answerSubmitted = true;
            await client.rpc("scheduling.answer", {
                cardId: String(cardId),
                rating: RATINGS[entry.r - 1],
                stateToken,
                elapsedMs: Math.max(0, Math.round(entry.ms)),
            });
            return null;
        } catch (error) {
            if (error instanceof AnkiRpcMissingError && !answerSubmitted) client.rpcMissing = true;
            else if (
                error instanceof AnkiConnectError &&
                error.type !== undefined &&
                REFUSALS.has(error.type)
            )
                return error.message;
            else throw error;
        }
    }
    // As card-walk: the duration in seconds (AnkiConnect's answerCards does not read it without a patch)
    const [taken] = await client.call<boolean[]>("answerCards", {
        answers: [{ cardId, ease: entry.r, duration: Math.max(0, Math.round(entry.ms / 1000)) }],
    });
    return taken === true ? null : NOT_TAKEN;
}

/** One panel line per card, and one for all entries with no known card, for the answers `sendReviews` holds. */
export function describeHeld(held: SendResult["held"], cards: LinkedCard[]): string[] {
    const cardOfId = new Map<string, LinkedCard>();
    for (const card of cards)
        for (const { cardId } of card.segments) if (cardId) cardOfId.set(cardId, card);
    const REASONS = {
        "shared-guid": "shares its Anki link with a copy",
        "shared-id": "has the same card id as another card",
        "card-missing": "is not linked to an Anki card right now",
    };
    const perCard = new Map<LinkedCard, { count: number; reason: keyof typeof REASONS }>();
    let notFound = 0;
    for (const { entry, reason } of held) {
        const card = cardOfId.get(entry.c);
        if (card === undefined) {
            notFound++;
            continue;
        }
        const found = perCard.get(card);
        if (found === undefined) perCard.set(card, { count: 1, reason });
        else found.count++;
    }
    const answers = (count: number): string => `${count} answer${count === 1 ? "" : "s"}`;
    const lines = [...perCard].map(([card, { count, reason }]) => {
        const front = card.front.replace(/\s+/g, " ").trim();
        const start = front.length > 40 ? `${front.slice(0, 40)}…` : front;
        return `${answers(count)} waiting for ${card.sourcePath} "${start}": ${REASONS[reason]}`;
    });
    if (notFound > 0) lines.push(`${answers(notFound)} waiting for cards not found`);
    return lines;
}

/** Days a waiting answer is kept when none of the cards of the vault has its id any more. */
export const WAITING_DAYS = 30;

export interface SendOptions {
    /** The time of the newest entry already dealt with, per review-log device (`SyncState.lastSentReviewT`). */
    lastSentReviewT: Record<string, number>;
    /**
     * Called after each entry is dealt with (sent, dropped or refused), with its device and the device's new
     * watermark. The runner saves the sync state here, so a stop halfway resends nothing that was sent.
     */
    onSent?: (device: string, lastT: number) => void | Promise<void>;
    /**
     * Entries Anki refused on an earlier pass (`SyncState.refusedReviews`), retried first, oldest first. The list is
     * changed in place, before `onSent` is called for the entry, so the saved state always holds what is still waiting:
     * an entry Anki takes, or that is dropped, leaves it; a new one Anki refuses joins it.
     */
    refusedReviews?: WaitingReview[];
    /** The `id=` tokens of cards that are never sent to Anki (not synced, or unlinked in the panel): not queued. */
    skipIds?: Set<string>;
    /** The persisted `id=` token to guid map (`SyncState.cardIds`): tells a card of an unticked deck from an unknown id. */
    cardIds?: Record<string, string>;
    /** The cards collected this pass, to tell a card that is only missing from `linked` from one that is gone. */
    cards?: LinkedCard[];
    /** The sync state's link records, by guid. */
    links?: Record<string, LinkRecord>;
    /** False until the deck index is built (as for `planSync`): `cards` is partial then, so nothing expires. */
    indexReady?: boolean;
    /** The time now, epoch ms (default `Date.now()`), to age the waiting entries. */
    now?: number;
    /**
     * Called just before an answer is sent to an Anki card, and after it with whether Anki took it, so the review it
     * makes in Anki can be told from one done in Anki (`AnkiHistoryState.windows`).
     */
    beforeAnswer?: (cardId: number) => void | Promise<void>;
    afterAnswer?: (cardId: number, taken: boolean) => void | Promise<void>;
}

export interface SendResult {
    sent: number;
    dropped: number;
    /** The new `lastSentReviewT`, per device (devices with nothing new keep their value). */
    lastT: Record<string, number>;
    /** Entries Anki refused (a card suspended, buried or missing in Anki) and that are still waiting, for the panel. */
    refused: { device: string; entry: ReviewLogEntry; error: string }[];
    /** Waiting entries given up because no card of theirs was in the vault for `WAITING_DAYS` days. */
    expired: number;
    /** Waiting entries not sent: given while two cards had the same `id=` token, so the card they were for is unknown. */
    ambiguous: number;
    /** Waiting entries given up because their card's link record is gone. */
    unlinked: number;
    /** Entries kept waiting because their card is not on `linked` this pass, for the panel. */
    held: {
        device: string;
        entry: ReviewLogEntry;
        reason: "shared-guid" | "shared-id" | "card-missing";
    }[];
    /** The Anki cards whose entries were dealt with (sent, dropped or refused): their schedule is pulled again. */
    cardIds: number[];
}

/**
 * Sends the answers given in Flashcard Studio to Anki, oldest first, one at a time.
 *
 * - Sent: entries newer than their device's watermark (each device's log arrives through vault sync on its own
 *   schedule, so a phone's answer that arrives after a later desktop sync is still sent), given after their card was
 *   linked (`linkedAt`: the history from before is never replayed), with a rating (0, a manual reset or reschedule,
 *   is skipped), of a card whose id is on a linked segment. Imported Anki history is never replayed.
 *   An entry of a card not linked when it is sent is passed over once its device's watermark moves past it.
 * - Never applied twice: Anki's review history of the cards is read first (`getReviewsOfCards`). An entry older than
 *   the card's newest review in Anki is dropped: the card was also reviewed in Anki, and Anki's state wins. An answer
 *   this sync sent but could not mark (a stop between the send and the save) is dropped the same way, because Anki
 *   records an answer at the time it is sent, which is later than the entry. The window left: a stop between one
 *   send and its save also drops the later unsent entries of that card (Anki's new review is newer than them), so
 *   at most the rest of one card's queue is lost, never sent twice. For the same reason a phone answer that arrives
 *   after the card was answered in Anki (or sent from another device's log) is dropped.
 * - Answers count in Anki at the time they are sent; their original time cannot be kept.
 * - An entry Anki refuses is kept in `options.refusedReviews` and retried on each pass before the new entries, under
 *   the same rules: dropped when Anki has a newer review of the card, or the card is no longer on a linked segment.
 *   Its device's watermark has already moved past it, so it is never sent twice. An entry is also kept there, not lost,
 *   when its card is only missing from `linked` this pass (a shared guid, a deck unticked, the index not ready); it is
 *   given up when the card's link record is gone or the card was linked after the answer (`options.cards`, `links`).
 *
 * @param entries - The review log with each entry's device (`ReviewLogStore.readAllWithDevice`).
 * @param linked - The linked segments (see `linkSegments`); an entry's card id (`c`) is the segment's `id=`.
 * @throws When a request fails (Anki closed, an error that is not about the card); `onSent` has been called for every
 *         entry before it.
 */
export async function sendReviews(
    client: AnkiConnect,
    entries: DeviceReviewEntry[],
    linked: LinkedSegment[],
    options: SendOptions,
): Promise<SendResult> {
    const segmentOfId = new Map<string, LinkedSegment>();
    // An `id=` token on two linked segments (a copied card keeps the original's) is not guessed at: its answers wait
    const sharedIds = sharedIdsOf(linked);
    for (const segment of linked) {
        const id = segment.card.segments[segment.segment]?.cardId;
        if (id && !segmentOfId.has(id)) segmentOfId.set(id, segment);
    }
    for (const id of sharedIds) segmentOfId.delete(id);
    type Queued = WaitingReview & { retry: WaitingReview | null };
    const waiting = options.refusedReviews ?? [];
    const now = options.now ?? Date.now();
    const result: SendResult = {
        sent: 0,
        dropped: 0,
        lastT: { ...options.lastSentReviewT },
        refused: [],
        held: [],
        expired: 0,
        ambiguous: 0,
        unlinked: 0,
        cardIds: [],
    };
    // The collected cards by segment id, and how many cards have each id, to tell a card that is only missing from
    // `linked` this pass (a deck unticked, the index not ready, a shared guid) from one whose link record is gone
    const cardOfId = new Map<string, LinkedCard>();
    const cardsWithId = new Map<string, number>();
    for (const card of options.cards ?? [])
        for (const id of new Set(card.segments.flatMap(({ cardId }) => (cardId ? [cardId] : [])))) {
            cardOfId.set(id, card);
            cardsWithId.set(id, (cardsWithId.get(id) ?? 0) + 1);
        }
    /** The guid of the card an id belongs to: from this pass's cards, else from the ids kept in the sync state. */
    const guidOfId = (id: string): string | null | undefined =>
        cardOfId.has(id) ? cardOfId.get(id)?.guid : options.cardIds?.[id];
    const recordOfId = (id: string): LinkRecord | undefined => {
        const guid = guidOfId(id);
        return guid === null || guid === undefined ? undefined : options.links?.[guid];
    };
    /** The card is known (this pass or an earlier one) but has no link record any more: its entries are given up. */
    const isGone = (id: string): boolean => {
        const guid = guidOfId(id);
        return guid !== undefined && recordOfId(id) === undefined;
    };
    /** An id no card of this pass or of the sync state has: an answer for it can only wait for a card to come back. */
    const isUnknown = (id: string): boolean => guidOfId(id) === undefined;
    /** Some live link record is of the file the answer was given in: its deck is probably only unticked. */
    const inLinkedFile = (entry: ReviewLogEntry): boolean =>
        Object.values(options.links ?? {}).some((link) => link.path === entry.f);
    const isAmbiguous = (id: string): boolean =>
        sharedIds.has(id) || (cardsWithId.get(id) ?? 0) > 1;
    /** Fills `result.held`: every entry still waiting whose card is not on `linked`, and why. */
    const listHeld = (): void => {
        const guidCount = new Map<string, number>();
        for (const card of options.cards ?? [])
            if (card.guid !== null) guidCount.set(card.guid, (guidCount.get(card.guid) ?? 0) + 1);
        for (const { device, entry } of waiting) {
            if (segmentOfId.has(entry.c)) continue;
            const guid = cardOfId.get(entry.c)?.guid;
            const shared = guid !== null && guid !== undefined && (guidCount.get(guid) ?? 0) > 1;
            const reason = sharedIds.has(entry.c)
                ? "shared-id"
                : shared
                  ? "shared-guid"
                  : "card-missing";
            result.held.push({ device, entry, reason });
        }
    };

    // Waiting earlier: retried, under the rules of new entries. One given up (its card has no link record any more,
    // or the answer was given before the card was linked) leaves the list. One whose card is only missing from this
    // pass stays while its link exists. One for an id no card has is counted from `missingSince`, and goes after 30 days.
    const retries: WaitingReview[] = [];
    for (const item of [...waiting]) {
        // Old versions may have queued imported Anki reviews. Keep their historical log, but never answer them again.
        if (item.device === ANKI_IMPORT_DEVICE) {
            waiting.splice(waiting.indexOf(item), 1);
            result.dropped++;
            continue;
        }
        const id = item.entry.c;
        const segment = segmentOfId.get(id);
        const leave = (counter: "dropped" | "expired" | "ambiguous" | "unlinked"): void => {
            waiting.splice(waiting.indexOf(item), 1);
            result[counter]++;
        };
        if (segment !== undefined) {
            // Answered while two cards had the same id: which card it was for is not known, so it is not sent
            if (item.ambiguous === true) leave("ambiguous");
            else if (item.entry.t <= segment.linkedAt) leave("dropped");
            else retries.push(item);
        } else if (isGone(id)) {
            leave("unlinked");
        } else if (isUnknown(id)) {
            item.missingSince ??= now;
            if (
                options.cards !== undefined &&
                options.indexReady === true &&
                now - item.missingSince > WAITING_DAYS * 24 * 60 * 60 * 1000
            )
                leave("expired");
        } else if (item.entry.t <= (recordOfId(id)?.linkedAt ?? 0)) {
            leave("dropped");
        }
    }
    // New entries; those of a card that is not on `linked` but has a link record (a shared guid, a card missing for
    // this pass, a deck unticked) are queued to wait instead of being passed over with the watermark
    const fresh: Queued[] = [];
    const movedPast = new Map<string, number>();
    for (const { device, entry } of entries) {
        if (device === ANKI_IMPORT_DEVICE) continue;
        if (entry.t <= (options.lastSentReviewT[device] ?? 0) || entry.r === 0) continue;
        if (options.skipIds?.has(entry.c)) continue;
        const segment = segmentOfId.get(entry.c);
        if (segment !== undefined) {
            if (entry.t > segment.linkedAt) fresh.push({ device, entry, retry: null });
        } else if (isGone(entry.c)) {
            // Its card has no link record any more: nothing to send it to, nothing to wait for; counted once, as
            // the watermark moves past it
            result.unlinked++;
            movedPast.set(device, Math.max(movedPast.get(device) ?? 0, entry.t));
        } else {
            const known = !isUnknown(entry.c);
            if (known ? entry.t <= (recordOfId(entry.c)?.linkedAt ?? 0) : !inLinkedFile(entry))
                continue;
            const item: Queued = { device, entry, retry: null };
            if (!known) item.missingSince = now;
            if (isAmbiguous(entry.c)) item.ambiguous = true;
            fresh.push(item);
        }
    }
    /** The watermark moves past the answers of unlinked cards once the others are dealt with. */
    const flushGone = async (): Promise<void> => {
        for (const [device, t] of movedPast) {
            result.lastT[device] = Math.max(result.lastT[device] ?? 0, t);
            await options.onSent?.(device, result.lastT[device]);
        }
    };
    // Everything in the order it was answered, whichever device or list it came from
    const queue: Queued[] = [
        ...retries.map((item): Queued => ({ ...item, retry: item })),
        ...fresh,
    ].sort((a, b) => a.entry.t - b.entry.t);
    if (queue.length === 0) {
        await flushGone();
        listHeld();
        return result;
    }
    const cardOf = (entry: ReviewLogEntry): number => segmentOfId.get(entry.c).ankiCardId;
    const sendable = queue.filter(({ entry }) => segmentOfId.has(entry.c));
    result.cardIds = unique(sendable.map(({ entry }) => cardOf(entry)));

    // The newest review in Anki before this sync sends anything: the answers it sends are not counted against the
    // later entries of the same card
    const history = await reviewsOf(
        client,
        sendable.map(({ entry }) => cardOf(entry)),
    );
    const newest = new Map<number, number>();
    for (const [id, reviews] of history)
        newest.set(
            id,
            reviews.reduce((latest, review) => Math.max(latest, review.id), 0),
        );

    for (const queued of queue) {
        const { device, entry, retry } = queued;
        if (!segmentOfId.has(entry.c)) {
            // Not on `linked` (a shared guid, a card missing this pass): kept to be sent when the card is back
            const item: WaitingReview = { device, entry };
            if (queued.missingSince !== undefined) item.missingSince = queued.missingSince;
            if (queued.ambiguous === true) item.ambiguous = true;
            waiting.push(item);
            result.lastT[device] = Math.max(result.lastT[device] ?? 0, entry.t);
            await options.onSent?.(device, result.lastT[device]);
            continue;
        }
        const cardId = cardOf(entry);
        let refusal: string | null = null;
        if ((newest.get(cardId) ?? 0) > entry.t) result.dropped++;
        else {
            await options.beforeAnswer?.(cardId);
            refusal = await answerCard(client, cardId, entry);
            await options.afterAnswer?.(cardId, refusal === null);
            if (refusal === null) result.sent++;
            else result.refused.push({ device, entry, error: refusal });
        }
        if (retry !== null) {
            if (refusal === null) waiting.splice(waiting.indexOf(retry), 1);
        } else if (refusal !== null) waiting.push({ device, entry });
        result.lastT[device] = Math.max(result.lastT[device] ?? 0, entry.t);
        await options.onSent?.(device, result.lastT[device]);
    }
    await flushGone();
    listHeld();
    return result;
}

/** Epoch seconds above this are a time, not a day number. */
const EPOCH_SECONDS = 1_000_000_000;
const DAY_SEARCH = 100_000;

/**
 * Anki's day number of today. AnkiConnect gives a review card's due as a day number since the collection was made,
 * and no way to read that start; `prop:due` counts from today, so the card's due relative to today is found by a
 * search over `prop:due<=k` (as card-walk does), about 18 requests once per sync.
 */
async function ankiTodayIndex(client: AnkiConnect, card: AnkiCardInfo): Promise<number | null> {
    const dueWithin = async (days: number): Promise<boolean> =>
        (
            await client.call<number[]>("findCards", {
                query: `cid:${card.cardId} prop:due<=${days}`,
            })
        ).length > 0;
    let low = -DAY_SEARCH;
    let high = DAY_SEARCH;
    if (!(await dueWithin(high))) return null;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (await dueWithin(middle)) high = middle;
        else low = middle + 1;
    }
    return card.due - low;
}

/** FSRS stability and difficulty of each card, from `/api/v1` `cards.getMany`; none without `/api/v1` or FSRS. */
async function fsrsMemoryOf(
    client: AnkiConnect,
    ids: number[],
): Promise<Map<number, { difficulty: number; stabilityDays: number }>> {
    const memory = new Map<number, { difficulty: number; stabilityDays: number }>();
    if (client.rpcMissing || ids.length === 0) return memory;
    type Item = {
        index: number;
        result?: {
            scheduling?: { fsrsMemory?: { difficulty: number; stabilityDays: number } | null };
        };
    };
    let items: Item[];
    try {
        items = (await client.rpc<{ items: Item[] }>("cards.getMany", { ids: ids.map(String) }))
            .items;
    } catch (error) {
        if (error instanceof AnkiRpcMissingError) {
            client.rpcMissing = true;
            return memory;
        }
        // An Anki error here only costs the two values, which are then kept from the note
        if (error instanceof AnkiConnectError && error.kind === "anki") return memory;
        throw error;
    }
    for (const item of items) {
        const found = item.result?.scheduling?.fsrsMemory;
        if (
            found &&
            Number.isFinite(found.difficulty) &&
            Number.isFinite(found.stabilityDays) &&
            ids[item.index] !== undefined
        )
            memory.set(ids[item.index], found);
    }
    return memory;
}

/** The due day of a card that is not new: today for a learning card due at a time, else its day number from today. */
function dueDay(info: AnkiCardInfo, today: Moment, todayIndex: number | null): Moment | null {
    const due = info.due;
    if (typeof due !== "number") return null;
    if (due > EPOCH_SECONDS) return today.clone();
    if (todayIndex === null) return null;
    return today.clone().add(due - todayIndex, "days");
}

export interface PullOptions {
    /** The scheduler the user has chosen: the segment is written in its format. */
    scheduler: SchedulerKind;
    /** What the pass has read of Anki already (see `AnkiReadCache`). */
    cardInfos?: Map<number, AnkiCardInfo>;
    /**
     * Each card's `mod` when its schedule was last written into the note, by card id: a card whose `mod` is the same
     * gets no update, and no history or FSRS values are read for it. Cards in `force` are pulled anyway.
     */
    seenMods?: Record<string, number>;
    force?: Set<number>;
    /**
     * Anki cards whose schedule this sync has pulled from Anki while it was not new (`pulledCardMods.fromAnki`). A card
     * that is new in Anki now is cleared to new only if it is here: a card just linked that is new in Anki but has
     * Obsidian history is never wiped.
     */
    previouslyPulled?: Set<number>;
    /** The names of Anki's filtered decks as the pass read them, for a card that has left one since it was read. */
    filteredDecks?: ReadonlySet<string>;
    /** Filled with the cards left alone, to be pulled later: in a filtered deck, or with a date that can't be read yet. */
    notPulled?: Set<number>;
}

/**
 * Anki's schedule of each linked segment, as the segment to write into the card's SR comment in the active format
 * (see `applyScheduleUpdates`, which writes them). Nothing is written here.
 *
 * - Due day, interval, ease (SM-2), state, reps and lapses come from `cardsInfo`. A learning card due in minutes is
 *   due today (the date only). A card that is new in Anki gets no update, its segment stays as it is, unless it was
 *   pulled from Anki before (`previouslyPulled`): then it was reset in Anki, and its segment is cleared (`toNew`).
 * - FSRS stability and difficulty come from `/api/v1` `cards.getMany` when Anki has them; otherwise the note's old
 *   values are kept (`keepFields`). The last review is the newest answer in Anki's history (kept when it has none).
 *   The learning step is kept for a learning card and 0 otherwise.
 * - A card in a filtered deck reports its place there, not its due: it gets no update (see `PullOptions.notPulled`), and
 *   Anki's day number is never worked out from it.
 */
export async function pullSchedules(
    client: AnkiConnect,
    linked: LinkedSegment[],
    options: PullOptions,
): Promise<ScheduleUpdate[]> {
    // Cards sharing an `id=` token wait for the user: Anki's schedule must not overwrite the answers held for them
    linked = withoutSharedIds(linked);
    const all = await cardInfos(
        client,
        linked.map((segment) => segment.ankiCardId),
        options.cardInfos,
    );
    // Only the cards that changed in Anki since their schedule was written (or that must be pulled again)
    const seen = options.seenMods ?? {};
    const infos = new Map(
        [...all].filter(
            ([id, info]) =>
                options.force?.has(id) === true ||
                info.mod === undefined ||
                seen[String(id)] !== info.mod,
        ),
    );
    const onLoan = new Set<number>();
    if (infos.size > 0) {
        // By the deck each card was read in and by where it is now: a study session can start or end in between
        const filtered = new Set(
            await client.call<number[]>("findCards", { query: "deck:filtered" }),
        );
        for (const [id, info] of all)
            if (filtered.has(id) || options.filteredDecks?.has(info.deckName ?? "") === true) {
                onLoan.add(id);
                if (infos.delete(id)) options.notPulled?.add(id);
            }
    }
    const ids = [...infos.keys()];
    // Any linked card in review tells Anki's day, changed or not
    const dayCard = [...(ids.length > 0 ? all : [])].find(
        ([id, info]) =>
            !onLoan.has(id) &&
            (info.queue === 2 || info.queue === 3) &&
            typeof info.due === "number" &&
            info.due < EPOCH_SECONDS,
    )?.[1];
    const todayIndex = dayCard === undefined ? null : await ankiTodayIndex(client, dayCard);
    const fsrs = options.scheduler === SchedulerKind.FSRS;
    const memory = fsrs
        ? await fsrsMemoryOf(client, ids)
        : new Map<number, { difficulty: number; stabilityDays: number }>();
    const history = fsrs ? await reviewsOf(client, ids) : new Map<number, AnkiReview[]>();
    const today = globalDateProvider.today;

    const updates: ScheduleUpdate[] = [];
    for (const { card, segment, ankiCardId } of linked) {
        const info = infos.get(ankiCardId);
        if (info === undefined || typeof info.type !== "number") continue;
        if (info.type === 0) {
            if (options.previouslyPulled?.has(ankiCardId) === true)
                updates.push({ card, segment, srSegment: null, toNew: true });
            continue;
        }
        const due = dueDay(info, today, todayIndex);
        if (due === null) {
            // Anki's day is not known (no linked card is in review): tried again next time
            options.notPulled?.add(ankiCardId);
            continue;
        }
        const keepFields: number[] = [];
        const interval = Math.max(0, info.interval ?? 0);
        const ease = info.factor !== undefined && info.factor > 0 ? info.factor / 10 : null;

        let srSegment: string;
        if (fsrs) {
            const found = memory.get(ankiCardId);
            if (found === undefined) keepFields.push(3, 4);
            const learning = info.type === 1 || info.type === 3;
            if (learning) keepFields.push(8);
            const last = (history.get(ankiCardId) ?? [])
                .filter((review: AnkiReview) => review.ease > 0 && review.type <= 3)
                .reduce((latest: number, review: AnkiReview) => Math.max(latest, review.id), 0);
            if (last === 0) keepFields.push(9);
            srSegment = new FsrsState(
                due,
                interval,
                found?.difficulty ?? easeToDifficulty(ease),
                found?.stabilityDays ?? interval,
                info.type,
                info.reps ?? 0,
                info.lapses ?? 0,
                0,
                last === 0 ? null : moment(last),
            ).formatScheduleAsComment();
        } else {
            if (ease === null) keepFields.push(2);
            srSegment = new Sm2State(
                due,
                Math.max(1, interval),
                Math.round(ease ?? 250),
            ).formatScheduleAsComment();
        }
        updates.push({
            card,
            segment,
            srSegment,
            ...(keepFields.length > 0 ? { keepFields } : {}),
        });
    }
    return updates;
}

export interface StateOptions {
    /** `SyncState.cardStates`: each card's suspend and flag as last synced, by `${guid}:${ord}`. */
    cardStates: Record<string, CardState>;
    /** What the pass has read of Anki already (see `AnkiReadCache`). */
    cardInfos?: Map<number, AnkiCardInfo>;
}

export interface StateResult {
    /** Changes for the notes (only Anki changed, or both did), to carry out with `applyScheduleUpdates`. */
    updates: ScheduleUpdate[];
    /** Anki cards suspended, unsuspended, and whose flag was set, because only Obsidian changed them. */
    suspended: number[];
    unsuspended: number[];
    flagged: number[];
    /** Flags Anki did not take. */
    failed: { cardId: number; error: string }[];
    /**
     * The new base of every card looked at, by `${guid}:${ord}`: what both sides hold once the changes above are made.
     * The runner merges it into `SyncState.cardStates` and saves it (after `applyScheduleUpdates`).
     */
    cardStates: Record<string, CardState>;
}

/** The key of a card in `SyncState.cardStates`. */
export function cardStateKey(guid: string, ord: number): string {
    return `${guid}:${ord}`;
}

/**
 * Which value one setting (suspend, or flag) ends with, from the note's value, Anki's, and the value both had after
 * the last sync (`base`, undefined on the first sync of the card).
 *
 * - Only one side changed from the base: that side's value.
 * - Both changed to different values: Anki's, the schedule's master.
 * - First sync and the sides differ: the one that is set (suspended, flagged), so nothing the user set is lost; two
 *   different flags: Anki's.
 */
function winner<T>(obsidian: T, anki: T, base: T | undefined, unset: T): T {
    if (obsidian === anki) return anki;
    if (base === undefined) return anki === unset ? obsidian : anki;
    if (anki === base) return obsidian;
    return anki;
}

/**
 * Suspend and flag, both ways, by a three-way compare with the state stored after the last sync (see `winner`): a side
 * that did not change since then never overrides one that did, so answering another card of the note (which changes
 * the note file) does not undo a suspend made in Anki. Changes for Anki are made here (`suspend` / `unsuspend`,
 * `setSpecificValueOfCard` with `flags`); changes for the notes are returned as updates. A flag is left alone when the
 * AnkiConnect version reports none, and the note's flag is stored.
 */
export async function syncStates(
    client: AnkiConnect,
    linked: LinkedSegment[],
    options: StateOptions,
): Promise<StateResult> {
    linked = withoutSharedIds(linked);
    const infos = await cardInfos(
        client,
        linked.map((segment) => segment.ankiCardId),
        options.cardInfos,
    );
    const result: StateResult = {
        updates: [],
        suspended: [],
        unsuspended: [],
        flagged: [],
        failed: [],
        cardStates: {},
    };
    const flags: { cardId: number; flag: number; key: string; old: number }[] = [];
    for (const { card, segment, ankiCardId } of linked) {
        const info = infos.get(ankiCardId);
        const meta = card.segments[segment]?.meta;
        const ord = cardOrd(card, segment);
        if (
            info === undefined ||
            typeof info.queue !== "number" ||
            meta === undefined ||
            card.guid === null ||
            ord === null
        )
            continue;
        const key = cardStateKey(card.guid, ord);
        const base = options.cardStates[key];
        const ankiSuspended = info.queue === -1;
        const flagKnown = typeof info.flags === "number";
        const ankiFlag = flagKnown ? info.flags & 7 : meta.flag;

        const susp = winner(meta.suspended, ankiSuspended, base?.susp, false);
        const flag = flagKnown ? winner(meta.flag, ankiFlag, base?.flag, 0) : meta.flag;
        result.cardStates[key] = { susp, flag };

        if (susp !== ankiSuspended) (susp ? result.suspended : result.unsuspended).push(ankiCardId);
        if (flag !== ankiFlag) flags.push({ cardId: ankiCardId, flag, key, old: ankiFlag });
        if (susp !== meta.suspended || flag !== meta.flag)
            result.updates.push({
                card,
                segment,
                srSegment: null,
                meta: { suspended: susp, flag },
            });
    }
    result.suspended = unique(result.suspended);
    result.unsuspended = unique(result.unsuspended);
    if (result.suspended.length > 0) await client.call("suspend", { cards: result.suspended });
    if (result.unsuspended.length > 0)
        await client.call("unsuspend", { cards: result.unsuspended });
    for (const { cardId, flag, key, old } of flags) {
        const reply = await client.call<unknown>("setSpecificValueOfCard", {
            card: cardId,
            keys: ["flags"],
            newValues: [flag],
        });
        if (Array.isArray(reply) && reply.every((ok) => ok === true)) {
            result.flagged.push(cardId);
        } else {
            result.failed.push({
                cardId,
                error: `Anki did not take flag ${flag}: ${JSON.stringify(reply)}`,
            });
            // Anki still has its flag: the stored base stays as before, so the next sync tries again
            const before = options.cardStates[key];
            result.cardStates[key] = { ...result.cardStates[key], flag: before?.flag ?? old };
        }
    }
    return result;
}
