import { browser, expect } from "@wdio/globals";
import { after, afterEach, before, describe, it } from "mocha";

import {
    answerEasy,
    openReview,
    setSettings,
    showAnswer,
    TAG,
    useNote,
    waitForPlugin,
} from "../card-syntax-helpers";

// #56: the colour of a cloze comes from --fs-cloze-color, which a theme or a CSS snippet can set, for text clozes and
// for clozes in math alike. Without it, a cloze looks as it did before.
// Runs once per capability in wdio.conf.mts: desktop, and emulated mobile.

const SNIPPET_ID = "fs-e2e-cloze-colour";
const BLUE = "rgb(33, 150, 243)";
const RED = "rgb(255, 0, 0)";

interface Colours {
    text: string[];
    math: string[];
    mathGlyphs: string[];
}

/** The colour of each text cloze, each math cloze, and the glyphs MathJax draws inside a math cloze, on the card up. */
async function cloze(): Promise<Colours> {
    return browser.execute(() => {
        const content = document.querySelector(".fs-view .fs-card-container .fs-content");
        const colours = (selector: string) =>
            Array.from(content?.querySelectorAll(selector) ?? []).map(
                (el) => getComputedStyle(el).color,
            );
        return {
            text: colours(".fs-cloze-accent"),
            math: colours("mjx-container .mjx-fs-cloze-math"),
            mathGlyphs: colours(
                "mjx-container .mjx-fs-cloze-math mjx-c, mjx-container .mjx-fs-cloze-math text",
            ),
        };
    });
}

/** The colours of both cards' answers: the first asks the text cloze, the second the math cloze. */
async function reviewBoth(): Promise<Colours> {
    await openReview();
    const all: Colours = { text: [], math: [], mathGlyphs: [] };
    for (let card = 0; card < 2; card++) {
        await showAnswer();
        // The math of a card is drawn after its buttons appear
        await browser.waitUntil(
            () =>
                browser.execute(
                    () =>
                        document.querySelectorAll(
                            ".fs-view .fs-card-container .fs-content mjx-container",
                        ).length > 0,
                ),
            { timeoutMsg: "the math of the card was never drawn" },
        );
        const seen = await cloze();
        all.text.push(...seen.text);
        all.math.push(...seen.math);
        all.mathGlyphs.push(...seen.mathGlyphs);
        await answerEasy();
    }
    return all;
}

/** A CSS snippet, as the user's own: a style sheet of the document, replaced by the next one, removed with null. */
async function setSnippet(css: string | null): Promise<void> {
    await browser.execute(
        (id, text) => {
            const doc = document as Document & { [key: string]: unknown };
            const previous = doc[id] as CSSStyleSheet | undefined;
            document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
                (sheet) => sheet !== previous,
            );
            doc[id] = undefined;
            if (text === null) return;
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(text);
            doc[id] = sheet;
            document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        },
        SNIPPET_ID,
        css,
    );
}

async function setDark(dark: boolean): Promise<void> {
    await browser.execute((on) => {
        document.body.classList.toggle("theme-dark", on);
        document.body.classList.toggle("theme-light", !on);
    }, dark);
}

const NOTE_TEXT = `${TAG}\n\nThe capital of France is ==Paris==, and $\\cloze{c^2}{} = a^2 + b^2$\n`;

describe("Cloze colours (#56)", () => {
    before(async () => {
        await waitForPlugin();
    });

    afterEach(async () => {
        await setSnippet(null);
        await setDark(false);
        await browser.keys(["Escape"]);
    });

    after(async () => {
        await setSnippet(null);
    });

    async function useClozes(): Promise<void> {
        await setSettings({
            latexClozes: true,
            atomicClozes: false,
            dailyLimitsEnabled: false,
            flashcardTags: [TAG],
        });
        await useNote(NOTE_TEXT);
    }

    it("a math cloze is drawn with the mjx-fs-cloze-math class, in the colour it had", async function () {
        await useClozes();
        const colours = await reviewBoth();
        expect(colours.text.length).toBeGreaterThan(0);
        expect(colours.math).toEqual([BLUE]);
        expect(colours.mathGlyphs.length).toBeGreaterThan(0);
        expect(new Set(colours.mathGlyphs)).toEqual(new Set([BLUE]));
    });

    it("a snippet that sets --fs-cloze-color colours text and math clozes", async function () {
        await useClozes();
        await setSnippet(`body { --fs-cloze-color: ${RED}; }`);
        const colours = await reviewBoth();
        expect(new Set(colours.text)).toEqual(new Set([RED]));
        expect(colours.math).toEqual([RED]);
        expect(new Set(colours.mathGlyphs)).toEqual(new Set([RED]));
    });

    it("a snippet for dark mode only leaves light mode as it was", async function () {
        await useClozes();
        await setSnippet(`.theme-dark { --fs-cloze-color: ${RED}; }`);

        await setDark(false);
        const light = await reviewBoth();
        expect(light.text).not.toContain(RED);
        expect(light.math).toEqual([BLUE]);

        await browser.keys(["Escape"]);
        await useClozes();
        await setDark(true);
        const dark = await reviewBoth();
        expect(new Set(dark.text)).toEqual(new Set([RED]));
        expect(dark.math).toEqual([RED]);
    });
});
