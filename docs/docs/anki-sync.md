# Sync with Anki

Flashcard Studio can keep the cards of chosen decks the same in Anki, both ways. Write and edit cards in Obsidian,
review them in Anki on any device, fix a typo while reviewing in Anki: each change reaches the other side on its own.

## What you need

- **Anki desktop, open on the same computer as Obsidian.** The sync talks to Anki while it runs. When Anki is closed,
  nothing is lost: you keep studying in Obsidian, and the sync catches up the next time Anki is open.
- **The AnkiConnect add-on** (code `2055492159`). In Anki: **Tools, Add-ons, Get Add-ons**, paste the code, and restart
  Anki.
- **The Obsidian desktop app.** The sync does not run on a phone or tablet (see [Limits](#limits)).

## Turn it on

1. Open **Settings, Flashcard Studio, Anki sync**.
2. Turn on **Sync with Anki**.
3. Under **Decks to sync**, tick the decks you want in Anki. Each ticked deck syncs with the Anki deck of the same name,
   with its subdecks. An Anki deck whose name a tag can't hold is found from its tag: `Spanish::Irregular Verbs` is the
   deck of `#flashcards/Spanish/Irregular-Verbs`. Decks you don't tick are never touched.

A deck you sent to Anki before with **Export cards to Anki** (an `.apkg` file) links without copies: each card is
paired with its Anki note by deck and front. A card that fits several notes is listed under **Fix by hand**.

The first sync links the Anki profile that is open (shown under **Anki profile**). If Anki later has another profile
open, the sync pauses until you open the linked one, or choose **Use the open profile**.

After that, the sync runs by itself: every minute, and 5 seconds after you change a note in a linked deck. So once
you open Anki, the next sync comes within about a minute. To run it at once, use the command **Sync with Anki now**.

### The address

**AnkiConnect address** is where AnkiConnect listens. The default, `http://127.0.0.1:8765`, is AnkiConnect's own
default. Change it only if you changed it in AnkiConnect (Anki: **Tools, Add-ons, AnkiConnect, Config**,
`webBindPort`).

Another program on your computer may already use port 8765. Then the status says **Something else is using this
address**: give AnkiConnect a free port in its config, restart Anki, and enter the same address here (for example
`http://127.0.0.1:8766`).

## What syncs

|                              | Obsidian to Anki                                  | Anki to Obsidian                                    |
| ---------------------------- | ------------------------------------------------- | --------------------------------------------------- |
| New cards                    | Added to the Anki deck                            | Added to a note in `Flashcards/Imported`            |
| Edits to a card's text       | Updated in Anki                                   | Written into the card's lines, as Markdown          |
| Answers                      | Your answers in Flashcard Studio are sent to Anki | Anki's due dates come back into the card's schedule |
| Suspend and flag             | Yes                                               | Yes                                                 |
| Pictures and sounds in cards | Copied into Anki's media                          | Copied into the vault                               |

- Basic, reversed and cloze cards sync. A multiple-choice card arrives in Anki as an ordinary card, with its choices
  as a list on the back. Typing the answer is a Flashcard Studio review setting; Anki shows the card as usual.
- Each card gets a hidden `<!--anki:...-->` line under it. It ties the card to its Anki note, so editing a card never
  makes a duplicate. Leave it in place.
- The sync only writes a card's own lines and its hidden comments. It never changes other text in your notes, and
  never changes their tags. Cards new in Anki go into a new note in `Flashcards/Imported`, or are added at the end of
  that deck's note there.
- Tags go one way: a note's tags are added to its cards in Anki and are never removed there. Nothing comes back
  from Anki's tags: a tag changed in Anki stays in Anki, and a card new in Anki arrives without its Anki tags.

## The sync panel

The dot in the status bar shows the sync: synced, syncing, **Anki not open**, or an error. Click it to open the
**Sync with Anki** panel: the last sync time, what was sent and received, and anything that needs you.

- **Changed on both sides:** a card edited in Obsidian and in Anki since the last sync. Neither side is changed until
  you choose **Keep Obsidian** or **Keep Anki**; the other side then gets that text.
- **Deleted in Obsidian / Deleted in Anki:** a card removed on one side. Nothing is deleted on the other side until you
  choose **Delete in Anki**, **Delete in Obsidian** or **Unlink**, and confirm.
- **Unlinked cards:** cards you chose to leave out. They stay in your notes and Anki, and are not synced until you
  choose **Sync again**.
- **Moved back to their deck:** notes moved to another deck in Anki. Decks follow your notes, so the sync moved them
  back; nothing to do.
- **Not synced:** cards that can't go to Anki (see below), and where they are.
- **Errors:** what went wrong, in plain words, and what to do.

## Limits

- **No direct AnkiWeb sync.** The path is Obsidian, then Anki desktop, then Anki's own sync to AnkiWeb and your phone.
- **Desktop only.** The sync runs in the Obsidian desktop app. Reviews you do in Flashcard Studio on your phone are
  kept, and are sent to Anki the next time the desktop syncs. Reviews you do in the Anki phone app reach Obsidian
  after Anki desktop has synced with AnkiWeb.
- **Image occlusion and image cloze cards are not synced.** They stay in Obsidian and are listed under **Not synced**.
- **Answers count at the time they are sent.** An answer you gave while Anki was closed is recorded in Anki when the
  sync sends it, not at the time you answered.
- **Anki keeps the schedule for linked decks.** After a sync, Anki's due dates replace Flashcard Studio's. An answer
  given in Flashcard Studio is not sent when Anki already has a later review of that card, so Anki's state is kept;
  otherwise it is sent.
- **Anki's memory values may be an estimate.** When Anki doesn't give its FSRS memory values (AnkiConnect without
  `/api/v1`), Flashcard Studio stores an estimate worked out from Anki's ease and interval. It only matters if you turn
  the sync off later.
- **Answers given while a copy and its original share an id are not sent to Anki.** The review log records only the
  card's `id=` token, so while two cards share it, it isn't known which one was answered. Those answers wait, and once
  the ids differ they are dropped with one line in the sync result; the review log in Obsidian keeps them. Delete the
  `id=…` part on the copy to give it its own. If a copy's note is deleted in Anki, its later answers go to the original.
- **Reviews done in Anki don't appear in Flashcard Studio's statistics.** Their due dates come back; their history
  stays in Anki.
- **Decks renamed in Anki, in notes from an older import.** Decks imported by version 0.26 or earlier have notes that
  don't record their deck's name. Such a note always belongs to the deck its folder is named after. If you renamed that
  deck in Anki, and another deck has a name that makes the same folder name (such as `C#` and `C?`, which both make
  `C-`), that other deck's new cards are added to the older note. Nothing is moved in Anki. Renaming the folder and
  note to match the new deck name avoids it.
