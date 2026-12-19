# Import and export

## Import from Anki

Run **Import Anki deck**. Choose an `.apkg`, `.colpkg`, `.txt`, `.csv`, or `.tsv` file from your vault, a target folder (default `Flashcards/Imported`), and import options. Packages can include media and nested decks. Existing Anki notes are recognised on later imports and are not duplicated.

When you import your own export back into the same vault, Flashcard Studio recognises unchanged cards even if you choose another target folder. Cards created in Obsidian get their export IDs from their deck, type and content. Changing these can give a card a new identity. Skipped cards keep their schedules and review history.

When it can't tell which note is a deck's, it holds that deck and adds nothing to it. You then choose in the result dialog, and import the file again. See [Deck notes that need a choice](anki-sync.md#deck-notes-that-need-a-choice).

Card text, decks, and compatible media are converted to Markdown. Packages default to content only. Turn on **Import review progress** for a preview of compatible schedules and past answers on newly added cards. Existing cards keep their progress. If an Anki cloze requires it, Flashcard Studio adds a compatible cloze pattern.

A line such as `??` in an answer stays visible without changing the card's direction. If a line inside a fenced code block on the front would split the question, the importer skips the card.

## Export to Anki

Run **Export cards to Anki**. Select decks and choose an Anki package (`.apkg`) or text file. Cloze cards inside math are included. Exports go to `Flashcards/Exports` by default. To move your own progress, select **Include review progress** for an Anki package. This includes private answer history. Leave it off when sharing. Text exports contain no schedules. The dialog reports cards it skips because Anki cannot represent them.

Image-occlusion masks export as basic cards with the question and image on the front and the mask answer on the back.

## Personal progress

Back up both collections before migrating. Import supports compatible `.apkg` and `.colpkg` files. Export with progress uses `.apkg`. Check the preview and summary before relying on transferred progress. Basic, reversed and numbered cloze cards in new or review state can carry compatible information. Unsupported or ambiguous mappings, temporary learning states and manual log entries can lose progress. FSRS-7's two traces cannot be preserved in this format. Try a small package first and compare the next due date, flags, suspension and review counts.

### If an import is interrupted

If Obsidian closes during a progress import, choose the same package and settings with **Import review progress** enabled. The preview identifies unfinished history. Confirm to verify saved answers and restore missing ones. The importer saves a temporary comment with the deck, "import not finished, do not delete this line", and removes it after checking the history. Leave that comment in place until the import is finished: without it, the importer cannot tell which answers are missing. Text you add below it is kept. It leaves completed imports alone. Recovery checks the original questions, schedules, card identities and saved answers. If they have changed, keep your backup and resolve the mismatch before retrying. The recovery comment is only present for progress imports started with a version that supports it.

When appending to a note, Flashcard Studio checks again for incoming note and history IDs to catch copies that arrived during the import. If a write times out, it continues saving progress only when the note on disk matches the proposed text exactly.

Flashcard Studio retries the affected month once. If the retry fails, the import stops. When storage confirmed the note write and the note still matches what the importer wrote, Flashcard Studio removes the cards it just added to that note and verifies the result. Earlier decks and saved months remain on disk.

- If the message confirms that the new cards were rolled back, fix the storage error and retry with the same package and settings. The importer recognises the answers it already saved.
- If the message says history may be incomplete, restore your pre-import backup before trying again. The importer could not safely restore the note, and a normal retry would skip cards already added.

This is a one-time transfer. [Sync with Anki](anki-sync.md) is a separate feature.
