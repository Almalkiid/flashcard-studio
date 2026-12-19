# Image occlusion

Image occlusion makes one card for each labelled mask on an image. Run **Flashcard Studio: Add image occlusion** from the command palette or editor menu, choose an image, draw rectangles or ellipses, and enter each answer.

````markdown
```image-occlusion
image: [[Heart.png]]
mode: hide-all
question: Name the labelled chamber
mask: a1 rect 0.1250 0.3000 0.1800 0.0950 | Left ventricle
mask: b2 ellipse 0.5500 0.2200 0.1400 0.0800 |
```
````

To limit the note preview to 240 pixels wide, write `image: [[Heart.png|240]]` or `image: ![|240](Heart.png)`. To fit it in a box, write `[[Heart.png|300x200]]` or `![|300x200](Heart.png)`: the picture keeps its proportions. Each block can have its own width, and a block narrower than the note sits on the left, like an image. The picture and masks shrink together in narrower panes. Review cards use the size you give the image; without one, the picture fills the card. When you run **Add image occlusion** or **Add image cloze** on a line with a resized image, such as `![[Heart.png|300]]`, the new block keeps that size.

**Hide all, guess one** is the default: every mask appears while one is asked. **Hide one, guess one** shows only the current mask. On the answer, tap the image or its magnifier to zoom.

Edit reviewed masks in the occlusion editor, not by editing `mask:` lines yourself. The editor maintains schedules as masks move. If you rename or move the image, update the `image:` line because Obsidian does not update links inside code blocks. A schedule comment is shared after the block.

````markdown
```image-occlusion
image: [[Map.png]]
mode: hide-one
question: Name the country
mask: c1 rect 0.1 0.1 0.2 0.2 | France
```
````

```

`hide-all` and `hide-one` are accepted modes. A block without a readable image or mask is not a card; a mask smaller than 1% of the image is ignored. Each accepted mask is a card, but the block has one shared scheduling comment.

![Image occlusion editor](../media/screenshots/occlusion-editor-light-desktop.png)
```

## Using the editor

Drag on the picture to draw a rectangle or an ellipse, drag a mask to move it, drag its handles to resize it, and type what is under it in the answer field. It works with a mouse and with a finger. A mask smaller than 1% of the picture is ignored, and Delete removes the selected mask.

Every mask is one card. Coordinates are fractions of the picture, so the masks fit it at any size.

## What the card looks like

On the front the mask that is asked about is filled and the others are grey. On the back it turns into an outline, and its answer is shown under the picture. The picture is as wide as the card, so what is written on it can be read, and the card scrolls to the mask that is asked about. On the back, click or tap the picture, or the magnifier in its corner, to zoom. On the front a click or tap on the picture shows the answer, like any card.

In a note, the block shows the picture with every answer on its mask and a pencil that reopens the editor. The Spaced Repetition plugin sees a code block and no card.

## Schedules and editing

The schedules of the masks share one `<!--SR:...-->` comment after the block, like the deck of a cloze card. Editing a block in the editor moves each schedule with its mask: delete a mask and the others keep theirs, and a new mask starts as a new card.

Schedules follow the masks by their position in the block. If you delete or break a `mask:` line in the text, the schedules that come after it move onto the wrong masks, so once a block has been reviewed, edit its masks in the editor. A block that has no image, or no mask that reads, is not a card, and its schedule comment is left as it is.

The image is a link to a file, and Obsidian does not update links inside code blocks. If you rename or move the image, the card shows "Image not found" and keeps its schedule; change the `image:` line to the new name.

**Edit card** in the study screen opens the same editor with the masks locked: you can move and resize them, change their answers and the question, but not add or delete a mask, because the cards of the block are in the queue. Add or delete masks from the note.

## Image cloze

An image cloze block asks its masks like text clozes. Each mask says on which cards it is asked, and can carry a hint. There is no answer field: the answer is the part of the picture under the mask. Run **Add image cloze** (a command, and an item in the editor menu on a line with an image).

<!-- The text and the block are one paragraph, one card: a blank line between them would split it. -->
<!-- prettier-ignore -->
````markdown
The ==1;;left ventricle== pumps blood to the ==2;;aorta==.
```image-cloze
image: [[Heart.png]]
mode: hide-one
mask: 1   | a5l rect 0.3617 0.3182 0.2958 0.3116 | chamber
mask: 2   | b2k rect 0.1000 0.2000 0.1500 0.1000 |
mask: ash | c9x ellipse 0.5500 0.2200 0.1400 0.0800 | valve
mask: 0   | d4m rect 0.7000 0.7000 0.1000 0.1000 |
```
````

- **Cards for a mask**: card numbers as in Anki (`1`, or `1,2` for several cards), `0` for a mask that is always hidden, or overlap letters, one per card: `a` asked, `h` hidden, `s` shown. Past its last letter a mask is shown.
- **Hint**: everything after the second `|`. It is written on the mask while the mask is asked; without one the mask shows `?`.
- **Masks a card does not ask** are shown, as text clozes are (`mode: hide-one`, which **Add image cloze** writes). A `0` mask is always hidden. Older blocks may say `mode: hide-all`, which hides every mask a card does not ask; they keep working as they are, and the editor's **Hide the other masks** switch changes them.
- **Question**: optional. Add a `question:` line to show a line above the picture; without one, the card shows only the picture and its text.
- **Text and picture together**: text clozes in the same paragraph share card numbers with the masks, so card 1 asks text cloze 1 and every mask with `1`. In Anki this needs a template change. A block on its own makes one card for each number its masks ask on, and none for a number nothing asks.
- **Schedules** follow card numbers: each segment of the schedule comment ends with `c=<number>`. Adding a text cloze, moving or splitting masks, or deleting a mask and putting it back before the next review keeps every card's schedule.

Differences from Anki:

- When no mask or text cloze asks on a number any more, that card is no longer shown, but its history stays in the note, as Anki keeps the card until **Empty Cards**. Use the number again and the card comes back with its history. The editor names such numbers before you save. To remove the history of removed cards, run **Remove history of removed cards**.
- A hidden mask that covers an asked one still covers it on the back, as in Anki.

Older versions of Flashcard Studio do not support notes with an image cloze block: they show it as code and may give its schedules to the wrong cards. Image cloze cards are left out of exams, as text clozes are, and are not exported to Anki yet (the export counts them as skipped).

![Image cloze card](../media/screenshots/image-cloze-front-desktop.png)
