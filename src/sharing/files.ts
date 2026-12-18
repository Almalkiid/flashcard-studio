import { Notice, TFile, Vault } from "obsidian";

/** Write a new vault file, failing on collisions. Names are validated by the caller. */
export async function createExchangeFile(vault: Vault, path: string, text: string): Promise<TFile> {
    if (
        !path.startsWith("Flashcard Studio/") ||
        path.includes("\\") ||
        path.split("/").some((part) => !part || part === "." || part === "..")
    )
        throw new Error("Invalid transfer path.");
    let current = "";
    for (const part of path.split("/").slice(0, -1)) {
        current = current ? `${current}/${part}` : part;
        if (!vault.getFolderByPath(current)) await vault.createFolder(current);
    }
    if (vault.getAbstractFileByPath(path))
        throw new Error("The destination already exists. No changes were made.");
    return vault.create(path, text);
}

/** A button may trigger at most one asynchronous preview or write at a time. */
export function exchangeButton(parent: HTMLElement, label: string, run: () => Promise<void>): void {
    const button = parent.createEl("button", {
        text: label,
        cls: "mod-cta",
        attr: { type: "button" },
    });
    button.addEventListener("click", () => {
        button.disabled = true;
        void run()
            .catch((error: unknown) => {
                new Notice(
                    error instanceof SyntaxError
                        ? "Invalid transfer file. Check the JSON format."
                        : error instanceof Error
                          ? error.message
                          : "Could not finish the transfer.",
                );
            })
            .finally(() => {
                button.disabled = false;
            });
    });
}
