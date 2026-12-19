import { appendProblem, formatGeneratedCards, GeneratedCard } from "src/ai/card-generation";
import { CardType } from "src/data/data-structures/card/question";
import type { Deck } from "src/data/decks/deck";
import { SettingsUtil, type StudioSettings } from "src/data/settings-model";
import { noteInLinkedDecks } from "src/import-export/export-collector";
import { t } from "src/lang/translate";
import { ReviewItemState } from "src/scheduling/schedule/review-item";
import { cyrb53 } from "src/utils/hash";

/** A data-only interchange format. Consumers may add metadata, but it is never written into notes. */
export interface DeckPack {
    format: "flashcard-studio/deck";
    version: 1;
    name: string;
    cards: { front: string; back: string }[];
}

export const PACK_SIZE_LIMIT = 2_000_000;
const MAX_CARDS = 1000;
const FORMAT = "flashcard-studio/deck";

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Limit the first interchange version to plain lines, excluding links, HTML, tags, directives and hidden text. */
function plain(side: unknown): side is string {
    return (
        typeof side === "string" &&
        side.length > 0 &&
        side.length <= 2000 &&
        side === side.trim() &&
        !/[\p{C}\p{Zl}\p{Zp}<>[\]{}#`$^~\\|]/u.test(side) &&
        !/(?:%%|:\/\/|::|==|^---|![\d-]+,\d+,\d+|\*\*)/.test(side)
    );
}

function validName(name: unknown): name is string {
    return (
        typeof name === "string" &&
        /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{0,49}$/u.test(name) &&
        name === name.trim()
    );
}

function pairKey(pair: { front: string; back: string }): string {
    return JSON.stringify([pair.front.trim(), pair.back.trim()]);
}

export function packFromDeck(deck: Deck, name: string): { pack: DeckPack; skipped: number } {
    if (!validName(name)) throw new Error(t("STUDY_SHARE_NAME"));
    const pack: DeckPack = { format: FORMAT, version: 1, name, cards: [] };
    const seen = new Set<string>();
    const cards = new Set(deck.getFlattenedReviewItemArray(ReviewItemState.AnyItem, true));
    for (const card of cards) {
        const type = card.question.questionType;
        if (
            card.meta.suspended ||
            ![
                CardType.SingleLineBasic,
                CardType.MultiLineBasic,
                CardType.SingleLineReversed,
                CardType.MultiLineReversed,
                CardType.Callout,
            ].includes(type)
        )
            continue;
        // Never copy a card object or its note, even when adding new card fields in future.
        const pair = { front: card.front.trim(), back: card.back.trim() };
        if (!plain(pair.front) || !plain(pair.back) || seen.has(pairKey(pair))) continue;
        seen.add(pairKey(pair));
        pack.cards.push(pair);
    }
    if (pack.cards.length === 0) throw new Error(t("STUDY_SHARE_EMPTY_PACK"));
    if (pack.cards.length > MAX_CARDS) throw new Error(t("STUDY_SHARE_MAX_CARDS"));
    return { pack, skipped: cards.size - pack.cards.length };
}

export function readPack(text: string): DeckPack {
    if (text.length > PACK_SIZE_LIMIT) throw new Error(t("STUDY_SHARE_OVERSIZE"));
    const value: unknown = JSON.parse(text);
    if (
        !isRecord(value) ||
        value.format !== FORMAT ||
        value.version !== 1 ||
        !validName(value.name) ||
        !Array.isArray(value.cards) ||
        !value.cards.length ||
        value.cards.length > MAX_CARDS
    )
        throw new Error(t("STUDY_SHARE_INVALID_PACK"));
    const cards = value.cards.map((card: unknown, index) => {
        if (!isRecord(card) || !plain(card.front) || !plain(card.back))
            throw new Error(t("STUDY_SHARE_PLAIN", { number: index + 1 }));
        return { front: card.front, back: card.back };
    });
    return { format: FORMAT, version: 1, name: value.name, cards };
}

/** De-duplicate before rendering and check each side with the real parser and current syntax. */
export function planPackImport(pack: DeckPack, root: Deck, settings: StudioSettings) {
    const seen = new Set(
        root.getFlattenedReviewItemArray(ReviewItemState.AnyItem, true).map(pairKey),
    );
    const cards: GeneratedCard[] = [];
    for (const pair of pack.cards) {
        if (seen.has(pairKey(pair))) continue;
        cards.push({ kind: "basic", front: pair.front, back: pair.back });
        seen.add(pairKey(pair));
    }
    if (!cards.length) throw new Error(t("STUDY_SHARE_ALL_DUPLICATES"));
    const problem = appendProblem(cards, settings);
    if (problem)
        throw new Error(
            t("STUDY_SHARE_WRITE", { number: problem.index + 1, reason: problem.message }),
        );
    const name = pack.name.replace(/ +/g, "-");
    let tag = "";
    if (!settings.convertFoldersToDecks) {
        const rootTag = settings.flashcardTags.find((s) => /^#[\p{L}\p{M}\p{N}_/-]+$/u.test(s));
        if (!rootTag) throw new Error(t("STUDY_SHARE_TAG"));
        tag = `${rootTag.replace(/\/+$/, "")}/Shared/${name}\n\n`;
    }
    const content = tag + formatGeneratedCards(cards, settings) + "\n";
    const path = `Flashcard Studio/Shared/Pack-${name}/Deck-${cyrb53(JSON.stringify(pack.cards))}.md`;
    // Both the preview and the final plan must target a note the vault scanner can index.
    const logFolder = settings.reviewLogFolder.replace(/\/+$/, "");
    if (
        SettingsUtil.isPathInFoldersToIgnore(settings, path) ||
        (logFolder && path.startsWith(logFolder + "/"))
    ) {
        throw new Error(t("NOTE_IN_IGNORED_FOLDER"));
    }
    const tags = tag ? [tag.trim()] : [];
    if (SettingsUtil.isAnyTagIgnoredForFlashcards(settings, tags)) {
        throw new Error(t("NOTE_HAS_IGNORED_TAG"));
    }
    const linked =
        settings.ankiSyncEnabled &&
        noteInLinkedDecks(
            { path, getAllTagsFromCache: () => tags },
            settings,
            settings.ankiLinkedDecks,
        );
    return { path, content, cards, skipped: pack.cards.length - cards.length, linked };
}
