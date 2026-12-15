import { generateCardId } from "src/data/card-meta";
import { sanitizeMediaName } from "src/import-export/anki-importer";
import { cyrb53 } from "src/utils/hash";

const SR_COMMENT = /<!--SR:.*?-->/g;
const ANKI_COMMENT = /<!--anki:.*?-->/g;
/** `_italic_` between word boundaries (not `snake_case_word`), which Obsidian's `htmlToMarkdown` writes for `*italic*`. */
const UNDERSCORE_ITALIC = /(^|[^\w*])_([^_\s](?:[^_\n]*[^_\s])?)_(?!\w)/g;
/** Maths, code spans and URLs: `_..._` in them is not italic and is left as written. */
const NOT_ITALIC = /(\$\$[\s\S]*?\$\$|\$[^$\n]*\$|`[^`\n]*`|\S*:\/\/\S*)/;

/**
 * Splits text into prose and fenced code: even entries are prose, odd entries the code of a block (without its
 * fences). A fence of N backticks (or tildes) is closed by a line of at least N of the same character, or by the end.
 */
function splitFenced(text: string): string[] {
    const parts: string[] = [];
    let prose: string[] = [];
    const lines = text.split("\n");
    for (let at = 0; at < lines.length; at++) {
        // At most 3 spaces of indent; a backtick fence's rest of line has no backtick (``` x ``` is inline code)
        const open = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(lines[at]);
        if (open === null) {
            prose.push(lines[at]);
            continue;
        }
        const close = new RegExp(`^ {0,3}\\${open[1][0]}{${open[1].length},}[ \\t]*$`);
        const code: string[] = [];
        for (at++; at < lines.length && !close.test(lines[at]); at++) code.push(lines[at]);
        parts.push(prose.join("\n"), code.join("\n"));
        prose = [];
    }
    parts.push(prose.join("\n"));
    return parts;
}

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
        splitFenced(text)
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

/** A numeric character reference, which the importer writes for a card separator that is part of the text (`:&#58;`). */
const CHARACTER_REFERENCE = /&#(?:([0-9]{1,7})|[xX]([0-9a-fA-F]{1,6}));/g;
/** The file name of an embed (`![[name]]`, `![[name|300]]`). */
const EMBED_NAME = /(!\[\[)([^\]|#\n]+)/g;

/**
 * An embedded file's name as both sides can give it: the importer names the package's file (a percent-encoded
 * reference decoded, `my flag.png`) and numbers it when another file has that name (`flag 2.png`); the sync names the
 * reference as Anki's field writes it (`my%20flag.png`, `flag.png`).
 */
function mediaKey(name: string): string {
    let decoded = name;
    try {
        decoded = decodeURIComponent(name);
    } catch {
        // A stray % is not an encoding: the name as written
    }
    // Only the importer's own numbering (`writeMediaFile`: " 2", " 3", …): never " 1", never a long run of digits
    return sanitizeMediaName(decoded.normalize("NFC")).replace(
        / (?:[2-9]|[1-9][0-9])((?:\.[^.]*)?)$/,
        "$1",
    );
}

/**
 * A card side as compared by the loose key (R22 tier 2; never for what a link record stores): character references
 * read as the character they show, embeds by {@link mediaKey}. An imported card then meets its Anki note where the
 * importer had to adjust the text: a separator in the text, a percent-encoded picture, a picture whose name another
 * vault file had. The loose key never links a card: only the exact one (`cardHash`) does. A loose pair counts as text
 * evidence for the deck map, and is listed for the user to link.
 */
function looseText(text: string): string {
    return text
        .replace(CHARACTER_REFERENCE, (reference, decimal?: string, hex?: string) => {
            const code = decimal !== undefined ? Number(decimal) : parseInt(hex ?? "", 16);
            return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : reference;
        })
        .replace(EMBED_NAME, (_embed, open: string, name: string) => open + mediaKey(name));
}

/** The question of a card or note by the loose key (see {@link looseText}). */
export const looseFrontKey = (front: string): string => cardHash(looseText(front), "");

/** The text of a card or note by the loose key (see {@link looseText}). */
export const looseHash = (front: string, back: string): string =>
    cardHash(looseText(front), looseText(back));
