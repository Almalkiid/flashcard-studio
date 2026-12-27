import { mayHaveCodeClozes, withCodeAsText } from "src/cards/code-cloze";
import { CardFrontBackUtil } from "src/cards/expand";
import { NoteQuestionParser } from "src/cards/note-question-parser";
import { settingsFor } from "src/cards/parse";
import type { Card } from "src/data/data-structures/card/flashcard";
import type { Question } from "src/data/data-structures/card/question";
import { CARD_METADATA_CALLOUT } from "src/data/formats";
import type { StudioSettings } from "src/data/settings-model";

/** A question whose lines in the note change: the line it ended on before, and the one it ends on after. */
interface Changed {
    before: number;
    after: number;
}

/** The callout a schedule comment can be in: without the comment its empty shell is read as text of the card. */
const EMPTY_CALLOUT = `\n${CARD_METADATA_CALLOUT}\n>`;

const keyOf = ({ cardIdx, meta }: Card, front: string): string =>
    JSON.stringify([
        meta.id,
        cardIdx,
        front
            .split("\n")
            .map((line) => line.trimEnd())
            .join("\n")
            .replace(EMPTY_CALLOUT, "")
            .trimEnd(),
    ]);

/**
 * Whether a question with clozes in code that is not found in its note is read from the note like that all the same:
 * then the note did not change, but the blocks around the question leave no place to write it.
 */
export function isUnwritableCode(
    noteText: string,
    question: Question,
    settings: StudioSettings,
): boolean {
    return (
        question.codeCards !== null &&
        new NoteQuestionParser(settings)
            .readQuestions(noteText)
            .some((one) => one.questionText.original === question.questionText.original)
    );
}

/**
 * Whether the cards of a note's flashcards blocks (#104) are still the same ones, each with its own schedule, once a
 * question is rewritten. A schedule comment is also what a paragraph is cut at, so in one that holds several cards a
 * new or moved comment can make another card of the text around it. That is found out here, before the note is written.
 *
 * A note without such blocks passes: nothing is checked for the other cards of one, whose reading is as it ever was.
 *
 * @param question - The question with its cards as they are to be saved; left out, only the other cards are checked.
 */
export function keepsCodeCards(
    noteText: string,
    newText: string,
    changed: Changed,
    settings: StudioSettings,
    question?: Question,
): boolean {
    if (!mayHaveCodeClozes(noteText) && !mayHaveCodeClozes(newText)) return true;
    const parser = new NoteQuestionParser(settings);
    const before = parser.readQuestions(noteText);
    const own = before.find((one) => one.parsedQuestionInfo.lastLineNum === changed.before);
    // Also a card that has a block in its text, such as in its answer or as an example, and one that is only read like
    // this because there are blocks in the note
    const asEver = new NoteQuestionParser(withCodeAsText(settings)).readQuestions(noteText);
    const isAsEver = ({ questionText }: Question) =>
        asEver.some((one) => one.questionText.original === questionText.original);
    const isCode = [question, own].some(
        (one) =>
            one !== undefined &&
            (one.codeCards !== null ||
                mayHaveCodeClozes(one.questionText.original) ||
                !isAsEver(one)),
    );
    const others = before.filter((one) => one !== own && (isCode || one.codeCards !== null));
    if (!isCode && others.length === 0) return true;

    const after = parser.readQuestions(newText);
    const ownAfter = after.find((one) => one.parsedQuestionInfo.lastLineNum === changed.after);
    const found = new Set(
        after
            .filter((one) => one !== ownAfter)
            .flatMap(({ cards }) => cards.map((card) => keyOf(card, card.front))),
    );
    // Every card with a history keeps it, and a card of a block that was not reviewed yet is still there
    const othersStay = others.every(({ cards, codeCards }) =>
        cards.every(
            (card) =>
                (card.meta.id === null && codeCards === null) || found.has(keyOf(card, card.front)),
        ),
    );
    if (!othersStay || !isCode || question === undefined) return othersStay;

    const fronts = CardFrontBackUtil.expand(
        question.questionType,
        question.questionText.actualQuestion,
        settingsFor(question.parsedQuestionInfo, settings),
    );
    // Where a comment is taken out of such a card's text it leaves a blank line, as it always did
    const shown = (front: string) =>
        question.codeCards === null ? front.replace(/\n\s*(?=\n)/g, "") : front;
    return (
        ownAfter !== undefined &&
        ownAfter.cards.length === question.cards.length &&
        fronts.length === question.cards.length &&
        question.cards.every(
            (card, at) =>
                keyOf(card, shown(fronts[at].front)) ===
                    keyOf(ownAfter.cards[at], shown(ownAfter.cards[at].front)) &&
                card.hasSchedule === ownAfter.cards[at].hasSchedule,
        )
    );
}
