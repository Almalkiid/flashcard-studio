import "src/ui/anki-sync-panel.css";
import { App, Modal, Notice } from "obsidian";

import { SyncAction } from "src/anki-sync/plan-sync";
import { ASKS_FIRST, choicesFor, Resolution } from "src/anki-sync/resolve";
import type { SyncReport, SyncRunner } from "src/anki-sync/sync-runner";
import type { LinkedCard } from "src/import-export/export-collector";
import { IBaseLocale } from "src/lang/en-strings";
import { t } from "src/lang/translate";
import { ConfirmationModal } from "src/ui/obsidian-ui-components/modals/confirm-modal";
import { ankiStatusText } from "src/ui/status-bar-model";
import { moment } from "src/utils/moment-en";

/** The button of each choice; "send to Anki" says "again" for a note deleted there. */
function labelOf(choice: Resolution, entry: SyncAction): keyof IBaseLocale {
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
    }
}

/** What the confirmation says for a choice that deletes or overwrites. */
const CONFIRM_TEXT: Partial<Record<Resolution, keyof IBaseLocale>> = {
    "keep-obsidian": "ANKI_CONFIRM_KEEP_OBSIDIAN",
    "keep-anki": "ANKI_CONFIRM_KEEP_ANKI",
    "delete-in-anki": "ANKI_CONFIRM_DELETE_IN_ANKI",
    "delete-in-obsidian": "ANKI_CONFIRM_DELETE_IN_OBSIDIAN",
};

/** Where an entry is: a note and line, or an Anki note. */
function placeOf(entry: SyncAction): { path: string; line: number } | null {
    if ("card" in entry) return { path: entry.card.sourcePath, line: entry.card.firstLine };
    if ("record" in entry) return { path: entry.record.path, line: 0 };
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
        const byHand = [
            ...unlinked("duplicate-guid"),
            ...unlinked("ambiguous-match"),
            ...unlinked("back-differs"),
            ...unlinked("shared-id"),
        ];
        const nothing =
            lists.every((list) => list.entries.length === 0) &&
            byHand.length === 0 &&
            report.notSyncedCards.length === 0 &&
            report.movedBack.length === 0 &&
            report.ignoredCards.length === 0 &&
            report.errors.length === 0;
        if (nothing) {
            contentEl.createDiv({ cls: "fs-anki-sync-all-done", text: t("ANKI_PANEL_ALL_DONE") });
            return;
        }
        for (const list of lists) if (list.entries.length > 0) this.renderList(list);
        if (byHand.length > 0) this.renderByHand(byHand);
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
            const button = bar.createEl("button", { text: t(labelOf(choice, list.entries[0])) });
            button.dataset.choice = choice;
            if (ASKS_FIRST.has(choice)) button.addClass("mod-warning");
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
                const button = buttons.createEl("button", { text: t(labelOf(choice, entry)) });
                button.dataset.choice = choice;
                button.disabled = this.busy;
                if (ASKS_FIRST.has(choice)) button.addClass("mod-warning");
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
        if ("card" in entry) el.createDiv({ cls: "fs-anki-sync-text", text: entry.card.front });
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
                entry.kind === "unlinked" && entry.reason === "ambiguous-match"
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
                        : t("ANKI_PANEL_DUPLICATE");
            body.createDiv({ cls: "fs-anki-sync-desc", text: hint });
        }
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
        for (const { path, line } of report.notSyncedCards) {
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
        }
    }

    /** The user's choice for some entries: asked first when it deletes or overwrites, then done one at a time. */
    private choose(entries: SyncAction[], choice: Resolution): void {
        if (entries.length === 0 || this.busy) return;
        const confirm = CONFIRM_TEXT[choice];
        if (confirm === undefined) {
            void this.apply(entries, choice);
            return;
        }
        const count = entries.length;
        new ConfirmationModal(
            this.app,
            t("ANKI_CONFIRM_TITLE", { choice: t(labelOf(choice, entries[0])), count }),
            t(confirm, { count }),
            "",
            () => this.apply(entries, choice),
        ).open();
    }

    private async apply(entries: SyncAction[], choice: Resolution): Promise<void> {
        this.busy = true;
        this.render();
        const errors = new Set<string>();
        try {
            for (const entry of entries) {
                try {
                    await this.runner.resolve(entry, choice);
                    this.selected.forEach((set) => set.delete(entry));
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
}
