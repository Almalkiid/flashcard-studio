import { browser, expect } from "@wdio/globals";
import * as fs from "fs";
import * as http from "http";
import { after, before, describe, it } from "mocha";
import { AddressInfo } from "net";
import * as path from "path";
import { obsidianPage } from "wdio-obsidian-service";

import { FakeAnki } from "../../unit/anki-sync/fake-anki";
import { pluginId, setSettings, TAG, waitForPlugin } from "../card-syntax-helpers";
import { clickToggle, closeSettings, isMobile, openSettings, row } from "../settings-helpers";

// The two-way Anki sync against a fake AnkiConnect: the unit tests' in-memory fake, served over HTTP on a free port
// by this spec, so the plugin talks to it through Obsidian's requestUrl exactly as it would to Anki.

const NOTE = "Anki sync deck.md";
const DECK_TAG = "#syntax/biology";

/** Serves the fake on 127.0.0.1 on a free port: every POST goes to the fake as AnkiConnect would get it. */
function serve(fake: FakeAnki): Promise<{ server: http.Server; port: number }> {
    const server = http.createServer((request, response) => {
        let body = "";
        request.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
        request.on("end", () => {
            void fake
                .request({
                    url: `http://127.0.0.1${request.url ?? "/"}`,
                    method: "POST",
                    body,
                    throw: false,
                })
                .then((reply: { status: number; text: string }) => {
                    response.writeHead(reply.status, { "Content-Type": "application/json" });
                    response.end(reply.text);
                });
        });
    });
    return new Promise((resolve) =>
        server.listen(0, "127.0.0.1", () =>
            resolve({ server, port: (server.address() as AddressInfo).port }),
        ),
    );
}

function readNote(): string {
    return fs.readFileSync(path.join(obsidianPage.getVaultPath(), NOTE), "utf8");
}

/** Changes the note through Obsidian, as typing in it would, so the change is seen at once. */
async function editNote(from: string, to: string): Promise<void> {
    await browser.executeObsidian(
        async ({ app }, notePath, a, b) => {
            const file = app.vault.getFileByPath(notePath);
            if (file === null) throw new Error(`no note ${notePath}`);
            await app.vault.process(file, (text) => text.replace(a, b));
        },
        NOTE,
        from,
        to,
    );
}

async function syncNow(): Promise<void> {
    await browser.executeObsidianCommand(`${pluginId}:anki-sync-now`);
}

const noteByFront = (fake: FakeAnki, front: string) => {
    const note = [...fake.notes.values()].find((candidate) => candidate.fields.Front === front);
    if (note === undefined) throw new Error(`no Anki note with the front ${front}`);
    return note;
};

describe("Anki sync", function () {
    let fake: FakeAnki;
    let server: http.Server;
    let port: number;

    before(async function () {
        await waitForPlugin();
        fake = new FakeAnki();
        ({ server, port } = await serve(fake));
    });

    after(() => {
        if (!server.listening) return;
        server.closeAllConnections();
        server.close();
    });

    it("on the phone there is no status dot", async function () {
        if (!(await isMobile())) this.skip();
        expect(await browser.$(".fs-anki-sync-dot").isDisplayed()).toBe(false);
    });

    it("links a deck, pushes its cards, pulls an Anki edit, resolves a conflict and shows Anki closed", async function () {
        if (await isMobile()) this.skip();
        await obsidianPage.resetVault();
        // The service loads the plugin from outside the vault, so its folder there, where the sync keeps its state,
        // does not exist as it does in an installed plugin
        await browser.executeObsidian(async ({ app }, id) => {
            const dir = `${app.vault.configDir}/plugins/${id}`;
            if (!(await app.vault.adapter.exists(dir))) await app.vault.adapter.mkdir(dir);
        }, pluginId);
        await setSettings({
            flashcardTags: [TAG],
            ankiConnectUrl: `http://127.0.0.1:${port}`,
            ankiSyncEnabled: false,
            ankiLinkedDecks: [],
        });
        await obsidianPage.write(
            NOTE,
            [
                DECK_TAG,
                "",
                "What holds the genes in a cell?::The nucleus",
                "",
                "What carries the genetic code?::DNA",
                "",
            ].join("\n"),
        );
        await browser.waitUntil(
            () =>
                browser.executeObsidian(
                    ({ app }, notePath, tag) => {
                        const file = app.vault.getFileByPath(notePath);
                        const tags = file ? app.metadataCache.getFileCache(file)?.tags : undefined;
                        return (tags ?? []).some((cached) => cached.tag === tag);
                    },
                    NOTE,
                    DECK_TAG,
                ),
            { timeoutMsg: "Obsidian never indexed the deck tag of the note" },
        );
        await browser.executeObsidian(async ({ app }, id) => {
            const plugin = (
                app as unknown as {
                    plugins: {
                        plugins: Record<string, { dataManager: { sync(): Promise<void> } }>;
                    };
                }
            ).plugins.plugins[id];
            await plugin.dataManager.sync();
        }, pluginId);

        // 1. Turn sync on and link the #syntax/biology deck, in the settings
        await openSettings();
        await row("Sync with Anki").scrollIntoView();
        await clickToggle("Sync with Anki");
        const deckBox = browser.$('input[type="checkbox"][data-deck="syntax/biology"]');
        await deckBox.waitForClickable({ timeoutMsg: "the deck has no checkbox in the settings" });
        await deckBox.click();
        await closeSettings();

        // 2. The fake has the deck's notes
        await browser.waitUntil(() => fake.notes.size === 2, {
            timeout: 20000,
            timeoutMsg: "the fake never got the deck's 2 notes",
        });
        expect([...fake.notes.values()].map((note) => note.deck)).toEqual(["biology", "biology"]);
        await browser.waitUntil(() => (readNote().match(/<!--anki:/g) ?? []).length === 2, {
            timeoutMsg: "the cards never got their anki comments",
        });

        // 3–4. An edit in Anki comes into the card's line
        const code = noteByFront(fake, "What carries the genetic code?");
        code.fields.Back = "Deoxyribonucleic acid";
        code.mod = 1_000_000;
        await syncNow();
        await browser.waitUntil(
            () => readNote().includes("What carries the genetic code?::Deoxyribonucleic acid"),
            { timeoutMsg: `the Anki edit never reached the note:\n${readNote()}` },
        );

        // 5–6. Edited on both sides: one conflict; "Keep Anki" writes Anki's text. Moved to another deck in Anki:
        // moved back, and noted in the panel
        code.fields.Back = "A double helix";
        code.mod = 2_000_000;
        code.deck = "elsewhere";
        await editNote("Deoxyribonucleic acid", "Genetic material");
        await syncNow();
        const dot = browser.$(".fs-anki-sync-dot");
        await dot.waitForDisplayed({ timeoutMsg: "the status dot is not shown" });
        await dot.click();
        const conflicts = browser.$('.fs-anki-sync-panel [data-list="conflicts"]');
        await conflicts.waitForDisplayed({ timeoutMsg: "the panel lists no conflicts" });
        expect(await conflicts.$$(".fs-anki-sync-row")).toHaveLength(1);
        expect(await conflicts.$(".fs-anki-sync-obsidian").getText()).toContain("Genetic material");
        expect(await conflicts.$(".fs-anki-sync-anki").getText()).toContain("A double helix");
        const movedBack = browser.$('.fs-anki-sync-panel [data-list="moved-back"]');
        expect(await movedBack.$$(".fs-anki-sync-row")).toHaveLength(1);
        expect(code.deck).toBe("biology");

        await conflicts.$('.fs-anki-sync-row button[data-choice="keep-anki"]').click();
        // Nothing is written before the confirmation
        expect(readNote()).toContain("Genetic material");
        const confirm = browser.$(".fs-confirmation-modal-content button.mod-warning");
        await confirm.waitForClickable({ timeoutMsg: "Keep Anki asked for no confirmation" });
        await confirm.click();
        await browser.waitUntil(
            () => readNote().includes("What carries the genetic code?::A double helix"),
            { timeoutMsg: `Keep Anki did not write Anki's text:\n${readNote()}` },
        );
        await browser.$('.fs-anki-sync-panel [data-list="conflicts"]').waitForExist({
            reverse: true,
            timeoutMsg: "the conflict is still listed",
        });
        await browser.keys("Escape");

        // 7. With the fake stopped, the dot shows "Anki not open"
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await syncNow();
        await browser.waitUntil(async () => (await dot.getAttribute("data-look")) === "not-open", {
            timeoutMsg: "the dot never showed Anki as not open",
        });
        expect(await dot.getAttribute("aria-label")).toContain("Anki not open");
    });
});
