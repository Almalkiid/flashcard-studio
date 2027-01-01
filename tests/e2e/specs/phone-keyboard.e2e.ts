import { browser, expect } from "@wdio/globals";
import { afterEach, before, beforeEach, describe, it } from "mocha";

import { openReview, setSettings, TAG, useNote, waitForPlugin } from "../card-syntax-helpers";
import { isMobile } from "../settings-helpers";

// Typing an answer while a phone's keyboard is up (#111). Runs on the emulated phone only, which has no keyboard of its
// own: the test sets what Obsidian's app sets and sends the events it sends. It does not replace a test on a phone.

const CARD = ".fs-view .fs-card-container";
const FIELD = `${CARD} .fs-typed-input, ${CARD} .fs-content .cloze-input`;
const REVEAL = `${CARD} .fs-show-answer-button`;
// What was typed, and the expected answer with it
const TYPED_TEXT = `${CARD} .fs-typed-typed, ${CARD} .cloze-answer-incorrect`;
const RESULT = `${TYPED_TEXT}, ${CARD} .fs-typed-expected, ${CARD} .cloze-answer-wrong`;
const KEYBOARD = 349;

const LONG_TEXT = Array.from(
    { length: 30 },
    (_, i) => `Sentence ${i + 1} of a long question about cells.`,
).join(" ");

const CARDS = {
    "a short card": "What does RBC stand for?::Red Blood Cell",
    "a long card": `${LONG_TEXT} What does RBC stand for?::Red Blood Cell`,
    "a long cloze": `${LONG_TEXT} RBC stands for ==Red Blood Cell== here.`,
};

// Longer than the answer, and than a cloze's field is wide
const TYPED = "Red Blood Corpuscle, not Cell";

/**
 * Opens (or closes, for 0) the keyboard. The bottom inset is the navigation bar's, or, as on the phone of #111, grows
 * to the keyboard's height while the keyboard is up.
 */
async function setKeyboard(height: number, insetGrows: boolean): Promise<void> {
    await browser.execute(
        (keyboard: number, grows: boolean) => {
            const { style } = document.body;
            style.setProperty("--keyboard-height", `${keyboard}px`);
            if (grows && keyboard > 0) {
                style.setProperty("--safe-area-inset-bottom", `${keyboard}px`);
            } else {
                style.removeProperty("--safe-area-inset-bottom");
            }
            const state = keyboard > 0 ? "Show" : "Hide";
            for (const name of [`keyboardWill${state}`, `keyboardDid${state}`]) {
                window.dispatchEvent(Object.assign(new Event(name), { keyboardHeight: keyboard }));
            }
        },
        height,
        insetGrows,
    );
    await browser.pause(150);
}

/** What a finger cannot reach: the elements that are covered, cut off, or behind the keyboard, top to bottom. */
async function outOfReach(selector: string, keyboard: number): Promise<string[]> {
    return browser.execute(
        (elements: string, keyboardHeight: number) => {
            const shown = Array.from(document.querySelectorAll(elements)).filter(
                (el) => el.getClientRects().length > 0,
            );
            if (shown.length === 0) return ["nothing is shown"];
            const bottom = window.innerHeight - keyboardHeight;
            return shown
                .filter((el) =>
                    // Text that wraps has a box for each of its lines
                    Array.from(el.getClientRects()).some((box) => {
                        const x = (box.left + box.right) / 2;
                        return [box.top + 2, box.bottom - 2].some((y) => {
                            const hit = y < bottom ? document.elementFromPoint(x, y) : null;
                            return hit === null || !el.contains(hit);
                        });
                    }),
                )
                .map((el) => `${el.className} at ${Math.round(el.getBoundingClientRect().top)}`);
        },
        selector,
        keyboard,
    );
}

/** Opens a review and taps the field, once the card has stopped sliding into place. */
async function openAndTapField(): Promise<void> {
    await openReview();
    await browser.$(FIELD).waitForDisplayed({ timeoutMsg: "no field to type the answer in" });
    await browser.pause(600);
    await browser.$(FIELD).click();
}

describe("typing an answer with the phone's keyboard up", function () {
    before(async function () {
        if (!(await isMobile())) this.skip();
        await waitForPlugin();
    });

    beforeEach(async function () {
        await setSettings({
            dailyLimitsEnabled: false,
            flashcardTags: [TAG],
            typeAnswers: true,
            tapToReveal: true,
        });
    });

    afterEach(async function () {
        if (!(await isMobile())) return;
        await setKeyboard(0, false);
        await browser.executeObsidian(({ app }) => {
            app.workspace.detachLeavesOfType("flashcard-studio-tab-view");
        });
        await browser.keys("Escape");
        await browser.$(CARD).waitForExist({ reverse: true });
        await setSettings({
            typeAnswers: false,
            tapToReveal: true,
            reviewLook: "studio",
            openViewInNewTabMobile: false,
            flashcardHeightPercentageMobile: 100,
        });
    });

    for (const inTab of [true, false]) {
        for (const look of ["studio", "classic"]) {
            for (const [name, text] of Object.entries(CARDS)) {
                // Both ways a phone reports its bottom inset, on the same card
                it(`${name} in a ${inTab ? "tab" : "window"}, ${look}: the field, the result and the buttons stay in reach`, async function () {
                    await setSettings({ reviewLook: look, openViewInNewTabMobile: inTab });
                    await useNote([TAG, "", text, ""].join("\n"));
                    await openAndTapField();

                    for (const insetGrows of [true, false]) {
                        await setKeyboard(KEYBOARD, insetGrows);
                        expect(await outOfReach(`${FIELD}, ${REVEAL}`, KEYBOARD)).toEqual([]);
                        await setKeyboard(0, insetGrows);
                    }

                    // Putting the keyboard away keeps what was typed, and does not show the answer
                    await setKeyboard(KEYBOARD, true);
                    await browser.keys(TYPED);
                    await setKeyboard(0, true);
                    expect(await browser.$(FIELD).getValue()).toBe(TYPED);
                    expect(await browser.$(REVEAL).isDisplayed()).toBe(true);

                    // The answer shows while the keyboard is still up
                    await setKeyboard(KEYBOARD, true);
                    await browser.keys("Enter");
                    await browser.$(`${CARD} .fs-again-button`).waitForDisplayed();
                    await browser.pause(350);
                    const ratings = `${CARD} .fs-response-button:not(.fs-is-hidden)`;
                    expect(await browser.$$(ratings).length).toBe(4);
                    expect(await outOfReach(ratings, KEYBOARD)).toEqual([]);

                    // The result shows by itself, also on a long card, and stays once the keyboard is away
                    expect(await outOfReach(RESULT, KEYBOARD)).toEqual([]);
                    await setKeyboard(0, true);
                    expect(await outOfReach(`${RESULT}, ${ratings}`, 0)).toEqual([]);
                    expect(await browser.$(TYPED_TEXT).getProperty("textContent")).toBe(TYPED);
                });
            }
        }
    }

    it("a window set to part of the screen's height keeps the field and the button in reach", async function () {
        await setSettings({ openViewInNewTabMobile: false, flashcardHeightPercentageMobile: 40 });
        await useNote([TAG, "", CARDS["a long card"], ""].join("\n"));
        await openAndTapField();
        for (const insetGrows of [true, false]) {
            await setKeyboard(KEYBOARD, insetGrows);
            expect(await outOfReach(`${FIELD}, ${REVEAL}`, KEYBOARD)).toEqual([]);
            await setKeyboard(0, insetGrows);
        }
        await setKeyboard(KEYBOARD, true);
        await browser.keys(TYPED);
        await browser.keys("Enter");
        await browser.$(`${CARD} .fs-again-button`).waitForDisplayed();
        await browser.pause(350);
        expect(await outOfReach(TYPED_TEXT, KEYBOARD)).toEqual([]);
    });

    it("a review that is closed and opened again keeps the field in reach", async function () {
        await setSettings({ openViewInNewTabMobile: true });
        await useNote([TAG, "", CARDS["a long card"], ""].join("\n"));
        for (let i = 0; i < 3; i++) {
            await openAndTapField();
            await setKeyboard(KEYBOARD, true);
            expect(await outOfReach(`${FIELD}, ${REVEAL}`, KEYBOARD)).toEqual([]);
            await setKeyboard(0, true);
            await browser.executeObsidian(({ app }) => {
                app.workspace.detachLeavesOfType("flashcard-studio-tab-view");
            });
            await browser.$(CARD).waitForExist({ reverse: true });
        }
    });

    it("the Reveal answer button takes what was typed, with tap to reveal off", async function () {
        await setSettings({ openViewInNewTabMobile: true, tapToReveal: false });
        await useNote([TAG, "", CARDS["a long card"], ""].join("\n"));
        await openAndTapField();
        await setKeyboard(KEYBOARD, true);
        await browser.keys(TYPED);

        // A tap beside the field puts the keyboard away on a phone; it must not show the answer
        await browser.$(`${CARD} .fs-content > p`).click();
        await browser.pause(300);
        expect(await browser.$(FIELD).getValue()).toBe(TYPED);

        await browser.$(REVEAL).click();
        await browser.$(`${CARD} .fs-typed-typed`).waitForDisplayed();
        await browser.pause(350);
        expect(await browser.$(`${CARD} .fs-typed-typed`).getProperty("textContent")).toBe(TYPED);
        expect(await outOfReach(RESULT, KEYBOARD)).toEqual([]);
    });
});

// On a computer and on a phone, without a keyboard on the screen
describe("the answer side of a card longer than the screen", function () {
    const long = `${LONG_TEXT} ${LONG_TEXT} ${LONG_TEXT}`;
    const scrolledBy = () =>
        browser.execute(
            (selector: string) => document.querySelector(selector)?.scrollTop ?? -1,
            `${CARD} .fs-content`,
        );

    before(async function () {
        await waitForPlugin();
        await setSettings({ dailyLimitsEnabled: false, flashcardTags: [TAG] });
    });

    afterEach(async function () {
        await browser.keys("Escape");
        await browser.$(CARD).waitForExist({ reverse: true });
        await setSettings({ typeAnswers: false });
    });

    for (const [name, answer] of [
        ["a typed answer", "What does RBC stand for?::Red Blood Cell"],
        ["a typed cloze", "RBC stands for ==Red Blood Cell== here."],
    ]) {
        it(`shows the result of ${name}`, async function () {
            await setSettings({ typeAnswers: true });
            await useNote([TAG, "", `${long} ${answer}`, ""].join("\n"));
            await openAndTapField();
            await browser.keys(TYPED);
            await browser.keys("Enter");
            await browser.$(`${CARD} .fs-again-button`).waitForDisplayed();
            await browser.pause(350);
            expect(await outOfReach(RESULT, 0)).toEqual([]);
        });
    }

    it("starts at the top when nothing was typed", async function () {
        await useNote([TAG, "", `${long} What does RBC stand for?::Red Blood Cell`, ""].join("\n"));
        await openReview();
        await browser.$(REVEAL).waitForDisplayed();
        await browser.pause(600);
        await browser.$(REVEAL).click();
        await browser.$(`${CARD} .fs-again-button`).waitForDisplayed();
        await browser.pause(350);
        expect(await scrolledBy()).toBe(0);
    });
});
