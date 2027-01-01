import { Platform } from "obsidian";

import { StudyTutor } from "src/ai/study-tutor";
import { CardType } from "src/data/data-structures/card/question";
import { DEFAULT_SETTINGS, StudioSettings } from "src/data/settings-model";
import { FlashcardReviewMode } from "src/scheduling/review/review-mode";
import { ReviewResponse } from "src/scheduling/schedule/review-item";
import CardContainer from "src/ui/obsidian-ui-components/content-container/card-container/card-screen";
import type { ToolbarHandlers } from "src/ui/obsidian-ui-components/content-container/card-container/toolbar/card-toolbar";
import {
    CardState,
    SessionData,
} from "src/ui/obsidian-ui-components/content-container/session-data";
import { TextDirection } from "src/utils/text";

// A plain element, made without the helpers Obsidian adds (createDiv and the like), which jsdom does not have
const mockElement = (tag: string): HTMLElement =>
    document.createElementNS("http://www.w3.org/1999/xhtml", tag);

// Obsidian is not there in a unit test: a stand-in renderer that fills in the text when told to, so a test can act
// while a card is still being drawn
type Pending = { text: string; el: HTMLElement; done: () => void };
const pending: Pending[] = [];
let autoRender = true;

jest.mock("obsidian", () => ({
    ...jest.requireActual<Record<string, unknown>>("../support/obsidian"),
    ButtonComponent: class {},
    DropdownComponent: class {},
    MarkdownRenderer: {
        render: (_app: unknown, text: string, el: HTMLElement) =>
            new Promise<void>((resolve) => {
                const done = () => {
                    el.appendChild(document.createTextNode(text));
                    resolve();
                };
                if (autoRender) done();
                else pending.push({ text, el, done });
            }),
    },
}));

let mockToolbar: ToolbarHandlers;

// The bar above the card and the answer buttons have screens of their own; here they only need to be there
jest.mock(
    "src/ui/obsidian-ui-components/content-container/card-container/toolbar/card-toolbar",
    () => ({
        __esModule: true,
        default: class {
            constructor(_parent: HTMLElement, _showDelete: boolean, handlers: ToolbarHandlers) {
                mockToolbar = handlers;
            }
            setTypeAnswersToggle = jest.fn();
            setSpeakHandler = jest.fn();
            setResetButtonDisabled = jest.fn();
            updateInfo = jest.fn();
            setSessionAnswers = jest.fn();
            markSessionComplete = jest.fn();
        },
    }),
);
jest.mock(
    "src/ui/obsidian-ui-components/content-container/card-container/response-section/answer-row",
    () => ({
        __esModule: true,
        default: class {
            responseEl = mockElement("div");
            defaultButton = { buttonEl: mockElement("button") };
            resetResponseButtons = jest.fn();
            hideAllButtons = jest.fn();
            showRatingButtons = jest.fn();
            setSuggested = jest.fn();
        },
    }),
);

// The helpers Obsidian adds to every element
function make(parent: HTMLElement, tag: string, options: DomElementInfo | string = {}) {
    const o: DomElementInfo = typeof options === "string" ? { cls: options } : options;
    const el = mockElement(tag);
    if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(" ") : String(o.cls);
    if (typeof o.text === "string") el.textContent = o.text;
    for (const [key, value] of Object.entries(o.attr ?? {})) el.setAttribute(key, String(value));
    parent.appendChild(el);
    return el;
}

const obsidianHelpers = {
    createEl(this: HTMLElement, tag: string, options?: DomElementInfo | string): HTMLElement {
        return make(this, tag, options);
    },
    createDiv(this: HTMLElement, options?: DomElementInfo | string): HTMLElement {
        return make(this, "div", options);
    },
    createSpan(this: HTMLElement, options?: DomElementInfo | string): HTMLElement {
        return make(this, "span", options);
    },
    addClass(this: HTMLElement, ...classes: string[]): void {
        this.classList.add(...classes);
    },
    removeClass(this: HTMLElement, ...classes: string[]): void {
        this.classList.remove(...classes);
    },
    hasClass(this: HTMLElement, cls: string): boolean {
        return this.classList.contains(cls);
    },
    toggleClass(this: HTMLElement, cls: string, on: boolean): void {
        this.classList.toggle(cls, on);
    },
    empty(this: HTMLElement): void {
        this.replaceChildren();
    },
    setText(this: HTMLElement, text: string): void {
        this.textContent = text;
    },
};

beforeAll(() => {
    Object.assign(HTMLElement.prototype, obsidianHelpers);
    Object.assign(Node.prototype, {
        instanceOf(this: Node, type: abstract new () => unknown): boolean {
            return Object.prototype.isPrototypeOf.call(type.prototype, this);
        },
    });
    Object.assign(window, { activeWindow: window, activeDocument: document });
    // jsdom has no media queries: reduced motion, so the Studio look skips its entrance animation
    Object.assign(window, { matchMedia: () => ({ matches: true }) });
    // jsdom does not scroll
    Object.assign(Element.prototype, { scrollIntoView: (): void => undefined });
});

const containers: CardContainer[] = [];

beforeEach(() => {
    pending.length = 0;
    autoRender = true;
});

afterEach(() => {
    // A container left open would hear the keys of the next test
    for (const container of containers.splice(0)) container.closeSession();
    document.body.replaceChildren();
});

const settings: StudioSettings = {
    ...DEFAULT_SETTINGS,
    reviewLook: "classic",
    showContextInCards: false,
    readQuestionAloud: false,
    readAnswerAloud: false,
    shuffleChoices: false,
};

function setUp() {
    const onEdit = jest.fn();
    const onReveal = jest.fn();
    const onAnswer = jest.fn().mockResolvedValue(undefined);
    const plugin = {
        isInitialized: true,
        dataManager: { data: { settings: { ...settings } } },
        uiManager: { isStudioInFocus: true, setStudioViewInFocus: jest.fn() },
    };
    const actions = {
        undo: jest.fn(),
        canUndo: () => false,
        suspend: jest.fn(),
        bury: jest.fn(),
        setFlag: jest.fn(),
        currentFlag: () => 0,
    };
    const parent = mockElement("div");
    document.body.appendChild(parent);
    const container = new CardContainer(
        {} as never,
        plugin as never,
        settings,
        parent,
        jest.fn(),
        jest.fn().mockResolvedValue(undefined),
        onEdit,
        onAnswer,
        jest.fn(),
        onReveal,
        jest.fn().mockResolvedValue(undefined),
        jest.fn(),
        actions,
    );
    containers.push(container);
    const view = parent.querySelector<HTMLElement>(".fs-card-container");
    if (view === null) throw new Error("no card view");
    const { response } = container as never as { response: { setSuggested: jest.Mock } };
    return { container, view, plugin, onEdit, onReveal, onAnswer, response };
}

/** A session on one card, as the review screen hands it to the card screen. */
function sessionOn(front: string, back: string): SessionData {
    const deck = { deckName: "Deck", getTopicPath: () => ({ path: ["Deck"] }) };
    const stats = { cardsInQueueCount: 1, dueCount: 1, newCount: 0 };
    const question = {
        questionType: CardType.MultiLineBasic,
        questionText: { textDirection: TextDirection.Ltr },
    };
    const card = { front, back, meta: { flag: 0 }, question };
    return {
        cardData: { currentCard: card, cardState: CardState.Front },
        deckData: {
            chosenDeck: deck,
            currentDeck: deck,
            previousDeck: null,
            currentDeckTotalCardsInQueue: 1,
            chosenDeckStats: stats,
            currentDeckStats: stats,
            previousDeckStats: null,
        },
        totalCardsInSession: 1,
        totalDecksInSession: 1,
        currentQuestion: question,
        currentNote: { filePath: "Deck.md" },
    } as never;
}

const pressSpace = (): void => {
    document.body.dispatchEvent(
        new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true, cancelable: true }),
    );
};

function pressEdit(options: KeyboardEventInit = {}): boolean {
    const event = new KeyboardEvent("keydown", {
        code: "KeyE",
        key: "e",
        bubbles: true,
        cancelable: true,
        ...options,
    });
    document.activeElement?.dispatchEvent(event);
    return event.defaultPrevented;
}

test("plain E edits the front and back once per press", async () => {
    const { container, onEdit } = setUp();
    const session = sessionOn("Capital?", "Paris");
    await container.openSession(session, settings);
    expect(pressEdit()).toBe(true);
    pressEdit({ repeat: true });
    expect(onEdit).toHaveBeenCalledTimes(1);
    await container.drawBack(session, FlashcardReviewMode.Review, settings, () => null);
    expect(pressEdit()).toBe(true);
    expect(onEdit).toHaveBeenCalledTimes(2);
});

test("editing leaves typing, modified keys and custom hotkeys alone", async () => {
    const { container, onEdit, plugin } = setUp();
    await container.openSession(sessionOn("Capital?", "Paris"), settings);
    for (const option of ["ctrlKey", "metaKey", "altKey", "shiftKey", "isComposing"]) {
        expect(pressEdit({ [option]: true })).toBe(false);
    }
    const input = document.body.createEl("input");
    input.focus();
    expect(pressEdit()).toBe(false);
    input.blur();
    plugin.uiManager.isStudioInFocus = false;
    expect(pressEdit()).toBe(false);
    plugin.uiManager.isStudioInFocus = true;
    plugin.dataManager.data.settings.useCustomHotkeys = true;
    expect(pressEdit()).toBe(false);
    expect(onEdit).not.toHaveBeenCalled();
});

describe("CardContainer.openSession", () => {
    test("shows the first card and takes the review keys", async () => {
        const { container, view, onReveal } = setUp();

        await container.openSession(sessionOn("Capital of France?", "Paris"), settings);

        expect(view.hasClass("fs-is-hidden")).toBe(false);
        pressSpace();
        expect(onReveal).toHaveBeenCalledTimes(1);
    });

    // The bug: a review closed while the first card of its session was being drawn came back on its own.
    // closeSession did nothing because the screen was still hidden, and openSession then showed it and listened to
    // the keys for good: the next review's Space went to the closed one, which answered cards that were not on screen.
    test("a close while the first card is drawn wins: the screen stays hidden and takes no keys", async () => {
        const { container, view, onReveal } = setUp();
        autoRender = false;

        const opening = container.openSession(sessionOn("Capital of France?", "Paris"), settings);
        container.closeSession();
        pending.splice(0).forEach((render) => render.done());
        await opening;

        expect(view.hasClass("fs-is-hidden")).toBe(true);
        pressSpace();
        pressSpace();
        expect(onReveal).not.toHaveBeenCalled();
    });

    test("the screen opens again after such a close", async () => {
        const { container, view, onReveal } = setUp();
        autoRender = false;
        const opening = container.openSession(sessionOn("Capital of France?", "Paris"), settings);
        container.closeSession();
        pending.splice(0).forEach((render) => render.done());
        await opening;

        autoRender = true;
        await container.openSession(sessionOn("Capital of Italy?", "Rome"), settings);

        expect(view.hasClass("fs-is-hidden")).toBe(false);
        expect(view.textContent).toContain("Capital of Italy?");
        pressSpace();
        expect(onReveal).toHaveBeenCalledTimes(1);
    });
});

// On a phone the card watches its own size, to keep the field in view when the keyboard opens (#111)
describe("the watch on the card's size", () => {
    const watching = new Set<object>();
    const original = (window as unknown as Record<string, unknown>).ResizeObserver;

    beforeEach(() => {
        watching.clear();
        Platform.isMobile = true;
        (window as unknown as Record<string, unknown>).ResizeObserver = class {
            observe(): void {
                watching.add(this);
            }
            disconnect(): void {
                watching.delete(this);
            }
        };
    });

    afterEach(() => {
        Platform.isMobile = false;
        (window as unknown as Record<string, unknown>).ResizeObserver = original;
    });

    test("there is one after two openings at once, and none after the close", async () => {
        const { container } = setUp();
        autoRender = false;
        const openings = [1, 2].map(() =>
            container.openSession(sessionOn("Capital of France?", "Paris"), settings),
        );
        pending.splice(0).forEach((render) => render.done());
        await Promise.all(openings);
        expect(watching.size).toBe(1);

        container.closeSession();
        expect(watching.size).toBe(0);
    });

    test("a close while the first card is drawn leaves none, and opening again makes one", async () => {
        const { container } = setUp();
        autoRender = false;
        const opening = container.openSession(sessionOn("Capital of France?", "Paris"), settings);
        container.closeSession();
        pending.splice(0).forEach((render) => render.done());
        await opening;
        expect(watching.size).toBe(0);

        autoRender = true;
        for (let i = 0; i < 2; i++) {
            await container.openSession(sessionOn("Capital of Italy?", "Rome"), settings);
            expect(watching.size).toBe(1);
            container.closeSession();
            expect(watching.size).toBe(0);
        }
    });
});

describe("tap to reveal", () => {
    const studio: StudioSettings = { ...settings, reviewLook: "studio" };
    const tapCard = (view: HTMLElement): void =>
        view.querySelector<HTMLElement>(".fs-content")?.click();

    test("is on by default: a tap on the card shows the answer", async () => {
        const { container, view, onReveal } = setUp();
        await container.openSession(sessionOn("Capital of France?", "Paris"), studio);

        expect(view.hasClass("fs-tap-to-reveal")).toBe(true);
        tapCard(view);
        expect(onReveal).toHaveBeenCalledTimes(1);
    });

    test("turned off, a tap does nothing and Space still shows the answer", async () => {
        const { container, view, onReveal } = setUp();
        await container.openSession(sessionOn("Capital of France?", "Paris"), {
            ...studio,
            tapToReveal: false,
        });

        expect(view.hasClass("fs-tap-to-reveal")).toBe(false);
        tapCard(view);
        expect(onReveal).not.toHaveBeenCalled();
        pressSpace();
        expect(onReveal).toHaveBeenCalledTimes(1);
    });
});

describe("CardContainer.drawBack", () => {
    const textsOf = (view: HTMLElement, selector: string): string[] =>
        Array.from(view.querySelectorAll(selector)).map((el) => el.textContent ?? "");

    // The bug: the answer side drawn again after an edit (Edit on the answer side) kept the multiple choice state of
    // the front, with the answers and the explanation as they were before the edit. It marked the old answer right,
    // showed the old explanation and suggested a rating from the old answer key.
    test("after an edit, a multiple choice card shows the edited answer key and explanation", async () => {
        const { container, view, response } = setUp();
        const session = sessionOn(
            "Capital of France?",
            "- [x] Paris\n- [ ] Lyon\n\nOld explanation",
        );
        await container.openSession(session, settings);
        view.querySelector<HTMLElement>(".fs-choices .fs-choice")?.click();
        session.cardData.cardState = CardState.Back;
        await container.drawBack(session, FlashcardReviewMode.Review, settings, () => null);
        expect(textsOf(view, ".fs-choice.is-correct .fs-choice-text")).toEqual(["Paris"]);

        // Saved from the editor: the card's text changes in place, and the answer side is drawn again
        const card = session.cardData.currentCard;
        if (card === null) throw new Error("no card");
        card.back = "- [ ] Paris\n- [x] Lyon\n\nNew explanation";
        await container.drawBack(session, FlashcardReviewMode.Review, settings, () => null);

        expect(textsOf(view, ".fs-choice.is-correct .fs-choice-text")).toEqual(["Lyon"]);
        // The option chosen on the front stays chosen, and is now the wrong one
        expect(textsOf(view, ".fs-choice.is-wrong .fs-choice-text")).toEqual(["Paris"]);
        expect(textsOf(view, ".fs-choice-explanation-text")).toEqual(["New explanation"]);
        expect(response.setSuggested).toHaveBeenLastCalledWith(ReviewResponse.Again);
    });
});

test("a cloze card's heading line hides its answers on the question side and shows them on the answer side", async () => {
    const { container, view } = setUp();
    const withContext = { ...settings, showContextInCards: true };
    const session = sessionOn("Nmap does [...]", "Nmap does network scans") as unknown as {
        currentQuestion: Record<string, unknown>;
        currentNote: Record<string, unknown>;
    };
    Object.assign(session.currentQuestion, {
        questionType: CardType.Cloze,
        questionContext: ["Nmap: ==network scan=="],
    });
    session.currentNote.file = { basename: "Security" };
    await container.openSession(session as never, withContext);
    const line = () => view.querySelector(".fs-context")?.textContent ?? "";
    expect(line()).toBe(" Security > Nmap: [...]");
    await container.drawBack(session as never, FlashcardReviewMode.Review, withContext, () => null);
    expect(line()).toBe(" Security > Nmap: ==network scan==");
});

test("study tutor action only opens for the same revealed text card and restores review focus", async () => {
    const { container, plugin } = setUp();
    const session = sessionOn("Question", "Answer");
    await container.openSession(session, settings);
    expect(mockToolbar.tutor()).toBeNull();
    await container.drawBack(session, FlashcardReviewMode.Review, settings, () => null);
    const open = jest.spyOn(StudyTutor.prototype, "open");
    try {
        const run = mockToolbar.tutor();
        expect(run).toBeInstanceOf(Function);
        run();
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        expect(open).toHaveBeenCalledTimes(1);
        expect(plugin.uiManager.setStudioViewInFocus).toHaveBeenLastCalledWith(false);
        (open.mock.contexts[0] as StudyTutor).close();
        expect(plugin.uiManager.setStudioViewInFocus).toHaveBeenLastCalledWith(true);
        run();
        container.closeSession();
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        expect(open).toHaveBeenCalledTimes(1);
    } finally {
        open.mockRestore();
    }
});
