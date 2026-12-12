import { EditorSelection, EditorState, Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";

import {
    hiddenRanges,
    scheduleCommentHider,
    setScheduleCommentHider,
} from "src/editor/schedule-comment-hider";

const SR = "<!--SR:!2030-01-01,3,250-->";

/** The document with the cursor at the start of line `cursorLine` (1-based), or several cursors. */
function state(lines: string[], cursorLines: number[], livePreview = true): EditorState {
    const doc = lines.join("\n");
    const probe = EditorState.create({ doc });
    const ranges = cursorLines.map((n) => EditorSelection.cursor(probe.doc.line(n).from));
    return EditorState.create({
        doc,
        selection: EditorSelection.create(ranges),
        extensions: [
            EditorState.allowMultipleSelections.of(true),
            editorLivePreviewField.init(() => livePreview),
        ],
    });
}
const all = (s: EditorState) => [{ from: 0, to: s.doc.length }];
const hiddenText = (s: EditorState) => hiddenRanges(s, all(s)).map((r) => s.sliceDoc(r.from, r.to));

describe("schedule comments while editing", () => {
    test("a comment on the line of the card hides with the one space before it, the text stays", () => {
        expect(hiddenText(state([`Q::A ${SR}`, "other"], [2]))).toEqual([` ${SR}`]);
    });

    test("a comment on its own line hides without its line break, wherever the cursor is but on it", () => {
        const lines = ["Question", "?", "Answer", SR, "other"];
        expect(hiddenText(state(lines, [3]))).toEqual([SR]); // the line above
        expect(hiddenText(state(lines, [5]))).toEqual([SR]); // the line below
        expect(hiddenText(state(lines, [4]))).toEqual([]); // on it
    });

    test("no range ever holds a line break", () => {
        const s = state(["a", SR, "", ` ${SR}`, `b\t${SR}`], [1]);
        for (const r of hiddenRanges(s, all(s)))
            expect(s.sliceDoc(r.from, r.to)).not.toContain("\n");
    });

    test("every cursor counts: a line with any cursor on it shows its comment", () => {
        const s = state([`a ${SR}`, `b ${SR}`, `c ${SR}`], [1, 3]);
        expect(hiddenText(s)).toEqual([` ${SR}`]);
    });

    test("a selection across a line shows its comment", () => {
        const doc = [`a ${SR}`, "b"].join("\n");
        const s = EditorState.create({
            doc,
            selection: EditorSelection.single(0, doc.length),
            extensions: [editorLivePreviewField.init(() => true)],
        });
        expect(hiddenRanges(s, all(s))).toEqual([]);
    });

    test("Source mode shows everything", () => {
        expect(hiddenText(state([`Q::A ${SR}`, "x"], [2], false))).toEqual([]);
    });

    test("only schedule comments: other comments, and <!--SR: without !, stay", () => {
        expect(hiddenText(state(["<!-- note -->", "<!--SR:2030-->", "x"], [3]))).toEqual([]);
    });

    test("only what is on screen is read", () => {
        const s = state([`a ${SR}`, `b ${SR}`, "c"], [3]);
        const second = s.doc.line(2);
        expect(hiddenRanges(s, [{ from: second.from, to: second.to }]).length).toBe(1);
    });
});

describe("in an editor", () => {
    function view(lines: string[], cursorLine: number, extensions: Extension[]): EditorView {
        const s = state(lines, [cursorLine]);
        return new EditorView({
            state: EditorState.create({
                doc: s.doc,
                selection: s.selection,
                extensions: [editorLivePreviewField.init(() => true), ...extensions],
            }),
            parent: document.body,
        });
    }

    test("the editor draws no comment off the cursor line, and the note's text is unchanged", () => {
        const lines = ["Question", "?", "Answer", SR, `Q::A ${SR}`, "other"];
        const v = view(lines, 6, [scheduleCommentHider()]);
        expect(v.contentDOM.textContent).not.toContain("<!--SR");
        expect(v.state.doc.toString()).toBe(lines.join("\n"));
        v.destroy();
    });

    test("moving the cursor onto the line shows its comment again", () => {
        const v = view([`Q::A ${SR}`, "other"], 2, [scheduleCommentHider()]);
        v.dispatch({ selection: EditorSelection.cursor(0) });
        expect(v.contentDOM.textContent).toContain(SR);
        v.destroy();
    });

    test("setScheduleCommentHider fills the list Obsidian reads, or empties it", () => {
        const list: Extension[] = [];
        setScheduleCommentHider(list, true);
        expect(list).toHaveLength(1);
        setScheduleCommentHider(list, true);
        expect(list).toHaveLength(1);
        setScheduleCommentHider(list, false);
        expect(list).toHaveLength(0);
    });
});
