import { Notice, TFile, Vault } from "obsidian";

import { closesFence, openingFence } from "src/cards/parse";
import { IFileModifier } from "src/data/data-store/store";
import { VaultNoteFile } from "src/data/data-structures/file/vault-note";
import { t } from "src/lang/translate";
import { codeSpanEnd, runLength } from "src/math/math-spans";
import FlashcardStudioPlugin from "src/studio-plugin";
import { withoutFrontmatterTags } from "src/utils/frontmatter-tags";
import { escapeRegex } from "src/utils/text";

// The schedule-comment and frontmatter format shared with the Spaced Repetition plugin, kept so existing schedules carry over.
// A schedule comment and the one white space in front of it; a line ending of two characters counts as one
const CARD_COMMENT_AND_SPACE = /(?:\r\n|\s)?<!--SR:!.+?-->/g;
const CARD_COMMENT = /<!--SR:!.+?-->/g;
const METADATA_CALLOUT_HEADER = "> [!sr|card-metadata]";

const HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s/;
const NOTE_SCHEDULE_KEYS = ["sr-due", "sr-interval", "sr-ease"];

/**
 * Calls `change` for each line outside fenced code blocks (``` or ~~~), with the line without its ending and the index
 * of the line; a line it returns null for stays as it is. Every line keeps its own ending.
 */
function mapLinesOutsideCode(
    text: string,
    change: (line: string, index: number, lines: string[]) => string | null,
): string {
    const parts = text.split(/(\r\n|\r|\n)/);
    const lines = parts.filter((_part, i) => i % 2 === 0);
    let fence: string | null = null;
    let result = "";
    lines.forEach((line, index) => {
        const own = parts[index * 2 + 1] ?? "";
        let changed: string | null = null;
        if (fence === null) {
            // A block the parser reads as code is never touched, whether or not CommonMark would call it one
            fence = openingFence(line) ?? /^(`{3,}|~{3,})/.exec(line)?.[1] ?? null;
            if (fence === null) changed = change(line, index, lines);
        } else if (closesFence(line, fence)) {
            fence = null;
        }
        result += (changed ?? line) + own;
    });
    return result;
}

/** The quote markers at the start of a line (`> `, `> > `), which are not part of the content inside a quote. */
const QUOTE_PREFIX = /^(?: {0,3}> ?)+/;

/** Inline code spans in a paragraph (they can run over line breaks), as [start, end) offsets in the note. */
function codeSpansIn(paragraph: string, base: number, ranges: [number, number][]): void {
    for (let at = 0; at < paragraph.length;) {
        if (paragraph[at] !== "`") {
            at++;
            continue;
        }
        const ticks = runLength(paragraph, at, "`");
        const end = codeSpanEnd(paragraph, at, ticks);
        if (end < 0) {
            at += ticks;
        } else {
            ranges.push([base + at, base + end]);
            at = end;
        }
    }
}

/**
 * The parts of the text that deletions leave alone, as [start, end) offsets: the frontmatter (it has its own
 * editor), fenced code blocks, and inline code. Fences are read inside quotes too (`> ```), and an inline code span
 * can run over line breaks within a paragraph.
 */
function protectedRanges(text: string): [number, number][] {
    const ranges: [number, number][] = [];
    const parts = text.split(/(\r\n|\r|\n)/);
    let offset = 0;
    let fence: string | null = null;
    let fenceDepth = 0;
    let fenceStart = 0;
    let paragraphStart = -1;
    const endParagraph = (end: number): void => {
        if (paragraphStart >= 0)
            codeSpansIn(text.slice(paragraphStart, end), paragraphStart, ranges);
        paragraphStart = -1;
    };
    // Frontmatter is a first line of exactly `---` and a later line of `---` that closes it; a lone `---` is a rule
    const frontmatter = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    const frontmatterEnd = frontmatter?.[0].length ?? 0;
    if (frontmatterEnd > 0) ranges.push([0, frontmatterEnd]);
    for (let i = 0; i < parts.length; i += 2) {
        const line = parts[i];
        const lineStart = offset;
        offset += line.length + (parts[i + 1]?.length ?? 0);
        if (lineStart < frontmatterEnd) continue;
        const quote = QUOTE_PREFIX.exec(line)?.[0] ?? "";
        const depth = quote.split(">").length - 1;
        const content = line.slice(quote.length);
        if (fence !== null) {
            if (depth < fenceDepth) {
                // The quote the block was in has ended, and the block with it
                ranges.push([fenceStart, lineStart]);
                fence = null;
            } else {
                // Only the quote markers the block sits in are containers; any more are code text (`> ```` in code)
                let inner = line;
                for (let level = 0; level < fenceDepth; level++)
                    inner = inner.replace(/^ {0,3}> ?/, "");
                if (closesFence(inner, fence)) {
                    fence = null;
                    ranges.push([fenceStart, offset]);
                }
                continue;
            }
        }
        const opens = openingFence(content);
        if (opens !== null) {
            endParagraph(lineStart);
            fence = opens;
            fenceDepth = depth;
            fenceStart = lineStart;
            continue;
        }
        if (content.trim() === "") {
            endParagraph(lineStart);
        } else if (HEADING.test(content)) {
            // A heading is a block of one line, and a code span cannot run out of it
            endParagraph(lineStart);
            codeSpansIn(line, lineStart, ranges);
        } else {
            // A list item starts a block of its own too
            if (LIST_ITEM.test(content)) endParagraph(lineStart);
            if (paragraphStart < 0) paragraphStart = lineStart;
        }
    }
    endParagraph(text.length);
    // A fence that never closes runs to the end of the note
    if (fence !== null) ranges.push([fenceStart, text.length]);
    return ranges;
}

/**
 * Replaces each match of `pattern` (no named groups) that does not start in protected text. `startOf` gives the
 * offset, within a match, of what is being deleted, as the match can begin with white space around it.
 */
function replaceOutsideCode(
    text: string,
    pattern: RegExp,
    replacement: string,
    startOf: (match: string, groups: string[]) => number,
): string {
    const ranges = protectedRanges(text);
    return text.replace(pattern, (match: string, ...rest: unknown[]) => {
        const offset = rest.find((value) => typeof value === "number");
        const groups = rest.slice(0, rest.indexOf(offset)) as string[];
        const at = offset + startOf(match, groups);
        if (ranges.some(([from, to]) => at >= from && at < to)) return match;
        return replacement.replace("$1", groups[0] ?? "");
    });
}

/** The text without schedule comments, except in code and frontmatter. */
function withoutComments(text: string): string {
    return replaceOutsideCode(text, CARD_COMMENT_AND_SPACE, "", (match) => match.indexOf("<!--"));
}

/**
 * The text without the given tags, outside code and frontmatter. A tag takes its nested tags with it (`#flashcards`
 * removes `#flashcards/cia`) but not a longer tag that starts the same (`#flashcards-extra`), and only a tag that
 * starts a word is one: the `#flashcards` in `a#flashcards` or in a link address stays.
 */
function withoutTags(text: string, tags: string[]): string {
    return tags.reduce(
        (remaining, tag) =>
            replaceOutsideCode(
                remaining,
                new RegExp(
                    `(^|\\s)${escapeRegex(tag)}(?:/[\\p{L}\\p{N}_/-]+)?(?![\\p{L}\\p{N}_-])`,
                    "gmu",
                ),
                "$1",
                (_match, groups) => groups[0].length,
            ),
        text,
    );
}

/** Whether a line is a row of a table or an item of a list, or goes on with one (indented). */
const continuesStructure = (line: string | undefined): boolean =>
    line !== undefined &&
    line.trim() !== "" &&
    (line.trimStart().startsWith("|") || LIST_ITEM.test(line) || /^\s/.test(line));

/**
 * The text with every schedule comment that is not in a callout moved into a metadata callout under its line:
 * `Q::A <!--SR:...-->` becomes `Q::A`, then `> [!sr|card-metadata]` and `> <!--SR:...-->`. A comment already in a
 * quote stays, so a second run changes nothing, and so does a comment in fenced code. A comment in a table or a list
 * whose next line goes on with it stays too, as a callout there would cut the table or the list in two; those are
 * counted in `skipped`. Every line keeps its own line ending.
 */
export function moveCommentsIntoCalloutsCounting(text: string): { text: string; skipped: number } {
    if (!text.includes("<!--SR:!")) return { text, skipped: 0 };

    const parts = text.split(/(\r\n|\r|\n)/);
    let ending = "\n";
    let skipped = 0;
    const moved = mapLinesOutsideCode(text, (line, index, lines) => {
        const own = parts[index * 2 + 1] ?? "";
        if (own !== "") ending = own;
        const comments = line.trimStart().startsWith(">") ? null : line.match(CARD_COMMENT);
        if (comments === null) return null;
        const rest = line.replace(CARD_COMMENT_AND_SPACE, "");
        const loneComment = rest.trim() === "";
        if (
            continuesStructure(lines[index + 1]) &&
            continuesStructure(loneComment ? lines[index - 1] : rest)
        ) {
            skipped++;
            return null;
        }
        return loneComment
            ? `${METADATA_CALLOUT_HEADER}${ending}> ${line}`
            : `${rest}${ending}${METADATA_CALLOUT_HEADER}${ending}> ${comments.join(`${ending}> `)}`;
    });
    return { text: moved, skipped };
}

export const moveCommentsIntoCallouts = (text: string): string =>
    moveCommentsIntoCalloutsCounting(text).text;

/** Edits many notes of the vault at once. */
export class NoteDataFileModifier implements IFileModifier {
    constructor(private readonly plugin: FlashcardStudioPlugin) {}

    private get vault(): Vault {
        return this.plugin.app.vault;
    }

    /** The note's text changed by `change`, in one step; a note whose text stays the same is not written. */
    private rewrite(vault: Vault, file: TFile, change: (text: string) => string): Promise<boolean> {
        const { metadataCache, fileManager } = this.plugin.app;
        return new VaultNoteFile(vault, metadataCache, fileManager, file).edit((text) => {
            const changed = change(text);
            return changed === text ? null : changed;
        });
    }

    /** The frontmatter Obsidian has read from the note; it says what is there without opening the file. */
    private frontmatterOf(file: TFile): Record<string, unknown> {
        return this.plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    }

    /** Runs `job` on each note of the vault, one after the other, then says the data is gone. */
    private async forEveryNote(job: (file: TFile) => Promise<void>): Promise<void> {
        for (const file of this.vault.getMarkdownFiles()) await job(file);
        this.announceDeletion();
    }

    private announceDeletion(): void {
        new Notice(t("SCHEDULING_DATA_HAS_BEEN_DELETED"));
    }

    async removeSchedulingInfoInCards(
        vault: Vault,
        file: TFile,
        deleteTags: boolean,
        tagsToDelete: string[],
    ): Promise<void> {
        await this.rewrite(vault, file, (text) =>
            text.includes("<!--SR:") ? withoutComments(text) : text,
        );
        if (!deleteTags) return;
        await this.removeTagsFromFile(vault, file, tagsToDelete);
    }

    async removeSchedulingInfoInNotes(
        vault: Vault,
        file: TFile,
        deleteTags: boolean,
        tagsToDelete: string[],
    ): Promise<void> {
        // The frontmatter keys of the shared note format (see above). A note without them is not opened.
        const fields = this.frontmatterOf(file);
        if (NOTE_SCHEDULE_KEYS.some((key) => key in fields)) {
            await this.plugin.app.fileManager.processFrontMatter(
                file,
                (frontmatter: Record<string, unknown>) => {
                    NOTE_SCHEDULE_KEYS.forEach((key) => delete frontmatter[key]);
                },
            );
        }
        if (!deleteTags) return;
        await this.removeTagsFromFile(vault, file, tagsToDelete);
    }

    async removeTagsFromFile(vault: Vault, file: TFile, tags: string[]): Promise<void> {
        await this.removeTagsFromFrontmatter(vault, file, tags);
        await this.rewrite(vault, file, (text) => withoutTags(text, tags));
    }

    async removeTagsFromFrontmatter(_vault: Vault, file: TFile, tags: string[]): Promise<void> {
        // Only a note that has one of the tags in its frontmatter is rewritten
        const declared = this.frontmatterOf(file)["tags"];
        const all = withoutFrontmatterTags(declared, []);
        if (all === undefined || withoutFrontmatterTags(declared, tags)?.length === all.length) {
            return;
        }
        await this.plugin.app.fileManager.processFrontMatter(
            file,
            (fields: Record<string, unknown>) => {
                // Notes without tags, or with tags written as one string, used to throw here
                const kept = withoutFrontmatterTags(fields["tags"], tags);
                if (kept !== undefined) fields["tags"] = kept;
            },
        );
    }

    async deleteAllSchedulingData(
        deleteTags: boolean,
        deckTags: string[],
        noteTags: string[],
    ): Promise<void> {
        const { vault } = this;
        await this.forEveryNote(async (file) => {
            await this.removeSchedulingInfoInNotes(vault, file, deleteTags, noteTags);
            await this.removeSchedulingInfoInCards(vault, file, deleteTags, deckTags);
        });
    }

    async deleteAllSchedulingDataInCards(deleteTags: boolean, deckTags: string[]): Promise<void> {
        return this.forEveryNote((file) =>
            this.removeSchedulingInfoInCards(this.vault, file, deleteTags, deckTags),
        );
    }

    async deleteAllSchedulingDataInNotes(deleteTags: boolean, noteTags: string[]): Promise<void> {
        return this.forEveryNote((file) =>
            this.removeSchedulingInfoInNotes(this.vault, file, deleteTags, noteTags),
        );
    }

    async deleteAllSchedulingDataOfCardsInNote(
        file: TFile,
        deleteTags: boolean,
        deckTags: string[],
    ): Promise<void> {
        await this.removeSchedulingInfoInCards(this.vault, file, deleteTags, deckTags);
        this.announceDeletion();
    }

    async deleteNoteSchedulingDataInNote(
        file: TFile,
        deleteTags: boolean,
        noteTags: string[],
    ): Promise<void> {
        await this.removeSchedulingInfoInNotes(this.vault, file, deleteTags, noteTags);
        this.announceDeletion();
    }

    /** @returns How many schedules were left where they were, as moving them would cut a table or a list in two. */
    async migrateCommentsToCallouts(): Promise<number> {
        let skipped = 0;
        for (const file of this.vault.getMarkdownFiles()) {
            skipped += await this.migrateCommentsToCalloutsInFile(file, this.vault);
        }
        return skipped;
    }

    async migrateCommentsToCalloutsInFile(file: TFile, vault: Vault): Promise<number> {
        let skipped = 0;
        await this.rewrite(vault, file, (text) => {
            const moved = moveCommentsIntoCalloutsCounting(text);
            skipped = moved.skipped;
            return moved.text;
        });
        return skipped;
    }
}
