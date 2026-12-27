import { hasScheduleInCode, hasScheduleOfBlock } from "src/cards/code-cloze";
import { CardFrontBack, CardFrontBackUtil } from "src/cards/expand";
import { parse, ParsedQuestionInfo, parserOptionsFromSettings, settingsFor } from "src/cards/parse";
import { CardMeta, emptyCardMeta, parseCommentMeta, parseSegmentMeta } from "src/data/card-meta";
import { DataStore } from "src/data/data-store/store";
import { Card } from "src/data/data-structures/card/flashcard";
import { CardType, Question } from "src/data/data-structures/card/question";
import { IVaultNoteFile } from "src/data/data-structures/file/vault-note";
import { TopicPath, TopicPathList } from "src/data/decks/topic-path";
import { bindQuestion, codeCardsIn, segmentAt, segmentsByPlace } from "src/data/segment-binding";
import { SettingsUtil, StudioSettings } from "src/data/settings-model";
import { clozeTypeReader, legacyClozeCardIndices } from "src/math/math-cloze";
import { scanImageClozeFences } from "src/occlusion/image-cloze-block";
import { ScheduleState } from "src/scheduling/schedule/schedule-state";
import { CommentParser } from "src/utils/schedule-comment";
import { splitNoteIntoFrontmatterAndContent, TextDirection } from "src/utils/text";

interface PositionedTag {
    tag: string;
    position: { start: { line: number } };
}

/** Turns one cached note into questions and cards without modifying note text. */
export class NoteQuestionParser {
    constructor(public readonly settings: StudioSettings) {}

    async createQuestionList(
        noteFile: IVaultNoteFile,
        defaultTextDirection: TextDirection,
        folderTopicPath: TopicPath,
        onlyKeepQuestionsWithTopicPath: boolean,
    ): Promise<Question[]> {
        const cachedTags = noteFile.getAllTagsFromCache();
        if (
            !folderTopicPath.hasPath &&
            !cachedTags.some((tag) => SettingsUtil.isFlashcardTag(this.settings, tag))
        )
            return [];

        const noteText = await noteFile.cachedRead();
        const [, contentText] = splitNoteIntoFrontmatterAndContent(noteText);
        const textDirection =
            noteFile.getTextDirection() === TextDirection.Unspecified
                ? defaultTextDirection
                : noteFile.getTextDirection();
        const parsed = parse(contentText, parserOptionsFromSettings(this.settings));
        const allTags = noteFile.getAllTagsFromText() as PositionedTag[];
        const questionTags = this.topicLists(allTags, parsed);
        const legacyTag = allTags.find((entry) =>
            SettingsUtil.isFlashcardTag(this.settings, entry.tag),
        );
        const fallback = legacyTag
            ? new TopicPathList(
                  [TopicPath.getTopicPathFromTag(legacyTag.tag)],
                  legacyTag.position.start.line,
              )
            : null;
        const questions: Question[] = [];

        for (const info of parsed) {
            const topicList = this.settings.convertFoldersToDecks
                ? new TopicPathList([folderTopicPath])
                : this.topicFor(info, questionTags, fallback);
            const question = Question.Create(
                this.settings,
                info,
                topicList,
                textDirection,
                noteFile.getQuestionContext(info.firstLineNum),
            );
            if (question.questionText.topicPathWithWs && question.topicPathList) {
                question.topicPathList.lineNum = info.firstLineNum;
            }
            if (onlyKeepQuestionsWithTopicPath && !question.topicPathList?.length) continue;
            this.populateCards(question);
            questions.push(question);
        }
        return questions;
    }

    /** The questions of a note's text with their cards, whatever its decks. */
    readQuestions(noteText: string): Question[] {
        const [, content] = splitNoteIntoFrontmatterAndContent(noteText);
        return parse(content, parserOptionsFromSettings(this.settings)).map((info) => {
            const question = Question.Create(this.settings, info, null, TextDirection.Ltr, []);
            this.populateCards(question);
            return question;
        });
    }

    private topicLists(tags: PositionedTag[], parsed: ParsedQuestionInfo[]): TopicPathList[] {
        const accepted = tags
            .filter(
                (entry) =>
                    SettingsUtil.isFlashcardTag(this.settings, entry.tag) &&
                    !parsed.some((question) =>
                        question.isQuestionLineNum(entry.position.start.line),
                    ),
            )
            .sort((left, right) => left.position.start.line - right.position.start.line);
        const result: TopicPathList[] = [];
        for (const entry of accepted) {
            const previous = result[result.length - 1];
            if (previous?.lineNum === entry.position.start.line) {
                previous.list.push(TopicPath.getTopicPathFromTag(entry.tag));
            } else {
                result.push(
                    new TopicPathList(
                        [TopicPath.getTopicPathFromTag(entry.tag)],
                        entry.position.start.line,
                    ),
                );
            }
        }
        return result;
    }

    private topicFor(
        question: ParsedQuestionInfo,
        topicLists: TopicPathList[],
        fallback: TopicPathList,
    ): TopicPathList {
        let selected: TopicPathList | null = null;
        for (const list of topicLists) {
            if (list.lineNum < question.firstLineNum) selected = list;
            else break;
        }
        return selected ?? fallback;
    }

    private populateCards(question: Question): void {
        // A block line holding a comment is read before anything else: such a question is not a card, so no schedule
        // is read from it and nothing is written over it
        const original = question.questionText.original;
        const settings = settingsFor(question.parsedQuestionInfo, this.settings);
        if (scanImageClozeFences(original.split("\n")).some((span) => span.hasComment)) {
            question.setCardList([]);
            return;
        }
        const ownedByBlock =
            question.questionType === CardType.Cloze &&
            hasScheduleOfBlock(
                original,
                settings.clozePatterns,
                clozeTypeReader(settings.latexClozes === true),
            );
        if (ownedByBlock || hasScheduleInCode(original)) {
            question.setCardList([]);
            return;
        }
        const frontsAndBacks = CardFrontBackUtil.expand(
            question.questionType,
            question.questionText.actualQuestion,
            settings,
        );
        if (question.questionType === CardType.Cloze)
            question.codeCards = codeCardsIn(question.questionText.actualQuestion, settings);
        const { codeCards } = question;
        const bound = bindQuestion(
            original,
            question.questionText.actualQuestion,
            question.questionType,
            settings,
        );
        if (bound === "unreadable") {
            question.setCardList([]);
            return;
        }
        if (bound !== null) {
            this.populateBoundCards(question, frontsAndBacks, bound.cardNumbers, bound.positions);
            return;
        }
        let schedules: ScheduleState[] = DataStore.getInstance().createSchedule(
            question.questionText.original,
        );
        let meta: CardMeta[] = parseCommentMeta(question.questionText.original);
        if (codeCards?.hasProse === false) {
            // Its numbers are places, and an empty one is a place too
            const pieces = segmentsByPlace(original);
            schedules = pieces.map((piece) =>
                piece === "" ? null : CommentParser.parseScheduleSegment(piece),
            );
            meta = pieces.map((piece) =>
                piece === "" ? emptyCardMeta() : parseSegmentMeta(piece),
            );
        }

        if (
            question.questionType === CardType.Cloze &&
            this.settings.latexClozes === true &&
            schedules.length > (codeCards?.places ?? frontsAndBacks.length)
        ) {
            const legacy = legacyClozeCardIndices(
                question.questionText.actualQuestion,
                settings.clozePatterns,
            );
            if (legacy !== null) {
                schedules = legacy.map((index) => schedules[index]);
                meta = legacy.map((index) => meta[index] ?? emptyCardMeta());
                question.hasChanged = true;
            }
        }
        // Surplus segments are left out of the cards but stay in the note: reading a note never rewrites it for them
        if (codeCards === null && schedules.length > frontsAndBacks.length) {
            schedules = schedules.slice(0, frontsAndBacks.length);
            meta = meta.slice(0, frontsAndBacks.length);
        }

        const cards = frontsAndBacks.map((side, index) => {
            const place = side.place ?? index;
            return new Card({
                front: side.front,
                back: side.back,
                cardIdx: place,
                scheduleInfo: schedules[place] ?? null,
                meta: meta[place] ?? emptyCardMeta(),
            });
        });
        question.setCardList(cards);
    }

    /**
     * The cards of a question whose schedules are bound to card numbers: each card reads its schedule and metadata from
     * its own segment (by raw position, so empty segments never shift them), knows its number, and is never marked
     * changed by reading.
     */
    private populateBoundCards(
        question: Question,
        frontsAndBacks: CardFrontBack[],
        cardNumbers: number[],
        positions: (number | null)[],
    ): void {
        const original = question.questionText.original;
        const cards = frontsAndBacks.map((side, index) => {
            const raw = positions[index] ?? null;
            const segment = raw === null ? null : segmentAt(original, raw);
            const comment = segment === null || segment === "" ? null : `<!--SR:!${segment}-->`;
            const meta =
                comment === null
                    ? emptyCardMeta()
                    : (parseCommentMeta(comment)[0] ?? emptyCardMeta());
            meta.extras = meta.extras.filter((token) => !token.startsWith("c="));
            meta.cardNumber = side.cardNumber ?? cardNumbers[index] ?? index + 1;
            return new Card({
                front: side.front,
                back: side.back,
                cardIdx: index,
                scheduleInfo:
                    comment === null
                        ? null
                        : (DataStore.getInstance().createSchedule(comment)[0] ?? null),
                meta,
            });
        });
        question.setCardList(cards);
    }
}
