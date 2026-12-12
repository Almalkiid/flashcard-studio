import { EditorState, Extension, StateField } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";

/**
 * A schedule comment and the one space or tab before it. Only spaces and tabs: a decoration from a view plugin may not
 * cross a line break, and a comment on its own line has one in front of it.
 */
const SCHEDULE_COMMENT_ON_A_LINE = /[ \t]?<!--SR:!.+?-->/g;

const HIDE = Decoration.replace({});

interface Range {
    from: number;
    to: number;
}

// Obsidian's types reach @codemirror/state through their own pnpm link, which ts-jest reads as a second copy of the
// package; the field is the same one at run time.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- needed by ts-jest, see above
const LIVE_PREVIEW = editorLivePreviewField as unknown as StateField<boolean>;

function livePreview(state: EditorState): boolean {
    return state.field(LIVE_PREVIEW, false) === true;
}

/**
 * The schedule comments to hide in the given ranges of the note: all of them in Live Preview, except on a line that a
 * cursor or a selection touches, so the comment shows while you edit that line. Nothing in Source mode.
 */
export function hiddenRanges(state: EditorState, visible: readonly Range[]): Range[] {
    if (!livePreview(state)) return [];
    const selections = state.selection.ranges;
    const hidden: Range[] = [];
    let lastLine = 0;
    for (const { from, to } of visible) {
        const first = Math.max(state.doc.lineAt(from).number, lastLine + 1);
        const last = state.doc.lineAt(to).number;
        for (let n = first; n <= last; n++) {
            const line = state.doc.line(n);
            lastLine = n;
            if (!line.text.includes("<!--SR:!")) continue;
            if (selections.some((r) => r.from <= line.to && r.to >= line.from)) continue;
            for (const match of line.text.matchAll(SCHEDULE_COMMENT_ON_A_LINE)) {
                const start = line.from + (match.index ?? 0);
                hidden.push({ from: start, to: start + match[0].length });
            }
        }
    }
    return hidden;
}

function decorationsOf(view: EditorView): DecorationSet {
    return Decoration.set(
        hiddenRanges(view.state, view.visibleRanges).map((r) => HIDE.range(r.from, r.to)),
        true,
    );
}

const HIDER = ViewPlugin.fromClass(
    class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
            this.decorations = decorationsOf(view);
        }
        update(update: ViewUpdate): void {
            if (
                update.docChanged ||
                update.viewportChanged ||
                update.selectionSet ||
                livePreview(update.startState) !== livePreview(update.state)
            ) {
                this.decorations = decorationsOf(update.view);
            }
        }
    },
    { decorations: (plugin) => plugin.decorations },
);

/** Hides schedule comments in Live Preview everywhere but on the lines being edited. Changes nothing in the note. */
export function scheduleCommentHider(): Extension {
    return HIDER;
}

/**
 * Fills the list registered with Obsidian, or empties it, as the setting says. Obsidian reads the list again on
 * `workspace.updateOptions()`, which redraws the open editors.
 */
export function setScheduleCommentHider(list: Extension[], on: boolean): void {
    list.length = 0;
    if (on) list.push(HIDER);
}
