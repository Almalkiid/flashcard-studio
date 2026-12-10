import type { App } from "obsidian";

import { ImageClozeBlock, parseImageClozeBlock } from "src/occlusion/image-cloze-block";
import {
    imageClozeCardMarkdown,
    imageClozeCardText,
    imageClozeDrawing,
    parseImageClozeCardSpec,
    renderImageClozeCard,
    renderImageClozeNote,
    toOcclusionView,
} from "src/occlusion/image-cloze-view";

jest.mock("obsidian", () =>
    jest.requireActual<object>("../note-review/helpers/obsidian-dom-mock.cjs"),
);

// The DOM helpers the drawing uses that the mock does not have: SVG elements and the element's window
const P = HTMLElement.prototype as unknown as Record<string, unknown>;
const SVG = "http://www.w3.org/2000/svg";
function createSvg(
    this: Element,
    tag: string,
    o?: { cls?: string[] | string; attr?: Record<string, string | number> },
): Element {
    const el = document.createElementNS(SVG, tag);
    const cls = o?.cls === undefined ? [] : Array.isArray(o.cls) ? o.cls : [o.cls];
    el.classList.add(...cls);
    for (const [key, value] of Object.entries(o?.attr ?? {})) el.setAttribute(key, String(value));
    this.appendChild(el);
    return el;
}
P.createSvg = createSvg;
(SVGElement.prototype as unknown as Record<string, unknown>).createSvg = createSvg;
Object.defineProperty(HTMLElement.prototype, "win", { get: () => window, configurable: true });

function appWith(image: boolean): App {
    return {
        metadataCache: { getFirstLinkpathDest: () => (image ? { name: "Heart.png" } : null) },
        vault: { getResourcePath: () => "app://heart" },
    } as unknown as App;
}

const SOURCE = [
    "image: [[Heart.png]]",
    "mode: hide-all",
    "question: Name the chamber",
    "mask: 1   | a5l rect 0.3617 0.3182 0.2958 0.3116 | chamber",
    "mask: 2   | b2k rect 0.1000 0.2000 0.1500 0.1000 |",
    "mask: ash | c9x ellipse 0.5500 0.2200 0.1400 0.0800 | valve",
    "mask: 0   | d4m rect 0.7000 0.7000 0.1000 0.1000 |",
].join("\n");

function read(source: string): ImageClozeBlock {
    const result = parseImageClozeBlock(source);
    if (!result.ok) throw new Error("not read");
    return result.block;
}
const BLOCK = read(SOURCE);
const spec = (card: number, side: "front" | "back", block = BLOCK, textCards = 0) => ({
    kind: "cloze" as const,
    block,
    card,
    side,
    textCards,
});

describe("imageClozeDrawing", () => {
    test("card 1 front: its mask asked with its hint, the others hidden (hide all), the 0 mask hidden", () => {
        const drawing = imageClozeDrawing(spec(1, "front"));
        expect(drawing.states).toEqual(["hidden-active", "hidden", "hidden-active", "hidden"]);
        expect(drawing.tags).toEqual(["chamber", "", "valve", ""]);
    });

    test("card 1 back: the asked masks are outlined, with no text", () => {
        const drawing = imageClozeDrawing(spec(1, "back"));
        expect(drawing.states).toEqual(["revealed", "hidden", "revealed", "hidden"]);
        expect(drawing.tags).toEqual(["", "", "", ""]);
    });

    test("card 2 asks the mask without a hint with a question mark; the letter mask shows", () => {
        const drawing = imageClozeDrawing(spec(2, "front"));
        expect(drawing.states).toEqual(["hidden", "hidden-active", "none", "hidden"]);
        expect(drawing.tags).toEqual(["", "?", "", ""]);
    });

    test("card 3: the letter mask is hidden (h), nothing asked by the block", () => {
        const drawing = imageClozeDrawing(spec(3, "back", BLOCK, 3));
        expect(drawing.states).toEqual(["hidden", "hidden", "hidden", "hidden"]);
    });

    test("the 0 mask is never revealed, on any card or side", () => {
        for (const card of [1, 2])
            for (const side of ["front", "back"] as const)
                expect(imageClozeDrawing(spec(card, side)).states[3]).toBe("hidden");
    });

    test("an asked mask under a hidden one: the hidden one stays hidden on the back (as Anki)", () => {
        const block = read(
            "image: x.png\nmask: 2 | big rect 0 0 1 1 |\nmask: 1 | small rect .4 .4 .1 .1 |",
        );
        expect(imageClozeDrawing(spec(1, "back", block)).states).toEqual(["hidden", "revealed"]);
    });

    test("the asked masks are drawn last, in their order", () => {
        const block = read(
            "image: x.png\nmask: 1 | a rect 0 0 .1 .1 |\nmask: 0 | z rect .5 .5 .1 .1 |\nmask: 1 | b rect .2 .2 .1 .1 |",
        );
        expect(imageClozeDrawing(spec(1, "front", block)).order).toEqual([1, 0, 2]);
    });
});

describe("the card spec", () => {
    test("round trip, with kind cloze", () => {
        const markdown = imageClozeCardMarkdown(spec(2, "back"));
        expect(markdown.startsWith("```fs-image-cloze-card\n")).toBe(true);
        const source = markdown.slice(markdown.indexOf("\n") + 1, markdown.lastIndexOf("\n```"));
        expect(parseImageClozeCardSpec(source)).toEqual(spec(2, "back"));
    });

    test("a card that is not one of the question's is refused", () => {
        const json = JSON.stringify(spec(4, "front", BLOCK, 0));
        expect(parseImageClozeCardSpec(json)).toBeNull();
        expect(parseImageClozeCardSpec(JSON.stringify(spec(4, "front", BLOCK, 4)))).not.toBeNull();
    });

    test("another kind, or a spec of the old card, is refused", () => {
        expect(
            parseImageClozeCardSpec(JSON.stringify({ ...spec(1, "front"), kind: "answers" })),
        ).toBeNull();
        expect(
            parseImageClozeCardSpec(JSON.stringify({ block: BLOCK, active: 0, side: "front" })),
        ).toBeNull();
        expect(parseImageClozeCardSpec("not json")).toBeNull();
    });

    test("a backtick in a hint cannot close the fence", () => {
        const block = read("image: x.png\nmask: 1 | a rect 0 0 .1 .1 | a `b` c");
        const markdown = imageClozeCardMarkdown(spec(1, "front", block));
        expect(markdown.split("\n")).toHaveLength(3);
    });
});

describe("imageClozeCardText", () => {
    test("a card of a block alone: its question and the hints it asks, in full", () => {
        const long = "x".repeat(200);
        const block = read(`image: x.png\nquestion: Q\nmask: 1 | a rect 0 0 .1 .1 | ${long}`);
        expect(imageClozeCardText(imageClozeCardMarkdown(spec(1, "front", block)))).toBe(
            `Q · ${long}`,
        );
    });

    test("no hint: the card number", () => {
        expect(imageClozeCardText(imageClozeCardMarkdown(spec(2, "front")))).toBe(
            "Name the chamber · Card 2",
        );
    });

    test("a card of text and image: the text, with the picture as its hints", () => {
        const markdown = `The [...] pumps.\n${imageClozeCardMarkdown(spec(1, "front"))}`;
        expect(imageClozeCardText(markdown)).toBe("The [...] pumps. [image: chamber, valve]");
    });

    test("not an image cloze card", () => {
        expect(imageClozeCardText("plain text")).toBeNull();
    });

    test("a block alone with no question: only what it asks, no default question (#55)", () => {
        const block = read(
            "image: x.png\nmask: 1 | a rect 0 0 .1 .1 | chamber\nmask: 2 | b rect .5 .5 .1 .1 |",
        );
        expect(imageClozeCardText(imageClozeCardMarkdown(spec(1, "front", block)))).toBe("chamber");
        expect(imageClozeCardText(imageClozeCardMarkdown(spec(2, "front", block)))).toBe("Card 2");
    });
});

describe("the question line and the size of a card (#55)", () => {
    test("a block alone with no question draws no question line", () => {
        const block = read("image: x.png\nmask: 1 | a rect 0 0 .1 .1 | chamber");
        const el = document.body.createDiv();
        renderImageClozeCard(el, appWith(true), "note.md", spec(1, "front", block));
        expect(el.querySelector(".fs-occ-question")).toBeNull();
        expect(el.textContent).not.toContain("What is hidden?");
    });

    test("a block with a question still shows it", () => {
        const el = document.body.createDiv();
        renderImageClozeCard(el, appWith(true), "note.md", spec(1, "front"));
        expect(el.querySelector(".fs-occ-question")?.textContent).toBe("Name the chamber");
    });

    test("a review card gives the picture the size the note gives it", () => {
        const block = read("image: [[Heart.png|300]]\nmask: 1 | a rect 0 0 .1 .1 | chamber");
        const el = document.body.createDiv();
        renderImageClozeCard(el, appWith(true), "note.md", spec(1, "front", block));
        const stage = el.querySelector<HTMLElement>(".fs-occ-stage");
        expect(stage?.style.getPropertyValue("--fs-occ-preview-width")).toBe("300px");
    });

    test("a review card of a picture with no size sets none", () => {
        const block = read("image: [[Heart.png]]\nmask: 1 | a rect 0 0 .1 .1 | chamber");
        const el = document.body.createDiv();
        renderImageClozeCard(el, appWith(true), "note.md", spec(1, "front", block));
        const stage = el.querySelector<HTMLElement>(".fs-occ-stage");
        expect(stage?.style.getPropertyValue("--fs-occ-preview-width")).toBe("");
    });
});

test("toOcclusionView keeps the geometry and puts the hint in the label", () => {
    const view = toOcclusionView(BLOCK);
    expect(view.masks[0]).toEqual({
        id: "a5l",
        shape: "rect",
        x: 0.3617,
        y: 0.3182,
        w: 0.2958,
        h: 0.3116,
        label: "chamber",
    });
    expect(view.question).toBe("Name the chamber");
});

describe("drawing into the page", () => {
    test("a front: asked masks last, the first asked one first among them, hint tags with the full hint as a tooltip", () => {
        const block = read(
            "image: x.png\nmask: 2 | a rect 0 0 .1 .1 | first\nmask: hh | z rect .5 .5 .1 .1 |\nmask: 2 | b rect .2 .2 .1 .1 | second",
        );
        const el = document.body.createDiv();
        renderImageClozeCard(el, appWith(true), "note.md", spec(2, "front", block));
        expect(el.hasClass("is-cloze")).toBe(true);
        const masks = [...el.querySelectorAll(".fs-mask")];
        expect(masks).toHaveLength(3);
        expect(masks[0].classList.contains("is-active")).toBe(false);
        expect(el.querySelector(".fs-mask.is-active")?.getAttribute("x")).toBe("0");
        const tags = [...el.querySelectorAll(".fs-occ-tag")];
        expect(tags.map((tag) => tag.textContent)).toEqual(["first", "second"]);
        expect(tags.map((tag) => tag.getAttribute("title"))).toEqual(["first", "second"]);
        expect(el.querySelector(".fs-occ-answer")).toBeNull();
    });

    test("a back has no answer line under the picture", () => {
        const el = document.body.createDiv();
        renderImageClozeCard(el, appWith(true), "note.md", spec(1, "back"));
        expect(el.hasClass("is-back")).toBe(true);
        expect(el.querySelector(".fs-occ-answer")).toBeNull();
        expect(el.querySelectorAll(".fs-mask.is-revealed")).toHaveLength(2);
    });

    test("a tap on a hint opens a bubble with all of it at its mask, and does not turn the card; a second tap closes it", () => {
        const host = document.body.createDiv();
        let turned = 0;
        host.addEventListener("click", () => turned++);
        const el = host.createDiv();
        renderImageClozeCard(el, appWith(true), "note.md", spec(1, "front"));
        const tags = el.querySelectorAll<HTMLElement>(".fs-occ-tag");
        tags[0].click();
        const bubble = el.querySelector(".fs-occ-hint-bubble");
        // A small "Hint" label over the hint itself
        expect(bubble?.querySelector(".fs-occ-hint-bubble-label")?.textContent).toBe("Hint");
        expect(bubble?.querySelector(".fs-occ-hint-bubble-text")?.textContent).toBe("chamber");
        expect(bubble?.getAttribute("role")).toBe("tooltip");
        // The mask it belongs to is marked while it is open
        expect(tags[0].classList.contains("is-open")).toBe(true);
        expect(turned).toBe(0);
        // Another mask's hint: one bubble at a time, and only that mask marked
        tags[1].click();
        expect(el.querySelectorAll(".fs-occ-hint-bubble")).toHaveLength(1);
        expect(el.querySelector(".fs-occ-hint-bubble-text")?.textContent).toBe("valve");
        expect(tags[0].classList.contains("is-open")).toBe(false);
        expect(tags[1].classList.contains("is-open")).toBe(true);
        tags[1].click();
        expect(el.querySelector(".fs-occ-hint-bubble")).toBeNull();
        expect(tags[1].classList.contains("is-open")).toBe(false);
    });

    test("a mask low on the picture has its bubble above it", () => {
        const block = read("image: x.png\nmask: 1 | a rect .1 .8 .1 .1 | low");
        const el = document.body.createDiv();
        renderImageClozeCard(el, appWith(true), "note.md", spec(1, "front", block));
        el.querySelector<HTMLElement>(".fs-occ-tag")?.click();
        expect(el.querySelector(".fs-occ-hint-bubble")?.classList.contains("is-above")).toBe(true);
    });

    test("an image that is not in the vault, on a card and in the note", () => {
        const card = document.body.createDiv();
        renderImageClozeCard(card, appWith(false), "note.md", spec(1, "front"));
        expect(card.querySelector(".fs-occ-missing")?.textContent).toContain("Heart.png");
        const note = document.body.createDiv();
        renderImageClozeNote(note, appWith(false), "note.md", SOURCE);
        expect(note.querySelector(".fs-occ-missing")?.textContent).toContain("Heart.png");
    });

    test("in the note every mask is outlined with its card field and hint", () => {
        const el = document.body.createDiv();
        renderImageClozeNote(el, appWith(true), "note.md", SOURCE);
        expect([...el.querySelectorAll(".fs-occ-tag")].map((tag) => tag.textContent)).toEqual([
            "1 · chamber",
            "2",
            "ash · valve",
            "0",
        ]);
    });

    test("a block with a line that cannot be read says which line", () => {
        const el = document.body.createDiv();
        renderImageClozeNote(el, appWith(true), "note.md", SOURCE.replace("mask: 2 ", "mask: x "));
        expect(el.querySelector(".fs-occ-missing")?.textContent).toBe(
            "Line 5 of this image cloze block cannot be read.",
        );
    });
});

test("an asked mask's hint is set as a label; a mask without one keeps the big question mark", () => {
    const el = document.body.createDiv();
    renderImageClozeCard(el, appWith(true), "note.md", spec(2, "front"));
    expect(el.querySelector(".fs-occ-tag.is-question")?.classList.contains("is-hint")).toBe(false);
    const other = document.body.createDiv();
    renderImageClozeCard(other, appWith(true), "note.md", spec(1, "front"));
    expect(other.querySelector(".fs-occ-tag.is-question")?.classList.contains("is-hint")).toBe(
        true,
    );
});

describe("the hint bubble for keyboards, screen readers, resizing and masks without a hint", () => {
    const key = (target: HTMLElement, name: string) => {
        const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
    };

    test("a hint is a button: reached by Tab, opened by Enter or Space, named by its whole hint, closed by Escape", () => {
        const host = document.body.createDiv();
        let keysThatReachedTheCard = 0;
        host.addEventListener("keydown", () => keysThatReachedTheCard++);
        const el = host.createDiv();
        renderImageClozeCard(el, appWith(true), "note.md", spec(1, "front"));
        const tag = el.querySelector<HTMLElement>(".fs-occ-tag");
        if (tag === null) throw new Error("no hint");
        expect(tag.getAttribute("role")).toBe("button");
        expect(tag.getAttribute("tabindex")).toBe("0");
        expect(tag.getAttribute("aria-label")).toBe("Hint: chamber");
        expect(tag.getAttribute("aria-expanded")).toBe("false");

        expect(key(tag, "Enter").defaultPrevented).toBe(true);
        const bubble = el.querySelector(".fs-occ-hint-bubble");
        expect(bubble).not.toBeNull();
        expect(tag.getAttribute("aria-expanded")).toBe("true");
        expect(tag.getAttribute("aria-describedby")).toBe(bubble?.id);
        expect(bubble?.id).not.toBe("");

        key(tag, "Escape");
        expect(el.querySelector(".fs-occ-hint-bubble")).toBeNull();
        expect(tag.getAttribute("aria-expanded")).toBe("false");
        key(tag, " ");
        expect(el.querySelector(".fs-occ-hint-bubble")).not.toBeNull();
        // None of these keys reached the review screen's shortcuts (Space shows the answer there)
        expect(keysThatReachedTheCard).toBe(0);
    });

    test("an open bubble closes when the picture changes size", () => {
        const observers: (() => void)[] = [];
        const original = (window as unknown as Record<string, unknown>).ResizeObserver;
        (window as unknown as Record<string, unknown>).ResizeObserver = class {
            constructor(callback: () => void) {
                observers.push(callback);
            }
            observe(): void {}
            disconnect(): void {}
        };
        try {
            const el = document.body.createDiv();
            renderImageClozeCard(el, appWith(true), "note.md", spec(1, "front"));
            el.querySelector<HTMLElement>(".fs-occ-tag")?.click();
            expect(el.querySelector(".fs-occ-hint-bubble")).not.toBeNull();
            // A browser reports once when it starts watching: that is not a resize
            observers.forEach((callback) => callback());
            expect(el.querySelector(".fs-occ-hint-bubble")).not.toBeNull();
            observers.forEach((callback) => callback());
            expect(el.querySelector(".fs-occ-hint-bubble")).toBeNull();
        } finally {
            (window as unknown as Record<string, unknown>).ResizeObserver = original;
        }
    });

    test("a mask without a hint shows ? and its tap reaches the card, as before: no empty bubble", () => {
        const host = document.body.createDiv();
        let turned = 0;
        host.addEventListener("click", () => turned++);
        const el = host.createDiv();
        renderImageClozeCard(el, appWith(true), "note.md", spec(2, "front"));
        const tag = el.querySelector<HTMLElement>(".fs-occ-tag.is-question");
        expect(tag?.textContent).toBe("?");
        tag?.click();
        expect(el.querySelector(".fs-occ-hint-bubble")).toBeNull();
        expect(turned).toBe(1);
        expect(tag?.getAttribute("role")).toBeNull();
    });
});
