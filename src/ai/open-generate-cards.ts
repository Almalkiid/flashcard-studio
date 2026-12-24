import type { TFile } from "obsidian";

import type FlashcardStudioPlugin from "src/studio-plugin";

/**
 * Opens "Generate cards with AI" for a note. `text` is all the note holds. With a `selection`, that is what is sent
 * unless the person switches to the whole note in the dialog; a whole note is sent without its front matter. The
 * dialog is loaded here, when it is used, so none of its code runs while the plugin starts, and nothing is sent
 * anywhere until the person chooses Generate.
 */
export async function openGenerateCards(
    plugin: FlashcardStudioPlugin,
    file: TFile,
    text: string,
    selection: string | null = null,
): Promise<void> {
    const [{ GenerateCardsModal }, { stripFrontmatter }] = await Promise.all([
        import("src/ai/generate-cards-modal"),
        import("src/ai/card-generation"),
    ]);
    const note = stripFrontmatter(text);
    if (selection === null) new GenerateCardsModal(plugin, file, note, false).open();
    else new GenerateCardsModal(plugin, file, selection, true, undefined, note).open();
}
