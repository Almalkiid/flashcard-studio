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

- **Suspended cards come back.** Flashcard Studio does not read that plugin's `suspended` marker, so suspend those cards again.
- **Multiple choice is written differently.** That plugin puts the checklist above the `?`; Flashcard Studio needs it [below](multiple-choice.md). Until you move it, the card is an ordinary one that shows the ticked answer in the question.
- **Math clozes are off by default.** Turn on **Settings → Card formats → Clozes in math** to see `\cloze` cards again. Their schedules stay in the note meanwhile.
- **Skipped folders are one list here.** The import copies the list for notes and applies it to cards too. The separate list for cards is not copied.
- **The shuffle across all decks with due cards first is not available.** Choose another **Card order** after the import.
- **Past answers are not there to import.** That plugin keeps only the current schedule, so your review log starts with your first answer here.

### Going back

You can disable Flashcard Studio and enable Spaced Repetition again. Due dates carry over, but that plugin does not know about everything in Flashcard Studio:

- Image occlusion and callout cards do not appear, and a multiple-choice card shows as an ordinary card.
- Cards you suspended or buried here are shown again.
- When it saves a card, it removes the card's id, flag, suspension, leech mark and FSRS-7 data. If you return to Flashcard Studio, that card continues on FSRS-6 and is no longer linked to its earlier answers. The review log itself stays in your vault.

## Next steps

Learn the [card formats](writing-cards.md), then set up [decks](decks.md) and [scheduling](scheduling.md).
