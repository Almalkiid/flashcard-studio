# Sync with Anki

Flashcard Studio can keep the cards of chosen decks the same in Anki, both ways. Write and edit cards in Obsidian,
review them in Anki on any device, fix a typo while reviewing in Anki: each change reaches the other side on its own, and syncs never run at the same time.

## What you need

- **Anki desktop, open and reachable from Obsidian.** The sync talks to Anki while it runs. When Anki is closed,
  nothing is lost: you keep studying in Obsidian, and the sync catches up the next time Anki is open.
- **The AnkiConnect add-on** (code `2055492159`). In Anki: **Tools, Add-ons, Get Add-ons**, paste the code, and restart
  Anki.
- **The Obsidian desktop app.** The sync does not run on a phone or tablet (see [Limits](#limits)).

## Turn it on

1. Open **Settings, Flashcard Studio, Anki sync**.
2. Turn on **Sync with Anki**.
3. Under **Decks to sync**, tick the decks you want in Anki. Each ticked deck syncs with the Anki deck of the same name,
   with its subdecks. An Anki deck whose name a tag can't hold is found from its tag: `Spanish::Irregular Verbs` is the
   deck of `#flashcards/Spanish/Irregular-Verbs`. The local card sync does not modify unticked decks; optional AnkiWeb sync covers the whole profile.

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

### Anki reviews in statistics

Turn on **Anki reviews in statistics** to count the reviews you do in Anki, on any device, in Flashcard Studio's
statistics. It is off by default.

- Each sync reads the review history of the linked cards in Anki and writes the reviews that are new since the last
  sync to the review log folder, in a monthly `anki-import` log. Statistics read it with your other logs.
- Only reviews made after you first turned the option on are brought in, and only for cards with their own `id=`.
- Answers you gave in Flashcard Studio and that the sync sent to Anki are already in your review log, so the review
  each one makes in Anki is not brought in again. Manual resets and reschedules in Anki are not counted.
- Reviews brought in are never sent back to Anki. A review written twice (after a stop halfway) is only kept once.

### Optional automatic AnkiWeb sync

With a current AnkiConnect implementation supporting [API v1's native collection sync](https://github.com/JSchoreels/anki-connect/blob/main/API_V1.md),
sign in to AnkiWeb in Anki and enable media synchronization in Anki's preferences. Enable **Automatic AnkiWeb sync**
in Flashcard Studio. This is off by default, and only runs when at least one deck is selected and local sync is enabled.

- At the first eligible local pass, and approximately every five minutes thereafter while both apps are running,
  Flashcard Studio asks Anki to sync its **entire open profile** (not just the selected decks) and media with AnkiWeb.
  The local pass waits for verified completion, then reads the collection afresh before reconciling cards.
  A conflicting explicit Flashcard Studio ID at a previously linked Anki note, or duplicate IDs, pauses reconciliation
  until the collection identity is corrected.
  Local changes made after that operation are sent to AnkiWeb on a later cloud pass.
- Anki's own full-sync choice is never made by Flashcard Studio. If the status says Anki needs your decision,
  open Anki and resolve its dialog after checking which copy you want to keep.
- An operation ID is recorded on disk. Restarting Obsidian, changing settings, or turning the cloud option off
  does not abandon a pending operation. Local writes and manual conflict resolution stay paused while it is pending.
- If Anki restarts or the operation reply is lost, the operation may no longer be verifiable. Check Anki, finish any
  pending sync manually, and use **Reset cloud sync tracking** in Settings only once Anki is idle. If Anki still
  reports an active operation, the reset is refused. A failed, cancelled or incomplete cloud sync is not reported as
  successful: it shows as an error, the local sync goes on, and the cloud sync is tried again about five minutes later.
  The same happens when Anki refuses to start one, for example when you are not signed in to AnkiWeb.
  This recovery does not remove the local link records or reviews. Turn automatic cloud sync off first if you want
  to return to local-only sync after recovery.
- If API v1 is unavailable, leave automatic cloud sync off and use Anki's own AnkiWeb sync as before. If it is on
  anyway, the status shows an error and the local sync still runs.
- The cloud journal is per device and profile. Changing the AnkiConnect address is fine while no cloud sync is
  pending. While one is pending, restore the original address, or use **Reset cloud sync tracking** once Anki is
  idle. Do not copy or delete journal files to bypass an active operation. Changing to a different Anki collection
  with the same profile name is not a supported migration.
- For an authenticated AnkiConnect endpoint, select the API key from Obsidian's secret storage using
  **AnkiConnect API key**. No key is stored in the plugin's settings or journal. For remote connections, use HTTPS on
  a trusted private network or a secure tunnel. Never expose unauthenticated AnkiConnect to the internet.
  The remote service must implement the AnkiConnect methods Flashcard Studio uses; headless implementations
  are not bundled or certified by this feature. Keep Obsidian desktop running to perform the card reconciliation.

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
- **Type changed** (under **Fix by hand**): a card you turned into another type, such as a basic card made a cloze, while
  Anki still has the old type. Neither side is changed until you choose **Change type in Anki** or undo your edit. The
  card keeps its review history and tags. When the change would lose a card or a field in Anki (a reversed card made
  basic loses its second card), there is no button: change the type in Anki's card browser with **Change Note Type**,
  then sync.
- **Unlinked cards:** cards you chose to leave out. They stay in your notes and Anki, and are not synced until you
  choose **Sync again**.
- **Moved back to their deck:** notes moved to another deck in Anki. Decks follow your notes, so the sync moved them
  back; nothing to do.
- **Waiting for a place:** cards new in Anki for a deck whose note can't be made, because a different note already
  sits where it would go. Rename or move that note; the cards come in on the next sync.
- **Not synced:** cards that can't go to Anki (see below), and where they are. A card that is no longer read as a card but
  still has its `<!--anki:...-->` line is listed here, never as deleted. To delete a card, delete that line too,
  also in any copy of the note.
- **Errors:** what went wrong, in plain words, and what to do.

## Deck notes that need a choice

Each deck has one note that owns it. Line 2 of that note says which deck it is. The import and the sync both read that
line, so they agree on which note is a deck's. Nothing is guessed: when a note can't be placed with certainty, it waits
under **Fix by hand** in the sync panel, or in the import result, and nothing is added to it.

A note can wait for one of these reasons:

- **Two notes say they are the same deck's.** Keep one as the owner and make the other an extra note.
- **Its deck line names a deck Anki doesn't have.** The deck was renamed, deleted, or mistyped.
- **Its cards are in a deck with another name.** The deck may have been renamed or merged in Anki.
- **Its cards are in several decks.** Choose the deck it is for, or keep it mixed.
- **Its deck already has a note.** This one can only be an extra note of it.
- **Nothing shows which deck it is for.** An older note, or one with few matching cards.
- **A different note sits where the deck's note would go.** Rename or move that note, then import again.

Choose one of these. Each one only writes line 2 of the note. The rest of the note stays as it is.

- **This note is `<deck>`'s.** The note owns the deck. Its cards belong to that deck.
- **Extra note of `<deck>`.** The deck has a note already, and this one adds to it.
- **Keep as mixed.** The note keeps cards of different decks; no deck owns it.
- **Not an Anki deck's note.** The note is not synced as a deck.

In the sync panel, if choosing a deck would move cards in Anki, you see which cards first. Choose **Leave these cards
where they are** to keep them where they are. In the import dialog nothing is moved, because import does not talk to
Anki. Any moves are offered on the next sync. After you choose in the import dialog, import the same file again to add
that deck's cards.

### Change a choice later

Edit line 2 of the note, the line right after the tag line. It is one of these four lines:

```
<!--anki-deck:Biology-->
<!--anki-deck-extra:Biology-->
<!--anki-deck-mixed-->
<!--anki-deck-none-->
```

The first says the note owns the deck `Biology`. The second says it is an extra note of that deck. Spaces and special
characters in a deck name are written as `%20` and so on; copy the line from another note if unsure.

Changing a note's line does not move cards in Anki. Cards stay in the Anki deck they are in. The next sync shows the
moves it would make and asks first.

## Limits

- **No direct AnkiWeb protocol implementation.** The path is Obsidian, AnkiConnect/Anki, then AnkiWeb. Automatic AnkiWeb sync is optional and requires the API v1 operation support described above.
- **Desktop only.** The sync runs in the Obsidian desktop app. Reviews you do in Flashcard Studio on your phone are
  kept, and are sent to Anki the next time the desktop syncs. The resulting schedules of reviews you do in the Anki phone app reach Obsidian
  after Anki desktop has synced with AnkiWeb; the individual review events reach Flashcard Studio's statistics only
  with **Anki reviews in statistics** on (see below).
- **Image occlusion and image cloze cards are not synced.** They stay in Obsidian and are listed under **Not synced**.
- **Cards in an Anki filtered deck keep their due date.** While a card is in a custom study session, its date in Obsidian
  stays as it is. It is updated once the card is back in its own deck.
- **A cloze card from Anki turns on the curly cloze style.** It is written as `{{1;;answer}}`, so the sync turns that cloze
  pattern on in the settings, as the import does, and tells you.
- **Imported history is not replayed.** Reviews imported from an Anki collection remain in Flashcard Studio history
  and statistics but are not sent back to Anki as new answers.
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
- **Reviews done in Anki reach Flashcard Studio's statistics only with Anki reviews in statistics on.** Their due
  dates always come back.
