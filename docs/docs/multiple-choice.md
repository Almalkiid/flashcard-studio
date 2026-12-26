# Multiple-choice cards

A multi-line card becomes multiple choice when its answer is one checklist with at least two items and at least one checked item. No new syntax is needed.

<!-- prettier-ignore -->
```markdown
Which gas do plants take in for photosynthesis?
?
- [ ] Oxygen
- [x] Carbon dioxide
- [ ] Nitrogen
- [ ] Hydrogen
Explanation: plants take in carbon dioxide and give out oxygen.
```

Lines after the checklist are shown as an explanation, after you answer. Text before the list stays above the options. In the Spaced Repetition plugin this is an ordinary card, because that plugin (since 1.16.0) reads the checklist above the `?` instead. Here, a checklist above the `?` is an ordinary card too.

In a review the options are tiles. Tap one, or press its number (1 to 9), and the answer shows with the right option in green, a wrong choice in red, and the explanation. One correct option suggests **Good**; a wrong answer suggests **Again**. The suggested rating is outlined and tagged **Suggested**; you still choose the rating. With several checked options the question says **Select all that apply**; choose them and then press **Check**. To see the answer without choosing, press Space or tap the question, and nothing is suggested.

**Shuffle choices** is on by default. A one-item list, a list with no checked item, nested items, or mixed plain bullets remains an ordinary card. `??` still creates the reverse card; its front is the checklist and its back is the question.

<!-- prettier-ignore -->
```markdown
One item?
?
- [x] Only answer

No checked answer?
?
- [ ] A
- [ ] B
```

Both examples are ordinary multi-line cards, not multiple choice. The accepted checklist remains the card body; its scheduling comment is written after the entire card, not after an individual option.
