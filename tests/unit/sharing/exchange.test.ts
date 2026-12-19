import { Modal, Notice, TFile, Vault } from "obsidian";

import { Card } from "src/data/data-structures/card/flashcard";
import { CardType, Question } from "src/data/data-structures/card/question";
import { Deck } from "src/data/decks/deck";
import { cloneDefaultSettings } from "src/data/settings-model";
import { emptyAnswer, ExamSetup, ExamStart, pickExamQuestions } from "src/exam/exam";
import { collectExamCards } from "src/exam/exam-cards";
import { draftText, makeDraft } from "src/exam/exam-draft";
import { openExamHandoff } from "src/exam/exam-handoff-modal";
import { openDeckPacks } from "src/sharing/deck-pack-modal";
import { createExchangeFile } from "src/sharing/files";
import type FlashcardStudioPlugin from "src/studio-plugin";

let modal: Pick<Modal, "contentEl">;
beforeAll(() => {
    jest.spyOn(Modal.prototype, "open").mockImplementation(function (this: Modal) {
        modal = { contentEl: this.contentEl };
        void this.onOpen();
    });
    Object.assign(HTMLElement.prototype, {
        createEl(this: HTMLElement, tag: string, options: DomElementInfo = {}) {
            const el = document.createElementNS("http://www.w3.org/1999/xhtml", tag);
            if (typeof options.text === "string") el.textContent = options.text;
            this.appendChild(el);
            return el;
        },
        empty(this: HTMLElement) {
            this.replaceChildren();
        },
    });
});
afterAll(() => jest.restoreAllMocks());

function host() {
    const tree = Deck.emptyDeck;
    const card = new Card({
        front: "Question",
        back: "Answer",
        question: {
            questionType: CardType.SingleLineBasic,
            note: { filePath: "Private.md" },
        } as unknown as Question,
    });
    card.meta.id = "id";
    tree.newReviewItems.push(card);
    const files = new Map<string, string>();
    const folders = new Set<string>();
    const device = { name: "mac-0000" };
    const startExam = jest.fn<void, [ExamStart]>();
    const vault = {
        configDir: ".obsidian",
        adapter: {
            exists: (path: string) => Promise.resolve(folders.has(path) || files.has(path)),
            list: (path: string) =>
                Promise.resolve({
                    files: [...files.keys()].filter((f) => f.startsWith(path + "/")),
                }),
            mkdir: (path: string) => Promise.resolve(folders.add(path)),
            write: (path: string, text: string) => Promise.resolve(files.set(path, text)),
            read: (path: string) => Promise.resolve(files.get(path)),
        },
        getFiles: () =>
            [...files.keys()].map((path) =>
                Object.assign(new TFile(), {
                    path,
                    name: path.split("/").pop(),
                    stat: { size: 50 },
                }),
            ),
        getAbstractFileByPath: (path: string) => files.has(path),
        getFolderByPath: (path: string) => (folders.has(path) ? { children: [] as TFile[] } : null),
        createFolder: (path: string) => Promise.resolve(folders.add(path)),
        create: (path: string, text: string) => Promise.resolve(files.set(path, text)),
        read: (file: TFile) => Promise.resolve(files.get(file.path)),
    };
    const plugin = {
        app: { vault, loadLocalStorage: () => device.name },
        manifest: { id: "flashcard-studio" },
        dataManager: {
            sync: () => Promise.resolve(),
            vaultIndex: { reviewableRoot: tree },
            data: { settings: cloneDefaultSettings() },
        },
        uiManager: { startExam },
    } as unknown as FlashcardStudioPlugin;
    return { tree, files, plugin, device, folders, startExam };
}

async function click(label: string) {
    const button = [...modal.contentEl.querySelectorAll("button")].find(
        (b) => b.textContent === label,
    );
    expect(button).toBeDefined();
    button.click();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
}

test("a pack needs preview and confirmation both ways and the exact reviewed file", async () => {
    const { tree, files, plugin } = host();
    await openDeckPacks(plugin);
    modal.contentEl.querySelector("input").value = "Pack";
    await click("Preview export");
    expect(modal.contentEl.querySelector("input")).not.toBeNull();
    modal.contentEl.querySelector("select").selectedIndex = 1;
    await click("Preview export");
    expect(files.size).toBe(0);
    tree.newReviewItems[0].back = "changed since preview";
    await click("Save pack in vault");
    expect(files.size).toBe(0);
    tree.newReviewItems[0].back = "Answer";
    await click("Save pack in vault");
    const [path] = files.keys();
    expect(path).toContain(".fs-deck.json");
    expect(files.get(path)).not.toContain("Private.md");
    tree.newReviewItems = [];
    await openDeckPacks(plugin);
    await click("Preview import");
    expect(files.size).toBe(1);
    const text = files.get(path);
    files.set(path, "{}");
    await click("Create a new note");
    expect(files.size).toBe(1);
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("Preview it again"));
    files.set(path, text);
    await click("Create a new note");
    expect(files.size).toBe(2);
    expect([...files.values()][1]).toContain("Question::Answer");
});

test("only the intended device can preview the paused exam and confirm the local copy", async () => {
    const { tree, files, plugin, folders, device, startExam } = host();
    const setup: ExamSetup = {
        decks: [],
        title: "Progress",
        filter: "all",
        minutes: null,
        count: 1,
        passPercent: 75,
    };
    const questions = pickExamQuestions(collectExamCards(tree), setup, () => 0);
    const draft = makeDraft(
        {
            questions,
            setup,
            answers: [{ ...emptyAnswer(), typed: "answer" }],
            current: 0,
            startedMs: 5000,
        },
        6000,
    );
    const folder = ".obsidian/plugins/flashcard-studio/exam-drafts";
    folders.add(folder);
    const path = folder + "/5000-mac-0000.json";
    files.set(path, draftText(draft));
    await openExamHandoff(plugin);
    modal.contentEl.querySelector("input").value = "iphone-2222";
    await click("Save transfer in vault");
    expect(files.size).toBe(2);
    await openExamHandoff(plugin);
    expect(modal.contentEl.textContent).not.toContain("Preview transfer");
    device.name = "iphone-2222";
    await openExamHandoff(plugin);
    await click("Preview transfer");
    expect(startExam).not.toHaveBeenCalled();
    const newer = "Flashcard Studio/Transfers/5000-7000-iphone-2222.fs-exam.json";
    files.set(newer, "{}");
    await click("Import and resume");
    expect(startExam).not.toHaveBeenCalled();
    files.delete(newer);
    await click("Import and resume");
    expect(startExam.mock.calls[0][0]).toMatchObject({ questions, setup: { aiCheck: false } });
    expect(files.get(path)).toBe(draftText(draft));
    expect(files.get(folder + "/5000-iphone-2222.json")).toContain("answer");
});

test("a created file is never replaced and paths stay within the transfer directories", async () => {
    const { plugin } = host();
    const vault: Vault = plugin.app.vault;
    const path = "Flashcard Studio/Packs/Test.json";
    await createExchangeFile(vault, path, "{}");
    await expect(createExchangeFile(vault, path, "change")).rejects.toThrow("already");
    for (const invalid of ["/absolute", "Flashcard Studio/../file", "Flashcard Studio/a\\file"])
        await expect(createExchangeFile(vault, invalid, "{}")).rejects.toThrow();
});
