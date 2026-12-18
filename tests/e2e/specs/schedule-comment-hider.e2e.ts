import { browser, expect } from "@wdio/globals";
import { beforeEach, describe, it } from "mocha";
import { obsidianPage } from "wdio-obsidian-service";

import {
    clickToggle,
    closeSettings,
    getSetting,
    isToggleOn,
    openSettings,
} from "../settings-helpers";

// Runs once per capability in wdio.conf.mts: desktop, and emulated mobile.
//
// Live Preview hides <!--SR:...--> comments, except on the line a cursor is on. The note itself never changes.

const NOTE = "Hider.md";
const SR_SAME = "<!--SR:!2030-01-01,3,250-->";
const SR_OWN = "<!--SR:!2030-02-02,4,260-->";
const TEXT = [
    "#flashcards",
    "",
    `Same line question::Same line answer ${SR_SAME}`,
    "",
    "Own line question",
    "?",
    "Own line answer",
    SR_OWN,
    "",
    "Last line",
].join("\n");
const LINE = { same: 2, ownComment: 7, last: 9 };

async function openNote(mode: "live" | "source"): Promise<void> {
    await browser.executeObsidian(
        async ({ app }, file, text, source) => {
            const existing = app.vault.getFileByPath(file);
            if (existing) await app.vault.modify(existing, text);
            else await app.vault.create(file, text);
            const leaf = app.workspace.getLeaf(false);
            await leaf.openFile(app.vault.getFileByPath(file)!);
            await leaf.setViewState({
                type: "markdown",
                state: { file, mode: "source", source },
            });
        },
        NOTE,
        TEXT,
        mode === "source",
    );
    await browser.$(".workspace-leaf.mod-active .cm-editor").waitForExist({
        timeoutMsg: "the note never opened in an editor",
    });
}

async function cursorOn(line: number): Promise<void> {
    await browser.executeObsidian(({ app }, n) => {
        const editor = app.workspace.activeEditor?.editor;
        if (!editor) throw new Error("no active editor");
        editor.focus();
        editor.setCursor({ line: n, ch: 0 });
    }, line);
}

function shown(): Promise<string> {
    return browser.execute(
        () => document.querySelector(".workspace-leaf.mod-active .cm-content")?.textContent ?? "",
    );
}

async function waitShown(has: string[], hasNot: string[], why: string): Promise<void> {
    await browser.waitUntil(
        async () => {
            const text = await shown();
            return has.every((s) => text.includes(s)) && hasNot.every((s) => !text.includes(s));
        },
        { timeoutMsg: `${why}: ${await shown()}` },
    );
}

async function noteText(): Promise<string> {
    return browser.executeObsidian(({ app }, file) => {
        const note = app.vault.getFileByPath(file);
        if (note === null) throw new Error("Missing note: " + file);
        return app.vault.read(note);
    }, NOTE);
}

describe("schedule comments while editing", function () {
    beforeEach(async function () {
        await obsidianPage.resetVault();
    });

    it("Live Preview hides both comments off the cursor line and shows the one on it", async function () {
        expect(await getSetting("hideScheduleCommentsWhileEditing")).toBe(true);
        await openNote("live");
        await cursorOn(LINE.last);
        await waitShown(["Same line answer", "Own line answer"], ["<!--SR"], "a comment was shown");

        await cursorOn(LINE.same);
        await waitShown([SR_SAME], [SR_OWN], "only the cursor line's comment should show");

        await cursorOn(LINE.ownComment);
        await waitShown([SR_OWN], [SR_SAME], "the comment on its own line should show");
        expect(await noteText()).toBe(TEXT);
    });

    it("Source mode shows every comment", async function () {
        await openNote("source");
        await cursorOn(LINE.last);
        await waitShown([SR_SAME, SR_OWN], [], "Source mode hid a comment");
    });

    it("the setting turns it off and on in an open note, without moving the cursor", async function () {
        await openNote("live");
        await cursorOn(LINE.last);
        await waitShown([], ["<!--SR"], "a comment was shown");

        await openSettings();
        expect(await isToggleOn("Hide schedule comments while editing")).toBe(true);
        await clickToggle("Hide schedule comments while editing");
        await browser.waitUntil(
            async () => (await getSetting("hideScheduleCommentsWhileEditing")) === false,
            { timeoutMsg: "the setting was not saved" },
        );
        await closeSettings();
        await waitShown([SR_SAME, SR_OWN], [], "turning it off did not show the comments");

        await openSettings();
        await clickToggle("Hide schedule comments while editing");
        await closeSettings();
        await waitShown([], ["<!--SR"], "turning it on again did not hide the comments");
        expect(await noteText()).toBe(TEXT);
    });
});
