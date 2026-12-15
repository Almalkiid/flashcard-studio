import { generateCardId } from "src/data/card-meta";
import { cyrb53 } from "src/utils/hash";

const SR_COMMENT = /<!--SR:.*?-->/g;
const ANKI_COMMENT = /<!--anki:.*?-->/g;
/** `_italic_` between word boundaries (not `snake_case_word`), which Obsidian's `htmlToMarkdown` writes for `*italic*`. */
const UNDERSCORE_ITALIC = /(^|[^\w*])_([^_\s](?:[^_\n]*[^_\s])?)_(?!\w)/g;
/** Maths, code spans and URLs: `_..._` in them is not italic and is left as written. */
const NOT_ITALIC = /(\$\$[\s\S]*?\$\$|\$[^$\n]*\$|`[^`\n]*`|\S*:\/\/\S*)/;

/** A fenced code block (``` or ~~~, to the closing fence or the end); the split keeps its code, without the fences. */
const FENCED_BLOCK =
    /^[ \t]*(?:```|~~~)[^\n]*\n([\s\S]*?)(?:^[ \t]*(?:```|~~~)[ \t]*$|(?![\s\S]))/gm;

/** `text` with `_italic_` written as `*italic*`, outside maths, code spans and URLs and within one line. */
function italicsWithStars(text: string): string {
    return text
        .split(NOT_ITALIC)
        .map((part, at) => (at % 2 === 1 ? part : part.replace(UNDERSCORE_ITALIC, "$1*$2*")))
        .join("");
}

/**
 * A hash of a card's text, to tell whether it changed. Whitespace is normalised and the `<!--SR:...-->` and
 * `<!--anki:...-->` comments are left out, so a review or a sync does not change it. `_italic_` counts as `*italic*`,
 * so a note read back from Anki through `htmlToMarkdown` hashes as the card it was made from.
 */
export function cardHash(front: string, back: string): string {
    const prose = (text: string): string =>
        italicsWithStars(text.replace(SR_COMMENT, "").replace(ANKI_COMMENT, ""))
            .replace(/\s+/g, " ")
            .trim();
    // A fenced code block is kept as written (indentation and underscores mean something there); only its fence
    // line is reduced to the fence, because the export drops the language and the indent of the fence
    const clean = (text: string): string =>
        text
            .split(FENCED_BLOCK)
            .map((part, at) =>
                at % 2 === 1 ? "\u0001" + part.replace(/\s+$/, "") + "\u0001" : prose(part),
            )
            .filter((part) => part !== "")
            .join(" ");
    return cyrb53(clean(front) + "\u001f" + clean(back));
}

/** A new id for the `<!--anki:...-->` comment of a card made in Obsidian. */
export function newGuid(): string {
    return "fs-" + generateCardId() + generateCardId();
}
