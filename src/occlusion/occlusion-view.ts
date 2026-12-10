import { App, Component, MarkdownRenderer, Platform, setIcon, TFile } from "obsidian";

import { t } from "src/lang/translate";
import {
    formatOcclusionBlock,
    imagePathOf,
    OcclusionBlock,
    parseOcclusionBlock,
    previewSizeOf,
} from "src/occlusion/occlusion-block";
import { cardScrollTop } from "src/occlusion/occlusion-geometry";
import { typedAnswerTarget } from "src/scheduling/typed-answer";

export const OCCLUSION_CARD_LANG = "fs-occlusion-card";

// A backslash and "u0060": the JSON escape of a backtick
const BACKTICK_ESCAPE = "\\" + "u0060";

export interface OcclusionCardSpec {
    block: OcclusionBlock;
    active: number;
    side: "front" | "back";
}

export type MaskState = "hidden-active" | "hidden" | "revealed" | "none";

/**
 * A fenced block that the study screen renders through MarkdownRenderer, where the card is drawn by our code block
 * processor: "```fs-occlusion-card\n<json>\n```". The JSON is on one line, and a backtick in it is escaped, so no
 * label can close the fence early.
 */
export function occlusionCardMarkdown(
    block: OcclusionBlock,
    active: number,
    side: "front" | "back",
): string {
    const json = JSON.stringify({ block, active, side }).replaceAll("`", BACKTICK_ESCAPE);
    return "```" + OCCLUSION_CARD_LANG + "\n" + json + "\n```";
}

/** The card the source of an `fs-occlusion-card` block describes, or null when it is not a valid one. */
export function parseOcclusionCardSpec(source: string): OcclusionCardSpec | null {
    let raw: unknown;
    try {
        raw = JSON.parse(source);
    } catch {
        return null;
    }
    if (typeof raw !== "object" || raw === null) return null;
    const { block: rawBlock, active, side } = raw as Record<string, unknown>;
    if (side !== "front" && side !== "back") return null;

    // A block that is typed by hand goes through the block format, the one place that knows what a valid block is.
    // Writing something that is not a block throws.
    let block: OcclusionBlock | null;
    try {
        block = parseOcclusionBlock(formatOcclusionBlock(rawBlock as OcclusionBlock));
    } catch {
        return null;
    }
    if (block === null || typeof active !== "number") return null;
    if (!Number.isInteger(active) || active < 0 || active >= block.masks.length) return null;
    return { block, active, side };
}

/**
 * Which masks are drawn filled, outlined (revealed) or not at all. The active mask is the one the card asks about.
 * "Hide all" draws the other masks too, on both sides, as Anki does; "hide one" draws only the active one.
 */
export function maskStates(spec: OcclusionCardSpec): MaskState[] {
    return spec.block.masks.map((_mask, index) => {
        if (index === spec.active) return spec.side === "front" ? "hidden-active" : "revealed";
        return spec.block.mode === "hide-all" ? "hidden" : "none";
    });
}

/** The card that the markdown of an occlusion card (a front or a back) describes, or null when it is not one. */
function occlusionSpecOf(markdown: string): OcclusionCardSpec | null {
    if (!markdown.startsWith("```" + OCCLUSION_CARD_LANG + "\n")) return null;
    return parseOcclusionCardSpec(
        markdown.slice(markdown.indexOf("\n") + 1, markdown.lastIndexOf("\n```")),
    );
}

/**
 * The question written on an occlusion card's block ("" when the block has none), or null when the text is not the
 * markdown of an occlusion card. For places that list a card without drawing its picture.
 */
export function occlusionQuestionOf(markdown: string): string | null {
    return occlusionSpecOf(markdown)?.block.question ?? null;
}

/**
 * The text to type for an occlusion card: the label of the mask that the card asks about, when it is short plain text
 * (see `typedAnswerTarget`). Null for a card whose label is empty or is not plain text, and for anything that is not an
 * occlusion card. The front or the back of the card serves: both name the same mask.
 */
export function occlusionTypedTarget(markdown: string): string | null {
    const spec = occlusionSpecOf(markdown);
    return spec === null ? null : typedAnswerTarget(spec.block.masks[spec.active].label);
}

/**
 * A card as one line of text, for the places that show a card's front outside the study screen (card info): its
 * question and the label of its mask. Null when the text is not the markdown of an occlusion card.
 */
export function occlusionCardText(markdown: string): string | null {
    const spec = occlusionSpecOf(markdown);
    if (spec === null) return null;
    const mask = spec.block.masks[spec.active];
    const question = spec.block.question || t("OCCLUSION_DEFAULT_QUESTION");
    return `${question} · ${mask.label || t("OCCLUSION_MASK_NUMBER", { n: spec.active + 1 })}`;
}

/** A label without the Markdown symbols, for the room inside a mask. The full label is rendered below the image. */
export function plainLabel(markdown: string): string {
    return markdown
        .replaceAll(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
        .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replaceAll(/\*\*|__|==|~~|[*`]|\b_|_\b/g, "")
        .trim();
}

/** The image file of a block, found the way Obsidian finds a link, from the note that has the block. */
export function resolveImagePath(app: App, image: string, sourcePath: string): TFile | null {
    return app.metadataCache.getFirstLinkpathDest(imagePathOf(image), sourcePath);
}

/** A fraction of the image as a CSS percentage. */
export const percent = (fraction: number): string => `${(fraction * 100).toFixed(3)}%`;

/**
 * Sizes the stage for an image: as wide as the container allows, no wider than the image itself, and no taller than
 * `--fs-occ-max-h`. The stage is the box that the mask overlays are drawn in, so it has to be exactly the image.
 */
export function fitStageToImage(stage: HTMLElement, img: HTMLImageElement): void {
    const fit = () => {
        if (img.naturalWidth === 0 || img.naturalHeight === 0) return;
        stage.setCssProps({
            "--fs-occ-ratio": String(img.naturalWidth / img.naturalHeight),
            "--fs-occ-natural": `${img.naturalWidth}px`,
        });
    };
    img.addEventListener("load", fit);
    if (img.complete) fit();
}

/**
 * Scrolls a review card so that the mask that the card asks about is in view: the card scrolls, because its picture is as
 * wide as the card and may be taller than it. Also, when the picture is zoomed and so wider than the card, the picture
 * is scrolled sideways to the mask. Only the card's own scrolling area is moved, never the window.
 */
function scrollCardToMask(el: HTMLElement, scroller: HTMLElement, stage: HTMLElement): void {
    const mask = stage.querySelector(".fs-mask.is-active, .fs-mask.is-revealed");
    const host = el.closest<HTMLElement>(".fs-content");
    if (mask === null || host === null || !el.isConnected) return;

    const hostBox = host.getBoundingClientRect();
    const inContent = (box: DOMRect) => ({
        top: box.top - hostBox.top - host.clientTop + host.scrollTop,
        bottom: box.bottom - hostBox.top - host.clientTop + host.scrollTop,
    });
    const stageBounds = inContent(stage.getBoundingClientRect());
    const answer = el.querySelector<HTMLElement>(".fs-occ-answer");
    const gap = Number.parseFloat(el.win.getComputedStyle(el).rowGap) || 0;
    host.scrollTo({
        top: cardScrollTop({
            view: host.clientHeight,
            content: host.scrollHeight,
            lead: inContent(el.getBoundingClientRect()).top,
            // The answer is under the picture
            label:
                answer === null ? null : { bottom: stageBounds.bottom + gap + answer.offsetHeight },
            mask: inContent(mask.getBoundingClientRect()),
            stage: stageBounds,
        }),
    });

    const stageBox = stage.getBoundingClientRect();
    const maskBox = mask.getBoundingClientRect();
    scroller.scrollLeft =
        (maskBox.left + maskBox.right) / 2 - stageBox.left - scroller.clientWidth / 2;
}

/**
 * A bubble with a mask's whole hint: a small "Hint" label over the hint, on a raised card whose arrow points at the
 * mask, which is ringed while the bubble is open. It goes under the mask, or above it when there is no room under it,
 * or, when neither fits, floats over the picture (the arrow hidden), so it is never cut off by the picture's frame and
 * only scrolls for a hint taller than the picture itself.
 */
function showHintBubble(
    stage: HTMLElement,
    tag: HTMLElement,
    mask: OcclusionBlock["masks"][number],
    index: number,
): void {
    const bubble = stage.createDiv({ cls: "fs-occ-hint-bubble" });
    bubble.setAttribute("role", "tooltip");
    bubble.setAttribute("data-mask", String(index));
    bubble.id = `fs-occ-hint-${++hintBubbleCount}`;
    const label = bubble.createDiv({ cls: "fs-occ-hint-bubble-label" });
    setIcon(label.createSpan({ cls: "fs-occ-hint-bubble-icon" }), "lightbulb");
    label.createSpan({ text: t("IMAGE_CLOZE_HINT_FIELD") });
    bubble.createDiv({ cls: "fs-occ-hint-bubble-text", text: plainLabel(mask.label) });
    tag.addClass("is-open");
    tag.setAttribute("aria-expanded", "true");
    tag.setAttribute("aria-describedby", bubble.id);

    const width = stage.clientWidth;
    const height = stage.clientHeight;
    const gap = 12;
    const edge = 6;
    bubble.setCssProps({ "--fs-occ-room": height > 0 ? `${height - 2 * edge}px` : "none" });
    const tall = bubble.offsetHeight;
    const maskTop = mask.y * height;
    const maskBottom = (mask.y + mask.h) * height;
    let place: "below" | "above" | "floating";
    let top: number;
    if (height === 0) {
        // Not laid out yet: by where the mask is on the picture
        place = mask.y + mask.h > 0.6 ? "above" : "below";
        top = 0;
    } else if (maskBottom + gap + tall <= height - edge) {
        place = "below";
        top = maskBottom + gap;
    } else if (maskTop - gap - tall >= edge) {
        place = "above";
        top = maskTop - gap - tall;
    } else {
        place = "floating";
        top = Math.max(edge, height - tall - edge);
    }
    bubble.toggleClass("is-above", place === "above");
    bubble.toggleClass("is-floating", place === "floating");

    // Centred on the mask, never past the picture's sides; the arrow stays on the mask
    const centre = (mask.x + mask.w / 2) * width;
    const left = Math.max(
        edge,
        Math.min(centre - bubble.offsetWidth / 2, width - bubble.offsetWidth - edge),
    );
    bubble.setCssProps({
        "--fs-occ-bubble-top": `${top}px`,
        "--fs-occ-left": `${left}px`,
        "--fs-occ-arrow": `${centre - left}px`,
    });
    bubble.addEventListener("click", (event) => {
        event.stopPropagation();
        closeHintBubble(stage);
    });

    // Placed for the picture's size when it opened: a new size (a narrower pane, a turned phone) closes it rather than
    // leave it where it no longer fits. A browser reports once when it starts watching, which is not a resize
    if (typeof ResizeObserver !== "undefined") {
        let first = true;
        const watcher = new ResizeObserver(() => {
            if (first) first = false;
            else closeHintBubble(stage);
        });
        watcher.observe(stage);
        resizeWatchers.set(bubble, watcher);
    }
}

/** Ids for hint bubbles, so a mask's button can name the bubble it opened. */
let hintBubbleCount = 0;

/** What closes an open bubble when the picture changes size, by bubble. */
const resizeWatchers = new WeakMap<HTMLElement, { disconnect(): void }>();

/**
 * A mask's hint as a button: reached with Tab, named by the whole hint, opened with a tap, a click, Enter or Space, and
 * closed with Escape or another tap. It is not a tap or a key for the card: none of these turn it or answer it.
 */
function makeHintButton(
    stage: HTMLElement,
    tag: HTMLElement,
    mask: OcclusionBlock["masks"][number],
    index: number,
): void {
    tag.setAttribute("title", mask.label);
    tag.setAttribute("role", "button");
    tag.setAttribute("tabindex", "0");
    tag.setAttribute("aria-label", `${t("IMAGE_CLOZE_HINT_FIELD")}: ${plainLabel(mask.label)}`);
    tag.setAttribute("aria-expanded", "false");
    const toggle = () => {
        const open = stage.querySelector(".fs-occ-hint-bubble");
        const same = open?.getAttribute("data-mask") === String(index);
        closeHintBubble(stage);
        if (!same) showHintBubble(stage, tag, mask, index);
    };
    tag.addEventListener("click", (event) => {
        event.stopPropagation();
        toggle();
    });
    tag.addEventListener("keydown", (event) => {
        const open = tag.getAttribute("aria-expanded") === "true";
        if (event.key !== "Enter" && event.key !== " " && !(event.key === "Escape" && open)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") closeHintBubble(stage);
        else toggle();
    });
}

/** Closes the open hint bubble of a picture, if any, and unmarks its mask. */
function closeHintBubble(stage: HTMLElement): void {
    const bubble = stage.querySelector<HTMLElement>(".fs-occ-hint-bubble");
    if (bubble !== null) {
        resizeWatchers.get(bubble)?.disconnect();
        bubble.remove();
    }
    stage.querySelectorAll(".fs-occ-tag.is-open").forEach((open) => {
        open.removeClass("is-open");
        open.setAttribute("aria-expanded", "false");
        open.removeAttribute("aria-describedby");
    });
}

/** How an image cloze card differs from an image occlusion card when it is drawn. Left out: as image occlusion. */
export interface OcclusionRenderOptions {
    /** The text on each mask, by mask index ("" for none), in place of "?" and the labels. */
    tags?: string[];
    /** The order the masks are drawn in, by index: the last is on top. */
    order?: number[];
    /** False: no answer under the picture. */
    answerLine?: boolean;
    /** False: no question above the picture. */
    questionLine?: boolean;
    /** The side of the card, when it does not follow from a revealed mask. */
    side?: "front" | "back";
    /** An image cloze card: class `is-cloze`, and each tag's full text (the mask's label) as its tooltip. */
    cloze?: boolean;
    /** False: the card opens at its top, not scrolled to the asked mask (a card whose text asks first). */
    scrollToMask?: boolean;
}

/**
 * Draws a block into `el`: the image, and over it a mask for each state. `states` is what maskStates gives for a
 * review card, or "labels" for the note's own view, where every mask is outlined with its label in it.
 *
 * On the back of a card the mask that is revealed is an outline, and its label is rendered as Markdown under the
 * image, which needs `owner` (the component whose lifetime the render belongs to).
 *
 * @returns The stage the image and masks are in, or null when the image is not in the vault.
 */
export function renderOcclusion(
    el: HTMLElement,
    app: App,
    sourcePath: string,
    block: OcclusionBlock,
    states: MaskState[] | "labels",
    owner?: Component,
    options: OcclusionRenderOptions = {},
): HTMLElement | null {
    el.empty();
    el.addClass("fs-studio", "fs-occ");
    el.removeClass("is-front", "is-back", "is-note", "is-cloze");
    if (options.cloze === true) el.addClass("is-cloze");
    const revealed = states === "labels" ? -1 : states.indexOf("revealed");
    const back = options.side === undefined ? revealed >= 0 : options.side === "back";
    el.addClass(states === "labels" ? "is-note" : back ? "is-back" : "is-front");

    if (states !== "labels" && options.questionLine !== false) {
        el.createDiv({
            cls: "fs-occ-question",
            text: block.question || t("OCCLUSION_DEFAULT_QUESTION"),
        });
    }

    // On the back the label is also written under the picture. It is the answer, so it shows without the picture too.
    const addAnswer = () => {
        if (options.answerLine === false) return;
        if (revealed < 0 || block.masks[revealed].label.length === 0) return;
        const answer = el.createDiv({ cls: "fs-occ-answer" });
        if (owner === undefined) answer.setText(block.masks[revealed].label);
        else
            void MarkdownRenderer.render(
                app,
                block.masks[revealed].label,
                answer,
                sourcePath,
                owner,
            );
    };

    const file = resolveImagePath(app, block.image, sourcePath);
    if (file === null) {
        el.createDiv({
            cls: "fs-occ-missing",
            text: t("OCCLUSION_IMAGE_MISSING", { path: imagePathOf(block.image) }),
        });
        addAnswer();
        return null;
    }

    // The frame holds the zoom button, which stays in the corner while the zoomed picture scrolls in the box inside it
    const frame = el.createDiv({ cls: "fs-occ-frame" });
    const scroller = frame.createDiv({ cls: "fs-occ-scroll" });
    const stage = scroller.createDiv({ cls: "fs-occ-stage" });
    const img = stage.createEl("img", {
        cls: "fs-occ-image",
        attr: { src: app.vault.getResourcePath(file), alt: file.name, draggable: "false" },
    });
    // The size the note gives the picture, in the note and on a review card alike (#55); a picture without one keeps
    // the usual size
    const size = previewSizeOf(block.image);
    if (size !== null) {
        // A box (300x200): as wide as fits in it with the picture's proportions, so the masks stay on the picture
        const width =
            size.height === null
                ? `${size.width}px`
                : `min(${size.width}px, calc(${size.height}px * var(--fs-occ-ratio, 1.5)))`;
        stage.setCssProps({ "--fs-occ-preview-width": width });
    }
    fitStageToImage(stage, img);
    const overlay = stage.createSvg("svg", {
        cls: "fs-occ-overlay",
        attr: { viewBox: "0 0 1 1", preserveAspectRatio: "none", "aria-hidden": "true" },
    });

    const order = options.order ?? block.masks.map((_mask, index) => index);
    order.forEach((index) => {
        const mask = block.masks[index];
        const state: MaskState = states === "labels" ? "revealed" : states[index];
        if (state === "none") return;

        // A list, not a space separated string: createSvg adds a string as one class token, which throws on a space
        const cls = [
            "fs-mask",
            state === "hidden-active" ? "is-active" : "",
            state === "revealed" ? "is-revealed" : "",
        ].filter((name) => name.length > 0);
        if (mask.shape === "ellipse") {
            overlay.createSvg("ellipse", {
                cls,
                attr: {
                    cx: mask.x + mask.w / 2,
                    cy: mask.y + mask.h / 2,
                    rx: mask.w / 2,
                    ry: mask.h / 2,
                },
            });
        } else {
            overlay.createSvg("rect", {
                cls,
                attr: { x: mask.x, y: mask.y, width: mask.w, height: mask.h },
            });
        }

        // "?" in the mask that the card asks about. The labels are on the masks only in the note's own view: on the
        // back of a card the answer is under the picture, which usually has the label written on it already
        const text =
            options.tags !== undefined
                ? options.tags[index]
                : state === "hidden-active"
                  ? "?"
                  : states === "labels"
                    ? plainLabel(mask.label)
                    : "";
        if (text.length === 0) return;
        const tag = stage.createDiv({
            cls: state === "hidden-active" ? "fs-occ-tag is-question" : "fs-occ-tag",
        });
        tag.createSpan({ cls: "fs-occ-tag-text", text });
        // A hint on an asked mask is words, not the lone "?": it is set as a label, not as the big question mark
        if (options.cloze === true && state === "hidden-active" && text !== "?")
            tag.addClass("is-hint");
        // A mask with a hint: the hint is clipped to the mask, and the whole of it opens in a bubble. A mask without one
        // has nothing to open, so its tap stays a tap on the card
        if (options.cloze === true && mask.label.length > 0)
            makeHintButton(stage, tag, mask, index);
        tag.setCssProps({
            "--fs-occ-x": percent(mask.x),
            "--fs-occ-y": percent(mask.y),
            "--fs-occ-w": percent(mask.w),
            "--fs-occ-h": percent(mask.h),
        });
    });

    // A review card has the picture as wide as the card, which may be taller than the card: the card is scrolled to the
    // mask when the picture has loaded (after two frames: the card sets its own scroll to the top when it is drawn).
    const card = states !== "labels";
    const scroll = () => scrollCardToMask(el, scroller, stage);
    if (card && options.scrollToMask !== false) {
        const later = () =>
            el.win.requestAnimationFrame(() => el.win.requestAnimationFrame(scroll));
        img.addEventListener("load", later);
        if (img.complete) later();
    }

    // On the back of a card, a click or a tap on the picture, or on the button in its corner, zooms it. It is not a click
    // on the card, which has nothing more to show. On the front there is no zoom: a click or a tap on the picture is a
    // click on the card, which shows the answer, as on every other card. In a note, on a phone, the picture zooms too.
    const zoomable = (card && back) || (!card && Platform.isMobile);
    if (zoomable) {
        const button =
            card && back
                ? frame.createEl("button", { cls: "fs-occ-zoom", attr: { type: "button" } })
                : null;
        const showZoom = () => {
            if (button === null) return;
            const zoomed = stage.hasClass("is-zoomed");
            setIcon(button, zoomed ? "zoom-out" : "zoom-in");
            button.setAttribute(
                "aria-label",
                t(zoomed ? "OCCLUSION_ZOOM_OUT" : "OCCLUSION_ZOOM_IN"),
            );
        };
        const toggleZoom = (event: Event) => {
            event.stopPropagation();
            stage.toggleClass("is-zoomed", !stage.hasClass("is-zoomed"));
            showZoom();
            if (card) el.win.requestAnimationFrame(scroll);
        };
        showZoom();
        button?.addEventListener("click", toggleZoom);
        img.addEventListener("click", toggleZoom);
    }

    addAnswer();
    return stage;
}
