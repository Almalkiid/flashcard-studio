import { requestUrl } from "obsidian";

/** The oldest AnkiConnect API version the sync relies on (provisional). */
export const MIN_ANKICONNECT_VERSION = 6;

/** What the caller must supply to send a request: `requestUrl` in the plugin, a fake in tests. */
export type AnkiRequest = (p: {
    url: string;
    method: "POST";
    body: string;
    throw: false;
}) => Promise<{ status: number; text: string }>;

export const defaultAnkiRequest: AnkiRequest = (params) => requestUrl(params);

/** Anki answered, but with an error (or with something that is not an AnkiConnect reply). */
export type AnkiErrorKind = "http" | "protocol" | "anki";

export class AnkiConnectError extends Error {
    constructor(
        message: string,
        readonly kind: AnkiErrorKind = "anki",
    ) {
        super(message);
        this.name = "AnkiConnectError";
    }
}

export class AnkiConnect {
    constructor(
        private readonly url: string,
        private readonly request: AnkiRequest = defaultAnkiRequest,
    ) {}

    /** Calls one AnkiConnect action; rejects with AnkiConnectError when the reply carries an error. */
    async call<T>(action: string, params: object = {}): Promise<T> {
        const res = await this.request({
            url: this.url,
            method: "POST",
            body: JSON.stringify({ action, version: 6, params }),
            throw: false,
        });
        let reply: { result?: unknown; error?: unknown };
        try {
            reply = JSON.parse(res.text) as { result?: unknown; error?: unknown };
        } catch {
            throw new AnkiConnectError(`HTTP ${res.status}: ${res.text.slice(0, 80)}`, "http");
        }
        if (reply === null || typeof reply !== "object" || !("error" in reply)) {
            throw new AnkiConnectError(`HTTP ${res.status}: not an AnkiConnect reply`, "protocol");
        }
        if (reply.error !== null && reply.error !== undefined) {
            throw new AnkiConnectError(
                typeof reply.error === "string" ? reply.error : JSON.stringify(reply.error),
            );
        }
        return reply.result as T;
    }

    /**
     * Runs several actions in one request and returns each action's unwrapped result. Every sub-action is sent with
     * version 6 so AnkiConnect replies with `{result, error}` envelopes; the first sub-action whose error is set
     * makes the whole call reject with AnkiConnectError (Anki's message).
     */
    async multi(actions: { action: string; params?: object }[]): Promise<unknown[]> {
        const replies = await this.call<unknown[]>("multi", {
            actions: actions.map((a) => ({ ...a, version: 6 })),
        });
        return replies.map((r) => {
            if (r === null || typeof r !== "object" || !("error" in r) || !("result" in r)) {
                throw new AnkiConnectError("not an AnkiConnect multi reply", "protocol");
            }
            const { result, error } = r;
            if (error !== null && error !== undefined) {
                throw new AnkiConnectError(
                    typeof error === "string" ? error : JSON.stringify(error),
                );
            }
            return result;
        });
    }
}

export type ConnectionStatus =
    "connected" | "not-running" | "not-ankiconnect" | "too-old" | { error: string };

export async function checkConnection(
    client: AnkiConnect,
): Promise<{ status: ConnectionStatus; profile?: string; version?: number }> {
    let version: number;
    try {
        version = await client.call<number>("version");
    } catch (e) {
        if (e instanceof AnkiConnectError) {
            // Something answered on the port but not as AnkiConnect (e.g. another program's 404).
            if (e.kind !== "anki") return { status: "not-ankiconnect" };
            return { status: { error: e.message } };
        }
        return { status: "not-running" };
    }
    if (typeof version !== "number") return { status: "not-ankiconnect" };
    if (version < MIN_ANKICONNECT_VERSION) return { status: "too-old", version };
    try {
        const profile = await client.call<string>("getActiveProfile");
        return { status: "connected", profile, version };
    } catch (e) {
        return { status: { error: e instanceof Error ? e.message : String(e) } };
    }
}
