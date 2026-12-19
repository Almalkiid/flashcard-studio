# Smart study

Open **Smart study** from the home screen or the command palette. Choose a deck, the minutes you have and, optionally, an exam date. The window remembers these choices on this device. Reopen it after studying to refresh the plan.

## Choose a session

- **Start review** selects cards for a regular scheduled session. Learning steps due now come first in the selection. The plan favours weak concepts, low recall estimates and overdue cards. It respects your remaining daily allowances and sibling setting. Only answering cards updates their schedules. Cards due later stay out of the plan. With sibling burial enabled, a learning card can return when its next step is due even if you close the session. Its other sides stay hidden for the study day.
- With an exam date, the plan divides unseen cards by days remaining (at least one) and warns if today's pace looks out of reach. While reviews are due, up to half of the time left after learning steps can go to new cards before the planner selects reviews. A time estimate uses recent answer times, or ten seconds per answer without history. Repeats can take longer.
- Expand a concept and use **Check concept** for up to ten eligible exam questions. It uses fresh questions first and only reuses questions when there are no fresh ones. Answer normally and optionally mark **Sure** or **Unsure**. Checks leave the schedule alone. Open the linked source note to revisit the material.

## Read the evidence

Recall counts the first qualifying review per card per study day in the past 30 days. The check score uses the first answered attempt per distinct prompt in the most recent 50 exams and any selected backup. Copies of a prompt in the same concept count once, even when multiple-choice options appear in a different order. Self-marked questions are excluded. A later miss or uncertain answer can reopen a concept. Evidence of delayed recall requires correct, confident answers to two different prompts at least 24 hours apart after the most recent miss or uncertain answer. A retry can demonstrate delayed recall without counting as another first attempt. A confident mistake is a reason to investigate. These signals cannot predict a passing score.

Cards group by note and heading path. To combine several notes, give each the same **fs-concept** property. To point at prerequisite concepts, use their exact, unambiguous names in **fs-prerequisites**. For example, add this at the start of a note.

```yaml
---
fs-concept: Conditional probability
fs-prerequisites:
    - Sample spaces
    - Probability rules
---
```

A weak concept raises the priority of its immediate prerequisites when they lack delayed recall evidence. Ordinary links to notes with one concept appear separately as related material. The deck filter limits cards you can study. Evidence for a shared concept includes its other decks.

**Use Studio backup…** reads a version 1 Study Studio progress backup or Test Prep Studio backup (JSON, up to 25 MB). Only responses with an exact, unique concept match contribute to the view. Within a Test Prep Studio topic, identical question text and choices count as one prompt even when IDs differ or choices are reordered. The same single-choice question in a local exam and a Test Prep Studio backup also counts once within the same concept. Records without usable question text keep their IDs. The file stays local. **Clear backup** or closing the window removes this evidence. The command never writes to either app.

## Personalise review intervals

With FSRS-7 selected, open **Settings → Scheduling → Optimize parameters → Check my recall**. It checks a single correction across the vault using at least 400 eligible answers separated from the previous review of that card by at least 12 hours. The latest fifth of the sample tests the proposed change. Apply it only if offered. You can **Reset calibration**. This leaves existing due dates in place and keeps FSRS-7's underlying weights at their defaults. Full custom parameter fitting remains available for FSRS-6.

## Work on mistakes

Open **Card repair** to compare duplicate or conflicting prompts, frequent misses, confusing choices, leeches and overloaded cards. Inspect the source notes before editing. The report does not rewrite or delete cards.

After revealing a card, open **Study tutor** from the card menu. Choose an explanation, comparison, practice question or suggested rewrite. Check the displayed text and optional focus before pressing **Ask**. The selected task and displayed text go to your configured AI provider. Verify the response against your source before using it.

To create cards from a PDF with selectable text, open the file and run **Generate cards from PDF**. Choose up to ten consecutive physical pages, counting the cover as page one. The limits are 100 MiB per file and 50,000 extracted characters. Extraction runs locally. Check the preview, especially formulas and columns, before sending text to your configured AI provider. Save approved cards to a new note beside the PDF. Scanned pages require separate OCR.

## Check a number

Use an answer beginning with `@num` on a basic typed card. For example, `Acceleration due to gravity::@num 9.81 ± 0.02 m/s²` accepts `981 cm/s^2` with the matching unit conversion. The tolerance is absolute. `One half as a decimal::@num 0.5` accepts `1/2`. Numeric checking runs locally and supports a limited set of units and fractions. It does not evaluate arbitrary expressions.

## Work across devices

- **Transfer an unfinished exam** displays a device code. On the sending device, use the same command, choose the draft and enter the receiving device's code. Sync the vault or copy the file in `Flashcard Studio/Transfers/`. Preview it on the recipient with matching cards. The timer keeps running and AI grading consent does not transfer. Continue on only one device. This copies the draft and leaves the original intact. The code routes the file without encrypting it. The title, choices and typed answers are private. Remove the transfer file after use.
- **Share or import a deck pack** exchanges up to 1,000 basic, plain-text cards in a versioned `.fs-deck.json` file (2 MB limit) under `Flashcard Studio/Packs/`. Check the preview for private content. Packs omit scheduling history. Imports skip duplicates and create new notes under `Flashcard Studio/Shared/`. Import stops if the destination is in an ignored folder or the review log folder, or if the deck tag is ignored.
- For Anki packages with optional personal progress, see [Import and export](import-export.md).
