# Scheduling

Flashcard Studio uses FSRS for new installs and can use SM-2. A schedule is updated only when you answer a card; [Data and storage](data-storage.md) shows where it is written.

## FSRS in plain words

FSRS estimates how likely you are to recall a card. **Desired retention** is the chance it targets when it next shows the card. At the default 90%, a card predicted to be remembered for ten days is scheduled near that point; changing the target to 95% brings it back sooner and increases workload. The exact interval depends on your history and FSRS parameters, so do not treat a displayed number as a guarantee.

New cards normally use `1m 10m`: answer through those learning waits before graduation. After a lapse, `10m` is the default relearning wait. **Learn ahead** can show a learning card early when the queue is otherwise empty. **Next day starts at** defines when daily limits and “tomorrow” change; at `04:00`, a card buried at 02:00 remains buried until 04:00.

**FSRS-7 calibration** adjusts the recall estimate and the next interval in this vault. When you answer, the card still stores the base model’s 90% interval as its stability so that FSRS-6 can read it. Applying or resetting calibration leaves existing due dates unchanged.

## FSRS-6 and FSRS-7

**Settings → Scheduling → FSRS version** picks the FSRS model that schedules your cards.

- **FSRS-7** (recommended) is the newest model. It remembers each card with a fast and a slow memory trace, and counts the exact time between reviews, so same-day reviews and learning steps count. New installs start on it.
- **FSRS-6** is the model Flashcard Studio used before 0.22.0. Vaults that already existed stay on it until you switch, and its schedules are exactly as before.

When you switch to FSRS-7, nothing is rewritten at once, and every card keeps its due date. From its next answer, a new card uses FSRS-7, and so does a card whose whole review history is in the review log: its memory is rebuilt from that history, as Anki does. A card without a full history (for example one carried over from the Spaced Repetition plugin) stays on FSRS-6. Switching back to FSRS-6 also takes effect at each card's next answer.

FSRS-7 uses its default weights. **Optimize parameters → Check my recall** offers an optional vault-wide correction when it improves prediction on later reviews. **Custom parameters** and full parameter fitting apply to FSRS-6. Cards answered with FSRS-7 can still be reviewed by an older Flashcard Studio on another device; such a card then counts as an FSRS-6 card again. See also [Smart study](smart-study.md#personalise-review-intervals).

## SM-2 in plain words

SM-2 stores an ease and interval for note review and optional flashcard scheduling. With the default 250% starting ease, an Easy bonus of 130%, and a Good interval of 10 days, Easy is configured to be longer than Good; Hard applies its configured 50% multiplier. These settings do not affect FSRS cards. Switching algorithms keeps due dates until a card is answered again, then rewrites its stored schedule in the selected format.

## Daily limits and review order

Daily limits default to 20 new cards and 200 reviews across all decks. Learning and relearning steps do not count against either cap. **Card order** can put due cards or new cards first, sequentially or shuffled; the any-deck option ignores deck order. Otherwise deck order finishes one deck at a time, sequentially or shuffled. **Bury related cards** hides sibling cards until the next study day.

**Most at risk first**, Smart study and the retrievability in Statistics estimate recall with the card's own model: FSRS-7 cards use FSRS-7's two memory traces, FSRS-6 cards their stability. For **Most at risk first** and Smart study, SM-2 cards use their interval; Statistics shows retrievability for FSRS cards only.

## Leeches

An FSRS card becomes a leech after eight lapses by default. Set the threshold to 0 to disable leeches. The default action marks and suspends it; the alternative only marks it. Rewording an unclear card is usually more useful than repeatedly reviewing it.

## Useful tools

**Custom study** can raise today’s limit, review forgotten cards, review ahead, preview new cards, or filter by deck, flag, state, and leech. **Postpone due reviews** moves due/overdue review cards without adding review history. The FSRS optimiser needs enough review history before it can fit custom parameters.
