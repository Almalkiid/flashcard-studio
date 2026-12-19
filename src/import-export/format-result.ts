import { ExportSummary } from "src/import-export/anki-exporter";
import { ImportResult } from "src/import-export/anki-importer";
import { IBaseLocale } from "src/lang/en-strings";
import { t } from "src/lang/translate";

/** The words of a message for the user: a headline, and lines with more that only matter sometimes. */
export interface Summary {
    headline: string;
    details: string[];
}

/** A count with its unit, for example `1 card` or `839 cards`. The unit text has both forms: `card|cards`. */
export function countOf(count: number, unitKey: keyof IBaseLocale): string {
    const [one, many] = t(unitKey).split("|");
    return `${count} ${count === 1 ? one : many}`;
}

/** Names for a message, the first few of them. */
function nameList(names: string[], shown = 5): string {
    const more = names.length > shown ? `, +${names.length - shown}` : "";
    return names.slice(0, shown).join(", ") + more;
}

const HELD_SHOWN = 10;

/** The sentence for a held deck: why it got nothing, in plain words. */
export function heldSentence(held: ImportResult["held"][number]): string {
    const values = { deck: held.deck, note: held.notePath };
    if (held.collision === true) return t("ANKI_IMPORT_HELD_COLLISION", values);
    if (held.notePath === "") return t("ANKI_IMPORT_HELD_NO_NOTE", values);
    switch (held.reason) {
        case "two-owners":
            return t("ANKI_IMPORT_HELD_TWO_OWNERS", values);
        case "other-deck":
            return t("ANKI_IMPORT_HELD_OTHER_DECK", values);
        case "several-decks":
            return t("ANKI_IMPORT_HELD_SEVERAL", values);
        case "owner-has-note":
            return t("ANKI_IMPORT_HELD_OWNER_HAS_NOTE", values);
        case "held-by-other":
            return t("ANKI_IMPORT_HELD_BY_OTHER", values);
        default:
            return t("ANKI_IMPORT_HELD_NO_EVIDENCE", values);
    }
}

/** What to tell the user after an import. */
export function summariseImport(
    result: ImportResult,
    targetFolder: string,
    clozePatternAdded: boolean,
): Summary {
    const cards = countOf(result.cards, "ANKI_UNIT_CARDS");
    const decks = countOf(result.decks, "ANKI_UNIT_DECKS");
    const headline =
        result.mediaFiles > 0
            ? t("ANKI_IMPORT_RESULT_WITH_MEDIA", {
                  cards,
                  decks,
                  media: countOf(result.mediaFiles, "ANKI_UNIT_MEDIA"),
              })
            : t("ANKI_IMPORT_RESULT", { cards, decks });

    const details: string[] = [];
    if (result.duplicates > 0) {
        details.push(
            t("ANKI_IMPORT_RESULT_DUPLICATES", {
                duplicates: countOf(result.duplicates, "ANKI_UNIT_DUPLICATES"),
            }),
        );
    }
    const dividers = result.skippedDividers ?? 0;
    if (dividers > 0) {
        details.push(
            t("ANKI_IMPORT_DIVIDER_SKIPPED", {
                skipped: countOf(dividers, "ANKI_UNIT_CARDS"),
            }),
        );
    }
    if (result.skipped > dividers) {
        details.push(
            t("ANKI_IMPORT_RESULT_SKIPPED", {
                skipped: countOf(result.skipped - dividers, "ANKI_UNIT_CARDS"),
            }),
        );
    }
    if (result.missingMedia.length > 0) {
        details.push(
            t("ANKI_IMPORT_RESULT_MISSING_MEDIA", { names: nameList(result.missingMedia) }),
        );
    }
    if (result.refusedDecks.length > 0) {
        details.push(t("ANKI_IMPORT_RESULT_REFUSED", { names: nameList(result.refusedDecks) }));
    }
    if (result.held.length > 0) {
        for (const held of result.held.slice(0, HELD_SHOWN))
            details.push(t("ANKI_IMPORT_HELD_NOTHING_ADDED", { sentence: heldSentence(held) }));
        if (result.held.length > HELD_SHOWN)
            details.push(t("ANKI_IMPORT_HELD_MORE", { count: result.held.length - HELD_SHOWN }));
        details.push(t("ANKI_IMPORT_HELD_HOW"));
    }
    if (result.hasClozes) details.push(t("ANKI_IMPORT_RESULT_CLOZE"));
    if (clozePatternAdded) details.push(t("ANKI_IMPORT_CLOZE_PATTERN_ADDED"));
    if (result.cards > 0)
        details.push(t("ANKI_IMPORT_RESULT_FOLDER", { folder: targetFolder || "/" }));
    return { headline, details };
}

/** What to tell the user after an export. */
export function summariseExport(summary: ExportSummary, skipped: number, path: string): Summary {
    const cards = countOf(summary.cards, "ANKI_UNIT_CARDS");
    const decks = countOf(summary.decks, "ANKI_UNIT_DECKS");
    const headline =
        summary.mediaFiles > 0
            ? t("ANKI_EXPORT_RESULT_WITH_MEDIA", {
                  cards,
                  decks,
                  media: countOf(summary.mediaFiles, "ANKI_UNIT_MEDIA"),
                  path,
              })
            : t("ANKI_EXPORT_RESULT", { cards, decks, path });

    const details: string[] = [];
    if (skipped > 0) {
        details.push(t("ANKI_EXPORT_SKIPPED", { skipped: countOf(skipped, "ANKI_UNIT_CARDS") }));
    }
    if (summary.missingMedia.length > 0) {
        details.push(
            t("ANKI_EXPORT_RESULT_MISSING_MEDIA", { names: nameList(summary.missingMedia) }),
        );
    }
    return { headline, details };
}
