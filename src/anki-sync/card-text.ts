import { generateCardId } from "src/data/card-meta";
import { cyrb53 } from "src/utils/hash";

const SR_COMMENT = /<!--SR:.*?-->/g;
const ANKI_COMMENT = /<!--anki:.*?-->/g;

/**
 * A hash of a card's text, to tell whether it changed. Whitespace is normalised and the `<!--SR:...-->` and
 * `<!--anki:...-->` comments are left out, so a review or a sync does not change it.
 */
export function cardHash(front: string, back: string): string {
    const clean = (text: string): string =>
        text.replace(SR_COMMENT, "").replace(ANKI_COMMENT, "").replace(/\s+/g, " ").trim();
    return cyrb53(clean(front) + "\u001f" + clean(back));
}

/** A new id for the `<!--anki:...-->` comment of a card made in Obsidian. */
export function newGuid(): string {
    return "fs-" + generateCardId() + generateCardId();
}
