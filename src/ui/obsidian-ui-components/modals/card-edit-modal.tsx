import "src/ui/obsidian-ui-components/modals/card-edit-modal.css";
import { App, Hotkey, KeymapContext, Modal, Notice, Platform } from "obsidian";

import { Card } from "src/data/data-structures/card/flashcard";
import { CardType } from "src/data/data-structures/card/question";
import { StudioSettings } from "src/data/settings-model";
import { t } from "src/lang/translate";
import { EditCancelled } from "src/ui/edit-cancelled";
import {
    CardSides,
    joinCardText,
    readsBackAsOneQuestion,
    splitCardText,
} from "src/ui/obsidian-ui-components/modals/card-text-split";
import StudioButton from "src/ui/studio-button";
import { TextDirection } from "src/utils/text";

/**
 * The text without the line breaks and blank lines at its end. A card with no schedule yet is written as it is: they
 * would put a blank line in the note after it, and move its block id to a line of its own. The text of a tagged card
 * with a schedule ends in a line break as well, which the note writer drops before the comment: taking it away is not
 * a change.
 */
function withoutTrailingLineBreaks(text: string): string {
    return text.replace(/(?:\n[ \t]*)+$/, "");
}

/** The id of the command that saves the card being edited, without the plugin's id in front. */
export const SAVE_EDIT_COMMAND_ID = "card-edit-save";

/** The modifiers of a hotkey as Obsidian writes them for a key press: "Mod" made Meta or Ctrl, sorted, comma-joined. */
function compiledModifiers(hotkey: Hotkey): string {
    return hotkey.modifiers
        .map((modifier) => (modifier === "Mod" ? (Platform.isMacOS ? "Meta" : "Ctrl") : modifier))
        .sort()
        .join(",");
}

/** Whether a key press is `hotkey`, by the same rule Obsidian uses for its own hotkeys. */
export function isHotkeyPress(hotkey: Hotkey, context: KeymapContext): boolean {
    if (compiledModifiers(hotkey) !== context.modifiers) return false;
    return hotkey.key === context.vkey || hotkey.key.toLowerCase() === context.key?.toLowerCase();
}

/**
 * The hotkeys set for a command in Obsidian's settings, or its default ones. The hotkey manager is not part of
 * Obsidian's public API, so without it there are none.
 */
function hotkeysOf(app: App, commandId: string): Hotkey[] {
    const manager = (
        app as unknown as {
            hotkeyManager?: {
                getHotkeys: (id: string) => Hotkey[] | undefined;
                getDefaultHotkeys: (id: string) => Hotkey[] | undefined;
            };
        }
    ).hotkeyManager;
    return manager?.getHotkeys(commandId) ?? manager?.getDefaultHotkeys(commandId) ?? [];
}

// What the dialog rejects with when it is closed without saving; in a file of its own, so the picture editors use it too
export { EditCancelled };

/**
 * Edits the text of a card: one field for a card that is a single text (cloze, callout), two for a card with a front and
 * a back. The sides are cut and put together by the same rules as the parser, so saving gives back what was there.
 */
export class FlashcardEditModal extends Modal {
    private readonly type: CardType;
    private readonly sides: CardSides | null;
    private frontField!: HTMLTextAreaElement;
    private backField!: HTMLTextAreaElement;
    private saveButton!: StudioButton;
    private settled = false;
    private resolvePromise!: (text: string) => void;
    /** The dialog that is open, for the save command. */
    private static openEditor: FlashcardEditModal | null = null;
    /** The full id of the save command, once registered. */
    public static saveCommandId: string | null = null;

    /** Saves the dialog that is open; false when none is. */
    public static saveOpenEditor(checking: boolean): boolean {
        const editor = FlashcardEditModal.openEditor;
        if (editor === null) return false;
        if (!checking) editor.save();
        return true;
    }
    private rejectPromise!: (reason?: unknown) => void;

    /**
     * Opens the dialog. Resolves with the new text of the question when saved, rejects with `EditCancelled` otherwise,
     * also when it is saved without a change: there is then nothing to write to the note.
     */
    public static Prompt(
        app: App,
        settings: StudioSettings,
        currentCard: Card,
        placeholder: string,
        textDirection: TextDirection,
        onEditPicture?: (text: string) => Promise<string>,
    ): Promise<string> {
        return new Promise((resolve, reject) => {
            const modal = new FlashcardEditModal(
                app,
                settings,
                currentCard,
                placeholder,
                textDirection,
                onEditPicture,
            );
            modal.rejectPromise = reject;
            modal.resolvePromise = resolve;
            modal.open();
        });
    }

    constructor(
        app: App,
        private readonly settings: StudioSettings,
        currentCard: Card,
        private readonly text: string,
        private readonly textDirection: TextDirection,
        /** For a question of text clozes and an image cloze block (#55): edits the block in the text, in its editor. */
        private readonly onEditPicture?: (text: string) => Promise<string>,
    ) {
        super(app);
        this.type = currentCard.question.questionType;
        this.sides = splitCardText(this.type, text, settings);
    }

    onOpen(): void {
        const { contentEl, sides } = this;
        this.modalEl.addClasses(["fs-modal", "fs-edit-modal"]);
        contentEl.addClass("fs-edit-view");
        contentEl.createDiv({ cls: "fs-title", text: t("EDIT_CARD") });

        const oneField = sides === null;
        this.frontField = this.createField(
            sides?.front ?? this.text,
            oneField ? t("EDIT_CARD") : t("EDIT_FIELD_FRONT"),
        );
        this.backField = this.createField(sides?.back ?? "", t("EDIT_FIELD_BACK"));
        this.backField.toggleClass("fs-is-hidden", oneField);

        const row = contentEl.createDiv({ cls: "fs-response" });
        const button = (extra: string[], props: { text?: string; onClick?: () => void }) =>
            new StudioButton(row, { ...props, classNames: ["fs-response-button", ...extra] });
        this.saveButton = button(["fs-save-button", "fs-bg-green"], {
            text: t("SAVE"),
            onClick: () => this.save(),
        });
        // The middle of the three columns: Edit picture for a question with an image cloze block, otherwise a filler,
        // so Save and Cancel sit at the two ends
        if (this.onEditPicture !== undefined) {
            button(["fs-edit-picture-button"], {
                text: t("EDIT_PICTURE"),
                onClick: () => this.editPicture(),
            });
        } else {
            const filler = button(["fs-dummy-button"], {});
            filler.buttonEl.setAttribute("tabindex", "-1");
            filler.buttonEl.setAttribute("aria-hidden", "true");
        }
        button(["fs-cancel-button", "fs-bg-red"], {
            text: t("CANCEL"),
            onClick: () => this.close(),
        });

        // Ctrl/Cmd+Enter saves from a field. It is caught on its way down, before the field has it: an editor that
        // another plugin puts over a field (Vim Motions does) keeps the key to itself.
        this.contentEl.addEventListener(
            "keydown",
            (event: KeyboardEvent) => {
                if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
                const target = event.target as HTMLElement | null;
                if (target?.closest("button")) return;
                event.preventDefault();
                event.stopPropagation();
                this.save();
            },
            true,
        );

        // Obsidian's hotkeys do not run while a dialog is open, so the dialog answers the save command's own
        this.scope.register(null, null, (event, context) => {
            const id = FlashcardEditModal.saveCommandId;
            if (id === null || event.isComposing) return;
            if (!hotkeysOf(this.app, id).some((hotkey) => isHotkeyPress(hotkey, context))) return;
            this.save();
            return false;
        });
        FlashcardEditModal.openEditor = this;

        this.frontField.focus();
    }

    onClose(): void {
        if (FlashcardEditModal.openEditor === this) FlashcardEditModal.openEditor = null;
        this.contentEl.empty();
        if (this.settled) return;
        this.settled = true;
        this.rejectPromise(new EditCancelled());
    }

    /**
     * Opens the picture's editor on the block in the text as it is now, and puts the edited block back into the field.
     * Nothing is written until Save. While the picture's editor is open, the save command must not save this dialog
     * behind it. Closed without saving, nothing changes; a block that cannot be read says so.
     */
    private editPicture(): void {
        const edit = this.onEditPicture;
        if (edit === undefined || this.settled) return;
        if (FlashcardEditModal.openEditor === this) FlashcardEditModal.openEditor = null;
        edit(this.frontField.value)
            .then((text) => {
                this.frontField.value = text;
                this.updateSaveEnabled();
            })
            .catch((error: unknown) => {
                // Closed without saving: nothing to say
                if (error instanceof EditCancelled) return;
                if (error instanceof Error) new Notice(error.message);
                else console.error(error);
            })
            .finally(() => {
                if (this.settled) return;
                FlashcardEditModal.openEditor = this;
                this.frontField.focus();
            });
    }

    private createField(value: string, label: string): HTMLTextAreaElement {
        const field = this.contentEl.createEl("textarea", {
            cls: "fs-input",
            attr: { "aria-label": label },
        });
        field.value = value;
        if (this.textDirection === TextDirection.Rtl) field.setAttribute("dir", "rtl");
        field.addEventListener("input", () => this.updateSaveEnabled());
        return field;
    }

    /** A card with an empty side would be saved as a card that cannot be read back. */
    private isComplete(): boolean {
        const used = this.sides ? [this.frontField, this.backField] : [this.frontField];
        return used.every(({ value }) => value.trim().length > 0);
    }

    private updateSaveEnabled(): void {
        this.saveButton.setDisabled(!this.isComplete());
    }

    /**
     * Saves the fields. When the keyboard is in an editor that another plugin put over a field (Vim Motions does), that
     * editor may not have copied its text back yet: it does so 100 ms after the last key, or at once when it loses the
     * focus. So it is made to lose the focus, and the fields are read on the next frame.
     */
    private save(): void {
        if (this.settled) return;
        const doc = this.contentEl.ownerDocument;
        const focused = doc.activeElement;
        const own = [this.frontField, this.backField] as Element[];
        const win = doc.defaultView;
        if (
            win !== null &&
            focused?.instanceOf(win.HTMLElement) &&
            this.contentEl.contains(focused) &&
            !own.includes(focused) &&
            !focused.instanceOf(win.HTMLButtonElement)
        ) {
            focused.blur();
            win.requestAnimationFrame(() => this.saveFields());
            return;
        }
        this.saveFields();
    }

    private saveFields(): void {
        if (this.settled || !this.isComplete()) return;
        const text = withoutTrailingLineBreaks(
            this.sides === null
                ? this.frontField.value
                : joinCardText(
                      this.type,
                      { ...this.sides, front: this.frontField.value, back: this.backField.value },
                      this.settings,
                  ),
        );
        // Unchanged, it is closed as cancelled, so the note is not written
        if (text === withoutTrailingLineBreaks(this.text)) {
            this.close();
            return;
        }
        // The dialog stays open, so the text can be put right
        if (!this.readsBack(text)) {
            new Notice(t("EDIT_NOT_READ_BACK"));
            return;
        }
        this.settled = true;
        this.resolvePromise(text);
        this.close();
    }

    /**
     * Whether the note will read the new text back as this card, with its schedule comment. A card that this check does
     * not read back as it is now (a form it does not know) is not held to it.
     */
    private readsBack(text: string): boolean {
        const { type, settings } = this;
        return (
            readsBackAsOneQuestion(type, text, settings) ||
            !readsBackAsOneQuestion(type, this.text, settings)
        );
    }
}
