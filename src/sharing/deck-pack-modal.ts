import { Modal, Notice, TFile } from "obsidian";

import type { Deck } from "src/data/decks/deck";
import { t } from "src/lang/translate";
import { PACK_SIZE_LIMIT, packFromDeck, planPackImport, readPack } from "src/sharing/deck-pack";
import { createExchangeFile, exchangeButton } from "src/sharing/files";
import type FlashcardStudioPlugin from "src/studio-plugin";

const SUFFIX = ".fs-deck.json";

class DeckPackModal extends Modal {
    constructor(private readonly plugin: FlashcardStudioPlugin) {
        super(plugin.app);
    }

    onOpen(): void {
        this.setTitle(t("SMART_SHARE"));
        const { contentEl, app } = this;
        contentEl.classList.add("fs-exam-field");
        contentEl.createEl("p", {
            text: t("STUDY_SHARE_CONTENTS"),
        });
        contentEl.createEl("h3", { text: t("STUDY_SHARE_IMPORT") });
        const files = app.vault.getFiles().filter((file) => file.name.endsWith(SUFFIX));
        if (!files.length)
            contentEl.createEl("p", {
                text: t("STUDY_SHARE_PLACE", { suffix: SUFFIX }),
            });
        else {
            const fileInput = contentEl.createEl("select", {
                attr: { "aria-label": t("STUDY_SHARE_PACK_FILE") },
            });
            for (const file of files) fileInput.createEl("option", { text: file.path });
            exchangeButton(contentEl, t("STUDY_SHARE_PREVIEW_IMPORT"), () =>
                this.previewImport(files[fileInput.selectedIndex]),
            );
        }
        contentEl.createEl("h3", { text: t("STUDY_SHARE_EXPORT") });
        const decks = this.plugin.dataManager.vaultIndex.reviewableRoot
            .toDeckArray()
            .filter((d) => !d.isRootDeck || d.newReviewItems.length + d.dueReviewItems.length > 0);
        if (decks.length === 0) {
            contentEl.createEl("p", { text: t("STUDY_SHARE_NO_DECK") });
            return;
        }
        const deck = contentEl.createEl("select", {
            attr: { "aria-label": t("STUDY_SHARE_DECK") },
        });
        deck.createEl("option", { text: t("STUDY_SHARE_CHOOSE") }).disabled = true;
        for (const entry of decks)
            deck.createEl("option", {
                text: entry.getTopicPath().path.join("/") || t("TOTAL_CARDS"),
            });
        deck.selectedIndex = 0;
        const name = contentEl.createEl("input", {
            attr: {
                type: "text",
                placeholder: t("STUDY_SHARE_PUBLIC"),
                "aria-label": t("STUDY_SHARE_PUBLIC"),
                maxlength: "50",
            },
        });
        exchangeButton(contentEl, t("STUDY_SHARE_PREVIEW_EXPORT"), async () => {
            if (deck.selectedIndex < 1) throw new Error(t("STUDY_SHARE_SELECT"));
            await this.previewExport(decks[deck.selectedIndex - 1], name.value.trim());
        });
    }

    private preview(name: string, cards: { front: string; back: string }[], message: string): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("h3", { text: name });
        contentEl.createEl("p", { text: t("STUDY_SHARE_COUNT", { count: cards.length, message }) });
        const details = contentEl.createEl("details");
        details.createEl("summary", { text: t("STUDY_SHARE_REVIEW") });
        const list = details.createEl("ol");
        for (const card of cards) list.createEl("li", { text: `${card.front} → ${card.back}` });
    }

    private async previewExport(deck: Deck, name: string): Promise<void> {
        const { pack, skipped } = packFromDeck(deck, name);
        const topic = deck.getTopicPath();
        const text = JSON.stringify(pack, null, 2);
        if (new Blob([text]).size > PACK_SIZE_LIMIT) throw new Error(t("STUDY_SHARE_REDUCE"));
        const path = `Flashcard Studio/Packs/${pack.name}-${Date.now()}${SUFFIX}`;
        this.preview(
            name,
            pack.cards,
            t("STUDY_SHARE_SOURCE", { deck: topic.path.join("/") || t("TOTAL_CARDS"), skipped }),
        );
        exchangeButton(this.contentEl, t("STUDY_SHARE_SAVE_PACK"), async () => {
            // A private or suspended card may have changed since preview. Never publish a stale snapshot.
            const { dataManager } = this.plugin;
            await dataManager.sync();
            const latest = dataManager.vaultIndex.reviewableRoot.getDeck(topic);
            if (!latest || JSON.stringify(packFromDeck(latest, name).pack, null, 2) !== text)
                throw new Error(t("STUDY_SHARE_DECK_CHANGED"));
            await createExchangeFile(this.app.vault, path, text);
            this.close();
            new Notice(t("STUDY_SHARE_PACK_SAVED", { path }));
        });
    }

    private async previewImport(file: TFile): Promise<void> {
        if (file.stat.size > PACK_SIZE_LIMIT) throw new Error(t("STUDY_SHARE_PACK_LIMIT"));
        const text = await this.app.vault.read(file);
        const pack = readPack(text);
        const { dataManager } = this.plugin;
        const plan = () =>
            planPackImport(pack, dataManager.vaultIndex.reviewableRoot, dataManager.data.settings);
        const initial = plan();
        this.preview(
            pack.name,
            initial.cards,
            t("STUDY_SHARE_DUPLICATES", { skipped: initial.skipped, path: initial.path }) +
                (initial.linked ? " " + t("STUDY_SHARE_ANKI") : ""),
        );
        exchangeButton(this.contentEl, t("STUDY_SHARE_CREATE"), async () => {
            await dataManager.sync();
            const latest = plan();
            if (
                latest.content !== initial.content ||
                latest.linked !== initial.linked ||
                (await this.app.vault.read(file)) !== text
            )
                throw new Error(t("STUDY_SHARE_PACK_CHANGED"));
            await createExchangeFile(this.app.vault, initial.path, initial.content);
            this.close();
            new Notice(
                t("STUDY_SHARE_IMPORTED", { count: initial.cards.length, path: initial.path }),
            );
            await dataManager.sync();
        });
    }
}

export async function openDeckPacks(plugin: FlashcardStudioPlugin): Promise<void> {
    try {
        await plugin.dataManager.sync();
        new DeckPackModal(plugin).open();
    } catch {
        new Notice(t("STUDY_SHARE_DECK_LOAD"));
    }
}
