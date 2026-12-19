# Statistics and exams

## Statistics

Open **Statistics** to view activity, review count and time, retention, future due cards, card states, intervals, stability, difficulty, retrievability, answer buttons, and weak areas. Choose a deck and time range to narrow the view. Statistics fill in from your review log and can be refreshed.

Weak areas rank decks by recent retention against your target. A deck appears after ten review answers in the last 30 days.

![Statistics](../media/screenshots/statistics-desktop-light.png)

## Exams

On typed and multiple-choice questions you can mark **Sure** or **Unsure**. [Smart study](smart-study.md) uses this optional confidence separately from the score. Use **Transfer an unfinished exam** to copy a draft to another device with the same cards. Keep the transfer file private.

Run **Take an exam** from the command palette, dashboard, or desktop sidebar. Choose decks, question count, an optional time limit, and either multiple-choice only or all eligible cards. With **All cards**, a card with a short plain answer is typed and any other card is one you mark yourself after looking at the answer. An image occlusion card is typed too when the label of its mask is short plain text. Cloze and suspended cards are excluded. An exam never changes a flashcard schedule.

To test yourself on particular notes, switch **Cards from** to **Notes** and use **Add note**, which searches the notes that have cards to ask; each chosen note shows how many questions it can give. A note with nothing to ask says so. **Take an exam from this note**, in the command palette or a note's file menu, opens the setup with that note chosen. Retake, the setup that starts from your last exam, and a resumed exam keep the notes. A note renamed, deleted or left with nothing to ask is named and left out; with none left, the setup stays on **Notes** until you add one.

The included presets are **Quick check** (20 questions, no limit) and **CIA simulation** (125 questions, 150 minutes). You can flag questions, use the question map, and resume an unfinished exam on the device that started it, even when no cards are left to make a new exam from. Results show the score, pass-mark comparison, deck scores (note scores for an exam from several notes), answers, and **Study the ones I missed**. The default pass mark is 75%.

The exam shows one question at a time, with "12 / 125" and the time left at the top. The time turns orange under five minutes, and the exam is submitted when it reaches zero. Flag a question to come back to it. The question map, beside the question on a desktop and a sheet from the bottom on a phone, shows what is answered and what is flagged, and jumps to any question. Press 1 to 9 to choose an option, the left and right arrows to move, F to flag and Enter to go on; the keys are read by where they are on the keyboard, so they work on an Arabic or an AZERTY layout, and they only work while the exam is the pane you are in. **Submit** asks first, and says how many questions are unanswered or flagged.

Your progress is saved as you go: after every answer, flag and move, and when you pause typing, and only when something changed. If you close the tab, or quit Obsidian, the exam is still there. Obsidian offers to **Resume exam** when it starts, and **Exams** lists it first, even when no cards are left to make a new exam from. A timed exam keeps its deadline: time passes while it is closed, as in a real exam, and one that ran out is submitted as you left it. **Discard** (two presses) or **Leave** in the exam throws it away. To resume elsewhere, use **Transfer an unfinished exam** with a private synced vault and matching cards. The transfer file contains your answers in plain text. See [Smart study](smart-study.md#work-across-devices).

The results show your score against the pass mark, the time taken, the score of each deck (of each note, for an exam from several notes), and every question with your answer, the right one and the explanation. The pass mark is 75% until you change it in the settings. The CIA reports a scaled score, so this is a practice target, not the official pass mark. **Study the ones I missed** starts a review of exactly those cards, and a question left unanswered counts as missed.

Each exam is saved as one plain file in `Flashcard Studio/Exams/`, for example `2026-09-30 1405 exam.md`: a summary table, and one JSON line for each question. The setup lists your last five exams and starts from the last one, so a retake is one press of **Start exam**.

With AI set up for card generation and **All cards** chosen, the setup offers **AI checks typed answers**. On submit, each typed answer that does not match exactly gets the same check as **Check meaning with AI**: only the question, the expected answer and the typed answer are sent. An answer with the same meaning counts as right; a different meaning, an undecided check, a failure or a check over 10 seconds leaves it wrong. **Show results now** stops waiting; an answer then says whether it was not sent, or sent with no verdict back yet. The progress shows while it checks. The label of an image occlusion card is never sent. The results and the exam file show the AI's verdict and reason for each checked answer. If the AI provider is changed after the exam starts, nothing is sent and every typed answer keeps its exact mark, and a retake has the option on only while the same provider is set up. Nothing is sent with the option off.

![Exam results](../media/screenshots/exam-results-light-desktop.png)
