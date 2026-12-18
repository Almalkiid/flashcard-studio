import { Notice } from "obsidian";

import { DataStore } from "src/data/data-store/store";
import { Deck } from "src/data/decks/deck";
import { TopicPath } from "src/data/decks/topic-path";
import { DEFAULT_SETTINGS, StudioSettings } from "src/data/settings-model";
import { ExamRunOptions } from "src/exam/exam-run";
import { t } from "src/lang/translate";
import { buildCustomStudyTree, cardKey, CustomStudySpec } from "src/scheduling/custom-study";
import { FlashcardReviewMode } from "src/scheduling/review/review-mode";
import { IReviewSession, NoteWriteError, UndoRecord } from "src/scheduling/review/review-session";
import { ReviewItemState, ReviewResponse } from "src/scheduling/schedule/review-item";
import { UndoHistory } from "src/scheduling/undo-history";
import { DesktopShellActions } from "src/ui/obsidian-ui-components/content-container/desktop/desktop-shell";
import ContentManager from "src/ui/obsidian-ui-components/content-container/review-screen";
import { SessionSummaryActions } from "src/ui/obsidian-ui-components/content-container/session-summary/session-summary";
import {
    EditCancelled,
    FlashcardEditModal,
} from "src/ui/obsidian-ui-components/modals/card-edit-modal";
import { openSmartStudy } from "src/ui/smart-study/smart-modal";
import { UIState } from "src/ui/studio-ui";

import { ReviewSessionContext } from "../helpers/review-session-context";

jest.mock("obsidian", () => ({
    ...jest.requireActual<Record<string, unknown>>("../support/obsidian"),
    // Classes that modules of the review screen extend
    ButtonComponent: class {},
    DropdownComponent: class {},
    TextComponent: class {},
}));

// The card screen and the deck list draw what they are told; here they only record it
jest.mock("src/ui/obsidian-ui-components/content-container/card-container/card-screen", () => ({
    __esModule: true,
    default: class {
        openSession = jest.fn().mockResolvedValue(undefined);
        closeSession = jest.fn();
        drawCardFront = jest.fn().mockResolvedValue(undefined);
        drawBack = jest.fn().mockResolvedValue(undefined);
        drawPendingState = jest.fn();
        showSessionSummary = jest.fn();
        setSessionAnswers = jest.fn();
        invalidateMeaningCheck = jest.fn();
        hideAnswerToast = jest.fn();
        showAnswerToast = jest.fn();
        showFlag = jest.fn();
        isShowingSessionSummary = false;
        choosesByNumber = false;
    },
}));
jest.mock("src/ui/obsidian-ui-components/content-container/deck-container/deck-screen", () => ({
    __esModule: true,
    default: class {
        showList = jest.fn();
        closeList = jest.fn();
        constructor(...args: unknown[]) {
            this.home = args[5];
        }
        home: unknown;
    },
}));
jest.mock("src/ui/smart-study/smart-modal", () => ({ openSmartStudy: jest.fn() }));

// The desktop frame: the actions its sidebar and rail call, and the deck its Study button studies
jest.mock("src/ui/obsidian-ui-components/content-container/desktop/desktop-shell", () => ({
    ...jest.requireActual<Record<string, unknown>>(
        "src/ui/obsidian-ui-components/content-container/desktop/desktop-shell",
    ),
    DesktopShell: class {
        mainEl = mockElement("div");
        asideEl = mockElement("div");
        studyRoot: unknown = null;
        setSection = jest.fn();
        setRail = jest.fn();
        setClock = jest.fn();
        setDueCount = jest.fn();
        destroy = jest.fn();
        constructor(
            _root: HTMLElement,
            public readonly actions: unknown,
        ) {}
        renderDeckList(root: unknown): void {
            this.studyRoot = root;
        }
    },
}));
jest.mock("src/ui/obsidian-ui-components/content-container/desktop/study-side-panel", () => ({
    renderStudySidePanel: jest.fn(),
    updateStudyPanelTime: jest.fn(),
}));
// An exam that is over: its results offer to study the cards that were missed
jest.mock("src/exam/exam-run", () => ({
    ...jest.requireActual<Record<string, unknown>>("src/exam/exam-run"),
    ExamRunner: class {
        isRunning = false;
        start = jest.fn();
        destroy = jest.fn();
        constructor(
            _host: HTMLElement,
            public readonly opts: ExamRunOptions,
        ) {
            mockExams.push(this);
        }
    },
}));

// A plain element, made without the helpers Obsidian adds (createDiv and the like), which jsdom does not have
function mockElement(tag: string): HTMLElement {
    const el = document.createElementNS("http://www.w3.org/1999/xhtml", tag);
    // The exam is drawn in a div of the main area
    Object.assign(el, { createDiv: () => el.appendChild(mockElement("div")) });
    return el;
}

const mockExams: { opts: ExamRunOptions }[] = [];

interface FakeShell {
    actions: DesktopShellActions;
    studyRoot: Deck;
}

interface FakeCardPane {
    openSession: jest.Mock;
    closeSession: jest.Mock;
    drawCardFront: jest.Mock;
    drawBack: jest.Mock;
    drawPendingState: jest.Mock;
    showSessionSummary: jest.Mock<void, [unknown, SessionSummaryActions]>;
    setSessionAnswers: jest.Mock;
}

/** What the plugin's UI manager is asked to do by the review screen. */
class FakeUi {
    uiState = UIState.Closed;
    isStudioInFocus = true;
    contentManager: ContentManager | null = null;

    setUIState(state: UIState): void {
        this.uiState = state;
    }

    setStudioViewInFocus(focused: boolean): void {
        this.isStudioInFocus = focused;
    }
}

/**
 * Loads the review queue as ReviewQueueLoader does, from a note held in memory: a Review queue reads the note again,
 * a custom study queue (Cram) holds all of its cards.
 */
class FakeLoader {
    private reviewMode = FlashcardReviewMode.Review;
    private customStudy: CustomStudySpec | null = null;
    private gate: Promise<void> | null = null;

    constructor(private readonly note: ReviewSessionContext) {}

    getReviewMode(): FlashcardReviewMode {
        return this.reviewMode;
    }

    setReviewMode(mode: FlashcardReviewMode): void {
        this.reviewMode = mode;
    }

    getCustomStudy(): unknown {
        return this.customStudy;
    }

    setCustomStudy(spec: CustomStudySpec | null): void {
        this.customStudy = spec;
    }

    getSingleNote(): null {
        return null;
    }

    opensOnDeckList(): boolean {
        return false;
    }

    /** The next load waits until the returned function is called, as the rescan of a large vault does. */
    hold(): () => void {
        let release = (): void => undefined;
        this.gate = new Promise<void>((resolve) => (release = resolve));
        return release;
    }

    async loadReviewQueue(undoHistory: UndoHistory<UndoRecord>): Promise<IReviewSession> {
        const gate = this.gate;
        this.gate = null;
        if (gate !== null) await gate;
        if (this.reviewMode === FlashcardReviewMode.Cram) {
            const cram = await ReviewSessionContext.create(this.note.text, {
                mode: FlashcardReviewMode.Cram,
            });
            return cram.reviewSession;
        }
        this.note.undoHistory = undoHistory;
        await this.note.reopen();
        if (this.customStudy?.type === "smart") {
            const session = this.note.reviewSession;
            const plan = buildCustomStudyTree(session.originalRoot, this.customStudy, {
                todayYmd: "2023-09-06",
                nowMs: Date.now(),
                forgottenIds: new Set(),
            });
            session.setDeckRoot(plan, plan.clone());
        }
        return this.note.reviewSession;
    }
}

const settings: StudioSettings = { ...DEFAULT_SETTINGS, reviewButtonDelay: 0 };

// Taken before any test fakes the timers, to let the work of a button run to its end all the same
const realSetTimeout = window.setTimeout.bind(window);

beforeAll(() => {
    Object.assign(window, { activeWindow: window, activeDocument: document });
});

// A review card (FSRS) that was due on 2023-09-02: due today, and gone from the session once answered Good
const DUE_REVIEW = "!fsrs,2023-09-02T00:00:00.000Z,4,4.5,5.2,2,3,0,0,2023-08-29T00:00:00.000Z";

async function setUp(
    text: string,
    options: {
        desktop?: boolean;
        learnAheadMinutes?: number;
        app?: unknown;
        vaultRoot?: Deck;
        settings?: Partial<StudioSettings>;
    } = {},
) {
    const note = await ReviewSessionContext.create(text, { settings: options.settings });
    const loader = new FakeLoader(note);
    const ui = new FakeUi();
    const plugin = {
        uiManager: ui,
        dataManager: {
            reviewLog: { readAll: () => Promise.resolve(note.log.entries) },
            isVaultIndexLoaded: () => options.vaultRoot !== undefined,
            vaultIndex: { reviewableRoot: options.vaultRoot },
        },
        manifest: { id: "flashcard-studio" },
    };
    const cm = new ContentManager(
        (options.app ?? {}) as never,
        plugin as never,
        loader as never,
        { ...settings, learnAheadMinutes: options.learnAheadMinutes ?? settings.learnAheadMinutes },
        mockElement("div"),
        undefined,
        options.desktop ?? false,
    );
    ui.contentManager = cm;
    const parts = cm as never as {
        cardPane: FakeCardPane;
        desktop: FakeShell;
        deckPane: { home: { openSmart(): void } };
    };
    return {
        cm,
        note,
        loader,
        ui,
        cardPane: parts.cardPane,
        shell: parts.desktop,
        home: parts.deckPane.home,
    };
}

/** Lets the work started by a button (which is not awaited) run to its end. */
const settle = (): Promise<void> => new Promise((resolve) => realSetTimeout(resolve, 0));

/** Answers the only card of the review Good, which ends the session on its summary. */
async function answerToSummary(cm: ContentManager, cardPane: FakeCardPane) {
    await cm.open();
    await cm._showAnswer();
    await cm._processReview(ReviewResponse.Good);
    expect(cardPane.showSessionSummary).toHaveBeenCalledTimes(1);
    return cardPane.showSessionSummary.mock.calls[0][1];
}

describe("Smart Study sessions", () => {
    async function threeDecks() {
        const harness = await setUp(
            ["a", "b", "c"]
                .map((deck) => `#flashcards/${deck} Q${deck}::A <!--SR:${DUE_REVIEW}-->`)
                .join("\n\n"),
            { desktop: true },
        );
        const cards = harness.note.reviewSession.originalRoot.getFlattenedReviewItemArray(
            ReviewItemState.AnyItem,
            true,
        );
        const ids = cards.slice(0, 2).map(cardKey);
        return { ...harness, ids };
    }

    test("the command starts a single plan spanning two decks, then the summary restores the remaining due card", async () => {
        const { cm, note, loader, ui, cardPane, ids } = await threeDecks();
        loader.setCustomStudy({ type: "smart", ids });
        await cm.open();
        for (let i = 0; i < 2; i++) {
            expect(ui.uiState).toBe(UIState.CardFront);
            expect(ids).toContain(cardKey(note.reviewSession.currentCard));
            await cm._showAnswer();
            await cm._processReview(ReviewResponse.Good);
        }
        expect(note.log.entries).toHaveLength(2);
        expect(cardPane.showSessionSummary).toHaveBeenCalledTimes(1);
        cardPane.showSessionSummary.mock.calls[0][1].onBackToDecks();
        await settle();
        expect(ui.uiState).toBe(UIState.DeckList);
        expect(loader.getCustomStudy()).toBeNull();
        expect(note.currentFront).toBe("Qc");
        cm.close();
    });

    test("leaving a plan launched from Studio restores the whole queue without recording answers", async () => {
        const { cm, note, loader, ui, shell, home, ids } = await threeDecks();
        await cm.open();
        home.openSmart();
        await settle();
        const actions = jest.mocked(openSmartStudy).mock.calls[0][1];
        await actions.review(ids);
        expect(ui.uiState).toBe(UIState.CardFront);
        expect(loader.getCustomStudy()).toEqual({ type: "smart", ids });
        shell.actions.openHome();
        await settle();
        expect(ui.uiState).toBe(UIState.DeckList);
        expect(loader.getCustomStudy()).toBeNull();
        expect(shell.studyRoot.getDistinctReviewItemCount(ReviewItemState.AnyItem, true)).toBe(3);
        expect(note.log.entries).toHaveLength(0);
        cm.close();
    });

    test("an expired plan returns to the full deck list without starting an unrelated card", async () => {
        const { cm, loader, ui, cardPane, shell } = await threeDecks();
        loader.setCustomStudy({ type: "smart", ids: ["removed"] });
        await cm.open();
        expect(Notice).toHaveBeenCalledWith(t("CUSTOM_STUDY_NO_CARDS"));
        expect(cardPane.openSession).not.toHaveBeenCalled();
        expect(ui.uiState).toBe(UIState.DeckList);
        expect(loader.getCustomStudy()).toBeNull();
        expect(shell.studyRoot.getDistinctReviewItemCount(ReviewItemState.AnyItem, true)).toBe(3);
        cm.close();
    });
});

describe("editing during review", () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("cancel restores the back and review keyboard focus", async () => {
        const { cm, ui, note } = await setUp("#flashcards Q::A");
        await cm.open();
        await cm._showAnswer();
        const original = note.text;
        jest.spyOn(FlashcardEditModal, "Prompt").mockRejectedValue(new EditCancelled());
        const editing = cm._editQuestion();
        expect(ui.uiState).toBe(UIState.EditModal);
        expect(ui.isStudioInFocus).toBe(false);
        await editing;
        expect(ui.uiState).toBe(UIState.CardBack);
        expect(ui.isStudioInFocus).toBe(true);
        expect(note.text).toBe(original);
        cm.close();
    });

    test.each(["advance", "close"])("a pending edit cannot write after %s", async (action) => {
        const { cm, note, ui } = await setUp("#flashcards\n\nFirst::One\n\nSecond::Two");
        await cm.open();
        const original = note.text;
        const session = note.reviewSession;
        const write = jest.spyOn(session, "updateCurrentQuestionTextAndCards");
        jest.spyOn(FlashcardEditModal, "Prompt").mockResolvedValue("Changed::Answer");
        const editing = cm._editQuestion();
        if (action === "close") cm.close();
        else session.skipCurrentCard();
        await editing;
        expect(write).not.toHaveBeenCalled();
        expect(note.text).toBe(original);
        if (action === "close") expect(ui.isStudioInFocus).toBe(false);
        cm.close();
    });
});

describe("a review closed while its cards are loading", () => {
    // The bug: the review went on into the cards once they had loaded, although it was closed. Its card screen came
    // back hidden, listening to the keys, and took the Space of every later review: it revealed and answered the cards
    // of a session nobody could see.
    test("Review mistakes stays closed", async () => {
        const { cm, loader, ui, cardPane } = await setUp(
            `#flashcards Q1::A1 <!--SR:${DUE_REVIEW}-->\n`,
        );
        const summary = await answerToSummary(cm, cardPane);
        const opened = cardPane.openSession.mock.calls.length;

        const release = loader.hold();
        summary.onReviewMistakes();
        cm.close();
        release();
        await settle();

        expect(cardPane.openSession).toHaveBeenCalledTimes(opened);
        expect(ui.uiState).toBe(UIState.Closed);
    });

    test("an undo that reloads the cards stays closed", async () => {
        const { cm, note, loader, ui, cardPane } = await setUp(
            `#flashcards Q1::A1 <!--SR:${DUE_REVIEW}-->\n`,
        );
        const summary = await answerToSummary(cm, cardPane);
        // Back to the decks: the answer now belongs to a session that has ended
        summary.onBackToDecks();
        await settle();
        const opened = cardPane.openSession.mock.calls.length;

        const release = loader.hold();
        const undo = cm.cardActions.undo();
        cm.close();
        release();
        await undo;

        // The answer is taken back all the same
        expect(note.log.entries).toHaveLength(0);
        expect(cardPane.openSession).toHaveBeenCalledTimes(opened);
        expect(ui.uiState).toBe(UIState.Closed);
    });
});

describe("a session started from the waiting screen", () => {
    // Two decks; the card of deck a waits 10 minutes for its next step once answered (learn ahead is off)
    const TWO_DECKS = "#flashcards/a Q1::A1\n\n#flashcards/b Q2::A2\n";

    afterEach(() => {
        jest.useRealTimers();
    });

    async function waitInDeckA() {
        const harness = await setUp(TWO_DECKS, { desktop: true, learnAheadMinutes: 0 });
        const { cm, cardPane, shell } = harness;
        await cm.open();
        const deckA = shell.studyRoot.getDeckByTopicTag("#flashcards/a");
        if (deckA === null) throw new Error("no deck a");
        shell.actions.startReviewOfDeck(deckA);
        await settle();
        await cm._showAnswer();
        await cm._processReview(ReviewResponse.Good);
        expect(cardPane.drawPendingState).toHaveBeenCalledTimes(1);
        return harness;
    }

    // The bug: the waiting screen's state outlived it. The new session's card was on screen, but Show answer, Space and
    // the rating keys did nothing until the old timer fired, and that timer then drew the front over the answer.
    test("the desktop's Study button: the card can be revealed and answered, and the old timer is gone", async () => {
        jest.useFakeTimers({ doNotFake: ["Date", "performance", "queueMicrotask", "nextTick"] });
        const { cm, note, cardPane, shell } = await waitInDeckA();

        shell.actions.startReviewOfDeck(shell.studyRoot);
        await settle();
        await cm._showAnswer();

        expect(cardPane.drawBack).toHaveBeenCalledTimes(2);
        // The card of deck a is due again by now; the answer on screen stays
        jest.advanceTimersByTime(60 * 60 * 1000);
        await settle();
        expect(cardPane.drawCardFront).not.toHaveBeenCalled();

        await cm._processReview(ReviewResponse.Good);
        expect(note.log.entries.map((entry) => entry.r)).toEqual([3, 3]);
    });

    test("the cards missed in an exam taken from the waiting screen can be answered", async () => {
        const { cm, note, cardPane } = await waitInDeckA();

        cm.runExam({ setup: {}, questions: [] } as never);
        const exam = mockExams[mockExams.length - 1];
        exam.opts.onStudyMissed(note.log.entries.map((entry) => entry.c));
        await settle();
        await cm._showAnswer();

        expect(cardPane.drawBack).toHaveBeenCalledTimes(2);
        await cm._processReview(ReviewResponse.Again);
        expect(cardPane.setSessionAnswers).toHaveBeenLastCalledWith([ReviewResponse.Again]);
    });
});

describe("undo", () => {
    test("an undo whose note write throws is reported as not saved, and the answer can be undone again", async () => {
        jest.spyOn(console, "error").mockImplementation(() => undefined);
        const { cm, note } = await setUp("#flashcards QA::A\n\n#flashcards QB::B\n");
        await cm.open();
        await cm._showAnswer();
        await cm._processReview(ReviewResponse.Good);
        const undo = jest
            .spyOn(note.reviewSession, "undoLastAnswer")
            .mockRejectedValueOnce(new NoteWriteError(new Error("transient I/O failure")));
        (Notice as unknown as jest.Mock).mockClear();

        await cm.cardActions.undo();

        expect((Notice as unknown as jest.Mock).mock.calls).toEqual([
            [t("CHANGE_NOT_SAVED_TRY_AGAIN")],
        ]);
        expect(undo).toHaveBeenCalledTimes(1);
    });

    // The bug: a Reset is not one of the session's answers (the progress bar and the side panel leave it out), but
    // undoing it took the last answer off them all the same: here the Good of the first card, which still stands.
    test("taking back a Reset leaves the session's answers as they are", async () => {
        const { cm, note, cardPane } = await setUp(
            `#flashcards QA::A <!--SR:${DUE_REVIEW}-->\n\n#flashcards QB::B <!--SR:${DUE_REVIEW}-->\n`,
        );
        await cm.open();
        await cm._showAnswer();
        await cm._processReview(ReviewResponse.Good);
        await cm._showAnswer();
        await cm._processReview(ReviewResponse.Reset);
        expect(note.log.entries.map((entry) => entry.r)).toEqual([3, 0]);

        await cm.cardActions.undo();

        expect(note.log.entries.map((entry) => entry.r)).toEqual([3]);
        expect(cardPane.setSessionAnswers).toHaveBeenLastCalledWith([ReviewResponse.Good]);
    });

    test("taking back an answer takes it off the session's answers", async () => {
        const { cm, cardPane } = await setUp(
            `#flashcards QA::A <!--SR:${DUE_REVIEW}-->\n\n#flashcards QB::B <!--SR:${DUE_REVIEW}-->\n`,
        );
        await cm.open();
        await cm._showAnswer();
        await cm._processReview(ReviewResponse.Good);
        await cm._showAnswer();
        await cm._processReview(ReviewResponse.Hard);

        await cm.cardActions.undo();

        expect(cardPane.setSessionAnswers).toHaveBeenLastCalledWith([ReviewResponse.Good]);
    });
});

test("opening the review forgets the folding of decks the vault no longer has, and keeps the rest", async () => {
    const store = new Map<string, unknown>([
        ["flashcard-studio-folded-decks", { Biology: true, "Old deck": false }],
    ]);
    const app = {
        loadLocalStorage: (key: string) => store.get(key) ?? null,
        saveLocalStorage: (key: string, value: unknown) => store.set(key, value),
    };
    const vaultRoot = new Deck("root", null);
    vaultRoot.getOrCreateDeck(new TopicPath(["Biology"]));
    await setUp("#flashcards\n\nQ::A", { app, vaultRoot });
    expect(store.get("flashcard-studio-folded-decks")).toEqual({ Biology: true });
});

describe("an answer that could not be finished", () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("a note that could not be written keeps the card on screen to answer again", async () => {
        const { cm, note } = await setUp("#flashcards Q::A");
        await cm.open();
        await cm._showAnswer();
        jest.spyOn(DataStore.getInstance(), "writeSchedule").mockRejectedValueOnce(
            new Error("transient I/O failure"),
        );
        (Notice as unknown as jest.Mock).mockClear();
        jest.spyOn(console, "error").mockImplementation(() => undefined);

        await cm._processReview(ReviewResponse.Good);

        expect(note.log.entries).toEqual([]);
        expect((Notice as unknown as jest.Mock).mock.calls).toEqual([
            [t("ANSWER_NOT_SAVED_TRY_AGAIN")],
        ]);
    });

    test("a failed write of the buried cards is told, and the review goes on to the next card", async () => {
        const { cm, note } = await setUp("#flashcards Q:::A\n\n#flashcards R::S", {
            settings: { burySiblingCards: true },
        });
        await cm.open();
        await cm._showAnswer();
        jest.spyOn(note.buriedCards, "write").mockRejectedValueOnce(new Error("data.json failed"));
        (Notice as unknown as jest.Mock).mockClear();
        jest.spyOn(console, "error").mockImplementation(() => undefined);

        await cm._processReview(ReviewResponse.Good);

        expect(note.log.entries).toHaveLength(1);
        const told = (Notice as unknown as jest.Mock<void, [string]>).mock.calls.map(
            ([text]) => text,
        );
        expect(told).toEqual([t("ANSWER_SAVED_BURY_FAILED")]);
        expect(note.reviewSession.currentCard.question.questionText.original).toContain("R::S");
    });
});
