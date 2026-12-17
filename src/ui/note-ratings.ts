import { StudioSettings } from "src/data/settings-model";
import { ReviewResponse } from "src/scheduling/schedule/review-item";
import { answerLabel } from "src/ui/answer-label";

/** The three ways to rate a note, in the order the menus list them, with the user's own wording for each. */
export const NOTE_RATINGS = [
    {
        id: "easy",
        response: ReviewResponse.Easy,
        label: (s: StudioSettings) => answerLabel(s, "flashcardEasyText"),
    },
    {
        id: "good",
        response: ReviewResponse.Good,
        label: (s: StudioSettings) => answerLabel(s, "flashcardGoodText"),
    },
    {
        id: "hard",
        response: ReviewResponse.Hard,
        label: (s: StudioSettings) => answerLabel(s, "flashcardHardText"),
    },
] as const;
