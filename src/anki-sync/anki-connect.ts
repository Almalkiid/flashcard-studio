import { requestUrl } from "obsidian";

/** The oldest AnkiConnect API version the sync relies on (provisional). */
export const MIN_ANKICONNECT_VERSION = 6;

/** What the caller must supply to send a request: `requestUrl` in the plugin, a fake in tests. */
export type AnkiRequest = (p: {
    url: string;
    method: "POST";
    body: string;
    headers?: Record<string, string>;
    throw: false;
}) => Promise<{ status: number; text: string }>;

export const defaultAnkiRequest: AnkiRequest = (params) => requestUrl(params);

/** Anki answered, but with an error (or with something that is not an AnkiConnect reply). */
export type AnkiErrorKind = "http" | "protocol" | "anki";

export class AnkiConnectError extends Error {
    /**
     * @param type - For an `/api/v1` error, its `error.data.type` (`notFound`, `invalidState`, ...).
     */
    constructor(
        message: string,
        readonly kind: AnkiErrorKind = "anki",
        readonly type?: string,
    ) {
        super(message);
        this.name = "AnkiConnectError";
    }
}

/** The request never reached AnkiConnect: Anki is closed, or nothing answers on the port. */
export class AnkiUnreachableError extends Error {
    constructor(cause: unknown) {
        super(
            cause instanceof Error
                ? cause.message
                : typeof cause === "string"
                  ? cause
                  : JSON.stringify(cause),
        );
        this.name = "AnkiUnreachableError";
    }
}

/** The port answers, but has no `/api/v1` JSON-RPC (an AnkiConnect older than its API v1). */
export class AnkiRpcMissingError extends AnkiConnectError {
    constructor(status: number) {
        super(`HTTP ${status}: AnkiConnect has no /api/v1`, "protocol");
        this.name = "AnkiRpcMissingError";
    }
}

export class AnkiConnect {
    /** Set once `/api/v1` was found missing, so the rest of the session uses the classic actions. */
    rpcMissing = false;

    constructor(
        private readonly url: string,
        private readonly request: AnkiRequest = defaultAnkiRequest,
        private readonly apiKey?: () => string,
    ) {}

    /** Identifies the collection endpoint in the cloud operation journal. */
    get endpoint(): string {
        const url = new URL(this.url);
        if (url.username || url.password || url.search || url.hash)
            throw new AnkiConnectError(
                "Use an AnkiConnect address without credentials, query or fragment.",
            );
        return url.href.replace(/\/+$/, "");
    }

    /** Credentials are read immediately before each request, never written to sync state. */
    private key(): string | undefined {
        if (!this.apiKey) return undefined;
        const key = this.apiKey().trim();
        if (!key)
            throw new AnkiConnectError(
                "AnkiConnect API key is missing from Obsidian secret storage.",
            );
        const url = new URL(this.endpoint);
        if (
            url.protocol !== "https:" &&
            !(
                url.protocol === "http:" &&
                ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
            )
        )
            throw new AnkiConnectError("AnkiConnect API keys require HTTPS for remote endpoints.");
        if (/[\r\n]/.test(key)) throw new AnkiConnectError("Invalid AnkiConnect API key.");
        return key;
    }

    /** Do not let a server or transport echo credentials into a sync report. */
    private redact(message: string, key: string | undefined): string {
        return key ? message.split(key).join("[redacted]") : message;
    }

    /** Calls one AnkiConnect action; rejects with AnkiConnectError when the reply carries an error. */
    async call<T>(action: string, params: object = {}): Promise<T> {
        return this.callWithKey<T>(action, params, this.key());
    }

    /** Use the same secret snapshot for the batch envelope and every authenticated sub-action. */
    private async callWithKey<T>(
        action: string,
        params: object,
        key: string | undefined,
    ): Promise<T> {
        const res = await this.request({
            url: this.url,
            method: "POST",
            body: JSON.stringify({ action, version: 6, params, ...(key ? { key } : {}) }),
            throw: false,
        }).catch((error: unknown) => {
            throw new AnkiUnreachableError(
                key ? "Authenticated AnkiConnect request failed" : error,
            );
        });
        let reply: { result?: unknown; error?: unknown };
        try {
            reply = JSON.parse(res.text) as { result?: unknown; error?: unknown };
        } catch {
            throw new AnkiConnectError(
                `HTTP ${res.status}: ${this.redact(res.text, key).slice(0, 80)}`,
                "http",
            );
        }
        if (reply === null || typeof reply !== "object" || !("error" in reply)) {
            throw new AnkiConnectError(`HTTP ${res.status}: not an AnkiConnect reply`, "protocol");
        }
        if (reply.error !== null && reply.error !== undefined) {
            throw new AnkiConnectError(
                this.redact(
                    typeof reply.error === "string" ? reply.error : JSON.stringify(reply.error),
                    key,
                ),
            );
        }
        return reply.result as T;
    }

    /**
     * Calls one method of AnkiConnect's newer JSON-RPC API at `<address>/api/v1`. Rejects with AnkiRpcMissingError
     * when the reply is not JSON-RPC 2.0 (an older AnkiConnect answers 404) or the method is unknown (-32601), and
     * with AnkiConnectError carrying `error.data.type` for any other error.
     */
    async rpc<T>(method: string, params: object = {}): Promise<T> {
        const key = this.key();
        const res = await this.request({
            url: `${this.url.replace(/\/+$/, "")}/api/v1`,
            method: "POST",
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
            ...(key
                ? {
                      headers: {
                          Authorization: `Bearer ${key}`,
                          "Content-Type": "application/json",
                      },
                  }
                : {}),
            throw: false,
        }).catch((error: unknown) => {
            throw new AnkiUnreachableError(
                key ? "Authenticated AnkiConnect request failed" : error,
            );
        });
        // Without a key, such a reply keeps meaning "no usable /api/v1" (below), so classic actions still work.
        if (key && (res.status === 401 || res.status === 403))
            throw new AnkiConnectError("AnkiConnect rejected API v1 authentication or access.");
        let reply: {
            jsonrpc?: unknown;
            result?: unknown;
            error?: { code?: unknown; message?: unknown; data?: { type?: unknown } };
        } | null = null;
        try {
            reply = JSON.parse(res.text) as typeof reply;
        } catch {
            // not JSON: no /api/v1 here
        }
        if (reply === null || typeof reply !== "object" || reply.jsonrpc !== "2.0") {
            throw new AnkiRpcMissingError(res.status);
        }
        if (reply.error !== undefined && reply.error !== null) {
            if (reply.error.code === -32601) throw new AnkiRpcMissingError(res.status);
            const type = reply.error.data?.type;
            throw new AnkiConnectError(
                this.redact(
                    typeof reply.error.message === "string"
                        ? reply.error.message
                        : JSON.stringify(reply.error),
                    key,
                ),
                "anki",
                typeof type === "string" ? type : undefined,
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
        return (await this.multiEach(actions)).map((reply) => {
            if ("error" in reply) throw reply.error;
            return reply.result;
        });
    }

    /**
     * Runs several actions in one request, as `multi` does, and returns each action's own outcome: its result, or the
     * AnkiConnectError a call of that action alone would reject with (AnkiConnect answers every sub-action, a failed
     * one with its error, and goes on with the next). Rejects as `call` does when the request itself fails.
     */
    async multiEach(
        actions: { action: string; params?: object }[],
    ): Promise<({ result: unknown } | { error: AnkiConnectError })[]> {
        const key = this.key();
        // AnkiConnect authenticates each nested legacy request as well as the outer batch.
        const replies = await this.callWithKey<unknown[]>(
            "multi",
            { actions: actions.map((a) => ({ ...a, version: 6, ...(key ? { key } : {}) })) },
            key,
        );
        if (!Array.isArray(replies) || replies.length !== actions.length)
            throw new AnkiConnectError("not an AnkiConnect multi reply", "protocol");
        return replies.map((r) => {
            if (r === null || typeof r !== "object" || !("error" in r) || !("result" in r)) {
                throw new AnkiConnectError("not an AnkiConnect multi reply", "protocol");
            }
            const { result, error } = r;
            if (error !== null && error !== undefined) {
                return {
                    error: new AnkiConnectError(
                        this.redact(typeof error === "string" ? error : JSON.stringify(error), key),
                    ),
                };
            }
            return { result };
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
