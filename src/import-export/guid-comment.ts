import { cyrb53 } from "src/utils/hash";

/**
 * Imported cards remember the Anki note they came from in an HTML comment on the line after the card:
 *
 *     Question::Answer
 *     <!--anki:i%3EWU5liws]-->
 *
 * A later import finds these comments to skip notes it already imported. The plugin's parser skips every line that
 * starts with `<!--` (except its own `<!--SR:` scheduling comments), and rewriting a card's schedule leaves
 * neighbouring lines alone, so the comment is invisible to reviewing.
 */
const GUID_COMMENT_FINDER = /<!--anki:(.*?)-->/g;

/**
 * Anki guids are drawn from a 91 character alphabet that includes `<`, `>` and `-`, so a guid could contain `-->` and
 * end the comment early. Percent-encoding everything except letters, digits and a few safe symbols rules that out.
 */
export function encodeGuid(guid: string): string {
    return encodeURIComponent(guid).replace(
        /[-!'()*~.]/g,
        (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase(),
    );
}

export function decodeGuid(encoded: string): string {
    try {
        return decodeURIComponent(encoded);
    } catch {
        return encoded;
    }
}

export function formatGuidComment(guid: string): string {
    return `<!--anki:${encodeGuid(guid)}-->`;
}

/** The comment that remembers which Anki deck a deck note is for, as the name is not always what its file is called. */
export function formatDeckComment(deck: string): string {
    return `<!--anki-deck:${encodeGuid(deck)}-->`;
}

/**
 * What line 2 of a deck note (the line after the tag line) says about the note's cards: the deck they belong to, a
 * further deck they are also in, that they come from several decks, or that they are in none.
 */
export type DeckLine =
    | { kind: "owner"; deck: string }
    | { kind: "extra"; deck: string }
    | { kind: "mixed" }
    | { kind: "none" };

// Spaces inside the comment and any case of the keyword are accepted, as the line may be edited by hand
const DECK_LINE_READER = /^<!--\s*anki-deck(-extra|-mixed|-none)?\s*(?::(.*?))?\s*-->$/i;

export function formatDeckLine(line: DeckLine): string {
    switch (line.kind) {
        case "owner":
            return formatDeckComment(line.deck);
        case "extra":
            return `<!--anki-deck-extra:${encodeGuid(line.deck)}-->`;
        case "mixed":
            return "<!--anki-deck-mixed-->";
        case "none":
            return "<!--anki-deck-none-->";
    }
}

export function readDeckLine(raw: string | undefined): DeckLine | null {
    // Spaces around the comment (and a CRLF's \r) are not part of it: a line edited by hand is still read
    const found = DECK_LINE_READER.exec((raw ?? "").trim());
    if (found === null) return null;
    const suffix = (found[1] ?? "").toLowerCase();
    const name = found[2];
    if (suffix === "-mixed" || suffix === "-none") {
        return name === undefined ? { kind: suffix === "-mixed" ? "mixed" : "none" } : null;
    }
    if (name === undefined) return null;
    return { kind: suffix === "-extra" ? "extra" : "owner", deck: decodeGuid(name.trim()) };
}

/** Whether line 1 of a note is a tag line, the only kind of note that is marked with a deck line. */
export function startsWithTagLine(text: string): boolean {
    const first = text.split("\n")[0].trim();
    return first.length > 0 && first.split(/\s+/).every((word) => word.startsWith("#"));
}

/** The deck line on line 2 of a note (the line after the tag line), or null if that line is not one. */
export function findDeckLine(text: string): DeckLine | null {
    return readDeckLine(text.split("\n")[1]);
}

/** Puts `line` on line 2: replaces a deck line there, else inserts one after the tag line. Other lines are untouched. */
export function setDeckLine(text: string, line: DeckLine): string {
    const lines = text.split("\n");
    if (readDeckLine(lines[1]) !== null) {
        const crlf = lines[1].endsWith("\r") ? "\r" : "";
        lines[1] = formatDeckLine(line) + crlf;
    } else {
        lines.splice(1, 0, formatDeckLine(line) + (lines[0].endsWith("\r") ? "\r" : ""));
    }
    return lines.join("\n");
}

/** The Anki deck a deck note says it is for, or null for a note without the comment. */
export function findDeckName(text: string): string | null {
    const found = findDeckLine(text);
    return found?.kind === "owner" ? found.deck : null;
}

/** Every Anki guid recorded in a note's text. */
export function findGuids(text: string): string[] {
    return Array.from(text.matchAll(GUID_COMMENT_FINDER), (match) => decodeGuid(match[1]));
}

/** A stable id for a note that has none, such as a row of a text file: the same deck and first field give the same id. */
export function syntheticGuid(deck: string, firstField: string): string {
    return "csv-" + cyrb53(deck + "\u001f" + firstField);
}
