/**
 * Closing a picture editor opened from review without saving is a cancel, the same one the text editor gives: the
 * review screen and the text editor's Edit picture tell it from a failure by its type, not by its message.
 */
import { cloneDefaultSettings } from "src/data/settings-model";
import { editImageClozeText } from "src/occlusion/occlusion-processors";
import { EditCancelled } from "src/ui/edit-cancelled";

jest.mock("obsidian", () =>
    jest.requireActual<object>("../note-review/helpers/obsidian-dom-mock.cjs"),
);

// The editor is opened and closed again without a save
jest.mock("src/occlusion/occlusion-editor-modal", () => ({
    OcclusionEditorModal: {
        forCloze: (...args: unknown[]) => {
            const options = args[5] as { onClosed?: () => void };
            return { open: () => options.onClosed?.() };
        },
    },
}));

const TEXT = [
    "The ==1;;heart== pumps.",
    "```image-cloze",
    "image: [[Heart.png]]",
    "mode: hide-one",
    "mask: 1 | a rect 0 0 .1 .1 |",
    "```",
].join("\n");

test("closed without saving, the image cloze editor rejects with EditCancelled", async () => {
    await expect(
        editImageClozeText({} as never, "note.md", TEXT, cloneDefaultSettings()),
    ).rejects.toBeInstanceOf(EditCancelled);
});

test("a block that cannot be read is a failure, not a cancel", async () => {
    const result = editImageClozeText(
        {} as never,
        "note.md",
        "no block here",
        cloneDefaultSettings(),
    );
    await expect(result).rejects.toBeInstanceOf(Error);
    await expect(result).rejects.not.toBeInstanceOf(EditCancelled);
});
