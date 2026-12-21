import { type App, type DataAdapter, requestUrl, type RequestUrlParam } from "obsidian";

import {
    adapterCopy,
    ANKIWEB_SECRET_ID,
    obsidianPost,
    secretAccount,
} from "src/ankiweb/obsidian-direct";

jest.mock("obsidian", () => ({
    ...jest.requireActual<object>("obsidian"),
    requestUrl: jest.fn(),
}));

describe("AnkiWeb in Obsidian", () => {
    test("a POST goes through requestUrl with the body as bytes; the reply's header names come in lower case", async () => {
        const request = requestUrl as unknown as jest.Mock<Promise<unknown>, [RequestUrlParam]>;
        request.mockResolvedValue({
            status: 308,
            headers: { Location: "https://sync2.ankiweb.net/" },
            arrayBuffer: new Uint8Array([7, 8]).buffer,
        });
        // A view into a larger buffer: only its own bytes are sent
        const body = new Uint8Array([0, 1, 2, 3]).subarray(1, 3);
        const reply = await obsidianPost(
            "https://sync.ankiweb.net/sync/meta",
            { "anki-sync": "{}" },
            body,
        );
        const [sent] = request.mock.calls[0];
        expect(sent).toMatchObject({
            method: "POST",
            throw: false,
            headers: { "anki-sync": "{}" },
        });
        expect([...new Uint8Array(sent.body as ArrayBuffer)]).toEqual([1, 2]);
        expect(reply).toEqual({
            status: 308,
            headers: { location: "https://sync2.ankiweb.net/" },
            body: new Uint8Array([7, 8]),
        });
    });

    test("the copy is one file per device, in a folder of its own made when first written", async () => {
        const files = new Map<string, ArrayBuffer>();
        const folders = new Set<string>();
        const adapter = {
            exists: (path: string) => Promise.resolve(files.has(path) || folders.has(path)),
            mkdir: (path: string) => Promise.resolve(void folders.add(path)),
            readBinary: (path: string) => Promise.resolve(files.get(path)),
            writeBinary: (path: string, data: ArrayBuffer) =>
                Promise.resolve(void files.set(path, data)),
            remove: (path: string) => Promise.resolve(void files.delete(path)),
        } as unknown as DataAdapter;
        const phone = adapterCopy(adapter, ".obsidian/plugins/fs", "phone/1");
        const laptop = adapterCopy(adapter, ".obsidian/plugins/fs", "laptop");
        expect(await phone.read()).toBeNull();
        await phone.write(new Uint8Array([9, 9, 9]).subarray(1));
        expect([...folders]).toEqual([".obsidian/plugins/fs/ankiweb"]);
        expect([...files.keys()]).toEqual([
            ".obsidian/plugins/fs/ankiweb/collection-phone_1.anki2",
        ]);
        expect(await phone.read()).toEqual(new Uint8Array([9, 9]));
        expect(await laptop.read()).toBeNull();
        await phone.remove();
        expect(await phone.read()).toBeNull();
        await phone.remove();
    });

    test("the sign-in is kept as a secret; a missing or broken secret is signed out", () => {
        const secrets = new Map<string, string>();
        const app = {
            secretStorage: {
                getSecret: (id: string) => secrets.get(id) ?? null,
                setSecret: (id: string, value: string): void => void secrets.set(id, value),
            },
        } as unknown as App;
        const storage = secretAccount(app);
        expect(storage.get()).toBeNull();
        const account = {
            username: "me@example.com",
            hostKey: "hk",
            endpoint: "https://sync.ankiweb.net/",
        };
        storage.set(account);
        expect(JSON.parse(secrets.get(ANKIWEB_SECRET_ID) ?? "")).toEqual(account);
        expect(storage.get()).toEqual(account);
        storage.set(null);
        expect(storage.get()).toBeNull();
        for (const broken of ["{", '{"username":"me"}', "[]"]) {
            secrets.set(ANKIWEB_SECRET_ID, broken);
            expect(storage.get()).toBeNull();
        }
    });
});
