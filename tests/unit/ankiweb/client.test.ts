/**
 * @jest-environment node
 */
import { decompress } from "fzstd";

import {
    AnkiWebClient,
    AnkiWebError,
    clientVersionString,
    type HttpPost,
    type HttpReply,
} from "src/ankiweb/client";
import { encodeZstdStored } from "src/ankiweb/zstd-frame";

const VERSION = clientVersionString("0.32.0", "linux");
const json = (value: unknown, status = 200): HttpReply => ({
    status,
    headers: {},
    body: encodeZstdStored(new TextEncoder().encode(JSON.stringify(value))),
});

interface Sent {
    url: string;
    header: { v: number; k: string; c: string; s: string };
    body: unknown;
}

function fakeServer(answer: (sent: Sent) => HttpReply): { post: HttpPost; sent: Sent[] } {
    const sent: Sent[] = [];
    const post: HttpPost = (url, headers, body) => {
        const decoded = new TextDecoder().decode(decompress(body));
        const entry = {
            url,
            header: JSON.parse(headers["anki-sync"]) as Sent["header"],
            body: JSON.parse(decoded) as unknown,
        };
        sent.push(entry);
        return Promise.resolve(answer(entry));
    };
    return { post, sent };
}

describe("zstd stored frames", () => {
    it.each([0, 1, 1000, 128 * 1024, 128 * 1024 + 1, 400_000])("round-trip %i bytes", (size) => {
        const data = Uint8Array.from({ length: size }, (_, i) => (i * 31) % 251);
        expect(decompress(encodeZstdStored(data))).toEqual(data);
    });
});

describe("AnkiWebClient", () => {
    it("names itself as Flashcard Studio, not Anki", () => {
        expect(VERSION).toBe("flashcard-studio,0.32.0,linux");
        expect(clientVersionString("1.0 beta", "ios, phone")).toBe(
            "flashcard-studio,1.0-beta,ios-phone",
        );
    });

    it("signs in, then sends the host key with every call", async () => {
        const { post, sent } = fakeServer((entry) =>
            entry.url.endsWith("hostKey")
                ? json({ key: "hk1" })
                : json({
                      mod: 5,
                      scm: 4,
                      usn: 3,
                      ts: 2,
                      msg: "",
                      cont: true,
                      hostNum: 0,
                      empty: false,
                  }),
        );
        const client = new AnkiWebClient(post, { clientVersion: VERSION });
        expect(await client.login("me@example.com", "secret")).toEqual({
            hostKey: "hk1",
            endpoint: "https://sync.ankiweb.net/",
        });
        const meta = await client.meta();
        expect(meta).toMatchObject({ modified: 5, schema: 4, usn: 3, serverTime: 2, empty: false });
        expect(sent[0].url).toBe("https://sync.ankiweb.net/sync/hostKey");
        expect(sent[0].header.k).toBe("");
        expect(sent[0].body).toEqual({ u: "me@example.com", p: "secret" });
        expect(sent[1].header).toMatchObject({ v: 11, k: "hk1", c: VERSION });
        expect(sent[1].body).toEqual({ v: 11, cv: VERSION });
        // One session key for the whole sync
        expect(sent[1].header.s).toBe(sent[0].header.s);
        expect(sent[0].header.s).toMatch(/^[A-Za-z0-9]{8}$/);
    });

    it("reports a wrong password as a sign-in problem", async () => {
        const { post } = fakeServer(() => ({ status: 403, headers: {}, body: new Uint8Array() }));
        const client = new AnkiWebClient(post, { clientVersion: VERSION });
        await expect(client.login("a", "b")).rejects.toMatchObject({ kind: "auth", status: 403 });
    });

    it("stops when AnkiWeb says not to continue, with AnkiWeb's message", async () => {
        const { post } = fakeServer(() =>
            json({ mod: 1, scm: 1, usn: 1, ts: 1, msg: "Please update.", cont: false, hostNum: 0 }),
        );
        const client = new AnkiWebClient(post, { clientVersion: VERSION, hostKey: "k" });
        await expect(client.meta()).rejects.toEqual(new AnkiWebError("refused", "Please update."));
    });

    it("follows a moved endpoint and reports it", async () => {
        const moved: string[] = [];
        const { post, sent } = fakeServer((entry) =>
            entry.url.startsWith("https://sync.ankiweb.net/")
                ? {
                      status: 308,
                      headers: { location: "https://sync2.ankiweb.net/" },
                      body: new Uint8Array(),
                  }
                : json({ mod: 1, scm: 1, usn: 0, ts: 1, msg: "", cont: true, hostNum: 0 }),
        );
        const client = new AnkiWebClient(post, {
            clientVersion: VERSION,
            hostKey: "k",
            onEndpointChange: (endpoint) => moved.push(endpoint),
        });
        await client.meta();
        expect(sent.map((entry) => entry.url)).toEqual([
            "https://sync.ankiweb.net/sync/meta",
            "https://sync2.ankiweb.net/sync/meta",
        ]);
        expect(moved).toEqual(["https://sync2.ankiweb.net/"]);
        expect(client.endpoint).toBe("https://sync2.ankiweb.net/");
    });

    it("refuses a redirect from https to plain http", async () => {
        const { post } = fakeServer(() => ({
            status: 308,
            headers: { location: "http://evil.example/" },
            body: new Uint8Array(),
        }));
        const client = new AnkiWebClient(post, { clientVersion: VERSION, hostKey: "k" });
        await expect(client.meta()).rejects.toMatchObject({ kind: "protocol" });
    });

    it("tells server failures and network failures apart from refusals", async () => {
        const down = new AnkiWebClient(() => Promise.reject(new Error("offline")), {
            clientVersion: VERSION,
        });
        await expect(down.meta()).rejects.toMatchObject({ kind: "unavailable" });
        const failing = new AnkiWebClient(
            () => Promise.resolve({ status: 502, headers: {}, body: new Uint8Array() }),
            { clientVersion: VERSION },
        );
        await expect(failing.meta()).rejects.toMatchObject({ kind: "unavailable", status: 502 });
        const conflict = new AnkiWebClient(
            () =>
                Promise.resolve({
                    status: 409,
                    headers: {},
                    body: new TextEncoder().encode("sync in progress"),
                }),
            { clientVersion: VERSION },
        );
        await expect(conflict.meta()).rejects.toMatchObject({
            kind: "refused",
            message: expect.stringContaining("sync in progress") as string,
        });
    });

    it("rejects a download that is not a collection", async () => {
        const { post } = fakeServer(() => json({ not: "sqlite" }));
        const client = new AnkiWebClient(post, { clientVersion: VERSION, hostKey: "k" });
        await expect(client.download()).rejects.toMatchObject({ kind: "protocol" });
    });
});
