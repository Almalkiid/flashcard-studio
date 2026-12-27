import { CLOZE_MARKER_COLOUR } from "src/cards/cloze-colour";
import { CodeAwareFormatter, codeClozeMarks } from "src/cards/code-cloze";
import {
    expandImageCloze,
    hasImageClozeBlock,
    withFencesKept,
} from "src/cards/image-cloze-question";
import { CardType } from "src/data/data-structures/card/question";
import { splitCalloutCard } from "src/data/data-structures/card/questions/callout-card";
import { StudioSettings } from "src/data/settings-model";
import { createClozeNote } from "src/math/math-cloze";
import { occlusionSourceOf, parseOcclusionBlock } from "src/occlusion/occlusion-block";
import { occlusionCardMarkdown } from "src/occlusion/occlusion-view";
import { findLineIndexOfSearchStringIgnoringWs } from "src/utils/text";

export class CardFrontBack {
    /** For a card of an image cloze question: its card number, which its schedule is bound to. */
    cardNumber?: number;
    /** For a card of a question with clozes in code: its place in the schedule comment, from 0 (its number less 1). */
    place?: number;

    constructor(
        public front: string,
        public back: string,
    ) {}
}

export interface IQuestionTypeHandler {
    expand(questionText: string, settings: StudioSettings): CardFrontBack[];
}

type SeparatorOf = (settings: StudioSettings) => string;

/** The card, plus its mirror image when the card is reversed. */
function withMirror(front: string, back: string, reversed: boolean): CardFrontBack[] {
    const forward = new CardFrontBack(front, back);
    return reversed ? [forward, new CardFrontBack(back, front)] : [forward];
}

/** `question::answer` on one line. */
class SingleLine implements IQuestionTypeHandler {
    constructor(
        private readonly separatorOf: SeparatorOf,
        private readonly reversed: boolean,
    ) {}

    expand(text: string, settings: StudioSettings): CardFrontBack[] {
        const mark = this.separatorOf(settings);
        const cut = text.indexOf(mark);
        return withMirror(text.substring(0, cut), text.substring(cut + mark.length), this.reversed);
    }
}

/** A question over several lines, a line with the separator, the answer under it. */
class Multiline implements IQuestionTypeHandler {
    constructor(
        private readonly separatorOf: SeparatorOf,
        private readonly reversed: boolean,
    ) {}

    expand(text: string, settings: StudioSettings): CardFrontBack[] {
        const lines = text.split("\n");
        const cut = findLineIndexOfSearchStringIgnoringWs(lines, this.separatorOf(settings));
        const [front, back] = [lines.slice(0, cut), lines.slice(cut + 1)].map((part) =>
            part.join("\n"),
        );
        return withMirror(front, back, this.reversed);
    }
}

class Callout implements IQuestionTypeHandler {
    expand(text: string): CardFrontBack[] {
        const parts = splitCalloutCard(text);
        return parts ? [new CardFrontBack(parts.front, parts.back)] : [];
    }
}

class ImageOcclusion implements IQuestionTypeHandler {
    expand(text: string): CardFrontBack[] {
        const source = occlusionSourceOf(text);
        const block = source && parseOcclusionBlock(source);
        if (!block) return [];
        return block.masks.map(
            (_mask, index) =>
                new CardFrontBack(
                    occlusionCardMarkdown(block, index, "front"),
                    occlusionCardMarkdown(block, index, "back"),
                ),
        );
    }
}

/** A block of masks asked like clozes, with no text clozes beside it: its cards are the block's card numbers. */
class ImageCloze implements IQuestionTypeHandler {
    expand(text: string, settings: StudioSettings): CardFrontBack[] {
        return expandImageCloze(text, settings);
    }
}

class Cloze implements IQuestionTypeHandler {
    expand(text: string, settings: StudioSettings): CardFrontBack[] {
        // Text clozes and an image cloze block share card numbers; a block that makes no cards is kept out of the
        // text clozes' way
        if (hasImageClozeBlock(text)) return expandImageCloze(text, settings);
        return withFencesKept(text, (swapped) => this.expandText(swapped, settings));
    }

    private expandText(text: string, settings: StudioSettings): CardFrontBack[] {
        const withInputs = settings.convertClozePatternsToInputs || settings.typeAnswers;
        const style: CodeAwareFormatter = withInputs
            ? new QuestionTypeClozeInputFormatter()
            : new QuestionTypeClozeFormatter();
        const made = createClozeNote(
            text,
            settings.clozePatterns,
            settings.latexClozes === true,
            style,
        );
        if (made.note === null) return [];
        const { note, formatter, render, code } = made;
        if (code !== undefined)
            return code.asked.map((k) => {
                const front = render(note.getCardFront(k - 1, formatter));
                const card = new CardFrontBack(front, render(note.getCardBack(k - 1, formatter)));
                card.place = k - 1;
                return card;
            });
        return Array.from({ length: note.numCards }, (_unused, index) => {
            const front = render(note.getCardFront(index, formatter));
            const back = render(note.getCardBack(index, formatter));
            return new CardFrontBack(front, back);
        });
    }
}

const ACCENT = `color:${CLOZE_MARKER_COLOUR}`;
const MUTED = "color:var(--code-comment)";
const hintText = (hint?: string): string => `[${hint ?? "..."}]`;

export class QuestionTypeClozeFormatter implements CodeAwareFormatter {
    readonly inCode = codeClozeMarks(false);

    asking(_answer?: string, hint?: string): string {
        return `<span style='${ACCENT}'>${hintText(hint)}</span>`;
    }
    showingAnswer(answer: string, _hint?: string): string {
        return `<span style='${ACCENT}'>${answer}</span>`;
    }
    hiding(_answer?: string, hint?: string): string {
        return `<span style='${MUTED}'>${hintText(hint)}</span>`;
    }
}

export class QuestionTypeClozeInputFormatter implements CodeAwareFormatter {
    readonly inCode = codeClozeMarks(true);

    asking(answer?: string, hint?: string): string {
        const width = Math.max(1, answer?.length ?? 0);
        const field = `<input class="cloze-input" type="text" size="${width}" />`;
        return `<span style='${ACCENT}'>${field}${hint ? `[${hint}]` : ""}</span>`;
    }
    showingAnswer(answer: string, _hint?: string): string {
        return `<span class="cloze-answer" style='${ACCENT}'>${answer}</span>`;
    }
    hiding(_answer?: string, hint?: string): string {
        return `<span style='${MUTED}'>${hintText(hint)}</span>`;
    }
}

export class QuestionTypeFactory {
    static create(type: CardType): IQuestionTypeHandler {
        const handlers: Record<CardType, () => IQuestionTypeHandler> = {
            [CardType.SingleLineBasic]: () =>
                new SingleLine((s) => s.singleLineCardSeparator, false),
            [CardType.SingleLineReversed]: () =>
                new SingleLine((s) => s.singleLineReversedCardSeparator, true),
            [CardType.MultiLineBasic]: () => new Multiline((s) => s.multilineCardSeparator, false),
            [CardType.MultiLineReversed]: () =>
                new Multiline((s) => s.multilineReversedCardSeparator, true),
            [CardType.Cloze]: () => new Cloze(),
            [CardType.Callout]: () => new Callout(),
            [CardType.ImageOcclusion]: () => new ImageOcclusion(),
            [CardType.ImageCloze]: () => new ImageCloze(),
        };
        return handlers[type]();
    }
}

export class CardFrontBackUtil {
    static expand(
        questionType: CardType,
        questionText: string,
        settings: StudioSettings,
    ): CardFrontBack[] {
        const handler = QuestionTypeFactory.create(questionType);
        return handler.expand(questionText, settings);
    }
}
