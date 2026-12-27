import { browser, expect } from "@wdio/globals";
import { afterEach, before, beforeEach, describe, it } from "mocha";

import {
    answerEasy,
    NOTE,
    openReview,
    readNote,
    SCHEDULE,
    setSettings,
    showAnswer,
    TAG,
    useNote,
    waitForPlugin,
} from "../card-syntax-helpers";

// Clozes in a flashcards code block (issue #104): hidden and coloured in a review, and without their syntax in the note.
// Runs once per capability in wdio.conf.mts: desktop, and emulated mobile.

const BLOCK = [
    "```flashcards python",
    '{{c1::print}}("Hello World")',
    "",
    "if x == 1 or y == 2:",
    "    return {{c2::None::nothing}}",
    "```",
].join("\n");
const ORDINARY = ["```python", '{{c1::input}}("ignored")', "```"].join("\n");
const TEXT = [TAG, "", BLOCK, "", ORDINARY, ""].join("\n");

const CARD = ".fs-view .fs-card-container .fs-content";

/** The code drawn in an element: its text, its clozes and whether Prism coloured it. */
async function code(root: string) {
    return browser.execute((selector) => {
        const all = Array.from(document.querySelectorAll<HTMLElement>(`${selector} pre > code`));
        return all.map((el) => ({
            text: el.textContent ?? "",
            clozes: Array.from(el.querySelectorAll(".fs-cloze-accent"), (c) => c.textContent),
            coloured: el.querySelector(".token.string, .token.keyword") !== null,
            html: el.innerHTML,
        }));
    }, root);
}

async function openNote(mode: "preview" | "source"): Promise<void> {
    await browser.executeObsidian(
        async ({ app }, path, state) => {
            const file = app.vault.getFileByPath(path);
            if (file === null) throw new Error("no note");
            const leaf = app.workspace.getLeaf(false);
            await leaf.openFile(file, { state: { mode: state, source: false } });
        },
        NOTE,
        mode,
    );
}

describe("clozes in a flashcards code block", function () {
    before(waitForPlugin);

    beforeEach(async function () {
        await setSettings({
            dailyLimitsEnabled: false,
            flashcardCardOrder: "NewFirstSequential",
            burySiblingCards: false,
            flashcardTags: [TAG],
            learnAheadMinutes: 0,
            typeAnswers: false,
            convertClozePatternsToInputs: false,
        });
        await useNote(TEXT);
    });

    afterEach(async function () {
        await browser.keys("Escape");
        await browser.pause(300);
    });

    it("hides the answer in coloured code, shows it, and writes only the schedule comment", async function () {
        await openReview();
        await browser.$(`${CARD} pre > code`).waitForExist();
        const [front, ...others] = await code(CARD);
        expect(others).toEqual([]);
        expect(front.text).toBe('[...]("Hello World")\n\nif x == 1 or y == 2:\n    return None');
        expect(front.clozes).toEqual(["[...]"]);
        expect(front.coloured).toBe(true);
        const whole = await browser.$(CARD).getHTML({ includeSelectorTag: true });
        expect(whole).not.toContain("print");
        await browser.saveScreenshot(".e2e-artifacts/code-cloze-front.png");

        await showAnswer();
        const [back] = await code(CARD);
        expect(back.text.startsWith('print("Hello World")')).toBe(true);
        expect(back.clozes).toEqual(["print"]);
        await browser.saveScreenshot(".e2e-artifacts/code-cloze-back.png");
        await answerEasy();

        await browser.waitUntil(async () => (await code(CARD))[0]?.text.includes("[nothing]"), {
            timeoutMsg: "second card not shown",
        });
        expect((await code(CARD))[0].text).not.toContain("None");
        await showAnswer();
        await answerEasy();
        await browser.waitUntil(() => (readNote().match(/!fsrs,\d{4}-/g) ?? []).length === 2, {
            timeoutMsg: "the two schedules were not written",
        });

        const note = readNote();
        const comment = new RegExp(`\n${SCHEDULE}`).exec(note)?.[0] ?? "no comment";
        expect(note.replace(comment, "")).toBe(TEXT);
        expect(note).toContain("```" + comment);
    });

    it("takes a typed answer in the code", async function () {
        await setSettings({ convertClozePatternsToInputs: true });
        await openReview();
        const input = browser.$(`${CARD} pre input.cloze-input`);
        await input.waitForExist();
        expect((await code(CARD))[0].text.startsWith('("Hello')).toBe(true);
        await input.setValue("prind");
        await showAnswer();
        await expect(browser.$(`${CARD} pre .cloze-answer-incorrect`)).toHaveText("prind");
        await expect(browser.$(`${CARD} pre .cloze-answer-wrong`)).toHaveText("print");
    });

    for (const mode of ["preview", "source"] as const) {
        it(`draws the block without cloze syntax in the note (${mode})`, async function () {
            await openNote(mode);
            const block = ".workspace-leaf.mod-active .block-language-flashcards";
            await browser.$(`${block} pre > code`).waitForExist();
            const [drawn] = await code(block);
            expect(drawn.text).toBe(
                'print("Hello World")\n\nif x == 1 or y == 2:\n    return None',
            );
            expect(drawn.coloured).toBe(true);
            await browser.saveScreenshot(`.e2e-artifacts/code-cloze-note-${mode}.png`);
            // The ordinary block is Obsidian's own, cloze syntax and all
            const page = await browser.$(".workspace-leaf.mod-active .view-content").getText();
            expect(page).toContain("{{c1::input}}");
            expect(readNote()).toBe(TEXT);
        });
    }
});
