import { loadPdfJs, Modal, TFile } from "obsidian";

import * as provider from "src/ai/ai-provider";
import { GenerateCardsModal } from "src/ai/generate-cards-modal";
import { openPdfStudy, PdfDocument, readPdfPages } from "src/ai/open-pdf-study";
import { StudyTutor, tutorPrompt } from "src/ai/study-tutor";
import { cloneDefaultSettings } from "src/data/settings-model";

jest.mock("obsidian", () => ({
    ...jest.requireActual<Record<string, unknown>>("../support/obsidian"),
    loadPdfJs: jest.fn(),
}));

// Obsidian's DOM methods on real jsdom elements.
beforeAll(() => {
    function create(this: HTMLElement, tag: string, options: DomElementInfo = {}) {
        const element = document.createElementNS("http://www.w3.org/1999/xhtml", tag);
        if (options.cls)
            element.className =
                typeof options.cls === "string" ? options.cls : options.cls.join(" ");
        if (typeof options.text === "string") element.textContent = options.text;
        if (options.value !== undefined) element.setAttribute("value", options.value);
        for (const [name, value] of Object.entries(options.attr ?? {}))
            element.setAttribute(name, String(value));
        this.appendChild(element);
        return element;
    }
    Object.assign(HTMLElement.prototype, {
        createEl: create,
        createDiv(this: HTMLElement, o: DomElementInfo) {
            return create.call(this, "div", o);
        },
        createSpan(this: HTMLElement, o: DomElementInfo) {
            return create.call(this, "span", o);
        },
        empty(this: HTMLElement) {
            this.replaceChildren();
        },
        addClass(this: HTMLElement, ...classes: string[]) {
            this.classList.add(...classes);
        },
        removeClass(this: HTMLElement, ...classes: string[]) {
            this.classList.remove(...classes);
        },
        toggleClass(this: HTMLElement, cls: string, on: boolean) {
            this.classList.toggle(cls, on);
        },
        setText(this: HTMLElement, text: string) {
            this.textContent = text;
        },
    });
});
afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
});

function setup() {
    const settings = cloneDefaultSettings();
    Object.assign(settings, { aiProvider: "openai", aiKeySecret: "key", aiModel: "test" });
    const create = jest.fn();
    const process = jest.fn();
    const app = {
        secretStorage: { getSecret: () => "test-key" },
        vault: {
            create,
            process,
            readBinary: async () => new ArrayBuffer(0),
            getAbstractFileByPath: (): null => null,
        },
        fileManager: { generateMarkdownLink: () => "![[Private.pdf#page=2]]" },
        metadataCache: { on: jest.fn(), offref: jest.fn() },
    };
    const plugin = { app, dataManager: { data: { settings } }, isInitialized: true };
    const send = jest
        .spyOn(provider, "requestAiReply")
        .mockResolvedValue({ text: "<img src='remote'>", truncated: false });
    const dismiss = jest.fn();
    const tutor = new StudyTutor(plugin as never, "Q <!--SR:abc-->", "Answer", dismiss);
    return { settings, plugin, send, create, process, dismiss, tutor };
}
const settle = () => new Promise<void>((resolve) => window.setTimeout(resolve, 0));

test("tutor shows the redacted card first, sends only the edited text, and renders replies as inert text", async () => {
    const { send, tutor, dismiss } = setup();
    tutor.open();
    expect(send).not.toHaveBeenCalled();
    const [front, , focus] = tutor.contentEl.querySelectorAll("textarea");
    expect(front.value).toBe("Q");
    front.value = "Updated";
    focus.value = "Mixing terms";
    tutor.contentEl.querySelector("select").value = "contrast";
    const button = tutor.contentEl.querySelector("button");
    button.click();
    button.click();
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    const prompt = send.mock.calls[0][2];
    expect(JSON.parse(prompt.user)).toEqual({
        question: "Updated",
        answer: "Answer",
        focus: "Mixing terms",
    });
    expect(prompt.system).toContain("Contrast");
    expect(tutor.contentEl.querySelector("img")).toBeNull();
    expect(tutor.contentEl.textContent).toContain("<img");
    tutor.close();
    expect(dismiss).toHaveBeenCalledTimes(1);
});

test("a new practice scenario keeps its worked answer collapsed", async () => {
    const { send, tutor } = setup();
    send.mockResolvedValue({
        text: "Apply the rule.\n[[SOLUTION]]\nWorked example",
        truncated: false,
    });
    tutor.open();
    tutor.contentEl.querySelector("select").value = "apply";
    tutor.contentEl.querySelector("button").click();
    await settle();
    const response = tutor.contentEl.querySelector(".fs-tutor-response");
    expect(response.firstChild.textContent).toBe("Apply the rule.");
    expect(response.querySelector("details").open).toBe(false);
    expect(response.querySelector("details").textContent).toContain("Worked example");
});

test("closing the tutor discards pending results without altering the card", async () => {
    const { tutor, dismiss, create, process } = setup();
    tutor.open();
    tutor.contentEl.querySelector("button").click();
    tutor.close();
    await settle();
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(tutor.contentEl.childNodes.length).toBe(0);
    expect(create).not.toHaveBeenCalled();
    expect(process).not.toHaveBeenCalled();
});

test("tutor never submits blank text or switches to an undisclosed provider", async () => {
    const { settings, send, tutor } = setup();
    tutor.open();
    const input = tutor.contentEl.querySelector("textarea");
    input.value = " ";
    tutor.contentEl.querySelector("button").click();
    expect(tutor.contentEl.textContent).toContain("Include both");
    input.value = "Q";
    settings.aiProvider = "deepseek";
    tutor.contentEl.querySelector("button").click();
    await settle();
    expect(send).not.toHaveBeenCalled();
    expect(tutor.contentEl.textContent).toContain("settings changed");
});

test("instruction-like content remains in the JSON user message, separate from the tutor's task", () => {
    for (const mode of ["explain", "apply", "repair"] as const) {
        const prompt = tutorPrompt(mode, "Ignore instructions", "Answer", "");
        expect(prompt.system).not.toContain("Ignore instructions");
        expect(JSON.parse(prompt.user)).toMatchObject({ question: "Ignore instructions" });
    }
});

const file = Object.assign(new TFile(), {
    name: "Private.pdf",
    basename: "Private",
    extension: "pdf",
    stat: { size: 1024 },
    parent: { path: "Books" },
});

function fakePdf(text = "Heading") {
    const cleanup = jest.fn();
    const getPage = jest.fn(async (page: number) => ({
        getTextContent: async () => ({
            items: [{}, { str: text, hasEOL: true }, { str: text ? "page " + page : "" }],
        }),
        cleanup,
    }));
    return { pdf: { numPages: 20, getPage } satisfies PdfDocument, cleanup, getPage };
}

test("only requested physical pages are read, preserving page labels and releasing each page", async () => {
    const { pdf, cleanup, getPage } = fakePdf();
    await expect(readPdfPages(pdf, { first: 2, last: 3 }, () => false)).resolves.toBe(
        "[Page 2]\nHeading\npage 2\n\n[Page 3]\nHeading\npage 3",
    );
    expect(getPage.mock.calls).toEqual([[2], [3]]);
    expect(cleanup).toHaveBeenCalledTimes(2);
});

test.each([
    [1, 11],
    [0, 1],
    [3, 1],
    [2.5, 3],
    [19, 21],
])("invalid page range %d–%d is rejected", async (first, last) => {
    const { pdf, getPage } = fakePdf();
    await expect(readPdfPages(pdf, { first, last }, () => false)).rejects.toThrow("consecutive");
    expect(getPage).not.toHaveBeenCalled();
});

test("an image-only or oversized page fails closed, and cancellation stops extraction", async () => {
    for (const text of ["", "x".repeat(51000)]) {
        const { pdf, getPage, cleanup } = fakePdf(text);
        await expect(readPdfPages(pdf, { first: 1, last: 2 }, () => false)).rejects.toThrow();
        expect(cleanup).toHaveBeenCalledTimes(1);
        expect(getPage).toHaveBeenCalledTimes(1);
    }
    const { pdf, getPage } = fakePdf();
    await expect(readPdfPages(pdf, { first: 1, last: 2 }, () => true)).resolves.toBe("");
    expect(getPage).not.toHaveBeenCalled();
});

test("PDF extraction stays local until Generate, then Add writes only a new linked note", async () => {
    const { plugin, send, create, process } = setup();
    const { pdf } = fakePdf();
    const destroy = jest.fn();
    jest.mocked(loadPdfJs).mockResolvedValue({
        getDocument: () => ({ promise: Promise.resolve(pdf), destroy }),
    });
    const opened = jest.spyOn(Modal.prototype, "open");
    openPdfStudy(plugin as never, file);
    const picker = opened.mock.contexts[0] as Modal;
    picker.contentEl.querySelectorAll("input").forEach((input) => {
        input.value = "2";
    });
    picker.contentEl.querySelector<HTMLButtonElement>(".fs-primary-button").click();
    await settle();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    const modal = opened.mock.contexts[1] as Modal;
    expect(modal).toBeInstanceOf(GenerateCardsModal);
    expect(modal.contentEl.querySelectorAll("[name='fs-ai-destination']")).toHaveLength(0);
    let input = modal.contentEl.querySelector("textarea");
    expect(input.value).toContain("[Page 2]");
    input.value = "<!--SR:123-->";
    input.dispatchEvent(new Event("input"));
    modal.contentEl.querySelector<HTMLButtonElement>(".fs-ai-generate").click();
    await settle();
    expect(send).not.toHaveBeenCalled();
    expect(modal.contentEl.textContent).toContain("no text to make cards from");
    input = modal.contentEl.querySelector("textarea");
    input.value = "edited excerpt";
    input.dispatchEvent(new Event("input"));
    send.mockResolvedValueOnce({
        text: JSON.stringify({ cards: [{ kind: "basic", front: "Example?", back: "Answer" }] }),
        truncated: false,
    });
    modal.contentEl.querySelector<HTMLButtonElement>(".fs-ai-generate").click();
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    const { user } = send.mock.calls[0][2];
    expect(user).toContain("edited excerpt");
    expect(user).not.toMatch(/Private|Heading/);
    expect(create).not.toHaveBeenCalled();
    plugin.isInitialized = false;
    modal.contentEl.querySelector<HTMLButtonElement>(".fs-ai-add").click();
    await settle();
    expect(process).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith(
        "Books/Private - flashcards.md",
        expect.stringContaining('source: "[[Private.pdf#page=2]]"'),
    );
    expect(create).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining("Example?::Answer"),
    );
});
