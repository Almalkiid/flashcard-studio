# Import and export

## Import from Anki

Run **Import Anki deck**. Choose an `.apkg`, `.colpkg`, `.txt`, `.csv`, or `.tsv` file from your vault, a target folder (default `Flashcards/Imported`), and import options. Packages can include media and nested decks. Existing Anki notes are recognised on later imports and are not duplicated.

Import never adds a card that is already anywhere in your vault. When it can't tell which note is a deck's, it holds that deck and adds nothing to it. You then choose in the result dialog, and import the file again. See [Deck notes that need a choice](anki-sync.md#deck-notes-that-need-a-choice).

Card text, decks, and compatible media are converted to Markdown. Packages default to content only. Turn on **Import review progress** for a preview of compatible schedules and past answers on newly added cards. Existing cards keep their progress. If an Anki cloze requires it, Flashcard Studio adds a compatible cloze pattern.

## Export to Anki

Run **Export cards to Anki**. Select decks and choose an Anki package (`.apkg`) or text file. Exports go to `Flashcards/Exports` by default. To move your own progress, select **Include review progress** for an Anki package. This includes private answer history. Leave it off when sharing. Text exports contain no schedules. The dialog reports cards it skips because Anki cannot represent them.

Image-occlusion masks export as basic cards with the question and image on the front and the mask answer on the back.

## Personal progress

Back up both collections before migrating. Import supports compatible `.apkg` and `.colpkg` files. Export with progress uses `.apkg`. Check the preview and summary before relying on transferred progress. Basic, reversed and numbered cloze cards in new or review state can carry compatible information. Unsupported or ambiguous mappings, temporary learning states and manual log entries can lose progress. FSRS-7's two traces cannot be preserved in this format. Try a small package first and compare the next due date, flags, suspension and review counts. A temporary history write failure triggers one retry for the affected month. If the import still reports incomplete history, restore your pre-import backup before trying again. Earlier writes stay on disk, and repeating the import would skip cards that were already added.

This is a one-time transfer. [Sync with Anki](anki-sync.md) is a separate feature.
