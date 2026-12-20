# Reviewing cards

Start **Review the flashcards that are due** from the command palette, or click the ribbon icon, choose a deck, then reveal each card and rate its recall. **Again** means you did not remember; **Hard**, **Good**, and **Easy** express increasing confidence. The buttons optionally show their next intervals. After an answer, a toast shows when you will see the card again, with an **Undo** button.

Above each card, **Show where a card comes from** shows the note title and the headings the card sits under. On the question side of a cloze card, a cloze inside those headings shows as `[...]`, so the heading does not give the answer away.

## Keys and buttons

| Input                | Front             | Answer side             | Desktop/tablet notes                                   |
| -------------------- | ----------------- | ----------------------- | ------------------------------------------------------ |
| Space or Enter       | Reveal answer     | Good                    | Does not take over an active text field                |
| 1, 2, 3, 4           | —                 | Again, Hard, Good, Easy | Anki keys, the new-install default                     |
| 1, 2, 3, 0           | —                 | Hard, Good, Easy, Reset | Original keys, if selected                             |
| Cmd/Ctrl+Z or U      | —                 | Undo last answer        | Undo fails if the source note changed after the answer |
| -                    | —                 | Bury until tomorrow     | Current card                                           |
| @                    | —                 | Suspend                 | Current card                                           |
| Cmd/Ctrl+1 through 7 | —                 | Set flag colour         | Red, orange, green, blue, pink, turquoise, purple      |
| S                    | —                 | Skip                    | Leaves the card unscheduled                            |
| E                    | Edit the card     | Edit the card           | Desktop only; Cmd/Ctrl+Enter saves, Escape discards    |
| R                    | Read visible side | Read visible side       | Only where speech is available                         |

The number keys follow **Answer keys** in the settings. **Anki** (1 Again, 2 Hard, 3 Good, 4 Easy) is the default for new installs. **Original** (1 Hard, 2 Good, 3 Easy, 0 Reset the card) is the layout of the Spaced Repetition plugin, and existing installs keep it until you change the setting.

If another plugin takes Cmd/Ctrl+Enter (a Vim plugin, for example), give **Save the card being edited** a hotkey of your own in Obsidian’s **Settings → Hotkeys**. It works inside the editor, alongside Cmd/Ctrl+Enter.

The card menu exposes the same management actions on phone. It also offers **Edit card**, card information, and a session-only typed-answer switch.

## Undo, bury, suspend, and flags

Undo restores the previous schedule and review-log state when the source note has not changed. Bury hides a card only until the next configured study day. Suspend removes it from normal review until you unsuspend it. Flags are colour markers for finding cards in custom study. A leech can be marked or automatically suspended; see [Scheduling](scheduling.md#leeches).

## Typed answers and read aloud

With **Type your answers** on, an eligible answer is one plain line of at most 120 characters, with no image, code, math, table, or list. Press Enter to check. Case, extra spaces, and one final full stop do not matter; accents do unless **Ignore accents** is enabled. Turn it on in the settings, or use **Type answers** in the card menu for one session. A field shows under the question. You see what you typed with each wrong letter marked, and the expected answer below it with the letters you left out marked. **Good** is suggested for an exact answer and **Again** otherwise.

Cloze cards get a field in place of each blank, and the same rules mark them right or wrong. That part follows the setting; the card menu switch does not change it. Multiple-choice cards use their own controls.

An image occlusion card asks for the label of the mask it is about, when that label is short plain text. The picture with the outlined mask is the answer, and what you typed is checked under it.

The speaker button or `R` reads the side in view using device voices, offline. Code, images, and math are skipped; a cloze blank is spoken as “blank”. A multiple-choice card reads its options, and after you answer, the right one and the explanation. Automatic question/answer speech, voice, and speed are in Settings. Where a device cannot speak, the button and the settings are not shown.

## Studio, Classic, desktop, and phone

Studio is the default. On desktop, **Desktop layout** opens a tab with a sidebar, dashboard, and card/session panels. Classic retains the simpler look. A narrow pane and phone use the mobile layout. A session is retained when you change tab or resize; on phone, actions live in the card menu.

### The desktop interface

On a computer, Flashcard Studio opens as a full tab with a sidebar, in place of a window over your notes.

- The **sidebar** has Home, Study (with the number of cards due), Exams, Browse cards, Statistics and Create with AI, then your decks with the cards due and the total of each, and Settings. Click a deck to study it; decks with subdecks open and close.
- The **home** is a dashboard: a greeting with the number of cards due and about how long they take, **Take an exam** and **Study all**, your daily goal, the streak, the cards learned and the retention, the deck that needs focus, your last exam with **Retake**, your decks with their retention against your target, your activity over the last six months and the next seven days.
- While you **study**, the sidebar shrinks to a strip of icons so that the card gets the room. The card is up to 780 px wide, with the rating tiles and their keys under it, and the rating that the answer suggests is outlined. The panel on the right shows **This card** (its state, when you last saw it, its stability, how well you would recall it now, its lapses and your last five answers), **This session** (your answers, the time and the cards left) and the **Keys**.
- Clicking or pressing an item of the sidebar leaves the keyboard to the screen it opens, so Space shows the answer of the card in front of you.
- A pane narrower than 900 px, for example a split, gets the layout of the phone, and the desktop layout returns when it widens. A study session is never dropped by a change of size or of tab: the switch waits until you are back on the deck list.
- **Desktop layout** in the settings (on by default) turns it off. It is only read on a computer, applies to the Studio look (the Classic look keeps its window), and opens the tab whatever **Open in a tab** says. Turn it off if you prefer a window over your notes, or the layout of the phone in a tab. The phone always has its own screens.

## Session end

When the queue finishes, the summary shows cards, time, answers, retention, and streak. **Review mistakes** starts a follow-up session for cards missed in the completed session.
