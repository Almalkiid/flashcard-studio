import { decodeZstd, encodeZstdStored, isZstd } from "src/ankiweb/zstd-frame";

/**
 * A client for AnkiWeb's collection sync service, written for Flashcard Studio from the protocol's observable
 * behaviour (sync protocol version 11). It needs neither Anki nor AnkiConnect: Flashcard Studio itself talks to
 * AnkiWeb, on desktop and on phones.
 *
 * Every call is a POST to `<endpoint>sync/<method>`. The `anki-sync` header carries the protocol version, the host key
 * AnkiWeb issued at sign-in, the client's name and a key for this sync session. Bodies are zstd in both directions.
 */

export const DEFAULT_ENDPOINT = "https://sync.ankiweb.net/";
export const SYNC_VERSION = 11;
const SYNC_HEADER = "anki-sync";
const MAX_REDIRECTS = 3;
const SQLITE_MAGIC = "SQLite format 3\0";

export interface HttpReply {
    status: number;
    /** Header names in lower case. */
    headers: Record<string, string>;
    body: Uint8Array;
}

/** Sends one POST. Must not follow redirects itself where it can avoid it, so that a moved endpoint is noticed. */
export type HttpPost = (
    url: string,
    headers: Record<string, string>,
    body: Uint8Array,
) => Promise<HttpReply>;

export type AnkiWebErrorKind =
    /** The AnkiWeb ID or password was wrong, or the saved sign-in is no longer valid. */
    | "auth"
    /** AnkiWeb answered but refused, such as an unsupported client or a sync already in progress elsewhere. */
    | "refused"
    /** AnkiWeb could not be reached, or failed on its side. Trying again later may work. */
    | "unavailable"
    /** The reply was not what the protocol promises. */
    | "protocol";

export class AnkiWebError extends Error {
    constructor(
        readonly kind: AnkiWebErrorKind,
        message: string,
        readonly status?: number,
    ) {
        super(message);
        this.name = "AnkiWebError";
    }
}

/** What AnkiWeb says about the collection it holds. */
export interface ServerMeta {
    /** When the collection last changed, in milliseconds. */
    modified: number;
    /** When its schema last changed, in milliseconds. A change forces a one-way (full) sync. */
    schema: number;
    /** The server's update sequence number. */
    usn: number;
    /** The server's clock, in seconds. */
    serverTime: number;
    /** A message for the user, possibly empty. */
    message: string;
    /** True when AnkiWeb holds no cards. */
    empty: boolean;
    mediaUsn: number;
}

export type SyncStepMethod =
    | "start"
    | "applyGraves"
    | "applyChanges"
    | "chunk"
    | "applyChunk"
    | "sanityCheck2"
    | "finish"
    | "abort";

/** One entry of AnkiWeb's media change list: a file added or changed, or removed when `sha1` is empty. */
export interface MediaChange {
    name: string;
    usn: number;
    sha1: string;
}

export interface AnkiWebAuth {
    hostKey: string;
    endpoint: string;
}

export interface ClientOptions {
    /**
     * How the client names itself to AnkiWeb, as "flashcard-studio,<version>,<platform>". It says plainly that this
     * is not Anki.
     */
    clientVersion: string;
    endpoint?: string;
    hostKey?: string;
    /** Called when AnkiWeb moves this account to another endpoint, so that the new one can be saved. */
    onEndpointChange?: (endpoint: string) => void;
}

export function clientVersionString(pluginVersion: string, platform: string): string {
    const clean = (text: string) => text.replace(/[,\s]+/g, "-");
    return `flashcard-studio,${clean(pluginVersion)},${clean(platform)}`;
}

/** A random key that tells AnkiWeb which requests belong to one sync. */
function newSessionKey(): string {
    const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

function normalizeEndpoint(endpoint: string): string {
    return endpoint.endsWith("/") ? endpoint : `${endpoint}/`;
}

/**
 * Only an https endpoint is accepted from a redirect. Plain http is allowed only when the endpoint already was http,
 * which is a self-hosted server on a local network or in tests.
 */
function acceptRedirect(current: string, location: string): string | null {
    let target: URL;
    try {
        target = new URL(location, current);
    } catch {
        return null;
    }
    if (target.protocol === "https:") return normalizeEndpoint(target.origin + target.pathname);
    if (target.protocol === "http:" && new URL(current).protocol === "http:")
        return normalizeEndpoint(target.origin + target.pathname);
    return null;
}

// Made when first used: the module is loaded with the plugin, also where no request is ever sent
const encoder = { encode: (text: string) => new TextEncoder().encode(text) };
const decoder = { decode: (bytes: Uint8Array) => new TextDecoder().decode(bytes) };

export class AnkiWebClient {
    private endpointUrl: string;
    private hostKey: string;
    private readonly sessionKey = newSessionKey();

    constructor(
        private readonly post: HttpPost,
        private readonly options: ClientOptions,
    ) {
        this.endpointUrl = normalizeEndpoint(options.endpoint ?? DEFAULT_ENDPOINT);
        this.hostKey = options.hostKey ?? "";
    }

    get endpoint(): string {
        return this.endpointUrl;
    }

    /**
     * Signs in and returns the host key AnkiWeb issues for this account. The password is sent once, here, and is not
     * kept: only the host key needs saving.
     */
    async login(username: string, password: string): Promise<AnkiWebAuth> {
        this.hostKey = "";
        const reply = await this.callJson<{ key?: unknown }>("hostKey", {
            u: username,
            p: password,
        });
        if (typeof reply.key !== "string" || reply.key === "")
            throw new AnkiWebError("protocol", "AnkiWeb did not return a sign-in key.");
        this.hostKey = reply.key;
        return { hostKey: reply.key, endpoint: this.endpointUrl };
    }

    /** Asks AnkiWeb about the collection it holds. Refuses when AnkiWeb says this client should not continue. */
    async meta(): Promise<ServerMeta> {
        const raw = await this.callJson<Record<string, unknown>>("meta", {
            v: SYNC_VERSION,
            cv: this.options.clientVersion,
        });
        const number = (key: string): number => {
            const value = raw[key];
            if (typeof value !== "number" || !Number.isFinite(value))
                throw new AnkiWebError("protocol", `AnkiWeb's reply had no valid "${key}".`);
            return value;
        };
        const message = typeof raw.msg === "string" ? raw.msg : "";
        if (raw.cont === false)
            throw new AnkiWebError(
                "refused",
                message || "AnkiWeb refused to sync with this client.",
            );
        return {
            modified: number("mod"),
            schema: number("scm"),
            usn: number("usn"),
            serverTime: number("ts"),
            message,
            empty: raw.empty === true,
            mediaUsn: typeof raw.media_usn === "number" ? raw.media_usn : 0,
        };
    }

    /** Downloads the whole collection, as the bytes of its SQLite database. */
    async download(): Promise<Uint8Array> {
        const bytes = await this.call("download", encoder.encode("{}"));
        if (decoder.decode(bytes.subarray(0, SQLITE_MAGIC.length)) !== SQLITE_MAGIC)
            throw new AnkiWebError("protocol", "AnkiWeb's download was not a collection database.");
        return bytes;
    }

    /**
     * Calls one step of a normal sync (start, applyGraves, applyChanges, chunk, applyChunk, sanityCheck2, finish,
     * abort) with its JSON input, and returns the JSON reply. The steps share this client's session key, which is how
     * AnkiWeb knows they belong together.
     */
    syncStep<T>(method: SyncStepMethod, input: unknown): Promise<T> {
        return this.callJson<T>(method, input);
    }

    /** Starts a media sync: AnkiWeb's media usn. */
    async mediaBegin(): Promise<number> {
        const reply = await this.mediaJson<{ usn?: unknown }>("begin", {
            v: this.options.clientVersion,
        });
        if (typeof reply.usn !== "number")
            throw new AnkiWebError("protocol", "AnkiWeb's media reply had no usn.");
        return reply.usn;
    }

    /** The media changes after `lastUsn`, oldest first; empty when there are no more. */
    async mediaChanges(lastUsn: number): Promise<MediaChange[]> {
        const reply = await this.mediaJson<unknown>("mediaChanges", { lastUsn });
        if (!Array.isArray(reply))
            throw new AnkiWebError("protocol", "AnkiWeb's media change list was not a list.");
        return reply.map((entry) => {
            const [name, usn, sha1] = entry as [unknown, unknown, unknown];
            if (typeof name !== "string" || typeof usn !== "number" || typeof sha1 !== "string")
                throw new AnkiWebError("protocol", "AnkiWeb sent a malformed media change.");
            return { name, usn, sha1 };
        });
    }

    /** Downloads media files: the bytes of a zip archive, its `_meta` mapping entry names to file names. */
    mediaDownload(names: string[]): Promise<Uint8Array> {
        return this.call(
            "downloadFiles",
            encoder.encode(JSON.stringify({ files: names })),
            "msync/",
        );
    }

    /** Uploads a zip of media changes; returns how many entries AnkiWeb took and its media usn after them. */
    async mediaUpload(zip: Uint8Array): Promise<{ processed: number; usn: number }> {
        const reply = await this.mediaResult<unknown>("uploadChanges", zip);
        if (!Array.isArray(reply) || typeof reply[0] !== "number" || typeof reply[1] !== "number")
            throw new AnkiWebError("protocol", "AnkiWeb's reply to a media upload was malformed.");
        return { processed: reply[0], usn: reply[1] };
    }

    /** Compares the number of media files with AnkiWeb's: true when they agree. */
    async mediaSanity(local: number): Promise<boolean> {
        return (await this.mediaJson<unknown>("mediaSanity", { local })) === "OK";
    }

    private mediaJson<T>(method: string, input: unknown): Promise<T> {
        return this.mediaResult<T>(method, encoder.encode(JSON.stringify(input)));
    }

    /** Media replies wrap their data: `{data, err}`, with a message in `err` when the server refused. */
    private async mediaResult<T>(method: string, body: Uint8Array): Promise<T> {
        const bytes = await this.call(method, body, "msync/");
        let reply: { data?: T; err?: unknown };
        try {
            reply = JSON.parse(decoder.decode(bytes)) as typeof reply;
        } catch {
            throw new AnkiWebError("protocol", `AnkiWeb's reply to ${method} was not JSON.`);
        }
        if (typeof reply.err === "string" && reply.err !== "")
            throw new AnkiWebError("refused", `AnkiWeb refused ${method}: ${reply.err}`);
        if (!("data" in reply))
            throw new AnkiWebError("protocol", `AnkiWeb's reply to ${method} had no data.`);
        return reply.data;
    }

    private async callJson<T>(method: string, input: unknown): Promise<T> {
        const bytes = await this.call(method, encoder.encode(JSON.stringify(input)));
        try {
            return JSON.parse(decoder.decode(bytes)) as T;
        } catch {
            throw new AnkiWebError("protocol", `AnkiWeb's reply to ${method} was not JSON.`);
        }
    }

    private async call(method: string, body: Uint8Array, path = "sync/"): Promise<Uint8Array> {
        const payload = encodeZstdStored(body);
        for (let redirects = 0; ; redirects++) {
            const headers = {
                [SYNC_HEADER]: JSON.stringify({
                    v: SYNC_VERSION,
                    k: this.hostKey,
                    c: this.options.clientVersion,
                    s: this.sessionKey,
                }),
                "content-type": "application/octet-stream",
            };
            let reply: HttpReply;
            try {
                reply = await this.post(`${this.endpointUrl}${path}${method}`, headers, payload);
            } catch (error) {
                const detail = error instanceof Error ? error.message : String(error);
                throw new AnkiWebError("unavailable", `Could not reach AnkiWeb: ${detail}`);
            }
            if (reply.status === 308) {
                const moved = acceptRedirect(this.endpointUrl, reply.headers.location ?? "");
                if (moved === null || redirects >= MAX_REDIRECTS)
                    throw new AnkiWebError("protocol", "AnkiWeb sent an invalid redirect.", 308);
                this.endpointUrl = moved;
                this.options.onEndpointChange?.(moved);
                continue;
            }
            if (reply.status >= 200 && reply.status < 300) {
                try {
                    return await decodeZstd(reply.body);
                } catch {
                    throw new AnkiWebError(
                        "protocol",
                        `AnkiWeb's reply to ${method} could not be decoded.`,
                    );
                }
            }
            throw await this.failure(method, reply);
        }
    }

    private async failure(method: string, reply: HttpReply): Promise<AnkiWebError> {
        let text = "";
        try {
            text = decoder
                .decode(isZstd(reply.body) ? await decodeZstd(reply.body) : reply.body)
                .trim();
        } catch {
            // The text is only a detail
        }
        const detail = text ? ` (${text.slice(0, 200)})` : "";
        if (reply.status === 403)
            return new AnkiWebError(
                "auth",
                method === "hostKey"
                    ? "AnkiWeb did not accept that AnkiWeb ID and password."
                    : "AnkiWeb no longer accepts this sign-in. Sign in to AnkiWeb again.",
                403,
            );
        if ((reply.status >= 500 && reply.status !== 501) || reply.status === 0)
            return new AnkiWebError(
                "unavailable",
                `AnkiWeb is not available right now (HTTP ${reply.status})${detail}.`,
                reply.status,
            );
        return new AnkiWebError(
            "refused",
            `AnkiWeb refused ${method} (HTTP ${reply.status})${detail}.`,
            reply.status,
        );
    }
}
