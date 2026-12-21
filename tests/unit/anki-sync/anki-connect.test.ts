import {
    AnkiConnect,
    AnkiConnectError,
    AnkiRpcMissingError,
    checkConnection,
    MIN_ANKICONNECT_VERSION,
} from "src/anki-sync/anki-connect";

import { FakeAnki } from "./fake-anki";

const URL = "http://127.0.0.1:8765";

describe("checkConnection", () => {
    it("is not-running when the request throws", async () => {
        const client = new AnkiConnect(URL, async () => {
            throw new Error("ECONNREFUSED");
        });
        expect((await checkConnection(client)).status).toBe("not-running");
    });

    it("is not-ankiconnect for another program's 404 on the port", async () => {
        const client = new AnkiConnect(URL, async () => ({
            status: 404,
            text: "404 page not found",
        }));
        expect((await checkConnection(client)).status).toBe("not-ankiconnect");
    });

    it("is too-old for version 5", async () => {
        const fake = new FakeAnki();
        fake.version = 5;
        const r = await checkConnection(new AnkiConnect(URL, fake.request));
        expect(r).toEqual({ status: "too-old", version: 5 });
    });

    it("is connected with the profile", async () => {
        const fake = new FakeAnki();
        fake.profile = "Ed";
        const r = await checkConnection(new AnkiConnect(URL, fake.request));
        expect(r).toEqual({ status: "connected", profile: "Ed", version: MIN_ANKICONNECT_VERSION });
    });
});

describe("checkConnection error kinds", () => {
    it("reports an Anki error that starts with HTTP as an error, not not-ankiconnect", async () => {
        const fake = new FakeAnki();
        fake.on("version", () => {
            throw new Error("HTTP proxy refused");
        });
        const r = await checkConnection(new AnkiConnect(URL, fake.request));
        expect(r.status).toEqual({ error: "HTTP proxy refused" });
    });
});

describe("AnkiConnect", () => {
    it("throws AnkiConnectError with Anki's message", async () => {
        const fake = new FakeAnki();
        const client = new AnkiConnect(URL, fake.request);
        await expect(client.call("nope")).rejects.toThrow(AnkiConnectError);
        await expect(client.call("nope")).rejects.toThrow("unsupported action: nope");
    });

    it("multi sends version 6 on each sub-action and throws on a sub-action error", async () => {
        const fake = new FakeAnki();
        const bodies: string[] = [];
        const client = new AnkiConnect(URL, async (p) => {
            bodies.push(p.body);
            return fake.request(p);
        });
        await client.multi([{ action: "version" }]);
        const sent = JSON.parse(bodies[0]) as { params: { actions: { version: number }[] } };
        expect(sent.params.actions[0].version).toBe(6);
        await expect(client.multi([{ action: "version" }, { action: "nope" }])).rejects.toThrow(
            "unsupported action: nope",
        );
    });

    it("sends version 6 and params, and multi runs several actions", async () => {
        const fake = new FakeAnki();
        const seen: string[] = [];
        const client = new AnkiConnect(URL, async (p) => {
            seen.push(p.body);
            return fake.request(p);
        });
        expect(await client.multi([{ action: "version" }, { action: "getActiveProfile" }])).toEqual(
            [6, "User 1"],
        );
        expect(JSON.parse(seen[0])).toMatchObject({ action: "multi", version: 6 });
    });
});

describe("authenticated AnkiConnect endpoint", () => {
    test("a secret is sent only in the legacy envelope or RPC Authorization header", async () => {
        const request = jest.fn(async () => ({
            status: 200,
            text: '{"result":6,"error":null,"jsonrpc":"2.0"}',
        }));
        const client = new AnkiConnect("https://anki.example", request, () => "secret");
        await client.call("version");
        await client.rpc("collection.get");
        const [legacy, rpc] = request.mock.calls as unknown as [
            { body: string }[],
            { body: string; headers: Record<string, string> }[],
        ];
        expect(JSON.parse(legacy[0].body)).toMatchObject({ key: "secret" });
        expect(rpc[0].body).not.toContain("secret");
        expect(rpc[0].headers.Authorization).toBe("Bearer secret");
    });

    test("legacy multi authenticates the outer request and every sub-action with one key snapshot", async () => {
        const key = jest.fn(() => "secret");
        const request = jest.fn(async (p: { body: string }) => {
            const sent = JSON.parse(p.body) as {
                key?: string;
                params: { actions: { key?: string; version?: number }[] };
            };
            expect(sent.key).toBe("secret");
            expect(sent.params.actions).toEqual([
                { action: "version", version: 6, key: "secret" },
                { action: "getActiveProfile", version: 6, key: "secret" },
            ]);
            return {
                status: 200,
                text: '{"result":[{"result":6,"error":null},{"result":"User 1","error":null}],"error":null}',
            };
        });
        const client = new AnkiConnect("https://anki.example", request, key);
        expect(await client.multi([{ action: "version" }, { action: "getActiveProfile" }])).toEqual(
            [6, "User 1"],
        );
        expect(key).toHaveBeenCalledTimes(1);
    });

    test.each([401, 403])(
        "API v1 HTTP %d means access was refused, not a missing API",
        async (status) => {
            const client = new AnkiConnect(
                URL,
                async () => ({ status, text: "" }),
                () => "secret",
            );
            await expect(client.rpc("collection.get")).rejects.toThrow(
                "AnkiConnect rejected API v1 authentication or access.",
            );
        },
    );

    test.each([401, 403])(
        "API v1 HTTP %d without a key still means no usable API v1, so classic actions are used",
        async (status) => {
            const client = new AnkiConnect(URL, async () => ({ status, text: "" }));
            await expect(client.rpc("collection.get")).rejects.toBeInstanceOf(AnkiRpcMissingError);
        },
    );

    test.each([
        "http://anki.example",
        "https://user:password@anki.example",
        "https://anki.example?token=abc",
    ])("rejects insecure or ambiguous endpoint %s before sending", async (url) => {
        const request = jest.fn();
        const client = new AnkiConnect(url, request, () => "secret");
        await expect(client.call("version")).rejects.toThrow();
        expect(request).not.toHaveBeenCalled();
    });

    test("a configured missing secret cannot silently become an unauthenticated request", async () => {
        const request = jest.fn();
        await expect(new AnkiConnect(URL, request, () => "").call("version")).rejects.toThrow(
            /missing/,
        );
        expect(request).not.toHaveBeenCalled();
    });

    test("credential reflected in server error is redacted", async () => {
        const client = new AnkiConnect(
            URL,
            async () => ({ status: 200, text: '{"result":null,"error":"rejected secret"}' }),
            () => "secret",
        );
        await expect(client.call("version")).rejects.toThrow("rejected [redacted]");
    });
});
