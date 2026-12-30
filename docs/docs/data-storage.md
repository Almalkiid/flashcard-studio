# Data and storage

Flashcard Studio writes schedules into the vault. Back up before using migration or deletion tools.

## Flashcard comments

After a card is reviewed, its schedule is stored in an HTML comment immediately after it:

```markdown
Capital of France::Paris
<!--SR:!fsrs,...,id=k3f9a2-->
```

It is the same format the Spaced Repetition plugin uses, plus a short card id and optional markers. The Spaced Repetition plugin ignores these, and removes them when it next saves the card. The comment is parsed as schedule metadata; its exact FSRS/SM-2 fields are internal and may change. An FSRS-7 card also carries `f7=` with its two memory traces. It can also carry `susp`, `bury=`, `flag=`, and `leech` markers. The `suspended` marker of the Spaced Repetition plugin has no effect in 0.32.1; [a later release](index.md#suspended-cards-after-0321) is meant to read it and keep it. **Schedule on the card’s last line** puts the comment after the card’s last text instead. **Hide schedules in a callout** places new schedule metadata in a folded callout. Callout-card schedules stay after the callout, and image-occlusion masks share one comment after their block.

In Live Preview the comments are hidden, except on the line you are editing, so they stay out of the way while you write. The note itself does not change. Source mode and Reading view are as before, and **Settings → Display → Hide schedule comments while editing** turns hiding off.

## Note-review frontmatter

Whole-note review uses this frontmatter shape:

```yaml
sr-due: 2026-10-13
sr-interval: 1
sr-ease: 250
sr-id: 2fd85af1-0a53-4ad5-8663-9c8a6afbee85
```

The plugin also reads `tags` from Obsidian frontmatter. Use `#flashcards` or `#review` in frontmatter or note text; both are recognised.

## Review logs, exams, and `data.json`

- **Review log:** `Flashcard Studio/Review log/` by default. Each device writes one Markdown file per month; each answer is one JSON line, avoiding multiple devices writing the same log. A file is named like `2026-09 iphone-81c2.md`. Because every device writes only its own files, syncing with Obsidian Sync, iCloud or any other service never creates conflicts.
- **Completed exams:** `Flashcard Studio/Exams/`, one Markdown file per exam with a summary and JSON lines for questions, with the AI's verdict and reason for each typed answer it checked. Like the review log, exams are never read as cards.
- **Exam drafts:** an exam in progress is kept in a file of its own in the plugin's folder, under `exam-drafts/`, one file for each exam and device, named like the review log's files, until it is submitted or discarded, so it never touches your settings.
- **`data.json`:** plugin settings, including scheduler, display, card-format, reminders, source, and AI-provider choices. It stores the selected secret name, not the API key itself.

These plain files make it easy for scripts or AI assistants to read your progress and add cards.

## Network use

Flashcard Studio works offline. Network access is used for the following features.

- You turn on **Update notice** in the settings (it is off by default). Flashcard Studio then asks GitHub for the latest release of this repository, at most once a day while the status bar item is shown, and compares its version number with yours. The request carries no information about you or your notes.
- You run **Generate cards with AI**, which sends the note or selection you chose, and your extra instructions, to the provider you set up in the settings. Nothing is sent until you choose **Generate**.
- In **Study tutor**, pressing **Ask** sends the selected task and the displayed question, answer and optional focus to your configured AI provider.
- With **Generate cards from PDF**, the plugin reads selected pages locally. Generating cards sends the previewed text and your instructions to your configured AI provider.
- You turn on **Check meaning with AI** in the typed-answer settings (it is off by default). Then, when you reveal a typed answer on a basic or reversed card that does not match exactly, the question, the expected answer and your typed answer are sent to that same provider. Nothing else from the note is sent.
- You turn on **AI checks typed answers** when you set up an exam (it is off by default). Then, when you submit it, each typed answer that does not match exactly is sent with its question and expected answer to that same provider. Nothing else from the note is sent.
- You turn on **Sync with Anki** in the settings (it is off by default). Flashcard Studio then talks only to the AnkiConnect add-on in Anki on this computer, at the address in the settings (default `http://127.0.0.1:8765`), never to AnkiWeb.

Use **Delete schedules** only when you want to discard scheduling state. Its optional tag removal affects flashcard and review tags as well.
