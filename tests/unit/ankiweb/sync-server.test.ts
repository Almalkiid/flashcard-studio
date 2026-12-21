/**
 * @jest-environment node
 *
 * Runs against a real Anki sync server, the one Anki ships (`python -m anki.syncserver`), when
 * ANKI_SYNC_SERVER (for example http://127.0.0.1:27701/) and ANKI_SYNC_LOGIN (user:password) are set.
 * The account must already hold a collection. Without them the tests are skipped.
 *
 * The suites share one account, so run them one at a time: `jest tests/unit/ankiweb --runInBand`.
 */
import { request as httpRequest } from "node:http";

import { AnkiWebClient, clientVersionString, type HttpPost } from "src/ankiweb/client";
import { openLocalCollection } from "src/ankiweb/local-collection";
import { loadSql } from "src/import-export/sql-loader";

const server = process.env.ANKI_SYNC_SERVER;
const login = process.env.ANKI_SYNC_LOGIN;
const run = server && login ? describe : describe.skip;

// The tests run in Node, outside Obsidian, where requestUrl does not exist
const nodePost: HttpPost = (url, headers, body) =>
    new Promise((resolve, reject) => {
        const request = httpRequest(url, { method: "POST", headers }, (reply) => {
            const chunks: Buffer[] = [];
            reply.on("data", (chunk: Buffer) => chunks.push(chunk));
            reply.on("end", () =>
                resolve({
                    status: reply.statusCode ?? 0,
                    headers: Object.fromEntries(
                        Object.entries(reply.headers).map(([k, v]) => [k, String(v)]),
                    ),
                    body: new Uint8Array(Buffer.concat(chunks)),
                }),
            );
        });
        request.on("error", reject);
        request.end(Buffer.from(body));
    });

run("against Anki's own sync server", () => {
    const [user, password] = (login ?? ":").split(":");
    const clientVersion = clientVersionString("test", "linux");

    it("refuses a wrong password", async () => {
        const client = new AnkiWebClient(nodePost, { clientVersion, endpoint: server });
        await expect(client.login(user, `${password}-wrong`)).rejects.toMatchObject({
            kind: "auth",
        });
    });

    it("signs in, reads the collection's state and downloads it", async () => {
        const client = new AnkiWebClient(nodePost, { clientVersion, endpoint: server });
        const auth = await client.login(user, password);
        expect(auth.hostKey).not.toBe("");

        // A second client with only the saved host key, as after a restart
        const again = new AnkiWebClient(nodePost, { clientVersion, ...auth });
        const meta = await again.meta();
        expect(meta.empty).toBe(false);

        const bytes = await again.download();
        const col = openLocalCollection(bytes, await loadSql());
        try {
            const summary = col.summary();
            expect(summary.schemaVersion).toBe(18);
            expect(summary.notes).toBeGreaterThan(0);
            expect(summary.cards).toBeGreaterThan(0);
            // The server moves its sequence number on when it hands out the collection
            expect(summary.usn).toBeGreaterThanOrEqual(meta.usn);
            // Queries that touch Anki's unicase columns work on the working copy
            expect(col.db.exec("SELECT name FROM decks ORDER BY name").length).toBe(1);
            col.markInSync();
            // The original schema comes back on export
            const restored = new (await loadSql()).Database(col.exportOriginal());
            const schema = restored.exec("SELECT sql FROM sqlite_master WHERE name = 'decks'");
            expect(String(schema[0].values[0][0]).toLowerCase()).toContain("collate unicase");
            restored.close();
        } finally {
            col.close();
        }
    });

    it("stops using a host key the server does not know", async () => {
        const client = new AnkiWebClient(nodePost, {
            clientVersion,
            endpoint: server,
            hostKey: "not-a-real-key",
        });
        await expect(client.meta()).rejects.toMatchObject({ kind: "auth" });
    });
});
