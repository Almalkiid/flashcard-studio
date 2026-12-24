import type { CardRow, CollectionData, RevlogRow } from "ankipack";
import { State } from "ts-fsrs";

import { QuestionTypeClozeFormatter } from "src/cards/expand";
import { ParserOptions } from "src/cards/parse";
import { emptyCardMeta, formatMetaTokens } from "src/data/card-meta";
import {
    Rating,
    ReviewKind,
    ReviewLogEntry,
    serializeEntry,
} from "src/data/review-log/review-log-entry";
import { ANKI_IMPORT_DEVICE, ReviewLogStore } from "src/data/review-log/review-log-store";
import type { ImportHost } from "src/import-export/anki-importer";
import type { AnkiNote } from "src/import-export/anki-types";
import { joinPath } from "src/import-export/deck-note";
import { t } from "src/lang/translate";
import { createClozeNote } from "src/math/math-cloze";
import {
    easeToDifficulty,
    FSRS_EMPTY_SCHEDULE_COMMENT,
    FsrsState,
} from "src/scheduling/schedule/fsrs-state";
import { SchedulerKind } from "src/scheduling/schedule/scheduler-kind";
import { Sm2State } from "src/scheduling/schedule/sm2-state";
import { globalDateProvider, studyDayStartOn } from "src/utils/clock";
import { cyrb53 } from "src/utils/hash";
import { moment } from "src/utils/moment-en";

export interface StudyData {
    /** Content may be readable even when its original question and answer cannot be reproduced. */
    unsupportedTemplate?: boolean;
    /** Local calendar date of Anki's day zero. Review due values are day offsets from this date. */
    dayZero: string | null;
    cards: { card: CardRow; reviews: RevlogRow[] }[];
}

/** The note GUID and template ordinal survive multiple exports of the same Anki card. */
export function importedCardId(guid: string, ordinal: number): string {
    return "ak" + cyrb53(JSON.stringify([guid, ordinal]));
}

/** Only retain the scheduling rows while the user is explicitly transferring their progress. */
export function studyDataByNote(data: CollectionData): Map<number, StudyData> {
    const offsetBytes = data.config.find((item) => item.key === "creationOffset")?.val;
    // Anki stores minutes WEST of UTC, including the offset on the day the collection was created.
    const offset = offsetBytes ? Number(new TextDecoder().decode(offsetBytes)) : NaN;
    const seconds = data.col.crt;
    const date =
        Number.isInteger(offset) && Math.abs(offset) < 1440
            ? moment((seconds - offset * 60) * 1000).utc()
            : moment(seconds * 1000);
    const dayZero =
        Number.isSafeInteger(seconds) && seconds > 0 && date.isValid()
            ? date.format("YYYY-MM-DD")
            : null;
    const answers = new Map<number, RevlogRow[]>();
    for (const row of data.revlog) {
        const list = answers.get(row.cid) ?? [];
        list.push(row);
        answers.set(row.cid, list);
    }
    const byNote = new Map<number, StudyData>();
    for (const card of data.cards) {
        const value = byNote.get(card.nid) ?? { dayZero, cards: [] };
        value.cards.push({ card, reviews: answers.get(card.id) ?? [] });
        byNote.set(card.nid, value);
    }
    return byNote;
}

export interface MigrationOptions {
    scheduler: SchedulerKind;
    logFolder: string;
    foldersAsDecks: boolean;
    /** Preview performs the normal checks without creating files, directories or deck markers. */
    preview: boolean;
}

export interface MigrationSummary {
    schedules: number;
    reviews: number;
    estimated: number;
    unsupported: number;
    omittedRows: number;
    suspended: number;
}

export function emptyMigration(): MigrationSummary {
    return { schedules: 0, reviews: 0, estimated: 0, unsupported: 0, omittedRows: 0, suspended: 0 };
}

export interface MigratedProgress {
    comment: string;
    entries: ReviewLogEntry[];
    summary: MigrationSummary;
}

function isCount(value: number): boolean {
    return Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647;
}

/** Anki uses negative seconds for intraday steps and positive days for review intervals. */
const intervalDays = (value: number) => (value < 0 ? -value / 86_400 : value);

function memoryOf(card: CardRow): { s?: number; d?: number; lrt?: number } {
    try {
        const extra: unknown = JSON.parse(card.data || "{}");
        if (extra && typeof extra === "object") return extra;
    } catch {
        // Old collections can have arbitrary card data. Ignore it rather than guessing a memory state.
    }
    return {};
}

function validAnswer(row: RevlogRow): boolean {
    return (
        Number.isSafeInteger(row.id) &&
        row.id > 0 &&
        row.id <= Date.now() &&
        Number.isInteger(row.ease) &&
        row.ease >= 1 &&
        row.ease <= 4 &&
        Number.isInteger(row.type) &&
        row.type >= 0 &&
        row.type <= 3 &&
        isCount(row.time) &&
        isCount(Math.abs(row.ivl)) &&
        isCount(Math.abs(row.lastIvl))
    );
}

/**
 * Keep a multi-card note intact. Missing/duplicate template ordinals, filtered decks, learning steps
 * and nonstandard templates don't have an unambiguous schedule translation. Import only the text then.
 */
export function migrateProgress(
    note: AnkiNote,
    markdown: string,
    parser: ParserOptions,
    scheduler: SchedulerKind,
    path: string,
    deck: string,
): MigratedProgress | null {
    const study = note.study;
    if (
        !study ||
        study.unsupportedTemplate ||
        !note.guid ||
        note.kind === "other" ||
        markdown.includes("<!--SR:")
    )
        return null;
    const ordered = [...study.cards].sort((a, b) => a.card.ord - b.card.ord);
    const count =
        note.kind === "cloze"
            ? createClozeNote(
                  markdown,
                  parser.clozePatterns,
                  parser.latexClozes === true,
                  new QuestionTypeClozeFormatter(),
              ).note?.numCards
            : note.kind === "reversed"
              ? 2
              : 1;
    if (
        !count ||
        count !== ordered.length ||
        ordered.some(
            ({ card }, i) => card.ord !== i || card.odid !== 0 || card.did !== ordered[0].card.did,
        )
    )
        return null;
    const entries: ReviewLogEntry[] = [];
    const summary = emptyMigration();
    const segments: string[] = [];
    let hasState = false;
    for (const { card, reviews } of ordered) {
        if (
            ![0, 2].includes(card.type) ||
            (card.queue !== card.type && card.queue !== -1) ||
            ![card.reps, card.lapses, card.ivl, card.factor, card.flags].every(isCount)
        )
            return null;
        const meta = emptyCardMeta();
        meta.id = importedCardId(note.guid, card.ord);
        meta.suspended = card.queue === -1;
        meta.flag = card.flags & 7;
        if (meta.suspended) summary.suspended++;
        hasState ||= meta.suspended || meta.flag !== 0;
        let last: number | null = null;
        for (const row of [...reviews].sort((a, b) => a.id - b.id)) {
            // Manual entries do not necessarily mean "reset". Never replay a reschedule as a reset.
            if (!validAnswer(row)) {
                summary.omittedRows++;
                continue;
            }
            const entry: ReviewLogEntry = {
                t: row.id,
                c: meta.id,
                r: row.ease as Rating,
                k: row.type as ReviewKind,
                ivl: intervalDays(row.ivl),
                li: intervalDays(row.lastIvl),
                ms: row.time,
                dk: deck,
                f: path,
            };
            if (last === null && row.type === 0 && row.lastIvl === 0) entry.n = 1;
            if (row.type !== 3) last = row.id;
            entries.push(entry);
        }
        let segment =
            scheduler === SchedulerKind.FSRS ? FSRS_EMPTY_SCHEDULE_COMMENT : "!2000-01-01,0,0";
        if (card.type === 2) {
            // Review due days are relative to this collection's day zero. Anki
            // can rebase an overdue card to a negative day in a newer collection.
            if (
                !study.dayZero ||
                !Number.isSafeInteger(card.due) ||
                Math.abs(card.due) > 365000 ||
                card.ivl < 1 ||
                card.ivl > 365000
            )
                return null;
            const date = moment(study.dayZero, "YYYY-MM-DD", true).add(card.due, "days");
            if (!date.isValid() || date.year() < 2001 || date.year() > 9999) return null;
            const ease = card.factor ? card.factor / 10 : null;
            if (scheduler === SchedulerKind.FSRS) {
                const extra = memoryOf(card);
                const present =
                    Number.isFinite(extra.s) &&
                    extra.s > 0 &&
                    extra.s <= 365000 &&
                    Number.isFinite(extra.d) &&
                    extra.d >= 1 &&
                    extra.d <= 10;
                if (!present) summary.estimated++;
                if (
                    last === null &&
                    Number.isSafeInteger(extra.lrt) &&
                    extra.lrt > 0 &&
                    extra.lrt * 1000 <= Date.now()
                )
                    last = extra.lrt * 1000;
                segment = new FsrsState(
                    studyDayStartOn(date, globalDateProvider.getDayBoundary()),
                    card.ivl,
                    present ? extra.d : easeToDifficulty(ease),
                    present ? extra.s : card.ivl,
                    State.Review,
                    card.reps,
                    card.lapses,
                    0,
                    last === null ? null : moment(last),
                ).formatScheduleAsComment();
            } else {
                if (ease === null) summary.estimated++;
                segment = new Sm2State(
                    date,
                    card.ivl,
                    Math.round(ease ?? 250),
                ).formatScheduleAsComment();
            }
            summary.schedules++;
            hasState = true;
        }
        segments.push(segment + formatMetaTokens(meta));
    }
    summary.reviews = entries.length;
    const comment = hasState || entries.length ? "<!--SR:" + segments.join("") + "-->" : "";
    return { comment, entries, summary };
}

class ImportLogConflict extends Error {}

/** A separate import log per month. Existing device logs are never rewritten or appended to. */
export async function writeImportedReviews(
    host: ImportHost,
    folder: string,
    entries: ReviewLogEntry[],
    preview = false,
): Promise<void> {
    if (!entries.length) return;
    if (!folder.trim() || folder.split("/").includes(".."))
        throw new Error(t("ANKI_PROGRESS_INVALID_FOLDER"));
    if (!preview) await host.ensureFolder(folder);
    const months = new Map<string, ReviewLogEntry[]>();
    const adjacent = new Map<string, ReviewLogEntry[]>();
    const logPath = (month: string) => joinPath(folder, month + ` ${ANKI_IMPORT_DEVICE}.md`);
    const maxOffset = 14 * 60 * 60 * 1000;
    for (const entry of entries) {
        const local = moment(entry.t);
        const path = logPath(local.format("YYYY-MM"));
        // A retry can run in another time zone. Only check a second log if
        // the possible local dates for this instant span a month boundary.
        const earliest = new Date(entry.t - maxOffset);
        const latest = new Date(entry.t + maxOffset);
        if (earliest.getUTCMonth() !== latest.getUTCMonth()) {
            const other = local.month() === earliest.getUTCMonth() ? latest : earliest;
            const otherPath = logPath(other.toISOString().slice(0, 7));
            const candidates = adjacent.get(otherPath) ?? [];
            candidates.push(entry);
            adjacent.set(otherPath, candidates);
        }
        const group = months.get(path) ?? [];
        group.push(entry);
        months.set(path, group);
    }
    const header = ReviewLogStore.header(ANKI_IMPORT_DEVICE);
    // The note path and deck record where the card was when it was answered: an answer
    // already written before its deck folder moved is the same answer
    const answer = (e: ReviewLogEntry): string => serializeEntry({ ...e, f: "", dk: "" });
    const index = (text: string) =>
        new Map(ReviewLogStore.parseFile(text).map((e) => [e.c + ":" + e.t, answer(e)]));
    const verified = new Set<ReviewLogEntry>();
    for (const [path, candidates] of adjacent) {
        if (!(await host.exists(path))) continue;
        const text = await host.readText(path);
        if (!text.startsWith(header)) continue;
        const seen = index(text);
        for (const entry of candidates) {
            const saved = seen.get(entry.c + ":" + entry.t);
            if (saved === undefined) continue;
            if (saved !== answer(entry))
                throw new ImportLogConflict(t("ANKI_PROGRESS_CONFLICT", { path }));
            verified.add(entry);
        }
    }
    for (const [path, rows] of months) {
        const group = verified.size ? rows.filter((row) => !verified.has(row)) : rows;
        const append = (before: string): string => {
            if (!before.startsWith(header))
                throw new ImportLogConflict(t("ANKI_PROGRESS_UNEXPECTED_LOG", { path }));
            const seen = index(before);
            let after = before.endsWith("\n") ? before : before + "\n";
            for (const entry of rows) {
                const key = entry.c + ":" + entry.t;
                if (seen.has(key) && seen.get(key) !== answer(entry))
                    throw new ImportLogConflict(t("ANKI_PROGRESS_CONFLICT", { path }));
                if (!seen.has(key) && !verified.has(entry)) after += serializeEntry(entry) + "\n";
                seen.set(key, answer(entry));
            }
            return after;
        };
        if (preview || !group.length) {
            append((await host.exists(path)) ? await host.readText(path) : header);
            continue;
        }
        const write = async () => {
            if (await host.exists(path)) await host.processText(path, append);
            else await host.createText(path, append(header));
        };
        // A file provider can reject a write even after persisting it. Retry this month
        // only, re-reading the latest file and de-duplicating entries by card and time.
        try {
            await write();
        } catch (error) {
            if (error instanceof ImportLogConflict) throw error;
            await write();
        }
        const saved = new Set(ReviewLogStore.parseFile(await host.readText(path)).map(answer));
        if (!group.every((e) => saved.has(answer(e))))
            throw new Error(t("ANKI_PROGRESS_VERIFY_LOG", { path }));
    }
}
