import { Modal, Notice } from "obsidian";

import { Card } from "src/data/data-structures/card/flashcard";
import { CardType, type Question } from "src/data/data-structures/card/question";
import { readExamResults } from "src/exam/exam-store";
import { openRepair, RepairModal } from "src/repair/repair-modal";
import type FlashcardStudioPlugin from "src/studio-plugin";
import { openQuestionInNote } from "src/ui/open-question";

jest.mock("src/exam/exam-store", () => ({ readExamResults: jest.fn() }));
jest.mock("src/ui/open-question", () => ({ openQuestionInNote: jest.fn() }));

function append(parent: HTMLElement, tag: string, options?: DomElementInfo) {
    const el = document.createElementNS("http://www.w3.org/1999/xhtml", tag);
    if (typeof options?.text === "string") el.textContent = options.text;
    if (typeof options?.cls === "string") el.className = options.cls;
    for (const [name, value] of Object.entries(options?.attr ?? {}))
        el.setAttribute(name, String(value));
    parent.appendChild(el);
    return el;
}

beforeAll(() => {
    Object.assign(HTMLElement.prototype, {
        empty(this: HTMLElement) {
            this.replaceChildren();
        },
        createDiv(this: HTMLElement, options: DomElementInfo) {
            return append(this, "div", options);
        },
        createSpan(this: HTMLElement, options: DomElementInfo) {
            return append(this, "span", options);
        },
        createEl(this: HTMLElement, tag: string, options?: DomElementInfo) {
            return append(this, tag, options);
        },
    });
});

function pluginWith(cards: Card[]) {
    const dataManager = {
        sync: jest.fn(() => Promise.resolve()),
        reviewLog: { readMonths: jest.fn(() => Promise.resolve([] as never[])) },
        vaultIndex: { reviewableRoot: { getFlattenedReviewItemArray: () => cards } },
    };
    const plugin = {
        app: {},
        dataManager,
        ensureReady: jest.fn(() => true),
    } as unknown as FlashcardStudioPlugin;
    return { plugin, dataManager };
}

function card(i: number, back: string) {
    const question = {
        note: { filePath: `Subjects/${i}.md` },
        questionType: CardType.SingleLineBasic,
        lineNo: i,
    } as unknown as Question;
    return new Card({ question, front: "<img src=x> Which?", back });
}

beforeEach(() => {
    jest.mocked(readExamResults).mockResolvedValue([]);
    jest.mocked(openQuestionInNote).mockResolvedValue(true);
});
afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
});

describe("card repair dialog", () => {
    test("the command checks readiness before opening", () => {
        const open = jest.spyOn(Modal.prototype, "open").mockImplementation(() => undefined);
        const { plugin } = pluginWith([]);
        jest.spyOn(plugin, "ensureReady").mockReturnValueOnce(false);
        openRepair(plugin);
        expect(open).not.toHaveBeenCalled();
        openRepair(plugin);
        expect(open).toHaveBeenCalledTimes(1);
    });

    test("pages suggestions, filters, compares and opens the selected source without rendering markup", async () => {
        const cards = Array.from({ length: 15 }, (_, i) =>
            card(i, i === 14 ? "Different" : "Same"),
        );
        const { plugin } = pluginWith(cards);
        const dialog = new RepairModal(plugin);
        await dialog.onOpen();
        const root = dialog.contentEl;
        expect(root.querySelector("img")).toBeNull();
        expect(root.textContent).toContain("<img src=x>");
        expect(root.querySelectorAll("section")).toHaveLength(12);
        const [prev, next] = Array.from(
            root.querySelectorAll<HTMLButtonElement>(".fs-repair-bar button"),
        );
        expect(prev.disabled).toBe(true);
        next.click();
        expect(root.querySelectorAll("section")).toHaveLength(2);
        expect(next.disabled).toBe(true);
        prev.click();
        expect(next.disabled).toBe(false);
        const filter = root.querySelector("select");
        filter.value = "conflict";
        filter.dispatchEvent(new Event("change"));
        expect(root.querySelectorAll("section")).toHaveLength(1);
        expect(root.querySelectorAll("details button")).toHaveLength(2);
        expect(root.textContent).toContain("Subjects/14.md");
        expect(root.textContent).toContain("Subjects/0.md");
        root.querySelector<HTMLButtonElement>("details button").click();
        expect(root.childElementCount).toBe(0);
        expect(openQuestionInNote).toHaveBeenCalledWith(plugin.app, cards[14].question);
    });

    test("notices when a source has moved and shows a partial scan if history is missing", async () => {
        const { plugin } = pluginWith([card(1, "x"), card(2, "x")]);
        jest.mocked(readExamResults).mockRejectedValueOnce(new Error("read failed"));
        jest.mocked(openQuestionInNote).mockRejectedValueOnce(new Error("file moved"));
        const dialog = new RepairModal(plugin);
        await dialog.onOpen();
        expect(dialog.contentEl.textContent).toContain("incomplete");
        dialog.contentEl.querySelector<HTMLButtonElement>("details button").click();
        await Promise.resolve();
        await Promise.resolve();
        expect(Notice).toHaveBeenCalledWith(expect.stringContaining("source note"));
    });

    test("empty and failed scans stay distinct", async () => {
        const { plugin, dataManager } = pluginWith([]);
        const dialog = new RepairModal(plugin);
        await dialog.onOpen();
        expect(dialog.contentEl.textContent).toContain("No repair suggestions");
        dataManager.sync.mockRejectedValueOnce(new Error("scan failed"));
        await dialog.onOpen();
        expect(dialog.contentEl.textContent).toContain("Could not check cards");
    });

    test("closing during sync stops the scan before loading exams", async () => {
        const { plugin } = pluginWith([]);
        const dialog = new RepairModal(plugin);
        const pending = dialog.onOpen();
        dialog.close();
        await pending;
        expect(readExamResults).not.toHaveBeenCalled();
        expect(dialog.contentEl.textContent).toBe("");
    });
});
