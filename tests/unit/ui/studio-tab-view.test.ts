import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { StudioTabView } from "src/ui/studio-tab-view";

const mockManagers: { open: jest.Mock; close: jest.Mock; inSession: boolean }[] = [];
let mockOpen: () => Promise<void> = async () => undefined;

jest.mock("src/ui/obsidian-ui-components/content-container/review-screen", () => ({
    __esModule: true,
    default: class {
        inSession = false;
        close = jest.fn();
        open = jest.fn(() => mockOpen());
        constructor() {
            mockManagers.push(this);
        }
    },
}));
jest.mock("src/ui/mobile-chrome", () => ({
    reduceMobileChrome: jest.fn(),
    restoreMobileChrome: jest.fn(),
}));
jest.mock("src/exam/exam-view", () => ({ EXAM_VIEW_TYPE: "exam" }));

beforeAll(() => {
    Object.assign(window, {
        ResizeObserver: class {
            observe(): void {}
            disconnect(): void {}
        },
    });
    Object.assign(HTMLElement.prototype, {
        createDiv(this: HTMLElement, cls: string): HTMLElement {
            // The test environment has no global createDiv
            const tag = "div";
            const el = document.createElement(tag);
            el.className = cls;
            this.appendChild(el);
            return el;
        },
        addClasses(this: HTMLElement, classes: string[]): void {
            this.classList.add(...classes);
        },
        toggleClass(this: HTMLElement, cls: string, yes: boolean): void {
            this.classList.toggle(cls, yes);
        },
        setCssProps(): void {},
        empty(this: HTMLElement): void {
            this.replaceChildren();
        },
    });
});

test("closing a tab prevents a queued session build from installing a new manager", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    mockOpen = jest
        .fn()
        .mockImplementationOnce(() => gate)
        .mockResolvedValue(undefined);
    const ui = {
        contentManager: null as unknown,
        setContentManager(this: { contentManager: unknown }, manager: unknown): void {
            this.contentManager = manager;
        },
        forgetContentManager(this: { contentManager: unknown }, manager: unknown): void {
            if (this.contentManager === manager) this.contentManager = null;
        },
        setStudioViewInFocus: jest.fn(),
    };
    const view = new StudioTabView(
        {} as never,
        {
            dataManager: { settingsManager: { settings: DEFAULT_SETTINGS } },
            uiManager: ui,
        } as never,
        null,
    );
    Object.assign(view, {
        app: {
            workspace: {
                getLeavesOfType: (): unknown[] => [],
                getActiveViewOfType: (): StudioTabView => view,
            },
        },
    });
    const first = view.startSession({ name: "first" } as never);
    await Promise.resolve();
    expect(mockManagers).toHaveLength(1);
    const queued = view.startSession({ name: "queued" } as never);
    await (view as unknown as { onClose(): Promise<void> }).onClose();
    expect(mockManagers[0].close).toHaveBeenCalledTimes(1);
    expect(ui.contentManager).toBeNull();
    release();
    await Promise.all([first, queued]);

    // An already-closed view must never take back the plugin's active content manager.
    expect(mockManagers).toHaveLength(1);
    expect(ui.contentManager).toBeNull();
});
