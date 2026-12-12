import "src/ui/obsidian-ui-components/content-container/card-container/context-section/context-line.css";

import { Question } from "src/data/data-structures/card/question";
import { Note } from "src/note-review/note";
import { maskContextClozes } from "src/ui/obsidian-ui-components/content-container/card-container/context-section/mask-context-clozes";

/** `[[target|alias]]` reads as its alias, `[[target]]` as its target; the rest of the heading stays as it is. */
function unwrapLinks(heading: string): string {
    return heading.replace(
        /\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g,
        (_match, target: string, alias: string | undefined) => alias ?? target,
    );
}

/** The cloze patterns to hide in the headings, on the question side of a cloze card; null shows them as written. */
export interface ContextMask {
    patterns: string[];
    latex: boolean;
}

/** The note, then each heading; cloze answers masked first, so a cloze around a link stays hidden. */
export function contextText(question: Question, note: Note, mask: ContextMask | null): string {
    const headings = question.questionContext.map((heading) => {
        const shown = mask ? maskContextClozes(heading, mask.patterns, mask.latex) : heading;
        return ` > ${unwrapLinks(shown)}`;
    });
    return ` ${note.file.basename}${headings.join("")}`;
}

/** The line above a card that says where it came from: the note, then the headings the card sits under. */
export default class ContextSectionComponent {
    private readonly contextEl: HTMLDivElement;

    constructor(parentEl: HTMLElement) {
        this.contextEl = parentEl.createDiv({ cls: "fs-context" });
    }

    public updateCardContext(
        show: boolean,
        question: Question,
        note: Note,
        mask: ContextMask | null = null,
    ): void {
        this.contextEl.toggleClass("fs-is-hidden", !show);
        if (!show) {
            this.contextEl.setText("");
            return;
        }
        this.contextEl.setText(contextText(question, note, mask));
    }
}
