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

/** The code that is shown in an element: its text, its clozes and whether Prism coloured it. */
async function code(root: string) {
    return browser.execute((selector) => {
        // An earlier review can still be in the page, hidden, while it closes: only what is shown counts
        const all = Array.from(
            document.querySelectorAll<HTMLElement>(`${selector} pre > code`),
        ).filter((el) => el.offsetParent !== null);
        return all.map((el) => ({
            text: el.textContent ?? "",
            clozes: Array.from(el.querySelectorAll(".fs-cloze-accent"), (c) => c.textContent),
            coloured: el.querySelector(".token.string, .token.keyword") !== null,
            html: el.innerHTML,
        }));
    }, root);
}

/** The element of the active card that a selector finds: the one that is shown, not one of a review that is closing. */
async function shown(selector: string) {
    await browser.waitUntil(
        async () => (await browser.$$(selector).filter((el) => el.isDisplayed())).length > 0,
        { timeoutMsg: `nothing shown for ${selector}` },
    );
    const [first] = await browser.$$(selector).filter((el) => el.isDisplayed());
    return first;
}

/** Closes the review and waits until it is out of the page, so that the next test has only its own. */
async function closeReview(): Promise<void> {
    await browser.waitUntil(
        async () => {
            if (!(await browser.$(".fs-view").isExisting())) return true;
            await browser.keys("Escape");
            return false;
        },
        { interval: 400, timeoutMsg: "the review did not close" },
    );
}

/** The note once an answer is in it. A read while Obsidian writes the file can be empty, so what is waited for is in it. */
async function noteOnceWritten(isWritten: (note: string) => boolean): Promise<string> {
    let note = "";
    await browser.waitUntil(
        async () => {
            note = await readNote();
            return isWritten(note);
        },
        { timeoutMsg: "the answer was not written" },
    );
    return note;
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

    afterEach(closeReview);

    it("hides the answer in coloured code, shows it, and writes only the schedule comment", async function () {
        await openReview();
        await shown(`${CARD} pre > code`);
        const [front, ...others] = await code(CARD);
        expect(others).toEqual([]);
        expect(front.text).toBe('[...]("Hello World")\n\nif x == 1 or y == 2:\n    return None');
        expect(front.clozes).toEqual(["[...]"]);
        expect(front.coloured).toBe(true);
        const whole = await (await shown(CARD)).getHTML({ includeSelectorTag: true });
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
        const input = await shown(`${CARD} pre input.cloze-input`);
        expect((await code(CARD))[0].text.startsWith('("Hello')).toBe(true);
        await input.setValue("prind");
        await showAnswer();
        const wrong = await shown(`${CARD} pre .cloze-answer-incorrect`);
        expect(await wrong.getText()).toBe("prind");
        const right = await shown(`${CARD} pre .cloze-answer-wrong`);
        expect(await right.getText()).toBe("print");
    });

    it("asks a lone c2 with its answer hidden, and writes it in the second place", async function () {
        const text = [TAG, "", "```flashcards python", "{{c2::APPLE_SECRET}}(1)", "```", ""].join(
            "\n",
        );
        await useNote(text);
        await openReview();
        await shown(`${CARD} pre > code`);
        const [front] = await code(CARD);
        expect(front.text).toBe("[...](1)");
        expect(front.html).not.toContain("APPLE_SECRET");
        const { withBack } = await showAnswer();
        expect(withBack).toContain("APPLE_SECRET(1)");
        await answerEasy();
        await browser.waitUntil(() => /!fsrs,\d{4}-/.test(readNote()), {
            timeoutMsg: "no schedule was written",
        });
        const note = readNote();
        expect(note).toMatch(/<!--SR:!fsrs,-,[^!]*!fsrs,\d{4}-[^!]*,id=\w+-->\n$/);
        expect(note.replace(new RegExp(`${SCHEDULE}\n`), "")).toBe(text);
    });

    it("keeps a reviewed cloze cut from inside an indented outer block, and its schedule", async function () {
        const parts = [
            [TAG, "", " ````markdown", "", "Keep ==ORIGINAL==."].join("\n"),
            ["```flashcards python", "{{c1::EXAMPLE}}()", "```", " ````"].join("\n"),
        ].join("\n");
        await useNote(`${parts}\n<!--SR:!2023-01-02,17,260,id=orig01-->\n`);
        await openReview();
        const front = await (await shown(CARD)).getText();
        expect(front).not.toContain("ORIGINAL");
        expect(front).toContain("EXAMPLE");
        await showAnswer();
        expect(await (await shown(CARD)).getText()).toContain("ORIGINAL");
        await answerEasy();
        const after = await noteOnceWritten(
            (note) => note.includes("id=orig01") && !note.includes("!2023-01-02"),
        );
        expect(after.replace(/\n<!--SR:.*-->\n$/, "")).toBe(parts);
        expect(after.match(/<!--SR:/g)).toHaveLength(1);
        expect(after).toContain("id=orig01");
    });

    for (const second of ["c1", "c2"]) {
        it(`answers a reviewed block, then the one with ${second} right under its comment`, async function () {
            const first = ["```flashcards python", "{{c1::ALPHA}}()", "```"].join("\n");
            const next = ["~~~flashcards js", `{{${second}::BETA}}()`, "~~~"].join("\n");
            const history = "<!--SR:!2023-01-02,17,260,id=orig01-->";
            await useNote(`${TAG}\n\n${first}\n${history}\n${next}\n`);
            // The order of a due and a new card is the review's: each has to come once, with its answer hidden
            const answered: string[] = [];
            let before = await readNote();
            for (let turn = 0; turn < 2; turn++) {
                await openReview();
                await shown(`${CARD} pre > code`);
                expect((await code(CARD)).map(({ text }) => text)).toEqual(["[...]()"]);
                await showAnswer();
                answered.push(...(await code(CARD)).map(({ text }) => text));
                await answerEasy();
                const last = before;
                before = await noteOnceWritten((note) => note !== last && note.includes(second));
                await closeReview();
            }
            expect(answered.sort()).toEqual(["ALPHA()", "BETA()"]);
            expect(before.replace(/<!--SR:.*-->/g, "SR")).toBe(
                `${TAG}\n\n${first}\nSR\n${next}\nSR\n`,
            );
            const [ofFirst, ofNext] = before.match(/<!--SR:.*-->/g) ?? [];
            expect(ofFirst).toContain("id=orig01");
            expect(ofFirst).not.toContain("!2023-01-02");
            expect(ofNext).not.toContain("id=orig01");
        });
    }

    it("saves nothing, and says so, where a schedule would go to another card", async function () {
        const note = [
            `${TAG}\n`,
            "```flashcards\n==ALPHA==\n```",
            "<!--SR:!2023-01-02,17,260,id=orig01-->",
            "Keep ==PROSE==.\n",
        ].join("\n");
        await useNote(note);
        await openReview();
        await showAnswer();
        await answerEasy();
        await browser.waitUntil(
            async () => {
                const texts = await browser.$$(".notice").map((el) => el.getText());
                return texts.some((text) => text.includes("blank line above and below"));
            },
            { timeoutMsg: "no notice" },
        );
        expect(await readNote()).toBe(note);
    });

    it("asks a block after an ordinary block that is closed by an indented fence", async function () {
        const parts = [
            [TAG, "", "```js", "code()", "  ```"].join("\n"),
            ["```flashcards python", "{{c1::SECRET}}()", "```"].join("\n"),
        ].join("\n");
        await useNote(`${parts}\n`);
        await openReview();
        await shown(`${CARD} pre > code`);
        const shownCode = (await code(CARD)).map(({ text }) => text).join("\n");
        expect(shownCode).toContain("[...]()");
        expect(shownCode).not.toContain("SECRET");
        await showAnswer();
        await answerEasy();
        await browser.waitUntil(async () => (await readNote()).includes("<!--SR:"), {
            timeoutMsg: "the answer was not written",
        });
        expect((await readNote()).replace(/\n<!--SR:.*-->\n?/, "\n")).toBe(`${parts}\n`);
    });

    it("finds no card in an example inside an indented outer block", async function () {
        const example = ["```flashcards", "{{c1::example}}", "```"];
        const text = [
            TAG,
            "",
            "  ````markdown",
            ...example,
            "  ````",
            "",
            "  ~~~markdown",
            ...example,
            "  ~~~",
            "",
            "the only card::yes",
            "",
        ].join("\n");
        await useNote(text);
        await openReview();
        const { front } = await showAnswer();
        expect(front).toContain("the only card");
        await answerEasy();
        await browser.waitUntil(() => readNote().includes("<!--SR:"), {
            timeoutMsg: "no schedule was written",
        });
        expect(readNote().replace(new RegExp(`\\s${SCHEDULE}`), "")).toBe(text);
        await browser.pause(500);
        expect(await code(CARD)).toEqual([]);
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
