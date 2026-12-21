import "src/ui/anki-sync-panel.css";
import { App, Modal, Notice } from "obsidian";

import { modelFor } from "src/anki-sync/note-types";
import { SyncAction } from "src/anki-sync/plan-sync";
import {
    asksFirst,
    choicesFor,
    DeckNoteEntry,
    movedCards,
    movesTo,
    Resolution,
    writesDeckLine,
} from "src/anki-sync/resolve";
import type { SyncReport, SyncRunner } from "src/anki-sync/sync-runner";
import type { LinkedCard } from "src/import-export/export-collector";
import { countOf } from "src/import-export/format-result";
import { IBaseLocale } from "src/lang/en-strings";
import { t } from "src/lang/translate";
import { ConfirmationModal } from "src/ui/obsidian-ui-components/modals/confirm-modal";
import { ankiStatusText } from "src/ui/status-bar-model";
import { moment } from "src/utils/moment-en";

type CardChoice = Extract<
    Resolution,
    | "keep-obsidian"
    | "keep-anki"
    | "delete-in-anki"
    | "delete-in-obsidian"
    | "unlink"
    | "send-to-anki"
    | "bring-into-obsidian"
    | "ignore"
    | "change-type"
>;

/** The text of a choice's button. */
function choiceText(choice: Resolution, entry: SyncAction): string {
    const named = /^(this-deck|extra|make-note-deck):(.*)$/s.exec(choice);
    if (named !== null)
        return t(
            named[1] === "this-deck"
                ? "ANKI_THIS_DECK"
                : named[1] === "extra"
                  ? "ANKI_EXTRA_OF"
                  : "ANKI_MAKE_NOTE_DECK",
            { deck: named[2] },
        );
    switch (choice) {
        case "mixed":
            return t("ANKI_KEEP_MIXED");
        case "none":
            return t("ANKI_NOT_A_DECK");
        case "open-both":
            return t("ANKI_OPEN_BOTH");
        case "make-extra":
            return t("ANKI_MAKE_EXTRA");
        case "confirm-all":
            return t("ANKI_CONFIRM_ALL");
        case "move-to-owner":
            return t("ANKI_MOVE_TO_OWNER", {
                deck:
                    entry.kind === "unlinked" && entry.reason === "whole-note-move"
                        ? entry.ownerDeck
                        : "",
            });
        case "leave-cards":
            return t("ANKI_LEAVE_CARDS");
        case "add-preview":
            return t("ANKI_ADD_PREVIEW");
        case "link-existing":
            return t("ANKI_LINK_EXISTING");
        default:
            return t(labelOf(choice as CardChoice, entry));
    }
}

/** "C# (2), C? (1)": decks with their card counts. */
const deckCounts = (decks: { deck: string; cards: number }[]): string =>
    decks.map(({ deck, cards }) => `${deck} (${cards})`).join(", ");

/** The cards of a whole-note move, per Anki deck. */
function strayDecks(cards: { deck: string }[]): { deck: string; cards: number }[] {
    const counts = new Map<string, number>();
    for (const { deck } of cards) counts.set(deck, (counts.get(deck) ?? 0) + 1);
    return [...counts].map(([deck, n]) => ({ deck, cards: n }));
}

/** Why a deck note is listed, in words. */
function reasonText(entry: DeckNoteEntry): string {
    switch (entry.reason) {
        case "two-owners":
            return t("ANKI_PANEL_REASON_TWO_OWNERS", { others: entry.others.join(", ") });
        case "deck-not-in-anki":
            return t("ANKI_PANEL_REASON_NOT_IN_ANKI");
        case "other-deck":
            return t("ANKI_PANEL_REASON_OTHER_DECK");
        case "owner-has-note": {
            // The owned decks; else the note's decks, else the decks its text points to: a deck is always named
            const owned = entry.decks.filter((deck) => deck.owned);
            const named = [owned, entry.decks, entry.hints].find((decks) => decks.length > 0);
            return t("ANKI_PANEL_REASON_OWNER_HAS_NOTE", {
                decks: (named ?? []).map(({ deck }) => deck).join(", "),
            });
        }
        case "moved-cards":
            return t("ANKI_PANEL_REASON_MOVED");
        case "held-by-other":
            return t("ANKI_PANEL_REASON_HELD");
        case "several-decks":
            return t("ANKI_PANEL_REASON_SEVERAL");
        default:
            return t("ANKI_PANEL_REASON_NO_EVIDENCE");
    }
}

/**
 * What the confirmation says before a choice, or null for a choice made at once. A choice that may move cards in
 * Anki lists the moves per deck; `confirm-all` gives the totals of all the entries; `mixed` and `none` name the decks
 * they release.
 */
function confirmText(entries: SyncAction[], choice: Resolution): string | null {
    const fixed = CONFIRM_TEXT[choice];
    if (fixed !== undefined) return t(fixed, { count: entries.length });
    if (!asksFirst(choice)) return null;
    const entry = entries[0];
    if (entry.kind === "deck-note") {
        const notes = entries.filter((one): one is DeckNoteEntry => one.kind === "deck-note");
        if (choice === "confirm-all") {
            const cards = notes.reduce((n, one) => n + one.cards.length, 0);
            const moves = notes.reduce(
                (n, one) => n + movedCards(one, one.decks[0]?.deck ?? ""),
                0,
            );
            return t("ANKI_CONFIRM_ALL_TEXT", {
                notes: countOf(notes.length, "ANKI_UNIT_NOTES"),
                cards: countOf(cards, "ANKI_UNIT_CARDS"),
                moved: countOf(moves, "ANKI_UNIT_CARDS"),
            });
        }
        const decks = entry.decks.map(({ deck }) => deck).join(", ");
        // The decks released are named only when there are any
        const released = decks === "" ? "" : ` ${t("ANKI_CONFIRM_RELEASED", { decks })}`;
        if (choice === "mixed") return t("ANKI_CONFIRM_MIXED") + released;
        if (choice === "none") return t("ANKI_CONFIRM_NONE") + released;
        const deck = choice.slice("this-deck:".length);
        // A card whose Anki note is in two outside decks is one card moved, and is in each deck's count
        const count = movedCards(entry, deck);
        return `${t("ANKI_CONFIRM_THIS_DECK", { deck })} ${
            count === 0
                ? t("ANKI_CONFIRM_NO_MOVES")
                : t("ANKI_CONFIRM_MOVES", {
                      cards: countOf(count, "ANKI_UNIT_CARDS"),
                      deck,
                      moves: deckCounts(movesTo(entry, deck)),
                  })
        }`;
    }
    if (entry.kind === "unlinked" && entry.reason === "whole-note-move") {
        if (choice === "move-to-owner")
            return t("ANKI_CONFIRM_MOVE_TO_OWNER", {
                cards: countOf(entry.cards.length, "ANKI_UNIT_CARDS"),
                deck: entry.ownerDeck,
                moves: deckCounts(strayDecks(entry.cards)),
            });
        return t("ANKI_CONFIRM_MAKE_NOTE_DECK", {
            deck: choice.slice("make-note-deck:".length),
            old: entry.ownerDeck,
        });
    }
    if (entry.kind === "pull-preview")
        return t("ANKI_CONFIRM_ADD_PREVIEW", {
            cards: countOf(entry.notes.length, "ANKI_UNIT_CARDS"),
            deck: entry.deck,
            same: entry.sameQuestion.length,
        });
    return null;
}

/** Why a choice can't be made for an entry, or null when it can. */
function disabledWhy(choice: Resolution, entry: SyncAction): string | null {
    if (entry.kind === "deck-note" && !entry.tagLine && writesDeckLine(choice))
        return t("ANKI_PANEL_NO_TAG_LINE");
    // Confirm all makes a bulk note its one candidate deck's: only when that is the note's one deck and has no note yet
    if (choice === "confirm-all" && entry.kind === "deck-note") {
        const owned = entry.decks.find((deck) => deck.owned);
        if (owned !== undefined) return t("ANKI_PANEL_DECK_HAS_NOTE", { deck: owned.deck });
        if (entry.decks.length !== 1) return t("ANKI_PANEL_NO_ONE_DECK");
    }
    if (choice === "link-existing" && !("card" in entry && entry.card !== undefined))
        return t("ANKI_PANEL_NOT_LINKABLE");
    if (
        choice.startsWith("make-note-deck:") &&
        entry.kind === "unlinked" &&
        entry.reason === "whole-note-move"
    ) {
        const deck = choice.slice("make-note-deck:".length);
        if ((entry.owned ?? []).includes(deck)) return t("ANKI_PANEL_DECK_HAS_NOTE", { deck });
    }
    return null;
}

/** The button of each choice; "send to Anki" says "again" for a note deleted there. */
function labelOf(choice: CardChoice, entry: SyncAction): keyof IBaseLocale {
    switch (choice) {
        case "keep-obsidian":
            return "ANKI_KEEP_OBSIDIAN";
        case "keep-anki":
            return "ANKI_KEEP_ANKI";
        case "delete-in-anki":
            return "ANKI_DELETE_IN_ANKI";
        case "delete-in-obsidian":
            return "ANKI_DELETE_IN_OBSIDIAN";
        case "unlink":
            // A card unlinked is left out of the sync until "Sync again"; a record unlinked is only forgotten
            return entry.kind === "gone-in-anki" ||
                (entry.kind === "unlinked" && entry.reason === "needs-linking")
                ? "ANKI_UNLINK_CARD"
                : "ANKI_UNLINK";
        case "send-to-anki":
            return entry.kind === "gone-in-anki" ? "ANKI_SEND_AGAIN" : "ANKI_SEND";
        case "bring-into-obsidian":
            return "ANKI_BRING_IN";
        case "ignore":
            return "ANKI_IGNORE";
        case "change-type":
            return "ANKI_CHANGE_TYPE";
    }
}

/** What the confirmation says for a choice that deletes or overwrites. */
const CONFIRM_TEXT: Partial<Record<Resolution, keyof IBaseLocale>> = {
    "keep-obsidian": "ANKI_CONFIRM_KEEP_OBSIDIAN",
    "keep-anki": "ANKI_CONFIRM_KEEP_ANKI",
    "delete-in-anki": "ANKI_CONFIRM_DELETE_IN_ANKI",
    "delete-in-obsidian": "ANKI_CONFIRM_DELETE_IN_OBSIDIAN",
    "change-type": "ANKI_CONFIRM_CHANGE_TYPE",
};

/** Where an entry is: a note and line, or an Anki note. */
function placeOf(entry: SyncAction): { path: string; line: number } | null {
    if ("card" in entry) return { path: entry.card.sourcePath, line: entry.card.firstLine };
    if ("record" in entry) return { path: entry.record.path, line: 0 };
    if ("path" in entry) return { path: entry.path, line: 0 };
    return null;
}

interface ListSpec {
    key: string;
    title: keyof IBaseLocale;
    desc: keyof IBaseLocale;
    entries: SyncAction[];
}

/**
 * The "Sync with Anki" panel: the last sync's time and counts, and the lists that need the user: conflicts,
 * deletions on either side, cards and notes to link, what to fix by hand, what is not synced, and errors. Each entry
 * is dealt with on its own, or with others ticked in its list; anything that deletes or overwrites is confirmed first.
 * The lists are the runner's last report, so they stay between passes until dealt with.
 */
export class AnkiSyncPanel extends Modal {
    private readonly stops: (() => void)[] = [];
    /** The ticked entries, per list. */
    private readonly selected = new Map<string, Set<SyncAction>>();
    private busy = false;

    constructor(
        app: App,
        private readonly runner: SyncRunner,
    ) {
        super(app);
    }

    onOpen(): void {
        this.modalEl.addClass("fs-anki-sync-panel");
        this.setTitle(t("ANKI_SYNC_TITLE"));
        this.stops.push(this.runner.onReport(() => this.render()));
        this.stops.push(this.runner.onStatus(() => this.render()));
        this.render();
    }

    onClose(): void {
        for (const stop of this.stops.splice(0)) stop();
        this.contentEl.empty();
    }

    private render(): void {
        const { contentEl } = this;
        contentEl.empty();
        const report = this.runner.lastReport;

        const summary = contentEl.createDiv({ cls: "fs-anki-sync-summary" });
        const status = this.runner.status;
        if (status !== null)
            summary.createDiv({ cls: "fs-anki-sync-status", text: ankiStatusText(status) });
        summary.createDiv({
            cls: "fs-anki-sync-last",
            text:
                this.runner.lastReportAt === 0
                    ? t("ANKI_PANEL_NEVER")
                    : t("ANKI_PANEL_LAST_SYNC", {
                          time: moment(this.runner.lastReportAt).fromNow(),
                      }),
        });
        if (report !== null)
            summary.createDiv({
                cls: "fs-anki-sync-counts",
                text: t("ANKI_PANEL_COUNTS", {
                    pushed: report.pushed,
                    pulled: report.pulled,
                    reviews: report.reviewsSent,
                }),
            });
        if (report?.cloudWaiting) summary.createDiv({ text: report.cloudWaiting });
        const syncButton = summary.createEl("button", {
            cls: "fs-anki-sync-now mod-cta",
            text: t("ANKI_PANEL_SYNC_NOW"),
        });
        syncButton.disabled = status === "syncing";
        syncButton.addEventListener("click", () => {
            syncButton.disabled = true;
            void this.runner.syncNow();
        });
        if (report === null) return;

        const unlinked = (reason: string) =>
            report.unlinked.filter((entry) => entry.kind === "unlinked" && entry.reason === reason);
        const lists: ListSpec[] = [
            {
                key: "conflicts",
                title: "ANKI_PANEL_CONFLICTS",
                desc: "ANKI_PANEL_CONFLICTS_DESC",
                entries: report.conflicts,
            },
            {
                key: "gone-in-obsidian",
                title: "ANKI_PANEL_GONE_OBSIDIAN",
                desc: "ANKI_PANEL_GONE_OBSIDIAN_DESC",
                entries: report.deletions.filter((entry) => entry.kind === "gone-in-obsidian"),
            },
            {
                key: "gone-in-anki",
                title: "ANKI_PANEL_GONE_ANKI",
                desc: "ANKI_PANEL_GONE_ANKI_DESC",
                entries: report.deletions.filter((entry) => entry.kind === "gone-in-anki"),
            },
            {
                key: "needs-linking",
                title: "ANKI_PANEL_NEEDS_LINKING",
                desc: "ANKI_PANEL_NEEDS_LINKING_DESC",
                entries: unlinked("needs-linking"),
            },
            {
                key: "file-missing",
                title: "ANKI_PANEL_FILE_MISSING",
                desc: "ANKI_PANEL_FILE_MISSING_DESC",
                entries: unlinked("file-missing"),
            },
            {
                key: "orphan-note",
                title: "ANKI_PANEL_ORPHANS",
                desc: "ANKI_PANEL_ORPHANS_DESC",
                entries: unlinked("orphan-note"),
            },
        ];
        const deckNotes = report.deckNotes.filter(
            (entry): entry is DeckNoteEntry => entry.kind === "deck-note",
        );
        const bulk = deckNotes.filter((entry) => entry.bulk === true);
        const byHand = [
            ...deckNotes.filter((entry) => entry.bulk !== true),
            ...unlinked("whole-note-move"),
            ...unlinked("type-changed"),
            ...report.previews,
            ...unlinked("already-in-vault"),
            ...unlinked("duplicate-guid"),
            ...unlinked("ambiguous-match"),
            ...unlinked("back-differs"),
            ...unlinked("shared-id"),
        ];
        const nothing =
            lists.every((list) => list.entries.length === 0) &&
            byHand.length === 0 &&
            bulk.length === 0 &&
            report.notSyncedCards.length === 0 &&
            report.fileInTheWay.length === 0 &&
            report.movedBack.length === 0 &&
            report.ignoredCards.length === 0 &&
            report.errors.length === 0;
        if (nothing) {
            contentEl.createDiv({ cls: "fs-anki-sync-all-done", text: t("ANKI_PANEL_ALL_DONE") });
            return;
        }
        for (const list of lists) if (list.entries.length > 0) this.renderList(list);
        if (byHand.length > 0) this.renderByHand(byHand);
        if (bulk.length > 0) this.renderBulk(bulk);
        if (report.ignoredCards.length > 0) this.renderIgnored(report.ignoredCards);
        if (report.movedBack.length > 0) {
            const section = this.section(
                "moved-back",
                "ANKI_PANEL_MOVED_BACK",
                "ANKI_PANEL_MOVED_BACK_DESC",
            );
            for (const { deck, front } of report.movedBack)
                section
                    .createDiv({ cls: "fs-anki-sync-row" })
                    .createDiv({ cls: "fs-anki-sync-text", text: `${deck}: ${front}` });
        }
        if (report.fileInTheWay.length > 0) {
            const section = this.section(
                "file-in-the-way",
                "ANKI_PANEL_FILE_IN_THE_WAY",
                "ANKI_PANEL_FILE_IN_THE_WAY_DESC",
            );
            for (const { deck, path, notes } of report.fileInTheWay) {
                const row = section.createDiv({ cls: "fs-anki-sync-row" });
                row.createDiv({
                    cls: "fs-anki-sync-text",
                    text: t("ANKI_PANEL_FILE_IN_THE_WAY_ROW", {
                        deck,
                        cards: countOf(notes, "ANKI_UNIT_NEW_CARDS"),
                    }),
                });
                const link = row.createEl("a", { cls: "fs-anki-sync-place", text: path });
                link.addEventListener("click", (event) => {
                    event.preventDefault();
                    this.close();
                    void this.app.workspace.openLinkText(path, "", "tab");
                });
            }
        }
        if (report.notSyncedCards.length > 0) this.renderNotSynced(report);
        if (report.errors.length > 0) {
            const section = this.section("errors", "ANKI_PANEL_ERRORS");
            const ul = section.createEl("ul", { cls: "fs-anki-sync-errors" });
            for (const error of report.errors) ul.createEl("li", { text: error });
        }
    }

    private section(key: string, title: keyof IBaseLocale, desc?: keyof IBaseLocale): HTMLElement {
        const section = this.contentEl.createDiv({ cls: "fs-anki-sync-section" });
        section.dataset.list = key;
        section.createEl("h3", { text: t(title) });
        if (desc !== undefined) section.createDiv({ cls: "fs-anki-sync-desc", text: t(desc) });
        return section;
    }

    /** A list whose entries all offer the same choices: a "select all" bar, then a row per entry. */
    private renderList(list: ListSpec): void {
        const section = this.section(list.key, list.title, list.desc);
        const choices = choicesFor(list.entries[0]);
        const selected = this.selected.get(list.key) ?? new Set<SyncAction>();
        for (const entry of [...selected])
            if (!list.entries.includes(entry)) selected.delete(entry);
        this.selected.set(list.key, selected);

        const bar = section.createDiv({ cls: "fs-anki-sync-bar" });
        const label = bar.createEl("label", { cls: "fs-anki-sync-select-all" });
        const all = label.createEl("input", { type: "checkbox" });
        label.appendText(t("ANKI_PANEL_SELECT_ALL"));
        all.checked = selected.size === list.entries.length;
        const bulk: HTMLButtonElement[] = [];
        for (const choice of choices) {
            const button = bar.createEl("button", { text: choiceText(choice, list.entries[0]) });
            button.dataset.choice = choice;
            if (asksFirst(choice)) button.addClass("mod-warning");
            button.addEventListener("click", () => this.choose([...selected], choice));
            bulk.push(button);
        }
        const boxes: HTMLInputElement[] = [];
        const refreshBar = () => {
            for (const button of bulk) button.disabled = selected.size === 0 || this.busy;
            all.checked = selected.size === list.entries.length;
        };
        all.addEventListener("change", () => {
            for (const entry of list.entries)
                if (all.checked) selected.add(entry);
                else selected.delete(entry);
            for (const box of boxes) box.checked = all.checked;
            refreshBar();
        });

        for (const entry of list.entries) {
            const row = section.createDiv({ cls: "fs-anki-sync-row" });
            const box = row.createEl("input", { type: "checkbox" });
            box.checked = selected.has(entry);
            box.addEventListener("change", () => {
                if (box.checked) selected.add(entry);
                else selected.delete(entry);
                refreshBar();
            });
            boxes.push(box);
            this.describe(row.createDiv({ cls: "fs-anki-sync-entry" }), entry);
            const buttons = row.createDiv({ cls: "fs-anki-sync-actions" });
            for (const choice of choices) {
                const button = buttons.createEl("button", { text: choiceText(choice, entry) });
                button.dataset.choice = choice;
                button.disabled = this.busy;
                if (asksFirst(choice)) button.addClass("mod-warning");
                button.addEventListener("click", () => this.choose([entry], choice));
            }
        }
        refreshBar();
    }

    /** What an entry is about: where it is, and its text (both sides for a conflict). */
    private describe(el: HTMLElement, entry: SyncAction): void {
        const place = placeOf(entry);
        if (place !== null) {
            const link = el.createEl("a", {
                cls: "fs-anki-sync-place",
                text: place.line > 0 ? `${place.path}:${place.line + 1}` : place.path,
            });
            link.addEventListener("click", (event) => {
                event.preventDefault();
                this.close();
                void this.app.workspace.openLinkText(place.path, "", "tab", {
                    eState: { line: place.line },
                });
            });
        }
        if (entry.kind === "conflict") {
            const sides = el.createDiv({ cls: "fs-anki-sync-sides" });
            const side = (title: keyof IBaseLocale, cls: string, front: string, back: string) => {
                const box = sides.createDiv({ cls: `fs-anki-sync-side ${cls}` });
                box.createDiv({ cls: "fs-anki-sync-side-title", text: t(title) });
                box.createDiv({ cls: "fs-anki-sync-text", text: front });
                box.createDiv({ cls: "fs-anki-sync-text fs-anki-sync-back", text: back });
            };
            side("ANKI_PANEL_OBSIDIAN", "fs-anki-sync-obsidian", entry.card.front, entry.card.back);
            side(
                "ANKI_PANEL_ANKI",
                "fs-anki-sync-anki",
                entry.note.fieldsMarkdown.front,
                entry.note.fieldsMarkdown.back,
            );
            return;
        }
        if (entry.kind === "deck-note") {
            const parts = [
                t("ANKI_PANEL_NOTE_CARDS", {
                    cards: countOf(entry.cards.length, "ANKI_UNIT_CARDS"),
                }),
            ];
            if (entry.decks.length > 0)
                parts.push(t("ANKI_PANEL_NOTE_DECKS", { decks: deckCounts(entry.decks) }));
            if (entry.hints.length > 0)
                parts.push(t("ANKI_PANEL_NOTE_HINTS", { decks: deckCounts(entry.hints) }));
            el.createDiv({ cls: "fs-anki-sync-text", text: parts.join(". ") });
            return;
        }
        if (entry.kind === "pull-preview") {
            el.createDiv({
                cls: "fs-anki-sync-text",
                text: entry.notes.map((note) => note.fieldsMarkdown.front).join(" · "),
            });
            return;
        }
        if (entry.kind === "unlinked" && entry.reason === "whole-note-move") return;
        if ("card" in entry && entry.card !== undefined)
            el.createDiv({ cls: "fs-anki-sync-text", text: entry.card.front });
        if ("note" in entry && entry.kind !== "pull-update")
            el.createDiv({
                cls: "fs-anki-sync-text",
                text: `${entry.note.deck}: ${entry.note.fieldsMarkdown.front}`,
            });
    }

    /** Entries the sync cannot decide and the user fixes in the note: where each copy is, and what to do. */
    private renderByHand(entries: SyncAction[]): void {
        const section = this.section("by-hand", "ANKI_PANEL_BY_HAND");
        for (const entry of entries) {
            const row = section.createDiv({ cls: "fs-anki-sync-row" });
            const body = row.createDiv({ cls: "fs-anki-sync-entry" });
            this.describe(body, entry);
            const hint =
                entry.kind === "deck-note"
                    ? reasonText(entry)
                    : entry.kind === "pull-preview"
                      ? t("ANKI_PANEL_PREVIEW", {
                            cards: countOf(entry.notes.length, "ANKI_UNIT_CARDS"),
                            deck: entry.deck,
                            same: entry.sameQuestion.length,
                        })
                      : entry.kind === "unlinked" && entry.reason === "whole-note-move"
                        ? t("ANKI_PANEL_WHOLE_NOTE", {
                              cards: countOf(entry.cards.length, "ANKI_UNIT_CARDS"),
                              decks: deckCounts(strayDecks(entry.cards)),
                              deck: entry.ownerDeck,
                          })
                        : entry.kind === "unlinked" && entry.reason === "already-in-vault"
                          ? t(
                                entry.differs === true
                                    ? "ANKI_PANEL_ALREADY_IN_VAULT_DIFFERS"
                                    : "ANKI_PANEL_ALREADY_IN_VAULT",
                            )
                          : entry.kind === "unlinked" && entry.reason === "ambiguous-match"
                            ? t("ANKI_PANEL_AMBIGUOUS", {
                                  count: entry.noteIds.length,
                                  notes: entry.noteIds.join(", "),
                              })
                            : entry.kind === "unlinked" && entry.reason === "back-differs"
                              ? t(
                                    entry.taken === true
                                        ? "ANKI_PANEL_BACK_TAKEN"
                                        : "ANKI_PANEL_BACK_DIFFERS",
                                )
                              : entry.kind === "unlinked" && entry.reason === "shared-id"
                                ? t("ANKI_PANEL_SHARED_ID")
                                : entry.kind === "unlinked" && entry.reason === "type-changed"
                                  ? entry.byHand === true
                                      ? t("ANKI_PANEL_TYPE_BY_HAND", {
                                            type: modelFor(entry.card.kind),
                                        })
                                      : t("ANKI_PANEL_TYPE_CHANGED")
                                  : t("ANKI_PANEL_DUPLICATE");
            body.createDiv({ cls: "fs-anki-sync-desc", text: hint });
            this.renderChoices(row, body, entry);
        }
    }

    /** The buttons of an entry's own choices; a choice it can't make is disabled, with the reason under the entry. */
    private renderChoices(row: HTMLElement, body: HTMLElement, entry: SyncAction): void {
        const choices = choicesFor(entry).filter((choice) => choice !== "confirm-all");
        if (choices.length === 0) return;
        const buttons = row.createDiv({ cls: "fs-anki-sync-actions" });
        const reasons = new Set<string>();
        for (const choice of choices) {
            const button = buttons.createEl("button", { text: choiceText(choice, entry) });
            button.dataset.choice = choice;
            const why = disabledWhy(choice, entry);
            if (why !== null) reasons.add(why);
            button.disabled = this.busy || why !== null;
            if (asksFirst(choice)) button.addClass("mod-warning");
            button.addEventListener("click", () =>
                choice === "open-both" && entry.kind === "deck-note"
                    ? this.openNotes([entry.path, ...entry.others])
                    : this.choose([entry], choice),
            );
        }
        for (const why of reasons) body.createDiv({ cls: "fs-anki-sync-desc", text: why });
    }

    /**
     * The older notes that look like their decks by their text, in one entry: "Confirm all" makes each its one
     * candidate's note (after a confirmation with the totals); each note can also be opened and settled on its own.
     */
    private renderBulk(entries: DeckNoteEntry[]): void {
        const section = this.contentEl.createDiv({ cls: "fs-anki-sync-section" });
        section.dataset.list = "bulk";
        section.createEl("h3", {
            text: t("ANKI_PANEL_BULK", {
                notes: countOf(entries.length, "ANKI_UNIT_OLDER_NOTES"),
            }),
        });
        section.createDiv({ cls: "fs-anki-sync-desc", text: t("ANKI_PANEL_BULK_DESC") });
        const bar = section.createDiv({ cls: "fs-anki-sync-bar" });
        const all = bar.createEl("button", { text: t("ANKI_CONFIRM_ALL") });
        all.dataset.choice = "confirm-all";
        all.addClass("mod-warning");
        const ready = entries.filter((entry) => disabledWhy("confirm-all", entry) === null);
        all.disabled = this.busy || ready.length === 0;
        all.addEventListener("click", () => this.choose(ready, "confirm-all"));
        for (const entry of entries) {
            const row = section.createDiv({ cls: "fs-anki-sync-row" });
            const body = row.createDiv({ cls: "fs-anki-sync-entry" });
            this.describe(body, entry);
            this.renderChoices(row, body, entry);
        }
    }

    private openNotes(paths: string[]): void {
        this.close();
        for (const path of paths) void this.app.workspace.openLinkText(path, "", "tab");
    }

    /** The cards the user unlinked, each with "Sync again", and a "select all" bar to put several back at once. */
    private renderIgnored(cards: LinkedCard[]): void {
        const section = this.section("ignored", "ANKI_PANEL_IGNORED", "ANKI_PANEL_IGNORED_DESC");
        const selected = new Set<LinkedCard>();
        const bar = section.createDiv({ cls: "fs-anki-sync-bar" });
        const label = bar.createEl("label", { cls: "fs-anki-sync-select-all" });
        const all = label.createEl("input", { type: "checkbox" });
        label.appendText(t("ANKI_PANEL_SELECT_ALL"));
        const bulk = bar.createEl("button", { text: t("ANKI_SYNC_AGAIN") });
        bulk.dataset.choice = "sync-again";
        bulk.addEventListener("click", () => void this.syncAgain([...selected]));
        const boxes: HTMLInputElement[] = [];
        const refreshBar = () => {
            bulk.disabled = selected.size === 0 || this.busy;
            all.checked = selected.size === cards.length;
        };
        all.addEventListener("change", () => {
            for (const card of cards)
                if (all.checked) selected.add(card);
                else selected.delete(card);
            for (const box of boxes) box.checked = all.checked;
            refreshBar();
        });
        for (const card of cards) {
            const row = section.createDiv({ cls: "fs-anki-sync-row" });
            const box = row.createEl("input", { type: "checkbox" });
            box.addEventListener("change", () => {
                if (box.checked) selected.add(card);
                else selected.delete(card);
                refreshBar();
            });
            boxes.push(box);
            // Described as a card deleted in Anki is: its place and its front
            this.describe(row.createDiv({ cls: "fs-anki-sync-entry" }), {
                kind: "gone-in-anki",
                card,
            });
            const button = row
                .createDiv({ cls: "fs-anki-sync-actions" })
                .createEl("button", { text: t("ANKI_SYNC_AGAIN") });
            button.dataset.choice = "sync-again";
            button.disabled = this.busy;
            button.addEventListener("click", () => void this.syncAgain([card]));
        }
        refreshBar();
    }

    private async syncAgain(cards: LinkedCard[]): Promise<void> {
        if (cards.length === 0 || this.busy) return;
        this.busy = true;
        this.render();
        const errors = new Set<string>();
        try {
            for (const card of cards) {
                if (card.guid === null) continue;
                try {
                    await this.runner.syncAgain(card.guid);
                } catch (error) {
                    errors.add(error instanceof Error ? error.message : String(error));
                }
            }
        } finally {
            this.busy = false;
            this.render();
        }
        for (const error of errors) new Notice(t("ANKI_PANEL_NOT_DONE", { error }));
    }

    private renderNotSynced(report: SyncReport): void {
        const section = this.section(
            "not-synced",
            "ANKI_PANEL_NOT_SYNCED",
            "ANKI_PANEL_NOT_SYNCED_DESC",
        );
        for (const { path, line, reason } of report.notSyncedCards) {
            const row = section.createDiv({ cls: "fs-anki-sync-row" });
            const link = row.createEl("a", {
                cls: "fs-anki-sync-place",
                text: `${path}:${line + 1}`,
            });
            link.addEventListener("click", (event) => {
                event.preventDefault();
                this.close();
                void this.app.workspace.openLinkText(path, "", "tab", { eState: { line } });
            });
            if (reason === "no-single-deck")
                row.createDiv({ cls: "fs-anki-sync-desc", text: t("ANKI_PANEL_NO_SINGLE_DECK") });
            if (reason === "unreadable")
                row.createDiv({ cls: "fs-anki-sync-desc", text: t("ANKI_PANEL_UNREADABLE") });
        }
    }

    /**
     * The user's choice for some entries: asked first when it deletes, overwrites, may move cards in Anki, releases
     * decks or brings cards in (saying what it does), then done one at a time.
     */
    private choose(entries: SyncAction[], choice: Resolution): void {
        if (entries.length === 0 || this.busy) return;
        const text = confirmText(entries, choice);
        if (text === null) {
            void this.apply(entries, choice);
            return;
        }
        const count = entries.length;
        new ConfirmationModal(
            this.app,
            t("ANKI_CONFIRM_TITLE", { choice: choiceText(choice, entries[0]), count }),
            text,
            "",
            () => this.apply(entries, choice),
        ).open();
    }

    private async apply(entries: SyncAction[], choice: Resolution): Promise<void> {
        this.busy = true;
        this.render();
        const errors = new Set<string>();
        try {
            // One batch: Anki's connection and the deck map are read once, not once per entry
            const failed = await this.runner.resolveAll(entries, choice);
            for (const entry of entries)
                if (!failed.some((failure) => failure.action === entry))
                    this.selected.forEach((set) => set.delete(entry));
            for (const { error } of failed) errors.add(error.message);
        } catch (error) {
            errors.add(error instanceof Error ? error.message : String(error));
        } finally {
            this.busy = false;
            this.render();
        }
        for (const error of errors) new Notice(t("ANKI_PANEL_NOT_DONE", { error }));
    }
}
