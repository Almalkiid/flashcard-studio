import { Modal, requestUrl, RequestUrlParam, TFile } from "obsidian";

import { registerStudioCommands } from "src/commands/studio-commands";
import { cloneDefaultSettings } from "src/data/settings-model";
import { setLocale } from "src/lang/translate";

// "Generate cards with AI" from the command a person runs to the request that leaves the plugin. Only Obsidian is
// replaced: its editor, its dialog frame and `requestUrl`. No provider is called.

jest.mock("obsidian", () => ({
    ...jest.requireActual<Record<string, unknown>>("../support/obsidian"),
    // The card editor, which the commands also open, is built on it when it is loaded
    ButtonComponent: class {},
    requestUrl: jest.fn(),
    setIcon: jest.fn(),
}));

beforeAll(() => {
    function create(this: HTMLElement, tag: string, options: DomElementInfo = {}) {
        const element = document.createElementNS("http://www.w3.org/1999/xhtml", tag);
        if (typeof options.cls === "string") element.className = options.cls;
        if (typeof options.text === "string") element.textContent = options.text;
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
        toggleClass(this: HTMLElement, cls: string, on: boolean) {
            this.classList.toggle(cls, on);
        },
        setText(this: HTMLElement, text: string) {
            this.textContent = text;
        },
    });
});

afterEach(() => {
    setLocale("en");
    jest.restoreAllMocks();
    jest.mocked(requestUrl).mockReset();
});

const settle = () => new Promise<void>((resolve) => window.setTimeout(resolve, 0));
const NOTE = "---\ntags: private\n---\n# One\n\nFirst part.\n\n# Two\n\nLast part of the note.\n";

interface Body {
    max_tokens: number;
    thinking?: unknown;
    messages: { content: string }[];
}

/** Runs the command on a note, with `selection` selected in the editor, and gives the dialog it opens. */
async function runCommand(selection = "", note = NOTE) {
    // Every way the dialog has to write to the vault
    const vault = { process: jest.fn(), create: jest.fn() };
    const settings = cloneDefaultSettings();
    Object.assign(settings, {
        aiProvider: "deepseek",
        aiModel: "deepseek-flash",
        aiKeySecret: "key",
    });
    const commands: { id: string; editorCallback?: (editor: unknown, info: unknown) => void }[] =
        [];
    const plugin = {
        app: {
            workspace: { on: jest.fn() },
            secretStorage: { getSecret: () => "test-key" },
            vault,
        },
        addCommand: (command: { id: string }) => {
            commands.push(command);
            return command;
        },
        registerEvent: jest.fn(),
        dataManager: { data: { settings }, settingsManager: { settings } },
        isInitialized: true,
    };
    registerStudioCommands(plugin as never);
    const opened = jest.spyOn(Modal.prototype, "open");
    const file = Object.assign(new TFile(), { basename: "Cells", extension: "md" });
    commands
        .find(({ id }) => id === "fs-generate-cards-ai")
        .editorCallback(
            {
                somethingSelected: () => selection !== "",
                getSelection: () => selection,
                getValue: () => note,
            },
            { file },
        );
    for (let wait = 0; wait < 50 && opened.mock.contexts.length === 0; wait++) await settle();
    const { contentEl } = opened.mock.contexts[0] as Modal;
    // A click changes a radio button only in a document
    document.body.replaceChildren(contentEl);

    const answer = (cards: unknown[], reason = "stop") =>
        jest.mocked(requestUrl).mockResolvedValue({
            status: 200,
            text: JSON.stringify({
                choices: [
                    {
                        message: { content: JSON.stringify({ cards }) },
                        // eslint-disable-next-line camelcase -- the provider's name for it
                        finish_reason: reason,
                    },
                ],
            }),
        } as never);
    answer([{ kind: "basic", front: "Q", back: "A" }]);

    return {
        answer,
        contentEl,
        vault,
        notes: () =>
            Array.from(contentEl.querySelectorAll(".fs-ai-preview .fs-ai-note")).map(
                (note) => note.textContent,
            ),
        find: <T extends HTMLElement>(selector: string) => contentEl.querySelector<T>(selector),
        /** Presses Generate and gives the body of the request that was sent. */
        generate: async (): Promise<Body> => {
            contentEl.querySelector<HTMLElement>(".fs-ai-generate").click();
            await settle();
            const [request] = jest.mocked(requestUrl).mock.lastCall as [RequestUrlParam];
            expect(request.url).toBe("https://api.deepseek.com/chat/completions");
            return JSON.parse(request.body as string) as Body;
        },
    };
}

test("with nothing selected the whole note goes, and there is no source to choose", async () => {
    const dialog = await runCommand();
    expect(dialog.find(".fs-ai-source-name").textContent).toBe("Whole note");
    expect(dialog.find("[name='fs-ai-source']")).toBeNull();
    const { messages } = await dialog.generate();
    expect(messages[1].content).toBe(
        "Note title: Cells\n\n<note>\n# One\n\nFirst part.\n\n# Two\n\nLast part of the note.\n</note>",
    );
    expect(messages[0].content).toContain("Write exactly 10 new cards");
    expect(messages[0].content).toContain("Write in the language of the note.");
});

test("a selection is still what goes by default", async () => {
    const dialog = await runCommand("First part.");
    expect(dialog.find(".fs-ai-source-name").textContent).toBe("Selected text");
    expect(dialog.find<HTMLInputElement>("[value='selection']").checked).toBe(true);
    const { messages } = await dialog.generate();
    expect(messages[1].content).toContain("<note>\nFirst part.\n</note>");
    expect(messages[1].content).not.toContain("Last part");
});

test("a selection can be switched to the whole note and back, without its front matter", async () => {
    const dialog = await runCommand("First part.");
    dialog.find("[value='note']").click();
    expect(dialog.find(".fs-ai-source-name").textContent).toBe("Whole note");
    expect(dialog.find(".fs-ai-source-words").textContent).toBe("11 words · 49 characters");
    const whole = (await dialog.generate()).messages[1].content;
    expect(whole).toContain("Last part of the note.");
    expect(whole).not.toContain("tags: private");

    // Back on the form the choice is kept, and can be undone
    dialog.find(".fs-ai-preview .fs-ai-ghost").click();
    expect(dialog.find<HTMLInputElement>("[value='note']").checked).toBe(true);
    dialog.find("[value='selection']").click();
    expect((await dialog.generate()).messages[1].content).not.toContain("Last part");
});

test("covering the whole text locks the number, allows 50 cards and keeps them all", async () => {
    const dialog = await runCommand();
    const warning = dialog.find(".fs-ai-note");
    expect(warning.hidden).toBe(true);
    dialog.find(".fs-ai-cover input").click();
    expect(dialog.find(".fs-ai-cover").textContent).toBe(
        "Try to cover the whole text, up to 50 cards",
    );
    expect(warning.hidden).toBe(false);
    expect(warning.textContent).toContain("can miss parts of a long text");
    expect(dialog.find<HTMLInputElement>("#fs-ai-count").disabled).toBe(true);
    dialog.answer(
        Array.from({ length: 30 }, (_, n) => ({ kind: "basic", front: `Q${n}`, back: "A" })),
    );
    const { messages } = await dialog.generate();
    expect(messages[0].content).toContain("cover the whole note, but no more than 50");
    expect(dialog.contentEl.querySelectorAll(".fs-ai-row")).toHaveLength(30);
    // Said again next to the cards, however many came back
    expect(dialog.notes()).toEqual([expect.stringContaining("best effort")]);
});

test("the person's language is offered first and is what the cards are asked for in", async () => {
    setLocale("zh-CN");
    const dialog = await runCommand();
    const select = dialog.find<HTMLSelectElement>("#fs-ai-language");
    expect(select.value).toBe("");
    expect(select.options[1].textContent).toBe("简体中文");
    select.value = "zh";
    select.dispatchEvent(new Event("change"));
    const { messages } = await dialog.generate();
    expect(messages[0].content).toContain('in the language named "Simplified Chinese"');
    expect(messages[0].content).not.toContain("Do not translate");
});

function choose(select: HTMLSelectElement, value: string): void {
    select.value = value;
    select.dispatchEvent(new Event("change"));
}

test("cards can be asked for in Arabic", async () => {
    const dialog = await runCommand();
    choose(dialog.find("#fs-ai-language"), "ar");
    dialog.answer([{ kind: "basic", front: "ما هي الخلية؟", back: "وحدة الحياة" }]);
    const { messages } = await dialog.generate();
    expect(messages[0].content).toContain('in the language named "Arabic"');
    expect(dialog.find<HTMLTextAreaElement>(".fs-ai-edit-front").value).toBe("ما هي الخلية؟");
    expect(dialog.find(".fs-ai-edit-front").getAttribute("dir")).toBe("auto");
});

test("a language that is not listed can be typed, and must be before anything is sent", async () => {
    const dialog = await runCommand();
    const other = () => dialog.find<HTMLInputElement>(".fs-ai-other-language");
    expect(other().hidden).toBe(true);
    choose(dialog.find("#fs-ai-language"), "other");
    expect(other().hidden).toBe(false);
    expect(other().maxLength).toBe(40);

    dialog.find(".fs-ai-generate").click();
    await settle();
    expect(requestUrl).not.toHaveBeenCalled();
    expect(dialog.find(".fs-ai-error").textContent).toContain("Type the name of the language");

    // The choice is still there after the error
    expect(dialog.find<HTMLSelectElement>("#fs-ai-language").value).toBe("other");
    other().value = 'Kiswahili"\n';
    other().dispatchEvent(new Event("input"));
    const { messages } = await dialog.generate();
    expect(messages[0].content).toContain('in the language named "Kiswahili", whatever');
    dialog.find(".fs-ai-preview .fs-ai-ghost").click();
    expect(other().hidden).toBe(false);
    expect(other().value).toContain("Kiswahili");
});

test("DeepSeek is asked for cards with this body, and no other field", async () => {
    const body = await (await runCommand()).generate();
    expect(body).toEqual({
        model: "deepseek-flash",
        // eslint-disable-next-line camelcase -- the provider's name for it
        max_tokens: 3500,
        messages: [
            { role: "system", content: expect.any(String) as string },
            { role: "user", content: expect.any(String) as string },
        ],
        thinking: { type: "disabled" },
    });
});

test.each(["length", "insufficient_system_resource", "aborted", "content_filter"])(
    "sound cards from a reply that ended with %s come with a warning, and are not written",
    async (reason) => {
        const dialog = await runCommand();
        dialog.answer([{ kind: "basic", front: "Q", back: "A" }], reason);
        await dialog.generate();
        expect(dialog.contentEl.querySelectorAll(".fs-ai-row")).toHaveLength(1);
        expect(dialog.notes()).toEqual([expect.stringContaining("some cards may be missing")]);
        expect(requestUrl).toHaveBeenCalledTimes(1);
        expect(dialog.vault.process).not.toHaveBeenCalled();
        expect(dialog.vault.create).not.toHaveBeenCalled();
    },
);

test.each(["", "  \n\t "])("a finished reply holding only %j adds nothing", async (content) => {
    const dialog = await runCommand();
    jest.mocked(requestUrl).mockResolvedValue({
        status: 200,
        // eslint-disable-next-line camelcase -- the provider's name for it
        text: JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }),
    } as never);
    await dialog.generate();
    expect(dialog.find(".fs-ai-error").textContent).toContain("usable cards");
    expect(dialog.find(".fs-ai-add")).toBeNull();
    expect(requestUrl).toHaveBeenCalledTimes(1);
    expect(dialog.vault.process).not.toHaveBeenCalled();
    expect(dialog.vault.create).not.toHaveBeenCalled();
});

test("unusable cards are left out, and the preview says how many", async () => {
    const dialog = await runCommand();
    // The second kind was translated along with the text
    const cards = [
        { kind: "basic", front: "Q", back: "A" },
        { kind: "básico", front: "P", back: "R" },
        { front: "No answer" },
    ];
    dialog.answer(cards, "aborted");
    await dialog.generate();
    expect(dialog.contentEl.querySelectorAll(".fs-ai-row")).toHaveLength(1);
    expect(dialog.notes()).toEqual([
        expect.stringContaining("cut off"),
        "Cards left out because they could not be read: 2.",
    ]);
});

test("13 sections with the default 10 cards: all the text goes, once, and 10 cards at most come back", async () => {
    const note = Array.from(
        { length: 13 },
        (_, n) => `## Section ${n + 1}\n\nMarker-${n + 1} is a fact.`,
    ).join("\n\n");
    const dialog = await runCommand("", note);
    dialog.answer(
        Array.from({ length: 13 }, (_, n) => ({ front: `Section ${n + 1}?`, back: "A" })),
    );
    const { messages } = await dialog.generate();
    expect(messages[1].content).toContain("Marker-13 is a fact.");
    expect(messages[0].content).toContain("exactly 10 new cards");
    expect(dialog.contentEl.querySelectorAll(".fs-ai-row")).toHaveLength(10);
    expect(dialog.notes()).toEqual([expect.stringContaining("returned 13 cards")]);
    expect(requestUrl).toHaveBeenCalledTimes(1);
});

test("a reply that comes after Cancel is dropped: no preview, no second request, nothing written", async () => {
    const dialog = await runCommand();
    dialog.find(".fs-ai-cover input").click();
    let reply: (response: unknown) => void;
    jest.mocked(requestUrl).mockReturnValue(
        new Promise((resolve) => {
            reply = resolve;
        }) as never,
    );
    await dialog.generate();
    dialog.find(".fs-ai-loading .fs-ai-ghost").click();
    const cards = [{ front: "Q", back: "A" }];
    reply({
        status: 200,
        text: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ cards }) } }] }),
    });
    await settle();
    expect(dialog.find(".fs-ai-row")).toBeNull();
    expect(dialog.find(".fs-ai-generate")).not.toBeNull();
    expect(dialog.find<HTMLInputElement>(".fs-ai-cover input").checked).toBe(true);
    expect(requestUrl).toHaveBeenCalledTimes(1);
    expect(dialog.vault.process).not.toHaveBeenCalled();
    expect(dialog.vault.create).not.toHaveBeenCalled();
});

test.each(
    ["insufficient_system_resource", "content_filter"].flatMap((reason) =>
        [null, undefined, "", '{"cards":[{"front":"Q","ba'].map(
            (content) => [content, reason] as const,
        ),
    ),
)("a reply cut short with %j by %s says so, and adds nothing", async (content, reason) => {
    const dialog = await runCommand();
    jest.mocked(requestUrl).mockResolvedValue({
        status: 200,
        text: JSON.stringify({
            choices: [
                // eslint-disable-next-line camelcase -- the provider's name for it
                { message: { content }, finish_reason: reason },
            ],
        }),
    } as never);
    await dialog.generate();
    expect(dialog.find(".fs-ai-error").textContent).toContain("before it held a whole card");
    expect(dialog.find(".fs-ai-error-button")).toBeNull();
    expect(dialog.find(".fs-ai-add")).toBeNull();
    expect(dialog.vault.process).not.toHaveBeenCalled();
});

test.each([
    ["a selection", "<!--SR:123-->", NOTE],
    ["a selection", " \n<!--SR:!2026-01-01,3,250-->\n", NOTE],
    ["a note", "", "---\ntags: x\n---\n<!--SR:123-->\n"],
])("%s holding only a schedule comment is not sent", async (_, selection, note) => {
    const dialog = await runCommand(selection, note);
    expect(dialog.find(".fs-ai-source-words").textContent).toBe("0 words · 0 characters");
    dialog.find(".fs-ai-generate").click();
    await settle();
    expect(requestUrl).not.toHaveBeenCalled();
    expect(dialog.find(".fs-ai-error").textContent).toContain("no text to make cards from");
});

test("text without spaces shows its length in characters", async () => {
    const dialog = await runCommand("细胞".repeat(20), "细胞".repeat(1250));
    const sizes = Array.from(dialog.contentEl.querySelectorAll(".fs-ai-segment-desc"));
    expect(sizes.slice(0, 2).map((size) => size.textContent)).toEqual([
        "1 words · 40 characters",
        "1 words · 2500 characters",
    ]);
});

test("a choice card with an unreadable answer key is left out and counted, never shown as wrong", async () => {
    const dialog = await runCommand();
    const choice = (front: string, third: object) => ({
        kind: "choice",
        front,
        options: [{ text: "2", correct: true }, { text: "4", correct: false }, third],
    });
    dialog.answer([
        choice("Which are primes?", { text: "3", صحيح: true }),
        choice("Which are prime numbers?", { text: "3", correct: true }),
    ]);
    await dialog.generate();
    expect(dialog.contentEl.querySelectorAll(".fs-ai-row")).toHaveLength(1);
    expect(dialog.find<HTMLTextAreaElement>(".fs-ai-edit-front").value).toBe(
        "Which are prime numbers?",
    );
    const options = dialog.find<HTMLTextAreaElement>(".fs-ai-edit-options");
    expect(options.value).toBe("[x] 2\n[ ] 4\n[x] 3");
    expect(dialog.notes()).toEqual(["Cards left out because they could not be read: 1."]);

    // The options can still be edited: no right one locks the card, and marking one ticks it again
    const box = dialog.find<HTMLInputElement>(".fs-ai-check input");
    expect(box.checked).toBe(true);
    const edit = (value: string) => {
        options.value = value;
        options.dispatchEvent(new Event("input"));
    };
    edit("2\n4");
    expect([box.checked, box.disabled]).toEqual([false, true]);
    edit("2\n[x] 5");
    expect([box.checked, box.disabled]).toEqual([true, false]);
});
