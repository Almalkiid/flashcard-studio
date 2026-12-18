import { browser, expect } from "@wdio/globals";
import * as fs from "fs";
import { after, afterEach, before, beforeEach, describe, it } from "mocha";
import * as path from "path";
import { obsidianPage } from "wdio-obsidian-service";

import {
    cardText,
    NOTE,
    openReview,
    pluginId,
    readNote,
    setSettings,
    TAG,
    useNote,
    waitForPlugin,
} from "../card-syntax-helpers";

// Image cloze (#28): masks asked by card number or overlap letters, with hints, sharing card numbers with the text
// clozes of their paragraph. Runs once per capability in wdio.conf.mts: desktop, and emulated mobile.
// Set SCREENSHOTS=1 to also save screenshots to docs/media/screenshots.

const SCREENSHOT_DIR = path.resolve("docs/media/screenshots");
const takeScreenshots = process.env.SCREENSHOTS === "1";

const COMMENT = "<!--SR:!2030-01-01,3,250,c=1!2030-01-02,3,250,c=2-->";

function block(...masks: string[]): string {
    return ["```image-cloze", "image: [[Heart.png]]", "mode: hide-all", ...masks, "```"].join("\n");
}

// The boxes of two labels of tests/e2e/vault/Science/Basics/Heart.png, as in occlusion.e2e.ts
const RIGHT_ATRIUM = "rect 0.1440 0.2891 0.2520 0.0984";
const LEFT_ATRIUM = "rect 0.6180 0.2891 0.2240 0.0875";

const COMBINED = [
    TAG,
    "",
    "Blood comes back into the ==1;;right atrium== and the ==2;;left atrium==.",
    block(`mask: 1 | ra ${RIGHT_ATRIUM} | chamber`, `mask: 2 | la ${LEFT_ATRIUM} |`),
    "",
].join("\n");

async function isMobile(): Promise<boolean> {
    return browser.executeObsidian(({ obsidian }) => obsidian.Platform.isMobile);
}

async function screenshot(name: string): Promise<void> {
    if (!takeScreenshots) return;
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    await browser.execute(() => {
        document.querySelectorAll(".notice").forEach((notice) => notice.remove());
    });
    const device = (await isMobile()) ? "mobile" : "desktop";
    await browser.saveScreenshot(path.join(SCREENSHOT_DIR, `image-cloze-${name}-${device}.png`));
}

async function picturesLoaded(selector: string): Promise<void> {
    await browser.waitUntil(
        () =>
            browser.execute((sel: string) => {
                const pictures = Array.from(document.querySelectorAll<HTMLImageElement>(sel));
                return (
                    pictures.length > 0 &&
                    pictures.every((img) => img.complete && img.naturalWidth > 0)
                );
            }, selector),
        { timeoutMsg: `the picture ${selector} did not load` },
    );
    await browser.pause(300);
}

/** The image cloze card that is up: its masks' classes and the text on them. */
async function shownPicture(): Promise<{
    classes: string;
    masks: (string | null)[];
    tags: string[];
}> {
    return browser.execute(() => {
        const card = Array.from(
            document.querySelectorAll<HTMLElement>(".fs-view .fs-card-container .fs-occ"),
        ).find((el) => el.offsetParent !== null);
        return {
            classes: card?.className ?? "",
            masks: Array.from(card?.querySelectorAll(".fs-mask") ?? []).map((mask) =>
                mask.getAttribute("class"),
            ),
            tags: Array.from(card?.querySelectorAll(".fs-occ-tag") ?? []).map(
                (tag) => tag.textContent ?? "",
            ),
        };
    });
}

async function cardShown(): Promise<void> {
    await browser
        .$(".fs-view .fs-card-container .fs-show-answer-button")
        .waitForClickable({ timeoutMsg: "no card was shown" });
    await picturesLoaded(".fs-view .fs-card-container .fs-occ-image");
    // Studio scales the whole card from 98.5% while it enters. A loaded 300px
    // picture can still measure 295.5px until that animation has finished.
    await browser.waitUntil(
        () =>
            browser.execute(() => {
                const content = document.querySelector(".fs-view .fs-card-container .fs-content");
                return (
                    content !== null &&
                    content
                        .getAnimations()
                        .every(
                            (animation) =>
                                animation.playState === "finished" ||
                                animation.playState === "idle",
                        )
                );
            }),
        { timeoutMsg: "the review card did not finish animating" },
    );
}

async function showAnswer(): Promise<void> {
    await browser.$(".fs-view .fs-card-container .fs-show-answer-button").click();
    await browser.$(".fs-view .fs-card-container .fs-easy-button").waitForClickable({
        timeoutMsg: "the answer buttons were not shown",
    });
    await picturesLoaded(".fs-view .fs-card-container .fs-occ-image");
}

async function clickEdit(): Promise<void> {
    await browser.execute(() => {
        const button = document.querySelector<HTMLElement>(".fs-view .fs-edit-button");
        if (button === null) throw new Error("no Edit card button");
        button.click();
    });
}

async function openNote(): Promise<void> {
    await browser.executeObsidian(async ({ app }, notePath) => {
        const file = app.vault.getFileByPath(notePath);
        if (file === null) throw new Error(`${notePath} is not in the vault`);
        await app.workspace.getLeaf(false).setViewState({
            type: "markdown",
            state: { file: file.path, mode: "preview" },
            active: true,
        });
    }, NOTE);
}

describe("image cloze", function () {
    before(waitForPlugin);

    beforeEach(async function () {
        await setSettings({
            dailyLimitsEnabled: false,
            flashcardCardOrder: "NewFirstSequential",
            flashcardTags: [TAG],
            typeAnswers: false,
        });
    });

    afterEach(async function () {
        await browser.keys("Escape");
        // A test that ends with a dialog over the review (an editor) would leave the review open for the next one
        for (let i = 0; i < 3 && (await browser.$$(".modal-container").length) > 0; i++) {
            await browser.keys("Escape");
        }
    });

    after(async function () {
        await setSettings({ flashcardTags: ["#flashcards"], typeAnswers: false });
        await obsidianPage.resetVault();
    });

    it("text and picture share card numbers: card 1 asks text cloze 1 and mask 1 together, the back shows both", async function () {
        await useNote(COMBINED);
        await openReview();
        await cardShown();

        // Front: text cloze 1 asked, cloze 2 shown; mask 1 filled with its hint, mask 2 hidden (hide all)
        let text = await cardText();
        expect(text).toContain("[...]");
        expect(text).toContain("left atrium");
        expect(text).not.toContain("right atrium");
        let picture = await shownPicture();
        expect(picture.classes).toContain("is-cloze");
        expect(picture.classes).toContain("is-front");
        expect(picture.masks).toHaveLength(2);
        expect(picture.masks.filter((mask) => mask?.includes("is-active"))).toHaveLength(1);
        expect(picture.tags).toEqual(["chamber"]);
        // The card opens at its text: the cloze it asks is in view, not scrolled past to reach the picture
        const textInView = await browser.execute(() => {
            const host = document.querySelector<HTMLElement>(
                ".fs-view .fs-card-container .fs-content",
            );
            if (host === null) return false;
            const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
                if (!(node.textContent ?? "").includes("Blood comes back")) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                const line = range.getBoundingClientRect();
                const box = host.getBoundingClientRect();
                return line.top >= box.top - 1 && line.bottom <= box.bottom + 1;
            }
            return false;
        });
        expect(textInView).toBe(true);
        await screenshot("front");

        // Back: the text's answer and the mask outlined; no answer line under the picture
        await showAnswer();
        text = await cardText();
        expect(text).toContain("right atrium");
        picture = await shownPicture();
        expect(picture.classes).toContain("is-back");
        expect(picture.masks.filter((mask) => mask?.includes("is-revealed"))).toHaveLength(1);
        expect(await browser.$(".fs-view .fs-card-container .fs-occ-answer").isExisting()).toBe(
            false,
        );
        await screenshot("back");
    });

    it("a block alone with overlap letters: each card asks the mask with an a there", async function () {
        await useNote(
            [
                TAG,
                "",
                block(
                    `mask: as | ra ${RIGHT_ATRIUM} | first`,
                    `mask: sa | la ${LEFT_ATRIUM} | second`,
                ),
                "",
            ].join("\n"),
        );
        await openReview();
        await cardShown();
        const picture = await shownPicture();
        // Card 1: the first mask asked; the second shown (s), so not drawn
        expect(picture.masks).toHaveLength(1);
        expect(picture.tags).toEqual(["first"]);
    });

    it("a block alone with no question shows no question line above the picture (#55)", async function () {
        await useNote([TAG, "", block(`mask: 1 | ra ${RIGHT_ATRIUM} | chamber`), ""].join("\n"));
        await openReview();
        await cardShown();
        const shown = await browser.execute(() => {
            const card = Array.from(
                document.querySelectorAll<HTMLElement>(".fs-view .fs-card-container .fs-occ"),
            ).find((el) => el.offsetParent !== null);
            return {
                question: card?.querySelector(".fs-occ-question") !== null,
                text: card?.textContent ?? "",
            };
        });
        expect(shown.question).toBe(false);
        expect(shown.text).not.toContain("What is hidden?");
    });

    it("a picture sized in the note keeps that size on a review card, and one without a size fills the card (#55)", async function () {
        const width = async (): Promise<{ stage: number; card: number }> =>
            browser.execute(() => {
                const card = Array.from(
                    document.querySelectorAll<HTMLElement>(".fs-view .fs-card-container .fs-occ"),
                ).find((el) => el.offsetParent !== null);
                const stage = card?.querySelector<HTMLElement>(".fs-occ-stage");
                return {
                    stage: stage?.getBoundingClientRect().width ?? -1,
                    card: card?.getBoundingClientRect().width ?? -1,
                };
            });
        const sized = (image: string) =>
            [
                TAG,
                "",
                [
                    "```image-cloze",
                    `image: ${image}`,
                    "mode: hide-all",
                    `mask: 1 | ra ${RIGHT_ATRIUM} | chamber`,
                    "```",
                ].join("\n"),
                "",
            ].join("\n");

        await useNote(sized("[[Heart.png|300]]"));
        await openReview();
        await cardShown();
        const small = await width();
        expect(small.stage).toBeGreaterThan(0);
        // Never wider than the card (a phone narrower than 300 px), and 300 px where the card has room
        expect(small.stage).toBeLessThanOrEqual(small.card + 1);
        if (small.card > 302) expect(Math.abs(small.stage - 300)).toBeLessThanOrEqual(2);
        await browser.keys("Escape");

        await useNote(sized("[[Heart.png]]"));
        await openReview();
        await cardShown();
        const usual = await width();
        // Without a size, as wide as the card allows (the picture is 1000 px wide)
        expect(usual.stage).toBeGreaterThan(Math.min(small.card, 300) - 1);
        expect(Math.abs(usual.stage - Math.min(usual.card, 1000))).toBeLessThanOrEqual(40);
    });

    it("a long hint on a small mask is cut with an ellipsis, and a tap shows it whole in a bubble", async function () {
        const hint = "a long hint that goes on ".repeat(8).trim();
        await useNote(
            [TAG, "", block(`mask: 1 | ra rect 0.4000 0.4000 0.0800 0.0800 | ${hint}`), ""].join(
                "\n",
            ),
        );
        await openReview();
        await cardShown();
        const fit = await browser.execute(() => {
            const card = ".fs-view .fs-card-container";
            const mask = document
                .querySelector(`${card} .fs-mask.is-active`)
                ?.getBoundingClientRect();
            const tag = document.querySelector(`${card} .fs-occ-tag`)?.getBoundingClientRect();
            const span = document.querySelector<HTMLElement>(`${card} .fs-occ-tag-text`);
            const title =
                document.querySelector(`${card} .fs-occ-tag`)?.getAttribute("title") ?? "";
            if (mask === undefined || tag === undefined || span === null) return null;
            return {
                inside:
                    tag.left >= mask.left - 1 &&
                    tag.top >= mask.top - 1 &&
                    tag.right <= mask.right + 1 &&
                    tag.bottom <= mask.bottom + 1,
                cut: getComputedStyle(span).textOverflow === "ellipsis",
                title,
            };
        });
        expect(fit).not.toBeNull();
        expect(fit?.inside).toBe(true);
        expect(fit?.cut).toBe(true);
        expect(fit?.title).toBe(hint);
        await screenshot("long-hint");

        // A tap opens a bubble with the whole hint, inside the picture, and the card stays on its front
        await browser.$(".fs-view .fs-card-container .fs-occ-tag").click();
        // The bubble fades in: measure and picture it once it has
        await browser.pause(300);
        const bubble = await browser.execute(() => {
            const card = ".fs-view .fs-card-container";
            const el = document.querySelector<HTMLElement>(`${card} .fs-occ-hint-bubble`);
            const stage = document.querySelector(`${card} .fs-occ-stage`)?.getBoundingClientRect();
            if (el === null || stage === undefined) return null;
            const box = el.getBoundingClientRect();
            return {
                text: el.querySelector(".fs-occ-hint-bubble-text")?.textContent ?? "",
                inside:
                    box.left >= stage.left - 1 &&
                    box.right <= stage.right + 1 &&
                    box.top >= stage.top - 1 &&
                    box.bottom <= stage.bottom + 1,
                // A solid background of its own, so it reads over the picture
                solid: /^rgb\(/.test(getComputedStyle(el).backgroundColor),
            };
        });
        expect(bubble).toEqual({ text: hint, inside: true, solid: true });
        expect(
            await browser.$(".fs-view .fs-card-container .fs-show-answer-button").isDisplayed(),
        ).toBe(true);
        await screenshot("long-hint-tapped");
        // The same in the dark theme
        await browser.execute(() => {
            document.body.classList.replace("theme-light", "theme-dark");
        });
        await browser.pause(200);
        await screenshot("long-hint-tapped-dark");
        await browser.execute(() => {
            document.body.classList.replace("theme-dark", "theme-light");
        });
    });

    it("a sentence hint points to its mask when space permits, otherwise it floats inside the picture", async function () {
        const hint = "The upper chamber that receives blood back from the body";
        await useNote([TAG, "", block(`mask: 1 | ra ${RIGHT_ATRIUM} | ${hint}`), ""].join("\n"));
        await openReview();
        await cardShown();
        await browser.$(".fs-view .fs-card-container .fs-occ-tag").click();
        await browser.pause(300);
        const placed = await browser.execute(() => {
            const card = ".fs-view .fs-card-container";
            const el = document.querySelector<HTMLElement>(`${card} .fs-occ-hint-bubble`);
            const stage = document.querySelector(`${card} .fs-occ-stage`)?.getBoundingClientRect();
            const mask = document
                .querySelector(`${card} .fs-mask.is-active`)
                ?.getBoundingClientRect();
            if (!el || !stage || !mask) throw new Error("missing hint, image or active mask");
            const box = el.getBoundingClientRect();
            return {
                text: el.querySelector(".fs-occ-hint-bubble-text")?.textContent,
                inside:
                    box.left >= stage.left - 1 &&
                    box.right <= stage.right + 1 &&
                    box.top >= stage.top - 1 &&
                    box.bottom <= stage.bottom + 1,
                spaceBelow: stage.bottom - mask.bottom,
                spaceAbove: mask.top - stage.top,
                // The pointer needs a 12px gap, and the bubble has a 6px edge margin.
                needed: el.offsetHeight + 18,
                below: box.top >= mask.bottom && !el.classList.contains("is-above"),
                floating: el.classList.contains("is-floating"),
                arrow: getComputedStyle(el, "::before").display !== "none",
            };
        });
        expect(placed.text).toBe(hint);
        expect(placed.inside).toBe(true);
        if (placed.floating) {
            // Narrow images wrap the sentence across more lines. Never accept a
            // floating bubble if it could have pointed at the mask on either side.
            expect(placed.spaceBelow).toBeLessThan(placed.needed + 1);
            expect(placed.spaceAbove).toBeLessThan(placed.needed + 1);
            expect(placed.arrow).toBe(false);
        } else {
            expect(placed.spaceBelow).toBeGreaterThanOrEqual(placed.needed - 1);
            expect(placed.below).toBe(true);
            expect(placed.arrow).toBe(true);
        }
        await screenshot("hint-bubble");
        await browser.execute(() => {
            document.body.classList.replace("theme-light", "theme-dark");
        });
        await browser.pause(200);
        await screenshot("hint-bubble-dark");
        await browser.execute(() => {
            document.body.classList.replace("theme-dark", "theme-light");
        });
    });

    it("edits a block in the note: only the block's lines change, the text and the schedule comment stay", async function () {
        await useNote(COMBINED.replace("|\n```", "|\n```\n" + COMMENT));
        const before = readNote();
        await openNote();
        await picturesLoaded(".markdown-reading-view .fs-occ-image");
        expect(
            await browser.execute(() =>
                Array.from(
                    document.querySelectorAll(".markdown-reading-view .fs-occ-tag"),
                    (tag) => tag.textContent,
                ),
            ),
        ).toEqual(["1 · chamber", "2"]);
        await screenshot("note");

        await browser.$(".markdown-reading-view .fs-occ").moveTo();
        await browser.$(".markdown-reading-view .fs-occ-edit").click();
        await browser
            .$(".fs-occ-editor-modal")
            .waitForDisplayed({ timeoutMsg: "the editor did not open" });
        await picturesLoaded(".fs-occ-editor .fs-occ-image");
        // Nothing is wrong: no problem line
        expect(await browser.$(".fs-occ-editor .fs-occ-problem").isDisplayed()).toBe(false);
        await browser.$$(".fs-occ-editor .fs-occ-chip")[1].click();
        // Card field, then hint. A hint holding a comment is named as it is typed
        await browser.$$(".fs-occ-editor .fs-occ-input")[1].setValue("bad <!-- hint");
        expect(await browser.$(".fs-occ-editor .fs-occ-problem").isDisplayed()).toBe(true);
        await browser.$$(".fs-occ-editor .fs-occ-input")[1].setValue("other chamber");
        expect(await browser.$(".fs-occ-editor .fs-occ-problem").isDisplayed()).toBe(false);
        await screenshot("editor");
        await browser.$(".fs-occ-editor .fs-occ-btn.is-primary").click();
        await browser.$(".fs-occ-editor-modal").waitForExist({ reverse: true });

        await browser.waitUntil(() => readNote().includes("| other chamber"), {
            timeoutMsg: "the edit was never written to the note",
        });
        const after = readNote().split("\n");
        const was = before.split("\n");
        expect(after).toHaveLength(was.length);
        expect(after.filter((line, at) => line !== was[at])).toEqual([
            `mask: 2 | la ${LEFT_ATRIUM} | other chamber`,
        ]);
    });

    it("editing a text and picture card in review opens its text, and Edit picture edits the block in it (#55)", async function () {
        await useNote(COMBINED);
        await openReview();
        await cardShown();
        await clickEdit();
        const editor = browser.$(".modal.fs-edit-modal");
        await editor.waitForDisplayed({ timeoutMsg: "the text editor did not open" });
        const field = browser.$(".modal.fs-edit-modal textarea.fs-input");
        expect(await field.getValue()).toContain(
            "Blood comes back into the ==1;;right atrium== and the ==2;;left atrium==.",
        );
        expect(await field.getValue()).toContain("```image-cloze");

        // Edit picture: the image editor on the block in the text, its card fields locked
        await browser.$(".modal.fs-edit-modal .fs-edit-picture-button").click();
        await browser
            .$(".fs-occ-editor-modal")
            .waitForDisplayed({ timeoutMsg: "the image editor did not open" });
        await picturesLoaded(".fs-occ-editor .fs-occ-image");
        await browser.$$(".fs-occ-editor .fs-occ-chip")[0].click();
        expect(await browser.$$(".fs-occ-editor .fs-occ-input")[0].isEnabled()).toBe(false);
        expect(await browser.$(".fs-occ-editor .fs-occ-btn.is-danger").isExisting()).toBe(false);
        await browser.$$(".fs-occ-editor .fs-occ-input")[1].setValue("chamber, edited");
        await browser.$(".fs-occ-editor .fs-occ-btn.is-primary").click();
        await browser.$(".fs-occ-editor-modal").waitForExist({ reverse: true });

        // Back in the text editor, with the edited block; nothing is written until it is saved
        expect(await editor.isDisplayed()).toBe(true);
        expect(await field.getValue()).toContain("| chamber, edited");
        expect(readNote()).not.toContain("chamber, edited");
        await field.setValue(
            (await field.getValue()).replace("==2;;left atrium==", "==2;;left upper chamber=="),
        );
        await browser.$(".modal.fs-edit-modal .fs-save-button").click();
        await editor.waitForDisplayed({ reverse: true });
        await browser.waitUntil(() => readNote().includes("| chamber, edited"), {
            timeoutMsg: "the edit was never written to the note",
        });
        expect(readNote()).toContain(
            "Blood comes back into the ==1;;right atrium== and the ==2;;left upper chamber==.",
        );
    });

    it("editing a picture alone in review opens the image editor", async function () {
        await useNote([TAG, "", block(`mask: 1 | ra ${RIGHT_ATRIUM} | chamber`), ""].join("\n"));
        await openReview();
        await cardShown();
        await clickEdit();
        await browser
            .$(".fs-occ-editor-modal")
            .waitForDisplayed({ timeoutMsg: "the image editor did not open" });
        expect(await browser.$(".modal.fs-edit-modal").isExisting()).toBe(false);
    });

    // One text cloze and masks 1 and 2: cards 1 and 2. Mask 2 moved to 3 makes cards 1 and 3, as many as before
    const ONE_TEXT_CLOZE = [
        TAG,
        "",
        "Blood comes back into the ==1;;right atrium==.",
        block(`mask: 1 | ra ${RIGHT_ATRIUM} | chamber`, `mask: 2 | la ${LEFT_ATRIUM} |`),
        "",
    ].join("\n");

    for (const [name, note, from, to, notice] of [
        [
            "an edit that changes how many cards the question makes",
            COMBINED,
            "==2;;left atrium==",
            "==5;;left atrium==",
            "changes how many cards",
        ],
        [
            "an edit that merges two image cards into one",
            ONE_TEXT_CLOZE,
            "mask: 2 | la",
            "mask: 1 | la",
            "changes how many cards",
        ],
        [
            "an edit that renumbers its cards",
            ONE_TEXT_CLOZE,
            "mask: 2 | la",
            "mask: 3 | la",
            "changes the card numbers",
        ],
    ] as const) {
        it(`${name} is refused, and the note stays as it was`, async function () {
            await useNote(note);
            await openReview();
            await cardShown();
            const before = readNote();
            await clickEdit();
            const field = browser.$(".modal.fs-edit-modal textarea.fs-input");
            await field.waitForDisplayed({ timeoutMsg: "the text editor did not open" });
            // On a phone the editor slides up from the bottom. A tap on a moving
            // button can miss it, leaving the editor open and never attempting Save.
            const save = browser.$(".modal.fs-edit-modal .fs-save-button");
            await save.waitForStable({ timeoutMsg: "the editor kept moving" });
            const text = await field.getValue();
            expect(text).toContain(from);
            const proposed = text.replace(from, to);
            await field.setValue(proposed);
            expect(await field.getValue()).toBe(proposed);
            await browser.execute(() => {
                document.querySelectorAll(".notice").forEach((el) => el.remove());
            });
            await save.waitForStable();
            await save.waitForClickable();
            try {
                await save.click();
                await browser.$(".modal.fs-edit-modal").waitForDisplayed({
                    reverse: true,
                    timeoutMsg: "Save did not dismiss the image cloze editor",
                });
                await browser.waitUntil(
                    () =>
                        browser.execute(
                            (words) =>
                                Array.from(document.querySelectorAll(".notice")).some((el) =>
                                    (el.textContent ?? "").includes(words),
                                ),
                            notice,
                        ),
                    { timeoutMsg: `no notice saying "${notice}"` },
                );
            } finally {
                // A missing warning must not hide a write to the note.
                await browser.pause(300);
                expect(readNote()).toBe(before);
            }
        });
    }

    it("Add image cloze opens the image picker, then the editor with a card field and a hint for each mask", async function () {
        await useNote([TAG, "", "Some notes about the heart.", ""].join("\n"));
        await browser.executeObsidian(async ({ app }, notePath) => {
            const file = app.vault.getFileByPath(notePath);
            if (file === null) throw new Error(`${notePath} is not in the vault`);
            await app.workspace.getLeaf(false).setViewState({
                type: "markdown",
                state: { file: file.path, mode: "source" },
                active: true,
            });
            app.workspace.activeEditor?.editor?.setCursor({ line: 3, ch: 0 });
        }, NOTE);
        await browser.executeObsidianCommand(`${pluginId}:fs-add-image-cloze`);
        const picker = browser.$(".prompt .prompt-input");
        await picker.waitForDisplayed({ timeoutMsg: "the image picker did not open" });
        await picker.setValue("Heart");
        await browser.$(".prompt .suggestion-item").waitForDisplayed();
        await browser.keys("Enter");
        await browser
            .$(".fs-occ-editor-modal")
            .waitForDisplayed({ timeoutMsg: "the editor did not open" });
        const labels = await browser.execute(() =>
            Array.from(
                document.querySelectorAll(".fs-occ-editor .fs-occ-field-label"),
                (el) => el.textContent,
            ),
        );
        expect(labels).toEqual(["Cards for this mask", "Hint", "Question"]);
        expect(await browser.$(".fs-occ-editor-modal .modal-title").getText()).toBe("Image cloze");
        // A new image cloze shows the masks it does not ask, as text clozes do: no mode to choose (#55)
        expect(await browser.$$(".fs-occ-editor .fs-occ-seg")).toHaveLength(1);
        expect(await browser.$(".fs-occ-editor-modal .fs-occ-hide-others").isExisting()).toBe(
            false,
        );
    });

    it("an older hide-all block can be switched to show the other masks, and only its mode line changes (#55)", async function () {
        await useNote(COMBINED);
        await openNote();
        await picturesLoaded(".markdown-reading-view .fs-occ-image");
        const before = readNote();
        await browser.$(".markdown-reading-view .fs-occ").moveTo();
        await browser.$(".markdown-reading-view .fs-occ-edit").click();
        await browser
            .$(".fs-occ-editor-modal")
            .waitForDisplayed({ timeoutMsg: "the editor did not open" });
        await picturesLoaded(".fs-occ-editor .fs-occ-image");
        // No hide all / hide one buttons; one switch, on, for what the block does today
        expect(await browser.$$(".fs-occ-editor .fs-occ-seg")).toHaveLength(1);
        const toggle = browser.$(".fs-occ-editor-modal .fs-occ-hide-others .checkbox-container");
        await toggle.waitForDisplayed({ timeoutMsg: "no Hide the other masks switch" });
        expect(await toggle.getAttribute("class")).toContain("is-enabled");
        await toggle.click();
        expect(await toggle.getAttribute("class")).not.toContain("is-enabled");
        await browser.$(".fs-occ-editor .fs-occ-btn.is-primary").click();
        await browser.$(".fs-occ-editor-modal").waitForExist({ reverse: true });

        await browser.waitUntil(() => readNote().includes("mode: hide-one"), {
            timeoutMsg: "the switch was never written to the note",
        });
        const after = readNote().split("\n");
        const was = before.split("\n");
        expect(after).toHaveLength(was.length);
        expect(after.filter((line, at) => line !== was[at])).toEqual(["mode: hide-one"]);
    });

    it("typed answers: a field for the text cloze only, none for the picture", async function () {
        await setSettings({ typeAnswers: true });
        await useNote(COMBINED);
        await openReview();
        await cardShown();
        expect(await browser.$$(".fs-view .fs-card-container .cloze-input")).toHaveLength(1);
        expect(await browser.$(".fs-view .fs-card-container .fs-typed-input").isExisting()).toBe(
            false,
        );
    });
});
