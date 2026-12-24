import type { RunnerStatus } from "src/anki-sync/sync-runner";
import { PRODUCT_NAME } from "src/data/product";
import { IBaseLocale } from "src/lang/en-strings";
import { t } from "src/lang/translate";

export type StatusItemKind = "cards" | "notes" | "update";

export interface StatusBarInput {
    /** The status bar setting as a whole. */
    show: boolean;
    showCards: boolean;
    showNotes: boolean;
    showUpdate: boolean;
    cardsDue: number;
    notesDue: number;
    updateAvailable: boolean;
}

export interface StatusItemState {
    visible: boolean;
    text: string;
}

/** What each status bar item shows. The card and note items appear only while something is due. */
export function statusItemStates(input: StatusBarInput): Record<StatusItemKind, StatusItemState> {
    return {
        cards: {
            visible: input.show && input.showCards && input.cardsDue > 0,
            text: t("STATUS_CARDS_DUE", { count: input.cardsDue }),
        },
        notes: {
            visible: input.show && input.showNotes && input.notesDue > 0,
            text: t("STATUS_NOTES_DUE", { count: input.notesDue }),
        },
        update: {
            visible: input.show && input.showUpdate && input.updateAvailable,
            text: t("STATUS_UPDATE", { name: PRODUCT_NAME }),
        },
    };
}

function numbersOf(version: string): number[] {
    return version
        .trim()
        .replace(/^v/i, "")
        .split(/[-+]/)[0]
        .split(".")
        .map((part) => parseInt(part, 10));
}

/**
 * Whether `latest` is a later version than `installed`, comparing their dotted numbers ("1.4.0" against "v1.10.2").
 * A tag that is not a version, or equal versions, are not newer, so the indicator never shows for an installed build
 * that is ahead of the latest release.
 */
export function isNewerVersion(latest: string, installed: string): boolean {
    const a = numbersOf(latest);
    const b = numbersOf(installed);
    if (a.some(Number.isNaN) || b.some(Number.isNaN)) return false;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const difference = (a[i] ?? 0) - (b[i] ?? 0);
        if (difference !== 0) return difference > 0;
    }
    return false;
}

/** What a status of the Anki sync means for the person, in words that say what to do. */
const ANKI_STATUS_TEXT: Record<RunnerStatus, keyof IBaseLocale> = {
    synced: "ANKI_STATUS_SYNCED",
    "cloud-pending": "ANKI_STATUS_CLOUD_PENDING",
    syncing: "ANKI_STATUS_SYNCING",
    error: "ANKI_STATUS_ERROR",
    "paused-profile": "ANKI_STATUS_PAUSED_PROFILE",
    "no-profile": "ANKI_STATUS_NO_PROFILE",
    "not-running": "ANKI_STATUS_NOT_RUNNING",
    "not-ankiconnect": "ANKI_STATUS_NOT_ANKICONNECT",
    "too-old": "ANKI_STATUS_TOO_OLD",
};

export function ankiStatusText(status: RunnerStatus): string {
    return t(ANKI_STATUS_TEXT[status]);
}

export type AnkiDotLook = "synced" | "syncing" | "not-open" | "error";

/**
 * The Anki sync's status bar dot: hidden while the sync is off (no status), else one of four looks, with the status in
 * words as its tooltip. Every problem other than a closed Anki looks like an error.
 */
export function ankiDotState(status: RunnerStatus | null): {
    visible: boolean;
    look: AnkiDotLook;
    label: string;
} {
    if (status === null) return { visible: false, look: "synced", label: "" };
    const look: AnkiDotLook =
        status === "synced" || status === "syncing"
            ? status
            : status === "cloud-pending"
              ? "syncing"
              : status === "not-running"
                ? "not-open"
                : "error";
    return { visible: true, look, label: ankiStatusText(status) };
}
