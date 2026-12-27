<p align="center">
  <img alt="Flashcard Studio: flashcards that look as good as your notes. Three phone screens: the home screen with the daily goal, a review card and the statistics" src="docs/media/readme/banner.png">
</p>

<h3 align="center">Your notes are already flashcards.</h3>

<p align="center">
  Write cards in plain Markdown, study them on a screen made for focus, and let Anki's FSRS scheduling decide when you see each one again. Desktop and phone, light and dark, inside Obsidian.
</p>

<p align="center">
  <a href="https://community.obsidian.md/plugins/flashcard-studio"><img alt="Install from Obsidian" src="https://img.shields.io/badge/Install-Obsidian%20plugin-7c3aed?style=for-the-badge&logo=obsidian&logoColor=white"></a>
  <a href="https://github.com/Almalkiid/flashcard-studio/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Almalkiid/flashcard-studio?style=for-the-badge&color=3b82f6&label=release"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-22c55e?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="#write-cards-as-you-take-notes">Write</a> ·
  <a href="#study-with-focus">Study</a> ·
  <a href="#practise-like-the-real-exam">Exams</a> ·
  <a href="#study-smarter-not-longer">Smart study</a> ·
  <a href="#your-notes-and-anki-in-sync">Anki</a> ·
  <a href="#switching-from-spaced-repetition">Switching</a> ·
  <a href="docs/docs/index.md">Guide</a>
</p>

<br>

<p align="center">
  <img alt="Eight features: Plain Markdown, cards are lines in your notes. FSRS scheduling, FSRS-7 or FSRS-6 with learning steps, daily limits and undo. Designed for focus, desktop and phone, light and dark. Rich card types, clozes, diagrams, multiple choice and typed answers. Exams and Smart study, timed exams and a plan built around your exam date. Statistics, retention, streaks and what is coming up. Anki sync, two-way with Anki desktop plus import and export. AI when you want it, from your own provider or a local model." src="docs/media/readme/features.png" width="760">
</p>

## Start in a minute

1. **Install** Flashcard Studio from **Settings → Community plugins → Browse**, and enable it.
2. **Write cards** in any note tagged `#flashcards`, like the example below.
3. **Study:** run **Review the flashcards that are due** from the command palette, or click the ribbon icon.

<!-- prettier-ignore -->
```markdown
#flashcards

What does RBC stand for?::Red blood cell
France:::Paris
The ==mitochondria== releases energy for the cell.

Which planet is closest to the Sun?
?
- [ ] Venus
- [x] Mercury
- [ ] Mars
```

That is a basic card, a two-way card, a cloze and a multiple-choice question.

<br>

<p align="center">
  <img alt="Designed to be opened every day: an image occlusion card, a multiple-choice answer with its reason, a typed answer and the session summary on a phone" src="docs/media/readme/designed.png">
</p>

## Write cards as you take notes

**No separate app, no forms. A card is a line in your note.**

<p align="center"><img alt="Typing a card into a note, and the card appearing in its deck" src="docs/media/readme/write.gif" width="820"></p>

- `Question::Answer`, reversed cards, multi-line cards, and clozes from `==highlights==`, `**bold**` or `{{curly braces}}`.
- **Image occlusion** hides the labels of a diagram, a map or an anatomy plate, one card per mask.
- **Multiple choice** from a plain checklist, and answers you type, including numbers with units.
- **Cards written for you** from a note or a PDF, by your own AI provider. You choose which to keep.

<p align="center"><img alt="Drawing masks on a diagram, then reviewing one" src="docs/media/readme/occlusion.gif" width="820"></p>

[Writing cards](docs/docs/writing-cards.md) · [Cloze](docs/docs/cloze.md) · [Image occlusion](docs/docs/image-occlusion.md) · [Multiple choice](docs/docs/multiple-choice.md) · [AI cards](docs/docs/ai-cards.md)

## Study with focus

**One card at a time, and a progress bar that fills with the colour of every answer.**

<p align="center"><img alt="A review on the desktop: revealing an answer, rating it, and the session panel counting the answers" src="docs/media/readme/review.gif" width="820"></p>

- **FSRS-7 or FSRS-6**, Anki's learning steps and learn ahead limit, daily limits and custom study.
- **Full control:** undo, suspend, bury, flags, leeches, and every review of a card in its info screen.
- **Review mistakes** at the end of a session goes over exactly the cards you missed.
- **Read aloud** with your device's voices, and the Anki keys you already know.

[Reviewing](docs/docs/reviewing.md) · [Scheduling](docs/docs/scheduling.md)

## Practise like the real exam

**A timer, a question map and a score, from the cards you already have.**

<p align="center"><img alt="Taking a short exam: answering questions, the question map, and the score" src="docs/media/readme/exam.gif" width="820"></p>

- Multiple choice only, or all cards, from the decks or notes you choose, with a pass mark and a score for each deck.
- Progress is saved after every answer. Close the tab and **Resume exam** picks up where you left off. A timed exam's clock keeps running while it is closed, as in a real exam.
- One tap studies the questions you missed. Typed answers can be checked by AI, if you turn it on.

[Exams and statistics](docs/docs/statistics-exams.md)

## Study smarter, not longer

**Tell Smart study how many minutes you have and when your exam is. It plans the rest.**

<p align="center"><img alt="Smart study: choosing minutes and an exam date, and the plan it builds" src="docs/media/readme/smart.gif" width="820"></p>

- The plan favours weak concepts, low recall and overdue cards, and warns you if today's pace is out of reach.
- **Check concept** asks fresh questions on one idea. Mark **Sure** or **Unsure** to catch confident mistakes.
- **Study tutor** explains a card, compares it with a similar idea or writes a practice question.
- **Card repair** finds duplicates, confusing choices and cards you keep missing.

[Smart study](docs/docs/smart-study.md)

## Your notes and Anki, in sync

**Write in Obsidian, review in Anki on any device, fix a typo anywhere. Both sides stay the same.**

<p align="center"><img alt="The same deck in Obsidian and in Anki, kept in sync" src="docs/media/promo/anki-sync.png" width="820"></p>

- **Two-way sync** with Anki desktop through AnkiConnect, for the decks you choose. It runs in the Obsidian desktop app, and image occlusion cards stay in Obsidian.
- **Import** `.apkg`, `.colpkg` and text files with their media and decks, and **export** back to Anki.
- **Take your progress with you:** schedules and past answers can travel in both directions.

[Sync with Anki](docs/docs/anki-sync.md) · [Import and export](docs/docs/import-export.md)

## See how you are doing

**Know which deck is slipping before the exam tells you.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/screenshots/statistics-desktop.png">
  <img alt="The statistics on the desktop: reviews today, retention, day streak and study time, and the reviews per day" src="docs/media/screenshots/statistics-desktop-light.png">
</picture>

- Reviews, true retention, streaks, study time and a heatmap, for 1 month to all time.
- Decks ranked by how well you remembered them against your target. The home screen puts the weakest first.

## In your language

**The whole plugin, settings included, follows Obsidian's language.**

<p align="center"><img alt="The same screen in English, Arabic, Japanese and French" src="docs/media/readme/languages.gif" width="820"></p>

English, Arabic, Chinese (Simplified and Traditional), French, German, Indonesian, Italian, Japanese, Korean, Portuguese, Russian, Spanish, Turkish and Vietnamese. Arabic runs right to left. Corrections from native speakers are welcome.

## Switching from Spaced Repetition

**Your cards and due dates carry over, and you can switch back.** Flashcard Studio reads and writes the note format of the [Spaced Repetition](https://github.com/st3v3nmw/obsidian-spaced-repetition) plugin. Back up your vault, disable that plugin, enable Flashcard Studio, and use **Settings → Data → Import from Spaced Repetition** to copy the settings both plugins share.

A few things do not carry over by themselves. [What to check when you switch](docs/docs/index.md#move-from-spaced-repetition) covers suspended cards, multiple choice, math clozes and skipped folders, and what is lost if you go back. In the current release, 0.32.1, cards you suspended in Spaced Repetition come back for review; [a fix](https://github.com/Almalkiid/flashcard-studio/pull/105) is meant for a later release and is not out yet.

Compared with Spaced Repetition 1.16.0 (26 December 2026):

|                       | Spaced Repetition 1.16.0                                                          | Flashcard Studio                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Card types**        | Basic, reversed, multi-line, cloze, math cloze, and multiple choice with one pick | All of those, plus image occlusion, callout cards, and multiple choice with several right answers and shuffled options |
| **Typed answers**     | Cloze blanks, exact match                                                         | Cloze blanks and short answers, including numbers with units, and accents ignored if you like                          |
| **Scheduling**        | FSRS-6 with default parameters, or SM-2                                           | FSRS-7, FSRS-6 or SM-2, with your own learning steps; FSRS-6 can be fitted to your reviews                             |
| **Control**           | Suspend, skip, reset, bury related cards, cram                                    | All of those, plus undo, daily limits, bury one card, flags, leeches and custom study                                  |
| **Card order**        | Due or new first, or any card from any deck, with due cards first if you like     | Due or new first, any card from any deck, or the most at risk first                                                    |
| **Whole-note review** | Yes, with colours for new, due and overdue notes                                  | Yes, without the colours                                                                                               |
| **Skipped folders**   | Separate lists for cards and notes                                                | One list for both                                                                                                      |
| **Testing**           | —                                                                                 | Timed exams, Smart study with an exam date, concept checks                                                             |
| **AI**                | —                                                                                 | Cards from notes and PDFs, a study tutor, AI-checked typed answers                                                     |
| **Anki**              | —                                                                                 | Two-way sync, import and export with review progress                                                                   |
| **Where data lives**  | The current schedule, in the note                                                 | The current schedule in the note, plus a log of every answer in your vault                                             |
| **Statistics**        | Forecast, intervals, eases and card types                                         | Forecast, intervals, difficulty and card states, plus retention, streaks, study time, a heatmap and weak decks         |
| **Design**            | A window or a tab, on desktop and phone                                           | A window or a tab, with a desktop dashboard and a phone layout                                                         |
| **Languages**         | 18, some partly translated, including Czech, Dutch, Hebrew, Polish and Ukrainian  | 15, including Indonesian and Vietnamese                                                                                |

## Install

Open **Settings → Community plugins → Browse**, search for **Flashcard Studio**, then choose **Install** and **Enable**. Or open it in the [community directory](https://community.obsidian.md/plugins/flashcard-studio). New to it? [Your first deck in five minutes](docs/docs/index.md).

To try a release early, install [BRAT](https://github.com/TfTHacker/obsidian42-brat), run **BRAT: Add a beta plugin for testing** and enter `Almalkiid/flashcard-studio`.

## Your data and privacy

Cards and schedules are plain text in your notes. Your review history is in `Flashcard Studio/Review log/`, one file per device per month, so syncing never creates conflicts. [Where your data lives](docs/docs/data-storage.md).

**Network use.** Flashcard Studio works offline. It only goes online for features you turn on:

- **Update notice** (off by default) asks GitHub for the latest release at most once a day. The request carries nothing about you or your notes.
- **Generate cards with AI** and **Generate cards from PDF** send the note, selection or previewed PDF text, and your instructions, to the provider you set up, only when you choose **Generate**. PDF pages are read on your device.
- **Study tutor** sends the selected task and the displayed question, answer and focus when you press **Ask**.
- **Check meaning with AI** (off by default) sends the question, the expected answer and your typed answer when they do not match exactly. **AI checks typed answers** in an exam (off by default) does the same when you submit.
- **Sync with Anki** (off by default) talks only to the AnkiConnect add-on on this computer (default `http://127.0.0.1:8765`), never to AnkiWeb.

## Credits and license

The memory model is [FSRS](https://github.com/open-spaced-repetition/ts-fsrs), through the ts-fsrs library: version 5.4.2 for FSRS-6 and version 6 for FSRS-7. All source code is original to Flashcard Studio, apart from the public-domain cyrb53 hash (by bryc), which card ids depend on. Libraries are used under their own licenses: see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

MIT. See [LICENSE](LICENSE).
