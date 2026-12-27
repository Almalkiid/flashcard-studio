import type { CollectionData } from "ankipack";
import { State } from "ts-fsrs";

import type { CardMeta } from "src/data/card-meta";
import { ReviewLogEntry } from "src/data/review-log/review-log-entry";
import { emptyMigration, MigrationSummary } from "src/import-export/anki-progress";
import type { ExportNote } from "src/import-export/export-collector";
import { FsrsState } from "src/scheduling/schedule/fsrs-state";
import { ScheduleState } from "src/scheduling/schedule/schedule-state";
import { moment } from "src/utils/moment-en";

export interface ExportProgress {
    meta: CardMeta;
    schedule: ScheduleState | null;
}

function ankiInterval(days: number): number {
    if (days > 0 && days < 1) return -Math.max(1, Math.round(days * 86400));
    return Math.round(days);
}

/** Review dates in Anki are calendar offsets from the collection's creation day. A fixed origin
 * before the deck's reviews also represents overdue cards without negative due numbers. */
const EPOCH = "2001-01-01";

export function exportProgress(
    data: CollectionData,
    notes: ExportNote[],
    history: readonly ReviewLogEntry[],
): MigrationSummary {
    const report = emptyMigration();
    const origin = moment(EPOCH, "YYYY-MM-DD", true);
    data.col.crt = origin.clone().hour(4).unix();
    const encoder = new TextEncoder();
    for (const [key, value] of Object.entries({
        creationOffset: -origin.utcOffset(),
        schedVer: 2,
        rollover: 4,
    })) {
        data.config.push({
            key,
            val: encoder.encode(String(value)),
            usn: -1,
            mtimeSecs: Math.floor(Date.now() / 1000),
        });
    }
    const byGuid = new Map(notes.map((note) => [note.guid, note]));
    const byId = new Map(data.notes.map((n) => [n.id, byGuid.get(n.guid)]));
    const byCard = new Map<string, ReviewLogEntry[]>();
    const ambiguous = new Set<string>();
    const ids = new Set<string>();
    for (const note of notes)
        for (const segment of note.progress ?? []) {
            if (!segment?.meta.id) continue;
            if (ids.has(segment.meta.id)) ambiguous.add(segment.meta.id);
            ids.add(segment.meta.id);
        }
    for (const row of history) {
        if (!ids.has(row.c)) continue;
        const list = byCard.get(row.c) ?? [];
        list.push(row);
        byCard.set(row.c, list);
    }
    const times = new Set<number>();
    for (const id of ambiguous) report.omittedRows += byCard.get(id)?.length ?? 0;
    for (const card of data.cards) {
        const note = byId.get(card.nid);
        const segment = note?.progress?.[card.ord];
        if (!segment) {
            report.unsupported++;
            continue;
        }
        const { meta, schedule } = segment;
        card.flags = meta.flag;
        if (meta.suspended) {
            card.queue = -1;
            report.suspended++;
        }
        const fsrs = schedule instanceof FsrsState ? schedule : null;
        const rows = byCard.get(meta.id) ?? [];
        if (meta.id && ambiguous.has(meta.id)) {
            report.unsupported++;
            continue;
        }
        if (schedule && fsrs?.state !== State.New) {
            const due = schedule.dueDate?.clone().startOf("day").diff(origin, "days");
            if (
                !Number.isInteger(due) ||
                due < 0 ||
                due > 365000 ||
                !Number.isFinite(schedule.interval) ||
                schedule.interval <= 0 ||
                schedule.interval > 365000 ||
                (fsrs && fsrs.state !== State.Review)
            ) {
                report.unsupported++;
                report.omittedRows += rows.length;
                continue;
            }
            card.type = 2;
            card.queue = meta.suspended ? -1 : 2;
            card.due = due;
            card.ivl = Math.max(1, Math.round(schedule.interval));
            card.factor = Math.max(1300, Math.round(schedule.latestEase * 10));
            // SM-2 has no lifetime counters. Count only answers this package actually carries.
            card.reps = fsrs?.reps ?? 0;
            card.lapses = fsrs?.lapses ?? 0;
            if (fsrs) {
                card.data = JSON.stringify({
                    s: fsrs.stability,
                    d: fsrs.difficulty,
                    lrt: fsrs.lastReview?.unix(),
                });
                if (fsrs.fsrs7) report.estimated++;
            }
            report.schedules++;
        }
        for (const row of rows) {
            // Revlog ids are timestamps and unique across the collection. Never fabricate a time
            // to conceal a collision. Never transfer note paths or answers for an unselected card.
            if (
                row.r === 0 ||
                row.k === 4 ||
                times.has(row.t) ||
                !Number.isSafeInteger(row.t) ||
                row.t <= 0 ||
                row.t > Date.now() ||
                ![row.ms, row.ivl, row.li].every(
                    (x) => Number.isFinite(x) && x >= 0 && x <= 2147483647,
                )
            ) {
                report.omittedRows++;
                continue;
            }
            times.add(row.t);
            if (!fsrs && card.type === 2 && row.k <= 2) {
                card.reps++;
                if (row.k === 1 && row.r === 1) card.lapses++;
            }
            data.revlog.push({
                id: row.t,
                cid: card.id,
                usn: -1,
                ease: row.r,
                type: row.k,
                ivl: ankiInterval(row.ivl),
                lastIvl: ankiInterval(row.li),
                factor: 0,
                time: Math.round(row.ms),
            });
            report.reviews++;
        }
    }
    return report;
}
