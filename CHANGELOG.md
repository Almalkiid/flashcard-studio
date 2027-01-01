# Changelog

All notable changes to Flashcard Studio are listed here. Versions follow [semantic versioning](https://semver.org).

## [Unreleased]

### Fixed

- On a phone, the field for a typed answer or a cloze blank, the **Reveal answer** button and the rating buttons stay in view while the keyboard is open. On Android the card could shrink to a thin strip when the review was in a tab. ([#111](https://github.com/Almalkiid/flashcard-studio/issues/111))
- After you type an answer on a long card, the card scrolls to the result instead of going back to the top. ([#111](https://github.com/Almalkiid/flashcard-studio/issues/111))

## [0.33.0]

### Added

- **Tap to reveal** in the Studying settings: turn it off so that a tap or click on the card no longer shows the answer. The **Reveal answer** button and the keys still do. It stays on unless you change it. ([#106](https://github.com/Almalkiid/flashcard-studio/issues/106))

### Changed

- The README and the switching guide now compare with Spaced Repetition 1.16.0, and say what does not carry over between the two plugins. ([#103](https://github.com/Almalkiid/flashcard-studio/pull/103))

### Fixed

- Cards suspended in Spaced Repetition 1.16.0 stay suspended here, and keep that plugin's mark when they are saved. If you already switched, some cards may leave your reviews: run **Show suspended cards** to find them. Update every device before you unsuspend cards. ([#105](https://github.com/Almalkiid/flashcard-studio/pull/105))

## [0.32.1]

### Fixed

- **Check meaning with AI**, and **AI checks typed answers** in exams, now explain the verdict in the language Obsidian is set to. ([#101](https://github.com/Almalkiid/flashcard-studio/pull/101))

## [0.32.0]

### Added

- **Generate cards with AI** can try to cover the whole text, with up to 50 cards, instead of a set number. This is a best effort, so check the cards against a long note. ([#99](https://github.com/Almalkiid/flashcard-studio/pull/99))
- Choose the language AI-made cards are written in: any of the plugin's 15 languages, or another one you name. ([#99](https://github.com/Almalkiid/flashcard-studio/pull/99))
- Switch between the selected text and the whole note in the Generate cards window. ([#99](https://github.com/Almalkiid/flashcard-studio/pull/99))

### Changed

- The preview says when a reply was cut off for any reason, and how many cards were left out because they could not be read. ([#99](https://github.com/Almalkiid/flashcard-studio/pull/99))
- DeepSeek answers without its thinking step when it makes cards, so the reply limit is kept for the cards. ([#99](https://github.com/Almalkiid/flashcard-studio/pull/99))
- The privacy text now says that the note's title is sent along with its text. ([#99](https://github.com/Almalkiid/flashcard-studio/pull/99))

### Fixed

- A multiple-choice option that holds only a hidden comment is no longer accepted from the AI. ([#99](https://github.com/Almalkiid/flashcard-studio/pull/99))

## [0.31.0]

### Added

- When **Generate cards with AI** puts the cards in a new note, that note now links back to its source in a `source` property, so the source note's backlinks list it. ([#95](https://github.com/Almalkiid/flashcard-studio/pull/95))

### Fixed

- The Smart study window now has the same look as the rest of the Studio. ([#93](https://github.com/Almalkiid/flashcard-studio/pull/93))
- Clearer Italian wording on the settings tab. Thanks to [@fily1212](https://github.com/fily1212). ([#94](https://github.com/Almalkiid/flashcard-studio/pull/94))

## [0.30.0]

### Added

- The settings tab in all 15 languages. Corrections from native speakers are welcome.
- [Smart study](docs/docs/smart-study.md) plans reviews from a time budget, optional exam date and concept evidence. It includes confidence checks, prerequisites, local Studio backup reading and card repair.
- Optional FSRS-7 recall calibration, typed numeric answers, a tutor for revealed cards and card generation from selected PDF pages.
- Optional personal progress in Anki packages, plain-text deck packs and explicit transfer of unfinished exams.

### Fixed

- Preserve supported inline and matrix math clozes through Anki package conversion, including spacing after edits and math inside lists and callouts.
- Check for duplicate cards during import and verify timed-out writes before saving Anki review history. Keep literal card dividers from changing the question or its direction.
- Keep FSRS-7 recall calibration separate from the stability saved for FSRS-6.
- Keep siblings hidden when reopening Smart study, allow due learning steps to return and count copies of the same exam prompt once per concept.
- Stop shared deck imports when the vault would ignore the new note.
- Resume unfinished Anki review history after closing the app during import. The preview flags the interrupted import before restoring missing answers.
- Count identical multiple-choice questions once per topic across local exams and Test Prep Studio backups when checking delayed recall.
- Verify questions, schedules and card IDs before resuming an interrupted import. Check the final deck note after saving history and keep cloze cards readable if a later deck fails.
- Keep sibling cards hidden for the correct day when a study session crosses the daily reset.
- Changing the Anki sync settings, or turning the plugin off and on, while a sync was running could start a second sync alongside it and add a card to Anki twice. Syncs now always run one at a time, also while the open Anki profile is being linked.
- Turning the Anki sync off no longer makes one more sync when one was waiting.

## [0.29.0]

### Added

- Thirteen more languages: Arabic, Chinese (Simplified and Traditional), French, German, Indonesian, Japanese, Korean, Portuguese, Russian, Spanish, Turkish and Vietnamese. The plugin follows Obsidian's language when it is set to one of them. The settings tab is still mostly in English. Corrections from native speakers are welcome.
- In Arabic the screens run from right to left, and so do the arrow keys in an exam and in the deck list.

## [0.28.0]

### Added

- Italian translation: the plugin follows Obsidian's language when it is set to Italian. The settings tab is still mostly in English.

### Fixed

- The empty note review queue names your review tags instead of showing `${tags}`.
- Sync with Anki no longer writes wrong due dates while a custom study session is open in Anki. Dates it got wrong before are corrected on the next sync.
- A card you turn into another type (such as basic to cloze) no longer counts as synced while Anki keeps the old card. It waits in the sync panel with **Change type in Anki**, and nothing is overwritten meanwhile.
- Cards made in Anki are no longer rewritten there by the next sync when nobody edited them.
- Cloze cards made in Anki can be read in Obsidian with the default settings, and a card whose hidden line is still in its note is never listed as deleted.

## [0.27.1]

### Fixed

- Sync with Anki no longer pulls a card out of a filtered deck (such as a custom study session) when another card of the same note is moved; the other card still goes back.

## [0.27.0]

### Added

- Two-way sync with Anki desktop through the AnkiConnect add-on, for the decks you tick (desktop app only). Cards, edits, answers, suspend and flags reach the other side on their own; conflicts and deletions wait for your choice in the sync panel. See the [Sync with Anki](docs/docs/anki-sync.md) guide.

### Fixed

- Sending many cards to Anki is much faster.
- Anki import and sync now agree on which note is a deck's. Nothing is guessed: a note that can't be placed waits under **Fix by hand**, in the sync panel or the import result, until you choose.
- Anki import never adds a card that is already anywhere in your vault, and holds a deck it can't place instead of adding to the wrong note.
- A card in a note of several decks is no longer linked to an Anki card only because the text matches; it's listed so you can link it.
- Sync with Anki no longer moves the cards of a whole note without asking; you see the cards first, and can leave them where they are.
- Sync with Anki leaves a card alone while it sits in a filtered deck (such as a custom study session): it is no longer moved back or listed as moved.
- Undo can be tried again after the note could not be saved (after three failed tries that answer is skipped, so older answers can still be undone), and a failed undo no longer leaves the card's schedule, review log and daily limit out of step with the note.
- An edit that could not be saved is undone in full, so the next answer no longer saves it.
- Sync with Anki no longer overwrites a note you edited in Anki while a sync was running; the edit is picked up on the next pass.
- An answer Anki refuses (for example a suspended card) is kept and sent on a later sync, not lost.
- An Anki note that has the same question as one of your cards but a different answer is no longer linked on its own; the card is listed under **Fix by hand**.
- Cards that share one Anki id take no part in answer, schedule, suspend or flag sync.
- A card you reset to new in Anki becomes new in your note too.
- Sync with Anki keeps the answers and the reset record of a card whose deck you untick for a while, and sends answers in the order they were given.
- Sync with Anki no longer overwrites a note edited in Anki while pictures were being prepared, and code blocks keep their indentation and underscores when a card is compared.
- Answers given while two cards shared one id are no longer sent to either card; the sync result says how many.
- An answer that could not be saved no longer changes the card: it stays on screen with a notice, and you can answer again.
- **Delete scheduling data** no longer touches code blocks, inline code or frontmatter values other than the tags.
- Anki import keeps decks whose names make the same file name in separate notes, and no longer reuses a deck tag that a note in your vault already has.
- An imported Anki deck no longer merges into a hand-made deck with the same tag; it gets its own tag, for example `#flashcards/Spanish-2`.
- Anki import writes cards with your end marker or region markers, so they read back as the same cards.
- Anki import no longer turns `::` inside a fenced code block into a character reference.
- Cards added by AI go outside nested code blocks, and no longer join a multi-line card at the end of the note when an end marker is set.
- An API key echoed in an error from an AI provider is hidden even when the message is long.
- The recall shown in card info and the statistics follows your custom FSRS weights.
- Today's review count includes answers from a device in another time zone near the turn of the month.
- Closing a Studio tab while a session is loading no longer opens a session in the closed tab.

## [0.26.0]

### Added

- In Live Preview, `<!--SR:...-->` schedule comments are hidden except on the line you are editing. The note does not change, and **Settings → Display → Hide schedule comments while editing** turns it off.
- Deck lists remember which decks you folded or opened, on each device. Changing **Expand decks** makes every deck follow it again.

### Fixed

- The headings shown above a cloze card no longer give away a cloze answer on the question side.

## [0.25.1]

### Fixed

- A code block in a card that holds the colour markup of a math cloze is shown as it is written. Math clozes are now coloured after they are drawn, so only formulas change colour.

## [0.25.0]

### Added

- Themes and CSS snippets can set the cloze colour with `--fs-cloze-color`, and the background of a hidden cloze in the Studio look with `--fs-cloze-background` ([#56](https://github.com/Almalkiid/flashcard-studio/issues/56)). Math clozes follow the same colour. Without a snippet, clozes look as before.
- **Edit** in review on a card with text clozes and an image cloze block opens the text, with an **Edit picture** button for the block ([#55](https://github.com/Almalkiid/flashcard-studio/issues/55)).

### Changed

- New image clozes show the masks a card does not ask, as text clozes do ([#55](https://github.com/Almalkiid/flashcard-studio/issues/55)). Existing blocks keep working as they are; the editor's **Hide the other masks** switch changes them.
- Review cards use the size you give an image cloze or image occlusion in the note, such as `|300` ([#55](https://github.com/Almalkiid/flashcard-studio/issues/55)). Without a size, the picture fills the card as before.

### Fixed

- An image cloze with no question shows no empty "What is hidden?" line ([#55](https://github.com/Almalkiid/flashcard-studio/issues/55)).
- The **Discussions** link in Settings → Help opens the project's Discussions, which are now switched on ([#57](https://github.com/Almalkiid/flashcard-studio/issues/57)).

## [0.24.6]

### Fixed

- A math cloze whose answer holds `&` or `\\`, such as a row of `\begin{cases}` or a matrix, shows its answer instead of a MathJax "Misplaced &" error ([#50](https://github.com/Almalkiid/flashcard-studio/issues/50)). Each cell of the answer is coloured on its own.

## [0.24.5]

### Security

- Updated minimatch, which matches the folders you ignore, to a version without known security problems.

## [0.24.4]

### Changed

- Cleaned up the code that Obsidian's automatic review pointed out. Nothing changes in how the plugin works.

## [0.24.3]

### Fixed

- A resized image occlusion or image cloze block in a note sits on the left, under its image, as Obsidian shows images. Before, a block narrower than the note was centred. Review cards stay centred.

## [0.24.2]

### Fixed

- **Add image cloze** and **Add image occlusion** keep the size of a resized image ([#28](https://github.com/Almalkiid/flashcard-studio/issues/28)). With the cursor on `![[Heart.png|300]]`, the new block shows the picture at 300 pixels instead of full width, so you no longer resize it each time.

## [0.24.1]

### Fixed

- The review window shows one close button again. Obsidian 1.15 added its own close button beside Flashcard Studio's.
- A due date written with a time (such as `2023-09-21-13-25`, from a copy of the Spaced Repetition plugin) keeps its time while that card is not reviewed. Before, a review of another card of the same question rewrote every date without the time.

## [0.24.0]

### Added

- **A removed card keeps its history**, as in Anki. When you delete a cloze or image mask number, its review history stays in the note's schedule comment, and the card picks it up again if you bring the number back.
- **Remove history of removed cards**, a new command like Anki's "Empty Cards". It lists the notes that keep history for removed cards, asks before it removes anything, and leaves notes with more than one schedule comment alone.

### Fixed

- A review save no longer strips the two spaces at the end of a line (a Markdown line break) from a card's lines. Undo keeps them too, and so does a card on its own line with spaces after it.

## [0.23.1]

### Fixed

- **Image cloze** ([#28](https://github.com/Almalkiid/flashcard-studio/issues/28)):
    - A long hint is cut short on its mask. Tap it (or press Enter or Space) to see the whole hint in a bubble at the mask, in light and dark themes; tap again or press Escape to close it. Hints work with a keyboard and a screen reader.
    - A mask without a hint shows `?`, and tapping it reveals the answer as before.
    - **Add image cloze** warns when the card still shows the picture as a plain image, which gives the answer away.
    - Unknown lines in an image cloze block are shown as a problem instead of being removed when the block is edited.
    - The editor's problem line updates while you type a hint.
    - The suspended cards list shows an image cloze card by its question and hints.
    - A schedule comment is no longer written onto a closing `~~~` fence, and a one-line ` ```code``` ` is not read as a block.
    - The guide's example works as written.

## [0.23.0]

### Added

- **Image cloze** ([#28](https://github.com/Almalkiid/flashcard-studio/issues/28)): image masks asked like text clozes. Run **Add image cloze** (a command, and an item in the editor menu on a line with an image).
    - Each mask says on which cards it is asked: card numbers as in Anki (`1`, `1,2`, `0` for always hidden), or overlap letters (`a` asked, `h` hidden, `s` shown). A mask can carry a hint, written on it while it is asked; the answer is the picture under it.
    - Text clozes in the same paragraph share card numbers with the masks: card 1 asks text cloze 1 and every mask with `1`.
    - Each card keeps its schedule by its card number when text clozes or masks are added, moved or removed.
    - Image cloze cards are left out of exams, as text clozes are, and are not exported to Anki yet.
    - **Image occlusion** blocks and **Add image occlusion** are unchanged.
    - Older versions of Flashcard Studio do not support notes with an image cloze block: update every device before you add one.

## [0.22.0]

### Added

- **FSRS-7** ([#27](https://github.com/Almalkiid/flashcard-studio/issues/27)), the newest FSRS model: it remembers each card with a fast and a slow memory trace, and counts the hours between same-day reviews. Choose it in **Settings → Scheduling → FSRS version**.
    - **New installs** start on FSRS-7. **Existing vaults stay on FSRS-6** until you switch; nothing changes for them otherwise.
    - After you switch, new and reset cards use FSRS-7. A card you already study moves to FSRS-7 at its next answer when its whole review history is in the review log (its memory is rebuilt from that history, as Anki does); a card without it stays on FSRS-6. Every card keeps its due date.
    - FSRS-7 uses its default parameters for now. Custom parameters and **Optimize parameters** apply to FSRS-6.
    - A card answered with FSRS-7 can still be reviewed by an older Flashcard Studio on another device; it then counts as an FSRS-6 card again.

### Changed

- FSRS-6 is locked to the scheduling it has always had, with tests that fail if any library update would move a due date.

## [0.21.1]

### Fixed

- **Show suspended cards** on a phone: the search box and the deck filter each take the full width, and a card's question shows in full above its buttons instead of being cut off after a few words.

## [0.21.0]

### Added

- **Show suspended cards** (command palette) lists every suspended card in the vault, so a card suspended by accident can be found again. Search the cards and their notes, pick a deck, then **Unsuspend** a card, **Open note** to go to it, or **Unsuspend all** the cards shown, after a confirmation. Only the suspended flag is taken out of the note; nothing else in it changes.

## [0.20.0]

### Added

- **DeepSeek**, **Mistral**, **xAI (Grok)** and **OpenRouter** are AI providers you pick by name in **Settings → AI cards**. Enter your key and a model name; there is no server address to look up. OpenRouter reaches many providers' models with one key.

## [0.19.0]

### Added

- Image occlusion previews in a note also take Obsidian's other image sizes: a box, `image: [[Heart.png|300x200]]`, which the picture fits in with its proportions, and the Markdown form `image: ![|240](Heart.png)` or `![|300x200](Heart.png)`. The masks stay on the picture, and review cards keep their usual size. ([#18](https://github.com/Almalkiid/flashcard-studio/issues/18))

## [0.18.0]

### Added

- **Gemini** is an AI provider for making cards and checking typed answers. Pick it in **Settings → AI cards**, enter a model name such as `gemini-3.8-flash`, and select your Google AI Studio key. Thanks to [@PseudoBlessings](https://github.com/PseudoBlessings). ([#19](https://github.com/Almalkiid/flashcard-studio/pull/19))

### Fixed

- Footnotes in cards show as footnotes, with their text under the card, when the footnote is defined elsewhere in the note. Before, `amigo[^1]` read as "amigo1". ([#21](https://github.com/Almalkiid/flashcard-studio/issues/21))
- In the Studio look, card text uses your theme's text font and weights, as notes do, so bold words stand out and themes and CSS snippets reach the card. ([#20](https://github.com/Almalkiid/flashcard-studio/issues/20))

## [0.17.0]

### Added

- Set the width of an image occlusion preview in a note with `image: [[Heart.png|240]]`. The image and its masks scale together in Live Preview and Reading view. Review cards keep their usual size. ([#16](https://github.com/Almalkiid/flashcard-studio/issues/16))

## [0.16.1]

### Fixed

- With Vim Motions' **Vim in text areas** on, Ctrl/Cmd+Enter saves the card editor again, and a save made right after typing keeps the last letters typed. Vim Motions puts its own editor over the editor's text boxes, keeps Ctrl/Cmd+Enter to itself, and copies its text back only after a short pause. ([#10](https://github.com/Almalkiid/flashcard-studio/issues/10))

## [0.16.0]

### Added

- **Save the card being edited** is a command you can give a hotkey of your own in Obsidian's **Settings → Hotkeys**. That hotkey saves the card editor alongside Ctrl/Cmd+Enter, for when another plugin, such as a Vim plugin, takes Ctrl/Cmd+Enter. ([#10](https://github.com/Almalkiid/flashcard-studio/issues/10))

## [0.15.0]

### Added

- On a computer, **E** opens the editor for the card you are reviewing, on the question or the answer side. Ctrl/Cmd+Enter saves and Escape discards, as before. With **Custom hotkeys** on, **Edit this card** is a command you can give a hotkey of your own. ([#10](https://github.com/Almalkiid/flashcard-studio/issues/10))

## [0.14.2]

### Changed

- In the Studio look, a cloze card reads the same before and after its answer shows: the same size and place, left-aligned (right-aligned for right-to-left text), without the **Answer** label, so only the hidden words change. Ordinary cards keep their large centred question and the label. ([#11](https://github.com/Almalkiid/flashcard-studio/issues/11))
- The Studio screens take their page, card and inset backgrounds from your Obsidian theme, in light and dark, and the glow behind the review screen is gone. The accent and the rating colours stay the Studio's own. ([#11](https://github.com/Almalkiid/flashcard-studio/issues/11))

## [0.14.1]

### Fixed

- With **AI checks typed answers**, an exam sends its typed answers only to the AI provider it started with. If another provider is set up before you submit, nothing is sent and every typed answer keeps its exact mark, with the reason in the results. An OpenAI-compatible server at another address is another provider, and so is `http://` instead of `https://` on the same host. The checks of one submit all go to the provider they started with, even if the settings change while they run. An exam started in 0.14.0 with AI checks did not keep its provider, so if you submit it after updating, its typed answers are not sent.
- Retake, the last exam's setup and **Take an exam from this note** turn **AI checks typed answers** on only when the AI provider of the last exam is still the one set up.
- A retake of an exam from notes stays on **Notes** when some or all of its notes were renamed, deleted or have nothing left to ask. The notes that are gone are named, and with none left **Start exam** waits for you to add a note instead of taking every deck.
- The exam setup lists your unfinished exams even when there are no cards left to make a new exam from.
- When AI checks stop (**Show results now**, the time limit, or failures in a row), an answer sent with no verdict back says so, and one never sent says it was not sent, instead of both saying the checks stopped before it.

## [0.14.0]

### Added

- **Take an exam from chosen notes.** The exam setup can take its cards from **Notes** instead of decks, with **Add note** to search the notes that have cards to ask. **Take an exam from this note**, in the command palette and in a note's file menu, opens the setup with that note chosen. Retake, the last exam's setup and a resumed exam keep the notes. ([#6](https://github.com/Almalkiid/flashcard-studio/issues/6))
- **AI checks typed answers in exams.** When AI is set up for card generation, the exam setup offers to check typed answers that do not match exactly with the same meaning check as **Check meaning with AI**, when you submit. One with the same meaning counts as right; the results and the exam's file show the AI's verdict and reason for each answer it checked. Only the question, the expected answer and your typed answer are sent, and nothing is sent unless you turn it on. ([#6](https://github.com/Almalkiid/flashcard-studio/issues/6))

### Fixed

**Studying and scheduling**

- Daily limits count from your start of day, not from midnight. With a 04:00 start, cards studied at 01:00 no longer use up the next day's limit. The reminders and custom study's "forgotten in the last days" count the same way.
- With SM-2, a new card answered Again no longer uses a review from the daily review limit, and is no longer dropped from the session when the review limit is reached. With the "Any card from any deck" order it now comes back before the session ends.
- Undo with "Bury sibling cards" on puts the siblings back in the session.
- FSRS load balancing keeps Hard before Good and Good before Easy; they could get the same day.
- The FSRS optimizer leaves out cards whose history does not start with their first answer, such as cards carried over from the Spaced Repetition plugin. They made the first intervals of new cards far too long.
- Settings that sync in from another device while Obsidian starts are applied. A synced settings change no longer makes new SM-2 cards ignore the ease of their note.

**Review screen**

- Closing a review while it reloads (after **Review mistakes**, or an undo that reloads) no longer leaves a hidden session that takes the keys of later reviews.
- Starting a session from the waiting screen no longer leaves the new card unanswerable.
- After editing a multiple choice card on its answer side, the answer key and explanation shown are the edited ones.
- Undoing a reset no longer removes another answer from the session's progress and counts.
- The status bar counts a card that is in two decks once.

**Editing cards and notes**

- The edit dialog keeps the indentation of the answer, so code blocks and nested lists survive a save, and **Save** without a change writes nothing.
- The edit dialog no longer saves line breaks that the note would read as another card. It says why instead.
- Saving an image occlusion after an empty card-metadata callout no longer deletes or changes text further down the note.
- With folders as decks, answering a card keeps the tag in front of its question.
- Deleting scheduling data with its tags removes only those tags: deleting `#review` no longer also removes `#reviewed`.

**Settings**

- A cloze pattern the plugin cannot read, such as `{{answer}}`, is refused with a message saying what it needs. One saved before is dropped when the settings load, so the vault scan no longer fails on every start.
- Importing settings from Spaced Repetition keeps its hidden file-menu items, its random card order and its old cloze switches.

**Statistics and exams**

- With a start of day other than midnight, the forecast no longer shows SM-2 cards a day early.
- Closing Statistics while it loads no longer leaves its charts running.
- Closing the FSRS optimizer while it loads no longer freezes Obsidian for the whole optimization.
- The exam setup no longer slows down with every click when there are many decks.
- **Last exam** on the home shows the newest exam when two end in the same minute, and "today" and "yesterday" in the exam lists follow the day, not 24 hours.
- A double click on **Apply** in custom study raises the limit once.

**Import and AI**

- Importing a package with thousands of media files is much faster.
- With the single-line style, a basic note whose front ends with `:` is no longer turned into a reversed pair.
- Anki decks whose names differ only in symbols, such as C, C++ and C#, stay separate decks.
- A note with a cloze number above 500 is skipped instead of freezing the import.
- Long lists of atomic clozes are read quickly again: 2,000 lines took 17 seconds.
- With an end marker and no start marker, generated multi-line and cloze cards are written with the end marker, so they no longer take in the next section of the note.

### Security

- Updated `minimatch` to 11 for [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).

## [0.13.0]

### Added

- **Check meaning with AI** for typed answers ([#4](https://github.com/Almalkiid/flashcard-studio/issues/4)). Turn it on in Settings → Studying, under Type your answers. When a typed answer on a basic or reversed card does not match exactly, the AI provider you set up for card generation checks whether it means the same, and says "AI: same meaning", "AI: different meaning" or "AI could not decide" under the answer. On "same meaning" the suggested button moves to Good. You still choose the rating; the AI never rates for you.
    - Off by default. Nothing is sent unless you turn it on; then only the question, the expected answer and your typed answer are sent.
    - A changed number, a flipped "more than"/"less than", or a "not" on only one side can never count as the same meaning.
    - The answer and the buttons show at once; the check runs beside them and gives up after 10 seconds. Cloze, image occlusion, multiple choice and exams keep the exact check.

## [0.12.2]

### Fixed

- Hovering over a card during review no longer shows a "Flashcard" tooltip that covered the answer buttons, in both the Classic and Studio looks. Screen readers still announce the card as "Flashcard". ([#2](https://github.com/Almalkiid/flashcard-studio/issues/2))

## [0.12.1]

### Fixed

- Updated the bundled `brace-expansion` library (through `minimatch`) to a version without the published advisory. Build and test tools were updated too.
- The stylesheet follows Obsidian's plugin review rules: no `!important` and no `:has()` selectors, so themes and CSS snippets can override Flashcard Studio's styles more easily. Nothing looks different.

## [0.12.0]

### Changed

- Flashcard Studio has its own command ids and view names. Custom hotkeys for Flashcard Studio commands need to be bound again once.
- Open Flashcard Studio tabs are reopened after a restart.
- The CSS classes of the plugin start with `fs-` now, not `sr-`. CSS snippets and themes that target the old `sr-*` classes must use the `fs-*` ones.

### Fixed

- Undo restores the note in one step, so an edit made at the same moment is not lost.
- Reading a note no longer rewrites it to delete schedule segments it has too many of; they stay in the note.
- Settings changed on disk by a sync service are applied without a restart.
- Removing a card from a question with several cards says that the whole question goes, and a note that changed in the meantime is reported instead of silently losing the card.
- Asking for the decks while a scan runs gives the state after the request, so a note written during the scan is not missed.
- Delete scheduling data only writes notes it changes, and leaves tags in code blocks and inside words alone.
- Moving schedules into callouts leaves code blocks, tables and lists intact and says how many it left.
- Postpone moves only the cards it counted.
- A warning when an OpenAI-compatible server is reached over plain http://.

## [0.11.2] - 2026-10-10

### Fixed

- The 0.11.1 fix gave a card the schedule of another card when both asked the same answer with the same hint: one inside math, which 0.11 no longer makes a card for, and one outside (`$==a==$ and ==a==`), or a `\cloze{a}` with the same answer as a highlight in another formula. The two are now told apart by where they are in the note, so each card gets its own schedule back. A note that 0.11.0 or 0.11.1 has already saved keeps the schedules it was saved with: restore it with File recovery, or from a backup, to get the old ones back.

## [0.11.1] - 2026-10-10

### Fixed

- A note reviewed before 0.11 with **Clozes in LaTeX math** on, with a cloze pattern inside math (`$==a==$ and ==b==`, or the `{{a}}` of `$\frac{{a}}{b}$`), keeps each schedule with its card. 0.11 no longer makes a card for the cloze inside math, and schedules are matched to cards by position, so the card after it took its schedule. Each card now gets its own schedule and card information back, and only the schedule of the card that is gone is dropped.
- On a phone, a review that is closed and opened again at once stays a review, so card info and the other review commands work. The window that closed slides away first, and when it finished it ended the new review.

## [0.11.0] - 2026-10-10

### Added

Clozes in LaTeX math (`\cloze`, with **Clozes in LaTeX math** on), as asked in [#2](https://github.com/Almalkiid/flashcard-studio/issues/2):

- Sequence numbers and overlapping, as for the other clozes: `\cloze[2]{answer}{hint}` asks the deletions with the same number on one card, and `\cloze[ash]{answer}{hint}` asks, hides or shows the deletion on each card. Sequence numbers are shared with the other cloze syntaxes, so `\cloze[1]{mc^2}{}` and `==1;;1905==` are asked on the same card.
- The hint is optional: `\cloze{answer}` works, in reviews and when reading a note (`$\cloze{a} + b$` shows `a + b`).

### Changed

- With **Clozes in LaTeX math** on, braces inside `$...$` and `$$...$$` belong to LaTeX: cloze patterns are not looked for there, so `\frac{{a}}{b}` or `{{n} \choose {k}}` stay formulas instead of becoming clozes. Inside math, `\cloze` is the only cloze. A `==highlight==` inside math is not a cloze any more either. With the setting off, nothing changes.
- A `\cloze` and the other clozes of a card are expanded together, with one set of rules. A card that has only unnumbered clozes keeps its cards in the same order (the other clozes first, then the math ones), so their schedules stay with them. An unnumbered `\cloze` in a card with sequence numbers is shown as its answer, as an unnumbered `==highlight==` is.

### Fixed

- The colour of a math cloze stays on it: in `$6=\cloze{1}{?} + \cloze{2}{?} + \cloze{3}{?}$` the `+ 3` is no longer coloured when the second deletion is asked.
- A math cloze shown as its answer no longer runs into the command before it: `\le\cloze{c_0}{}` shows `\le c_0`, not the undefined `\lec_0`.

## [0.10.0] - 2026-09-30

Requires Obsidian 1.11.4 or later. That version added the secret storage that keeps the API key of your AI provider out of the plugin's settings file.

### Added

**A desktop interface**

- On a computer the Studio opens as a full tab with a sidebar, and a pane at least 900 px wide draws the desktop layout. The sidebar has **Home**, **Study** (with the number of cards due), **Exams**, **Browse cards**, **Statistics** and **Create with AI**, the deck tree with the cards due and the total of each deck (click a deck to study it), and **Settings**.
- A dashboard home: a greeting with the number of cards due and about how long they take, **Take an exam** and **Study all**, the daily goal, the streak, the cards learned and the retention, the deck that needs focus, your last exam with **Retake**, a table of decks with their retention against your target, the activity heatmap and the next seven days.
- A study screen that shrinks the sidebar to an icon rail. The card is up to 780 px wide, with the rating tiles and their keys under it, and a side panel with **This card** (state, last seen, stability, recall now, lapses, your last five answers), **This session** (your answers, the time, the cards left) and **Keys**. A session keeps its screen when you switch tabs or resize the window.
- **Desktop layout** in the settings (**UI preferences**, on by default) turns it on and off. On a computer, with the Studio look, it always opens the Studio as a tab with the desktop interface, whatever **Open in new tab** says, and it never changes the phone. Turn it off for the window (or the tab) with the layout of the phone. A pane narrower than 900 px, the Classic look and the phone keep the layout they had.

**Study**

- Multiple choice cards. A card whose answer is a task list with at least two items and at least one checked shows its options as tiles. Choosing one shows the answer with the right and wrong options marked and the explanation, and suggests a rating. Several right answers take a selection and a Check button. The number keys 1 to 9 choose. No new syntax, and the original plugin reads such a card as an ordinary one.
- Typed answers. With **Type the answer** on, or for one session from the card menu, a card with a short plain answer shows a field, compares your answer letter by letter and suggests Good or Again. Cloze blanks become fields too. Case, spacing and a final full stop do not count; accents can be ignored. Image occlusion cards ask for the label of the mask, when it is short plain text.
- The rating that an answer suggests is outlined on the answer tiles.
- Read aloud with the device's voices: a speaker button and the R key, optional reading of the question or the answer when it shows, a voice and a speed.
- Exams. **Take an exam** (a command, a button on the home screen, **Exams** in the desktop sidebar) sets up an exam from the decks you choose: how many questions, a time limit, multiple choice cards only or all cards (short answers typed, others marked by you), with presets for a Quick check (20 questions) and a CIA simulation (125 questions, 150 minutes). The exam has a question map, flags, a countdown that submits at zero, and the keys 1 to 9, the arrows, F and Enter (read by place, so they work on an Arabic or an AZERTY layout). Image occlusion cards are asked too, typed when their label is short plain text. The results show the score against a pass mark (75% by default, in **Settings, Exams**), the score of each deck and every question with the right answer and the explanation. **Study the ones I missed** reviews exactly those cards. Exams never change a schedule, and each one is saved as a plain file in `Flashcard Studio/Exams/`.
- An exam in progress is saved as you go, in a small file of its own in the plugin's folder, one for each exam and device, and only when something changed. Close the tab or quit Obsidian and **Resume exam** is offered when Obsidian starts and in **Exams**; a timed exam keeps its deadline. The file is named after the device that started the exam, and only that device offers it, so it never touches your settings; a synced vault copies it to your other devices, which ignore it.

**AI cards**

- **Generate cards with AI** (a command, the editor menu, and **Create with AI** in the desktop sidebar, which asks for a note first) writes flashcards from a note or a selection with your own provider: Anthropic, OpenAI, or any OpenAI-compatible server such as Ollama, LM Studio or OpenRouter. Choose how many cards, which kinds (basic, reversed, cloze, multiple choice), extra instructions and where they go, look them over, untick or edit the ones you do not want, and add the rest. The plugin writes the cards in your notes' own syntax and reads each one back with its own parser before adding it.
- The API key is kept in Obsidian's secret storage, never in the plugin's settings. Nothing is sent until you choose **Generate**, and it works on a phone.

**Cards**

- Image occlusion: hide parts of a picture and guess what is under them. **Add image occlusion** (command palette, and the editor menu on an image) opens an editor where you draw rectangles and ellipses with a mouse or a finger, move and resize them, and give each one an answer. The result is a fenced `image-occlusion` block in the note, one card per mask, with one schedule comment after it. Editing the block keeps each mask's schedule with its mask. Hide all or hide one, a picture as wide as the card that scrolls to the mask being asked about, zoom on the back (click, tap or the corner button), and the block in a note shows every answer on its mask with a button to edit it. **Edit card** in the study screen opens the editor with the masks locked. The original Spaced Repetition plugin sees a code block and no card.
- Anki export writes an image occlusion card as one basic note per mask, with the question and the whole picture on the front and the answer on the back. The masks are not drawn there.

### Changed

- Cloze blanks typed into fields (**Convert cloze patterns to input fields**) are checked the way typed answers are: case, extra spaces and punctuation at the end do not count, and the rating that fits is suggested. It is more forgiving than before, never stricter.

## [0.9.0] - 2026-09-29

First preview of Flashcard Studio, reading and writing the same note format as Spaced Repetition 1.15.4.

### Added

**Study**

- The Studio look: a new design for the home screen, the study screen, the statistics, card info and the session summary, in light and dark, on desktop and phone. The original look stays available as Classic.
- A home screen with today's goal, the streak, cards learned and retention, the deck that needs focus, and the decks to continue.
- A study screen with the deck and "4 / 17" at the top, a progress bar coloured by each answer, a star, tap to reveal, and answer tiles that show the next interval.
- Review mistakes: at the end of a session, study again exactly the cards answered Again.
- Undo last answer (toast, menu, Ctrl/Cmd+Z or U), including after a deck is finished.
- Suspend, bury until tomorrow and seven flag colours, with Anki's shortcuts. Leech detection with a configurable threshold and action.
- Anki's answer keys (1 Again, 2 Hard, 3 Good, 4 Easy) for new installs.
- Custom study: forgotten cards, review ahead, preview new cards, and cards by deck, state, flag or leech mark.
- A welcome guide and a sample deck on first run.

**Scheduling**

- FSRS for new installs, with learning and relearning steps, fuzz, and Anki's learn ahead limit.
- An FSRS optimizer that fits the parameters to your own review history, checked against the reference implementation.
- Anki-style daily limits for new cards and reviews, shared across devices.
- Postponing cards.

**History and statistics**

- Review history: every answer is recorded in `Flashcard Studio/Review log/`, one file per device per month, so syncing never conflicts. Log files render as a table.
- Stable card ids, stored in the existing schedule comment and ignored by the original plugin.
- Statistics for any deck and time range: today, streak, a calendar heatmap, reviews per day, true retention, study time, card maturity, forecast, intervals, stability, difficulty, retrievability, answer buttons, the hours you study, and weak areas.
- Card info with the full review history of a card, and a summary at the end of each session.

**Cards and Anki**

- Callout cards, card regions between a start and an end marker (with blank lines, tables and several paragraphs), clozes that are only their line, and `\cloze{answer}{hint}` in LaTeX math.
- Import Anki packages (`.apkg`) and text files with their media and decks. Export all decks or one deck to an Anki package or a text file.
- Import settings from Spaced Repetition.
- Commands: undo, suspend, bury, and unsuspend or unbury the cards in a note.

### Fixed

- Obsidian languages without a translation no longer stop the plugin from loading (#1644).
- A day boundary such as 03:00 is applied (#1423).
- The note review queue command no longer opens an empty pane (#1212).
- Dates written into notes stay in Latin digits whatever the Obsidian language.
- "Again" on a new card brings it back in the same session (#1568).
- Cards after HTML comments, and multi-line answers containing `::`, are no longer lost.
- Short-term FSRS steps come back during a session.
- FSRS settings apply without a reload, and sibling placeholders use the FSRS format.
- Faster parsing with `cachedRead`. A duplicate setting is removed. The review modal no longer shows two close buttons.
- Reviews no longer open with no decks after a note changed, and `$$` in a cloze answer is kept.
- Resetting settings no longer changes the defaults; frontmatter without tags no longer breaks card tag removal; resizing the review window no longer rewrites `data.json` on every frame.
