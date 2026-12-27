/** Draws the code of `code-cloze.ts`: on a card, with its clozes, and in a note, without the cloze syntax. */
import { loadPrism, Plugin } from "obsidian";

import {
    CODE_CLOZE_CARD_LANG,
    CODE_CLOZE_LANG,
    CodeClozeCard,
    codeClozeFenceAt,
    CodePiece,
    parseCodeClozeCard,
} from "src/cards/code-cloze";
import { StudioSettings } from "src/data/settings-model";
import { createClozeNote } from "src/math/math-cloze";

export type PrismToken =
    string | { type: string; alias?: string | string[]; content: PrismContent };
export type PrismContent = PrismToken | PrismToken[];

/** What is used of Prism, the library Obsidian colours code with. */
export interface PrismLike {
    languages: Record<string, unknown>;
    tokenize: (code: string, grammar: unknown) => PrismToken[];
}

let prism: PrismLike | null = null;

/**
 * Loads Prism, so that a card's code is drawn in one go: its fields to type in are looked up as soon as the card is
 * drawn. Code is drawn without colours when Prism cannot be loaded.
 */
export async function prepareCodeColours(): Promise<void> {
    if (prism !== null) return;
    try {
        prism = (await loadPrism()) as PrismLike;
    } catch (error) {
        console.error("Flashcard Studio: could not load the code colours", error);
    }
}

/** A run of code with the classes of the Prism tokens it is in, the outermost first. */
interface Run {
    text: string;
    classes: string[];
}

function runsOf(content: PrismContent, classes: string[] = []): Run[] {
    if (typeof content === "string") return [{ text: content, classes }];
    if (Array.isArray(content)) return content.flatMap((token) => runsOf(token, classes));
    const names = ["token", content.type, ...[content.alias ?? []].flat()].join(" ");
    return runsOf(content.content, [...classes, names]);
}

function colouredRuns(code: string, language: string, library: PrismLike | null): Run[] {
    const name = language.toLowerCase();
    if (library === null || !Object.prototype.hasOwnProperty.call(library.languages, name))
        return [{ text: code, classes: [] }];
    const grammar = library.languages[name];
    // Prism keeps a few functions (`extend`, `insertBefore`) among its languages
    if (typeof grammar !== "object" || grammar === null) return [{ text: code, classes: [] }];
    // The pieces of one token are one run
    return runsOf(library.tokenize(code, grammar)).reduce<Run[]>((merged, run) => {
        const last = merged[merged.length - 1];
        if (last !== undefined && last.classes.join("\n") === run.classes.join("\n"))
            last.text += run.text;
        else merged.push(run);
        return merged;
    }, []);
}

/** What a piece is to the colouring: a blank is a plain word, whatever its hint has in it. */
const colouredAs = ({ kind, text }: CodePiece): string =>
    kind === "code" || kind === "show" || kind === "typed" ? text : "_".repeat(text.length);

const CLOZE_CLASS: Record<Exclude<CodePiece["kind"], "code">, string> = {
    ask: "fs-cloze-accent",
    input: "fs-cloze-accent",
    show: "fs-cloze-accent",
    typed: "cloze-answer fs-cloze-accent",
    hide: "fs-code-cloze-hidden",
};

/** Draws a card's code into `el`: the code in the colours of its language, each cloze one element. */
export function renderCodePieces(
    el: HTMLElement,
    card: CodeClozeCard,
    library: PrismLike | null = prism,
): void {
    // No `language-` class: Obsidian colours such code itself once the card is rendered, and drops the clozes in it
    const code = el.createEl("pre").createEl("code");
    const runs = colouredRuns(card.pieces.map(colouredAs).join(""), card.language, library);

    let run = 0;
    let used = 0;
    for (const piece of card.pieces) {
        if (piece.kind !== "code") {
            const cloze = code.createSpan({ cls: CLOZE_CLASS[piece.kind] });
            if (piece.kind === "input")
                cloze.createEl("input", {
                    cls: "cloze-input",
                    type: "text",
                    attr: { size: String(piece.size ?? 1) },
                });
            cloze.appendText(piece.text);
        }
        for (let left = piece.text.length; left > 0 && run < runs.length;) {
            const text = runs[run].text.slice(used, used + left);
            if (piece.kind === "code" && text !== "") {
                let parent: HTMLElement = code;
                for (const name of runs[run].classes) parent = parent.createSpan({ cls: name });
                parent.appendText(text);
            }
            left -= text.length;
            used += text.length;
            if (used >= runs[run].text.length) {
                run++;
                used = 0;
            }
        }
    }
}

/** The code of a block in a note with each cloze as its answer. */
export function plainCodeOf(source: string, settings: StudioSettings): string {
    // Longer than any fence in the code, so that the code is one block
    const fence = "`".repeat(
        Math.max(3, ...(source.match(/`+/g) ?? []).map((run) => run.length + 1)),
    );
    const shown = {
        asking: (answer?: string) => answer ?? "",
        showingAnswer: (answer: string) => answer,
        hiding: (answer?: string) => answer ?? "",
    };
    const made = createClozeNote(
        `${fence}${CODE_CLOZE_LANG}\n${source}\n${fence}`,
        settings.clozePatterns,
        settings.latexClozes === true,
        shown,
    );
    if (made.note === null || made.note.numCards === 0) return source;
    const side = made.render(made.note.getCardFront(0, made.formatter)).split("\n");
    return parseCodeClozeCard(side.slice(1, -1).join("\n"))
        .pieces.map((piece) => piece.text)
        .join("");
}

/** Draws the code of cards, and the flashcards blocks of notes without their cloze syntax. */
export function registerCodeClozes(plugin: Plugin, settings: () => StudioSettings): void {
    plugin.registerMarkdownCodeBlockProcessor(CODE_CLOZE_CARD_LANG, (source, el) =>
        renderCodePieces(el, parseCodeClozeCard(source)),
    );
    plugin.registerMarkdownCodeBlockProcessor(CODE_CLOZE_LANG, async (source, el, ctx) => {
        // Only the note's own text has the language; where that is not at hand (an embed), the code has no colours
        const section = ctx.getSectionInfo(el);
        const lines = section?.text.split("\n") ?? [];
        const language =
            section === null
                ? ""
                : (codeClozeFenceAt([(lines[section.lineStart] ?? "").replace(/^[\s>]+/, "")], 0)
                      ?.language ?? "");
        const text = plainCodeOf(source, settings());
        if (language !== "") await prepareCodeColours();
        renderCodePieces(el, { language, pieces: [{ kind: "code", text }] });
    });
}
