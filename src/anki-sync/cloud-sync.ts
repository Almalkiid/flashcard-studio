import { AnkiConnect, AnkiConnectError } from "src/anki-sync/anki-connect";
import type { SyncStateStore } from "src/anki-sync/sync-state";

/** Cloud sync is intentionally independent of the local sync checkpoint: a corrupt or reset
 * link cache must not make us forget an accepted remote operation. */
export interface CloudJournal {
    endpoint: string;
    lastCompleteAt: number;
    refreshRequired: boolean;
    pending?: { session: string; operationId?: string };
}

export const CLOUD_INTERVAL_MS = 5 * 60_000;

export function parseCloudJournal(text: string): CloudJournal {
    const value = JSON.parse(text) as CloudJournal | null;
    if (
        !value ||
        typeof value.endpoint !== "string" ||
        !value.endpoint ||
        !Number.isFinite(value.lastCompleteAt) ||
        value.lastCompleteAt < 0 ||
        typeof value.refreshRequired !== "boolean" ||
        (value.pending !== undefined &&
            (!value.pending ||
                typeof value.pending.session !== "string" ||
                !value.pending.session ||
                (value.pending.operationId !== undefined &&
                    (typeof value.pending.operationId !== "string" || !value.pending.operationId))))
    )
        throw new Error("Invalid AnkiWeb sync journal; restore the journal before syncing.");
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

type CloudGate = { journal: CloudJournal | null; waiting?: string };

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
    if (journal && journal.endpoint !== client.endpoint)
        throw new Error(
            "AnkiWeb sync endpoint changed. Restore the original endpoint before syncing.",
        );
    if (!journal?.pending) {
        if (!enabled || (journal && now - journal.lastCompleteAt < CLOUD_INTERVAL_MS))
            return { journal };
        const collection = await client.rpc<Collection>("collection.get");
        if (
            !collection ||
            collection.profile !== profile ||
            typeof collection.session !== "string" ||
            !collection.session
        )
            throw new Error("AnkiWeb sync could not verify the linked collection session.");
        journal = {
            endpoint: client.endpoint,
            lastCompleteAt: journal?.lastCompleteAt ?? 0,
            refreshRequired: true,
            pending: { session: collection.session },
        };
        // Persist intent BEFORE submitting; only a verified handle can replace this unknown outcome.
        await store.saveCloud(profile, journal);
        const handle = await client.rpc<Operation>("collection.sync", {
            session: collection.session,
            includeMedia: true,
        });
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
    )
        throw new Error(
            "AnkiWeb sync did not confirm collection and media completion. Check Anki and reset cloud sync tracking after it is idle.",
        );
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
    const journal = await store.loadCloud(profile);
    if (!journal) return;
    if (journal.endpoint !== client.endpoint)
        throw new Error(
            "Restore the original AnkiConnect endpoint before resetting cloud sync tracking.",
        );
    if (journal.pending?.operationId) {
        try {
            const op = await operation(client, journal);
            if (!["succeeded", "failed", "cancelled"].includes(op.state ?? ""))
                throw new Error(
                    "AnkiWeb sync is still running or waiting for your decision in Anki.",
                );
        } catch (error) {
            if (!(error instanceof AnkiConnectError && error.type === "notFound")) throw error;
        }
    }
    await store.saveCloud(profile, {
        endpoint: client.endpoint,
        lastCompleteAt: 0,
        refreshRequired: true,
    });
}
