import { browser, expect } from "@wdio/globals";
import { describe, it } from "mocha";

import {
    answerEasy,
    pluginId,
    readNote,
    setSettings,
    showAnswer,
    TAG,
    useNote,
    waitForPlugin,
} from "../card-syntax-helpers";

// A disposable vault per platform. The command must use the same limited queue as Home.
describe("Smart study", function () {
    it("leaving a two-card plan early changes only the answered card", async function () {
        await waitForPlugin();
        await setSettings({
            flashcardTags: [TAG],
            reviewLook: "studio",
            dailyLimitsEnabled: true,
            reviewsPerDay: 2,
            desktopLayout: false,
            openViewInNewTab: false,
        });
        const card = (id: string, year: number) =>
            `Question ${id}::Answer ${id} <!--SR:!fsrs,${year}-01-01T09:00:00.000Z,10,12.5,5.1,2,4,0,0,2019-12-20T09:00:00.000Z,id=${id}-->`;
        const due = ["aaa111", "bbb222", "ccc333"].map((id) => card(id, 2020));
        const later = card("ddd444", 2099);
        await useNote([TAG, "# Recall", ...due, later, ""].join("\n\n"));
        const before = readNote();
        await browser.executeObsidianCommand(`${pluginId}:smart-study`);
        const summary = browser.$(".fs-smart-modal .fs-smart-summary");
        await summary.waitForDisplayed();
        expect(await summary.getText()).toContain("2 due");
        expect(readNote()).toBe(before);
        const start = summary.$("button.mod-cta");
        await start.scrollIntoView({ block: "center" });
        await start.waitForClickable();
        await start.click();
        const { front } = await showAnswer();
        const answered = due.find((line) => front.includes(line.split("::")[0]));
        expect(answered).toBeDefined();
        await answerEasy();
        await browser.waitUntil(() => readNote() !== before, {
            timeoutMsg: "the scheduled answer was not saved",
        });
        await browser.$(".fs-view .fs-card-container .fs-show-answer-button").waitForDisplayed();
        await browser.keys("Escape");
        await browser.$(".fs-view .fs-card-container").waitForDisplayed({ reverse: true });
        const after = readNote();
        for (const untouched of [...due, later].filter((line) => line !== answered)) {
            expect(after).toContain(untouched);
        }
    });
});
