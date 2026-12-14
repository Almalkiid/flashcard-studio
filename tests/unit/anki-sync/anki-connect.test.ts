import {
    AnkiConnect,
    AnkiConnectError,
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

describe("AnkiConnect", () => {
    it("throws AnkiConnectError with Anki's message", async () => {
        const fake = new FakeAnki();
        const client = new AnkiConnect(URL, fake.request);
        await expect(client.call("nope")).rejects.toThrow(AnkiConnectError);
        await expect(client.call("nope")).rejects.toThrow("unsupported action: nope");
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
