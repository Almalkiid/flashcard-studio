import { AnkiConnect, AnkiConnectError, AnkiRpcMissingError } from "src/anki-sync/anki-connect";
import type { SyncStateStore } from "src/anki-sync/sync-state";

/** Cloud sync is intentionally independent of the local sync checkpoint: a corrupt or reset
 * link cache must not make us forget an accepted remote operation. */
export interface CloudJournal {
    endpoint: string;
    lastCompleteAt: number;
    refreshRequired: boolean;
    pending?: { session: string; operationId?: string };
    /** The last cloud sync that Anki verifiably finished without success, or refused to start. */
    lastFailedAt?: number;
}

export const CLOUD_INTERVAL_MS = 5 * 60_000;

export function parseCloudJournal(text: string): CloudJournal {
    let value: CloudJournal | null;
    try {
        value = JSON.parse(text) as CloudJournal | null;
    } catch {
        value = null;
    }
    if (
        !value ||
        typeof value.endpoint !== "string" ||
        !value.endpoint ||
        !Number.isFinite(value.lastCompleteAt) ||
        value.lastCompleteAt < 0 ||
        typeof value.refreshRequired !== "boolean" ||
        (value.lastFailedAt !== undefined &&
            (!Number.isFinite(value.lastFailedAt) || value.lastFailedAt < 0)) ||
        (value.pending !== undefined &&
            (!value.pending ||
                typeof value.pending.session !== "string" ||
                !value.pending.session ||
                (value.pending.operationId !== undefined &&
                    (typeof value.pending.operationId !== "string" || !value.pending.operationId))))
    )
        throw new Error(
            "Invalid AnkiWeb sync journal. Once Anki is idle, use Reset cloud sync tracking in Settings.",
        );
    return value;
}

interface Collection {
    profile: string;
    session: string;
}

interface Operation {
    operationId: string;
    method: string;
    session: string;
    state?: string;
    result?: { collectionComplete?: boolean; mediaComplete?: boolean };
}

function checkHandle(op: Operation, session: string, id?: string): void {
    if (
        !op ||
        op.method !== "collection.sync" ||
        op.session !== session ||
        typeof op.operationId !== "string" ||
        !op.operationId ||
        (id !== undefined && op.operationId !== id)
    )
        throw new Error("AnkiWeb sync returned an unexpected operation; local sync paused.");
}

function active(op: Operation): boolean {
    return ["queued", "running", "waitingForUser"].includes(op.state ?? "");
}

async function operation(client: AnkiConnect, journal: CloudJournal): Promise<Operation> {
    const pending = journal.pending;
    if (!pending?.operationId)
        throw new Error(
            "AnkiWeb sync outcome is unknown (no operation ID). Check Anki, then reset cloud sync tracking in Settings.",
        );
    const result = await client.rpc<Operation>("operations.get", {
        operationId: pending.operationId,
    });
    checkHandle(result, pending.session, pending.operationId);
    return result;
}

type CloudGate = { journal: CloudJournal | null; waiting?: string; failed?: string };

/** Errors with which Anki answered `collection.sync` and that mean it did not start a sync. An internal
 * or I/O error, a timeout or a malformed reply leaves the outcome unknown. */
const NOT_STARTED = new Set([
    "authenticationRequired",
    "busy",
    "cancelled",
    "collectionUnavailable",
    "editorConflict",
    "invalidParams",
    "staleSession",
]);

function refused(error: unknown): boolean {
    return (
        error instanceof AnkiRpcMissingError ||
        (error instanceof AnkiConnectError &&
            error.kind === "anki" &&
            error.type !== undefined &&
            NOT_STARTED.has(error.type))
    );
}

function message(error: unknown): string {
    return error instanceof Error ? error.message : JSON.stringify(error);
}

/** The time a new cloud sync may start: five minutes after the last success or verified failure. */
function nextCloudAt(journal: CloudJournal): number {
    return Math.max(journal.lastCompleteAt, journal.lastFailedAt ?? 0) + CLOUD_INTERVAL_MS;
}

/** Start at most one native operation, or poll the previously accepted one. No legacy fire-and-forget
 * fallback: a timeout or malformed reply is not proof that the collection was left untouched. */
export async function cloudBeforeLocal(
    client: AnkiConnect,
    store: Pick<SyncStateStore, "loadCloud" | "saveCloud">,
    profile: string,
    enabled: boolean,
    now = Date.now(),
): Promise<CloudGate> {
    let journal = await store.loadCloud(profile);
    if (journal && journal.endpoint !== client.endpoint) {
        // An accepted operation can only be checked where it was started.
        if (journal.pending)
            throw new Error(
                "AnkiWeb sync endpoint changed while a cloud sync was pending. Restore the original endpoint, or reset cloud sync tracking in Settings once Anki is idle.",
            );
        // Nothing pending: follow the new address, and read the collection afresh.
        journal = { ...journal, endpoint: client.endpoint, refreshRequired: true };
        await store.saveCloud(profile, journal);
    }
    if (!journal?.pending) {
        if (!enabled || (journal && now < nextCloudAt(journal))) return { journal };
        let collection: Collection;
        try {
            collection = await client.rpc<Collection>("collection.get");
        } catch (error) {
            // Nothing was asked of Anki yet. Without API v1, keep the local sync working.
            if (error instanceof AnkiRpcMissingError)
                return {
                    journal,
                    failed: "Automatic AnkiWeb sync needs an AnkiConnect with API v1. Local sync continues; turn the option off, or update AnkiConnect.",
                };
            throw error;
        }
        if (
            !collection ||
            collection.profile !== profile ||
            typeof collection.session !== "string" ||
            !collection.session
        )
            throw new Error("AnkiWeb sync could not verify the linked collection session.");
        const previous = journal;
        journal = {
            endpoint: client.endpoint,
            lastCompleteAt: previous?.lastCompleteAt ?? 0,
            refreshRequired: true,
            ...(previous?.lastFailedAt !== undefined
                ? { lastFailedAt: previous.lastFailedAt }
                : {}),
            pending: { session: collection.session },
        };
        // Persist intent BEFORE submitting; only a verified handle can replace this unknown outcome.
        await store.saveCloud(profile, journal);
        let handle: Operation;
        try {
            handle = await client.rpc<Operation>("collection.sync", {
                session: collection.session,
                includeMedia: true,
            });
        } catch (error) {
            if (!refused(error)) throw error;
            // Anki answered that it did not start a sync: nothing is pending. The refresh is kept,
            // since a refusal still leaves the cached collection view unconfirmed.
            delete journal.pending;
            journal.lastFailedAt = now;
            await store.saveCloud(profile, journal);
            return { journal, failed: `AnkiWeb sync did not start: ${message(error)}` };
        }
        checkHandle(handle, collection.session);
        journal.pending = { session: collection.session, operationId: handle.operationId };
        await store.saveCloud(profile, journal);
    }
    const op = await operation(client, journal);
    if (active(op))
        return {
            journal,
            waiting:
                op.state === "waitingForUser"
                    ? "AnkiWeb sync needs your decision in Anki. Choose the sync direction there; Flashcard Studio will wait."
                    : "AnkiWeb sync is in progress. Local card writes are paused until it finishes.",
        };
    if (
        op.state !== "succeeded" ||
        op.result?.collectionComplete !== true ||
        op.result.mediaComplete !== true
    ) {
        // Anki verifiably finished this operation. Clear it so local sync goes on, and try the
        // cloud again after the interval. A partial sync may have changed the collection: refresh.
        delete journal.pending;
        journal.lastFailedAt = now;
        journal.refreshRequired = true;
        await store.saveCloud(profile, journal);
        return {
            journal,
            failed:
                op.state === "succeeded"
                    ? "AnkiWeb sync finished without syncing the whole collection and media. Check that media sync is on in Anki's preferences."
                    : `AnkiWeb sync ${op.state === "cancelled" ? "was cancelled" : "failed"} in Anki. Local sync continues; the cloud sync is tried again in about five minutes.`,
        };
    }
    // A full sync may replace the collection. Reconfirm the active profile before continuing.
    const collection = await client.rpc<Collection>("collection.get");
    if (
        !collection ||
        collection.profile !== profile ||
        typeof collection.session !== "string" ||
        !collection.session
    )
        throw new Error("AnkiWeb sync completed, but the linked collection is no longer open.");
    delete journal.pending;
    journal.lastCompleteAt = now;
    journal.refreshRequired = true;
    await store.saveCloud(profile, journal);
    return { journal };
}

/** Only from a confirmed user action after they have checked that Anki is idle. Known running
 * operations cannot be discarded. A missing/expired handle is not a successful sync. */
export async function resetCloudTracking(
    client: AnkiConnect,
    store: Pick<SyncStateStore, "loadCloud" | "saveCloud">,
    profile: string,
): Promise<void> {
    let journal: CloudJournal | null;
    try {
        journal = await store.loadCloud(profile);
    } catch {
        // A damaged journal can't name an operation to check. The user confirmed Anki is idle.
        journal = { endpoint: client.endpoint, lastCompleteAt: 0, refreshRequired: true };
    }
    if (!journal) return;
    // An operation can only be checked at the endpoint that accepted it. Elsewhere, or once
    // `/api/v1` is gone, nothing can be checked, and the user's confirmation stands.
    if (journal.pending?.operationId && journal.endpoint === client.endpoint) {
        try {
            const op = await operation(client, journal);
            if (!["succeeded", "failed", "cancelled"].includes(op.state ?? ""))
                throw new Error(
                    "AnkiWeb sync is still running or waiting for your decision in Anki.",
                );
        } catch (error) {
            if (
                !(error instanceof AnkiRpcMissingError) &&
                !(error instanceof AnkiConnectError && error.type === "notFound")
            )
                throw error;
        }
    }
    await store.saveCloud(profile, {
        endpoint: client.endpoint,
        lastCompleteAt: 0,
        refreshRequired: true,
    });
}
