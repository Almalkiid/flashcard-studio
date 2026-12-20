import { Modal, Notice } from "obsidian";

import { Card } from "src/data/data-structures/card/flashcard";
import { CardType, type Question } from "src/data/data-structures/card/question";
import { cloneDefaultSettings } from "src/data/settings-model";
import type { ExamResult } from "src/exam/exam";
import { readExamResults } from "src/exam/exam-store";
import { openRepair } from "src/repair/repair-modal";
import { FlashcardReviewMode } from "src/scheduling/review/review-mode";
import type FlashcardStudioPlugin from "src/studio-plugin";
import { openSmartStudy, SmartStudyModal } from "src/ui/smart-study/smart-modal";
import { setupStaticDateProvider20230906 } from "src/utils/clock";

jest.mock("src/exam/exam-store", () => ({ readExamResults: jest.fn() }));
jest.mock("src/repair/repair-modal", () => ({ openRepair: jest.fn() }));

function append(parent: HTMLElement, tag: string, options?: DomElementInfo) {
    const el = document.createElementNS("http://www.w3.org/1999/xhtml", tag);
    if (typeof options?.text === "string") el.textContent = options.text;
    if (typeof options?.cls === "string") el.className = options.cls;
    if (options?.value !== undefined) el.setAttribute("value", options.value);
    for (const [name, value] of Object.entries(options?.attr ?? {}))
        el.setAttribute(name, String(value));
    parent.appendChild(el);
    return el;
}

beforeAll(() => {
    setupStaticDateProvider20230906();
    Object.assign(HTMLElement.prototype, {
        empty(this: HTMLElement) {
            this.replaceChildren();
        },
        addClass(this: HTMLElement, ...cls: string[]) {
            this.classList.add(...cls);
        },
        setText(this: HTMLElement, text: string) {
            this.textContent = text;
        },
        createDiv(this: HTMLElement, o?: DomElementInfo) {
            return append(this, "div", o);
        },
        createSpan(this: HTMLElement, o?: DomElementInfo) {
            return append(this, "span", o);
        },
        createEl(this: HTMLElement, tag: string, o?: DomElementInfo) {
            return append(this, tag, o);
        },
    });
});
beforeEach(() => {
    jest.mocked(readExamResults).mockResolvedValue([]);
});
afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
});

function card(id: string, heading = id, type = CardType.SingleLineBasic, back = "Answer") {
    const question = {
        note: { filePath: id + ".md", file: { basename: id } },
        questionContext: [heading],
        questionText: { textHash: id },
        questionType: type,
    } as unknown as Question;
    const c = new Card({ question, cardIdx: 0, front: "Question " + id, back });
    c.meta.id = id;
    return c;
}

function fixture(first: Card[], second: Card[] = [], saved: unknown = null) {
    const deck = (name: string, values: Card[]) => ({
        getTopicPath: () => ({ path: [name] }),
        getFlattenedReviewItemArray: () => values,
        newReviewItems: values,
        dueReviewItems: [] as Card[],
    });
    const all = [...first, ...second];
    const reviewableRoot = {
        getFlattenedReviewItemArray: () => all,
        toDeckArray: () => [deck("Science", first), deck("Audit", second)],
    };
    const settings = { ...cloneDefaultSettings(), dailyLimitsEnabled: false };
    const buriedCards: Question[] = [];
    const sync = jest.fn().mockResolvedValue(undefined);
    const cache = new Map<string, Record<string, unknown>>();
    const openFile = jest.fn();
    const app = {
        loadLocalStorage: () => saved,
        saveLocalStorage: jest.fn(),
        metadataCache: {
            getCache: (path: string) => ({ frontmatter: cache.get(path) }),
            resolvedLinks: {} as Record<string, Record<string, number>>,
        },
        vault: { getFileByPath: jest.fn() },
        workspace: { getLeaf: () => ({ openFile }) },
    };
    const uiManager = {
        openDeckContainer: jest.fn().mockResolvedValue(undefined),
        startExam: jest.fn().mockResolvedValue(undefined),
    };
    const plugin = {
        app,
        uiManager,
        dataManager: {
            sync,
            reviewLog: { readAll: jest.fn().mockResolvedValue([]) },
            settingsManager: { settings },
            data: {},
            vaultIndex: { reviewableRoot, buriedCards },
        },
    } as unknown as FlashcardStudioPlugin;
    const actions = {
        review: jest.fn().mockResolvedValue(undefined),
        exam: jest.fn().mockResolvedValue(undefined),
    };
    const modal = new SmartStudyModal(plugin, actions);
    return {
        modal,
        plugin,
        root: modal.contentEl,
        settings,
        buriedCards,
        actions,
        app,
        cache,
        uiManager,
        openFile,
        sync,
    };
}
function button(root: HTMLElement, label: string) {
    const found = [...root.querySelectorAll("button")].find((b) => b.textContent === label);
    if (!found) throw new Error("No button " + label);
    return found;
}
function set(root: HTMLElement, selector: string, value: string) {
    const el = root.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
    el.value = value;
    el.dispatchEvent(new Event("input"));
}
const settle = () => new Promise<void>((resolve) => window.setTimeout(resolve, 0));
function load(root: HTMLElement, text: () => Promise<string>, size = 10) {
    const file = root.querySelector<HTMLInputElement>("input[type=file]");
    Object.defineProperty(file, "files", { configurable: true, value: [{ text, size }] });
    file.dispatchEvent(new Event("change"));
}

test("saved scope, daily allowance and deadline limit the actual scheduled review", async () => {
    const a = card("a"),
        b = card("b"),
        c = card("c"),
        d = card("d"),
        e = card("e");
    c.meta.suspended = true;
    d.meta.buryUntil = "2023-09-07";
    const { modal, root, settings, buriedCards, app, actions } = fixture(
        [a, b, c, d, e],
        [card("z")],
        {
            minutes: 1,
            deck: "Science",
            exam: "2023-09-07",
        },
    );
    settings.dailyLimitsEnabled = true;
    settings.newCardsPerDay = 1;
    buriedCards.push(e.question);
    await modal.onOpen();
    expect(root.textContent).toContain("2 unseen");
    expect(root.textContent).toContain("falls short");
    expect(root.querySelectorAll(".fs-smart-list details")).toHaveLength(2);
    expect(app.saveLocalStorage).toHaveBeenCalledWith("fs-smart-study-v1", {
        minutes: 1,
        deck: "Science",
        exam: "2023-09-07",
    });
    button(root, "Start review").click();
    expect(actions.review).toHaveBeenCalledWith(["a"]);
    expect(actions.exam).not.toHaveBeenCalled();
    expect(root.childElementCount).toBe(0);
});

test("command defaults to the scheduled review and checks only fresh, in-scope exam questions", async () => {
    const a = card("a", "Forces"),
        b = card("b", "Forces"),
        c = card("c", "Forces");
    const { plugin, uiManager, cache } = fixture([a, b], [c], { deck: "Science" });
    for (const path of ["a.md", "b.md", "c.md"]) cache.set(path, { "fs-concept": "Forces" });
    jest.mocked(readExamResults).mockResolvedValue([
        {
            endedMs: 42,
            items: [
                {
                    q: { kind: "typed", cardId: "a", front: a.front, back: a.back },
                    right: true,
                    a: { sure: true },
                },
            ],
        } as unknown as ExamResult,
    ]);
    const open = jest.spyOn(Modal.prototype, "open");
    openSmartStudy(plugin);
    await settle();
    button((open.mock.contexts[0] as Modal).contentEl, "Start review").click();
    expect(uiManager.openDeckContainer).toHaveBeenCalledWith(
        FlashcardReviewMode.Review,
        undefined,
        { type: "smart", ids: ["a", "b"] },
    );
    openSmartStudy(plugin);
    await settle();
    const root = (open.mock.contexts[1] as Modal).contentEl;
    expect(root.textContent).toContain("1/1");
    button(root, "Check concept").click();
    expect(uiManager.startExam).toHaveBeenCalledTimes(1);
    expect(uiManager.startExam.mock.calls).toMatchObject([
        [
            {
                setup: { count: 1, title: "Check · Forces", minutes: null, notes: ["b.md"] },
                questions: [{ cardId: "b", kind: "typed" }],
            },
        ],
    ]);
    expect(root.childElementCount).toBe(0);
});

test("invalid minutes and past dates remove Start and never replace the last valid plan", async () => {
    const { modal, root, app } = fixture([card("a")], [], {
        deck: "Missing",
        minutes: "bad",
        exam: "2001-01-01",
    });
    await modal.onOpen();
    expect(root.querySelector("select").value).toBe("");
    expect(root.querySelector<HTMLInputElement>("input[type=number]").value).toBe("20");
    for (const invalid of ["", "0", "1.2", "1441"]) {
        set(root, "input[type=number]", invalid);
        expect(root.querySelector(".fs-smart-summary button")).toBeNull();
    }
    set(root, "input[type=date]", "2023-09-04");
    set(root, "input[type=number]", "5");
    expect(root.textContent).toContain("whole minutes");
    expect(app.saveLocalStorage).toHaveBeenCalledTimes(1);
    set(root, "input[type=date]", "2023-09-06");
    expect(button(root, "Start review").disabled).toBe(false);
    expect(app.saveLocalStorage).toHaveBeenCalledTimes(2);
});

test("the concept list paginates, searches by note and switches scope for graph navigation", async () => {
    const many = Array.from({ length: 25 }, (_, i) => card("s" + i, "Item " + i));
    const { modal, root, cache, app, openFile } = fixture(many, [card("x", "Risk")]);
    cache.set("s1.md", { "fs-concept": "<img src=x>", "fs-prerequisites": ["Risk"] });
    app.metadataCache.resolvedLinks["s1.md"] = { "s2.md": 1 };
    await modal.onOpen();
    const list = root.querySelector<HTMLElement>(".fs-smart-list");
    expect(list.querySelectorAll("details")).toHaveLength(20);
    button(list, "Show more").click();
    expect(list.querySelectorAll("details")).toHaveLength(26);
    set(root, "select", "Science");
    set(root, "input[type=search]", "nonsense");
    expect(list.textContent).toContain("No matching concepts");
    set(root, "input[type=search]", "S1.md");
    expect(list.querySelectorAll("details")).toHaveLength(1);
    expect(list.querySelector("img")).toBeNull();
    expect(list.textContent).toContain("<img src=x>");
    expect(list.textContent).toContain("Related notes");
    button(list, "Risk").click();
    expect(root.querySelector("select").value).toBe("");
    expect(app.saveLocalStorage).toHaveBeenLastCalledWith(
        "fs-smart-study-v1",
        expect.objectContaining({ deck: "Science" }),
    );
    expect(list.querySelector("summary strong").textContent).toBe("Risk");
    button(list, "x.md").click();
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("Source note moved"));
    const source = { path: "x.md" };
    app.vault.getFileByPath.mockReturnValue(source);
    button(list, "x.md").click();
    expect(openFile).toHaveBeenCalledWith(source);
});

test("backup evidence can be cleared and no bank contents or attempts enter local storage", async () => {
    const { modal, root, app } = fixture([card("a", "Gravity")]);
    await modal.onOpen();
    const clear = button(root, "Clear backup");
    expect(clear.hidden).toBe(true);
    const secret = "unrelated bank details";
    load(root, async () =>
        JSON.stringify({
            app: "test-prep-studio",
            version: 1,
            bank: { questions: [{ id: "q1", topic: "Gravity", text: secret }] },
            progress: { attempts: [{ id: "q1", right: false, sure: true, at: 1 }] },
        }),
    );
    await settle();
    expect(root.textContent).toContain("1 of 1 backup responses matched");
    expect(root.textContent).toContain("misconception");
    expect(root.textContent).not.toContain(secret);
    expect(clear.hidden).toBe(false);
    clear.click();
    expect(clear.hidden).toBe(true);
    expect(root.textContent).not.toContain("misconception");
    expect(root.textContent).not.toContain("responses matched");
    for (const call of app.saveLocalStorage.mock.calls as unknown[][]) {
        expect(call).toStrictEqual(["fs-smart-study-v1", { minutes: 20, deck: "", exam: "" }]);
    }
});

test("rejects oversized, malformed and empty backups, ignores a stale read after closing", async () => {
    const { modal, root } = fixture([card("a")]);
    await modal.onOpen();
    const text = jest.fn();
    load(root, text, 25000001);
    expect(text).not.toHaveBeenCalled();
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("up to 25 megabytes"));
    load(root, async () => "bad");
    await settle();
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("valid version 1"));
    load(root, async () =>
        JSON.stringify({
            format: "study-studio-progress",
            schemaVersion: 1,
            study: { results: [] },
        }),
    );
    await settle();
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("no completed responses"));
    load(root, async () => "bad");
    modal.close();
    await settle();
    expect(Notice).toHaveBeenCalledTimes(3);
    expect(root.textContent).toBe("");
});

test("a self-marked question cannot take a place in a scored check", async () => {
    const { modal, root, actions } = fixture([
        card("self", "Long", CardType.SingleLineBasic, "long answer ".repeat(100)),
    ]);
    await modal.onOpen();
    button(root, "Check concept").click();
    expect(actions.exam).not.toHaveBeenCalled();
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("no eligible exam"));
});

test("empty decks, untestable concepts, and repair navigation", async () => {
    const { modal, root, plugin, actions } = fixture([card("a", "Hidden", CardType.Cloze)]);
    await modal.onOpen();
    button(root, "Check concept").click();
    expect(actions.exam).not.toHaveBeenCalled();
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("no eligible exam"));
    set(root, "select", "Audit");
    expect(button(root, "Start review").disabled).toBe(true);
    button(root, "Card repair").click();
    expect(openRepair).toHaveBeenCalledWith(plugin);
    expect(root.textContent).toBe("");
});

test("closed and failed loads cannot render a runnable plan", async () => {
    const { modal, root } = fixture([card("a")]);
    const opening = modal.onOpen();
    modal.close();
    await opening;
    expect(root.textContent).toBe("");
    const failed = fixture([]);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    failed.sync.mockRejectedValueOnce(new Error("read failed"));
    await failed.modal.onOpen();
    expect(failed.root.textContent).toContain("Could not prepare a plan");
    expect(failed.root.querySelector("button")).toBeNull();
});

test("a concept check asks each distinct prompt once and prefers an unseen prompt over a copy", async () => {
    const a = card("a"),
        b = card("b"),
        c = card("c");
    b.front = a.front;
    for (const prior of [false, true]) {
        const { modal, root, actions, cache } = fixture([a, b, c]);
        for (const source of ["a.md", "b.md", "c.md"])
            cache.set(source, { "fs-concept": "Forces" });
        if (prior)
            jest.mocked(readExamResults).mockResolvedValue([
                {
                    endedMs: 42,
                    items: [
                        {
                            q: { cardId: "a", front: a.front, back: a.back, kind: "typed" },
                            a: { sure: true },
                            right: true,
                        },
                    ],
                } as unknown as ExamResult,
            ]);
        await modal.onOpen();
        button(root, "Check concept").click();
        expect(actions.exam.mock.calls).toMatchObject([[{ setup: { count: prior ? 1 : 2 } }]]);
        if (prior)
            expect(actions.exam.mock.calls).toMatchObject([[{ questions: [{ cardId: "c" }] }]]);
    }
});

test("the window uses the Studio look: its buttons are Studio buttons and Start review is the main one", async () => {
    const { modal, root } = fixture([card("a"), card("b")], [], {
        minutes: 20,
        deck: "",
        exam: "",
    });
    await modal.onOpen();
    expect(modal.modalEl.classList.contains("fs-studio")).toBe(true);
    const buttons = [...root.querySelectorAll("button")];
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) expect(b.classList.contains("fs-smart-btn")).toBe(true);
    const primary = root.querySelectorAll(".fs-smart-summary button.is-primary");
    expect(primary).toHaveLength(1);
    expect(primary[0].classList.contains("mod-cta")).toBe(true);
    expect(root.querySelectorAll("button.is-primary")).toHaveLength(1);
});
