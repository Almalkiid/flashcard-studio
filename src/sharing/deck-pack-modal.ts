import { Modal, Notice, TFile } from "obsidian";

import type { Deck } from "src/data/decks/deck";
import { PACK_SIZE_LIMIT, packFromDeck, planPackImport, readPack } from "src/sharing/deck-pack";
import { createExchangeFile, exchangeButton } from "src/sharing/files";
import type FlashcardStudioPlugin from "src/studio-plugin";

const SUFFIX = ".fs-deck.json";

class DeckPackModal extends Modal {
    constructor(private readonly plugin: FlashcardStudioPlugin) {
        super(plugin.app);
    }

    onOpen(): void {
        this.setTitle("Share or import a deck pack");
        const { contentEl, app } = this;
        contentEl.classList.add("fs-exam-field");
        contentEl.createEl("p", {
            text: "Packs contain a name and single-line questions and answers. Reversed cards become two questions. Private review data, links, media, special formats and suspended cards are excluded.",
        });
        contentEl.createEl("h3", { text: "Import a pack" });
        const files = app.vault.getFiles().filter((file) => file.name.endsWith(SUFFIX));
        if (!files.length)
            contentEl.createEl("p", {
                text: `Place a ${SUFFIX} file anywhere in this vault, then reopen this command.`,
            });
        else {
            const fileInput = contentEl.createEl("select", {
                attr: { "aria-label": "Deck pack file" },
            });
            for (const file of files) fileInput.createEl("option", { text: file.path });
            exchangeButton(contentEl, "Preview import", () =>
                this.previewImport(files[fileInput.selectedIndex]),
            );
        }
        contentEl.createEl("h3", { text: "Export a deck and its subdecks" });
        const decks = this.plugin.dataManager.vaultIndex.reviewableRoot
            .toDeckArray()
            .filter((d) => !d.isRootDeck || d.newReviewItems.length + d.dueReviewItems.length > 0);
        if (decks.length === 0) {
            contentEl.createEl("p", { text: "No decks to export yet." });
            return;
        }
        const deck = contentEl.createEl("select", { attr: { "aria-label": "Deck to export" } });
        deck.createEl("option", { text: "Choose a deck" }).disabled = true;
        for (const entry of decks)
            deck.createEl("option", { text: entry.getTopicPath().path.join("/") || "All cards" });
        deck.selectedIndex = 0;
        const name = contentEl.createEl("input", {
            attr: {
                type: "text",
                placeholder: "Public pack name",
                "aria-label": "Public pack name",
                maxlength: "50",
            },
        });
        exchangeButton(contentEl, "Preview export", async () => {
            if (deck.selectedIndex < 1) throw new Error("Choose the deck you want to share.");
            await this.previewExport(decks[deck.selectedIndex - 1], name.value.trim());
        });
    }

    private preview(name: string, cards: { front: string; back: string }[], message: string): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("h3", { text: name });
        contentEl.createEl("p", { text: `${cards.length} cards. ${message}` });
        const details = contentEl.createEl("details");
        details.createEl("summary", { text: "Review all questions and answers" });
        const list = details.createEl("ol");
        for (const card of cards) list.createEl("li", { text: `${card.front} → ${card.back}` });
    }

    private async previewExport(deck: Deck, name: string): Promise<void> {
        const { pack, skipped } = packFromDeck(deck, name);
        const topic = deck.getTopicPath();
        const text = JSON.stringify(pack, null, 2);
        if (new Blob([text]).size > PACK_SIZE_LIMIT)
            throw new Error("Choose a smaller deck. Packs are limited to 2 MB.");
        const path = `Flashcard Studio/Packs/${pack.name}-${Date.now()}${SUFFIX}`;
        this.preview(
            name,
            pack.cards,
            `Source: ${topic.path.join("/") || "All cards"}, including subdecks. ${skipped} unsupported or duplicate cards skipped. Check for private text. The file stays in your vault and may sync to other devices.`,
        );
        exchangeButton(this.contentEl, "Save pack in vault", async () => {
            // A private or suspended card may have changed since preview. Never publish a stale snapshot.
            const { dataManager } = this.plugin;
            await dataManager.sync();
            const latest = dataManager.vaultIndex.reviewableRoot.getDeck(topic);
            if (!latest || JSON.stringify(packFromDeck(latest, name).pack, null, 2) !== text)
                throw new Error("This deck changed. Preview it again.");
            await createExchangeFile(this.app.vault, path, text);
            this.close();
            new Notice(`Pack saved to ${path}`);
        });
    }

    private async previewImport(file: TFile): Promise<void> {
        if (file.stat.size > PACK_SIZE_LIMIT) throw new Error("This pack exceeds 2 MB.");
        const text = await this.app.vault.read(file);
        const pack = readPack(text);
        const { dataManager } = this.plugin;
        const plan = () =>
            planPackImport(pack, dataManager.vaultIndex.reviewableRoot, dataManager.data.settings);
        const initial = plan();
        this.preview(
            pack.name,
            initial.cards,
            `${initial.skipped} duplicates skipped. Create ${initial.path} with no review history.${initial.linked ? " This deck is linked to Anki. Its cards may sync automatically." : ""}`,
        );
        exchangeButton(this.contentEl, "Create a new note", async () => {
            await dataManager.sync();
            const latest = plan();
            if (
                latest.content !== initial.content ||
                latest.linked !== initial.linked ||
                (await this.app.vault.read(file)) !== text
            )
                throw new Error("The pack or vault changed. Preview it again.");
            await createExchangeFile(this.app.vault, initial.path, initial.content);
            this.close();
            new Notice(`Imported ${initial.cards.length} cards into ${initial.path}`);
            await dataManager.sync();
        });
    }
}

export async function openDeckPacks(plugin: FlashcardStudioPlugin): Promise<void> {
    try {
        await plugin.dataManager.sync();
        new DeckPackModal(plugin).open();
    } catch {
        new Notice("Could not load your decks.");
    }
}
