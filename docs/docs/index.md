# Getting started

Flashcard Studio turns Markdown in your Obsidian vault into flashcards and schedules reviews. New installs use FSRS, Anki-style answer keys, and `#flashcards` as the card tag.

## Install

Open **Settings → Community plugins → Browse**, search for **Flashcard Studio**, then choose **Install** and **Enable**. It is also on the [community plugin directory](https://community.obsidian.md/plugins/flashcard-studio).

To try beta versions before they are released, use [BRAT](https://github.com/TfTHacker/obsidian42-brat):

1. Install and enable BRAT from Community plugins.
2. Run **BRAT: Add a beta plugin for testing** and enter `Almalkiid/flashcard-studio`.
3. Enable **Flashcard Studio**.

## Your first deck in five minutes

Create a note with this content:

```markdown
#flashcards

What does FSRS stand for::Free Spaced Repetition Scheduler
```

Open **Flashcard Studio: Review the flashcards that are due** from the command palette, or use the ribbon icon. Reveal the answer, choose a rating, and the plugin writes the schedule into your note.

Add two more cards, then select the `#flashcards` deck from the picker. Use `?` on a line alone for a longer answer, and see [Writing cards](writing-cards.md) for the complete syntax.

## Move from Spaced Repetition

Back up your vault first. Then disable the Spaced Repetition plugin, enable Flashcard Studio, and open **Settings → Data → Import from Spaced Repetition** to copy the settings both plugins share. Basic, reversed, multi-line and cloze cards keep their due dates.

Check these after switching from Spaced Repetition 1.16.0:

- **Suspended cards come back in 0.32.1, the current release.** It does not read that plugin's `suspended` marker, so suspend those cards again. A later release will change this: see [Suspended cards after 0.32.1](#suspended-cards-after-0321).
- **Multiple choice is written differently.** That plugin puts the checklist above the `?`; Flashcard Studio needs it [below](multiple-choice.md). Until you move it, the card is an ordinary one that shows the ticked answer in the question.
- **Math clozes are off by default.** Turn on **Settings → Card formats → Clozes in math** to see `\cloze` cards again. Their schedules stay in the note meanwhile.
- **Skipped folders are one list here.** The import copies the list for notes and applies it to cards too. The separate list for cards is not copied.
- **The shuffle across all decks with due cards first is not available.** Choose another **Card order** after the import.
- **Past answers are not there to import.** That plugin keeps only the current schedule, so your review log starts with your first answer here.

### Going back

You can disable Flashcard Studio and enable Spaced Repetition again. Due dates carry over, but that plugin does not know about everything in Flashcard Studio:

- Image occlusion and callout cards do not appear, and a multiple-choice card shows as an ordinary card.
- Cards you suspended only in Flashcard Studio, or buried, are shown again.
- When it saves a card, it removes the card's id, flag, leech mark, FSRS-7 data and any suspension or burial made here. If you return to Flashcard Studio, a previously FSRS-7 card continues on FSRS-6, and the saved card is no longer linked to its earlier answers. The review log itself stays in your vault.

### Suspended cards after 0.32.1

**This is not released yet.** [The fix](https://github.com/Almalkiid/flashcard-studio/pull/105) is meant for a release after 0.32.1. With it:

- Cards suspended in Spaced Repetition stay suspended in Flashcard Studio, with their due dates.
- They are still suspended if you go back, also after you answer another card of the same question here and it is saved.
- Cards suspended only in Flashcard Studio are still shown again in Spaced Repetition.

When you update, cards that came back in 0.32.1 can become suspended again, because the old marker is still in the note. Run **Show suspended cards** to find them and put back the ones you want.

Update every device you use before you unsuspend cards. Version 0.32.1 and earlier remove only Flashcard Studio's own marker, so a card that also has the Spaced Repetition marker stays suspended in the newer version and in Spaced Repetition.

## Next steps

Learn the [card formats](writing-cards.md), then set up [decks](decks.md) and [scheduling](scheduling.md).
