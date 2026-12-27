# Cloze cards and math clozes

A cloze hides part of a paragraph. The default pattern is `==answer==`. `**bold**` and `{{curly braces}}` also make cloze deletions.

```markdown
The forgetting curve describes how ==memory== fades over time.
```

Each unnumbered deletion makes a card. Deletions can use sequence numbers and overlap according to the configured cloze pattern. Add, remove, or change patterns in **Settings → Card formats → Cloze patterns**.

## One line per cloze

By default, the entire paragraph around a deletion is the card. Turn on **One line per cloze card** to make each line containing a cloze its own card. This does not apply while card regions are active.

## Math clozes

Turn on **Clozes in math**. Inside `$…$` or `$$…$$`, use `\cloze{answer}{hint}`.

```markdown
$$
\cloze{c^2}{} = \cloze{a^2 + b^2}{Pythagoras}
$$
```

The hint is optional. A hint is shown as plain text, unless it contains TeX: a `^`, a `_` or a command such as `\frac`. Then it is shown as math, like `\cloze{x^2}{x^{?}}`, so put any words in it inside `\text{…}`. Use `\cloze[1]{answer}{hint}` to put deletions with the same sequence number on one card. When math clozes are enabled, normal cloze patterns are ignored inside math, so LaTeX braces stay ordinary math.

## Clozes in code

What is in a fenced code block is code, not cards. To make cloze cards from a code block, start its first line with `flashcards`. A language after it colours the code:

````markdown
```flashcards python
{{c1::print}}("Hello World")

for i in range({{c2::3::how often}}):
    pass
```
````

The block is one question, blank lines included, with a card for each number. In Reading view and Live Preview the note shows the code without the cloze syntax.

- `{{c1::answer}}` and `{{c1::answer::hint}}` always work in such a block. So do your own cloze patterns. A deletion stays on one line, and ends at the first `}}`.
- Use numbered deletions when the code itself has `==` or `**` in it. As soon as a question has a numbered deletion, only the numbered ones count. Without one, `a == 1 or b == 2` would be read as a highlight.
- Text right above or below the block, with no blank line between, belongs to the same question. If that text has clozes without a number and the code has numbered ones (`{{c1::...}}`), only the text's are cards. Leave a blank line between them to have both.
- Leave a blank line above and below each block to be safe. Blocks right under one another, with nothing between them, are one question and share their numbers: `c1` in both is one card. Once a block has its `<!--SR:` comment under it, that comment ends the question, and a block below it is a question of its own with its own numbers.
- An answer that would hand a schedule to another card, because a block is too close to other cards, is not saved. A notice then asks for the blank lines.
- With **One line per cloze card** on, the block is a card of its own. Leave a blank line between it and a line with a cloze: right above or below such a line, the block is no card.
- When you add a cloze right below a block that you have reviewed, the block and the cloze make no cards until there is a blank line between them, so that the cloze does not get the block's schedule.
- The block starts at the left edge of its line, not in a list or a quote, and has to be closed. One shown inside another code block is an example, not a card. A card with a `<!--SR:` comment in the code of such a block is left out of reviews, so that the comment stays where it is.
- As with other clozes, adding or removing an unnumbered deletion can move the schedules of the ones after it. Numbered deletions keep theirs as long as you do not renumber them. You can leave numbers out: a lone `{{c2::…}}` makes one card, and a number you take out gets its history back when you use it again.

## More accepted and rejected forms

```markdown
Mercury is the ==closest== planet to the Sun.

Two facts: ==one== and ==two==.

$$\cloze{c^2}{} = a^2+b^2$$
```

The first and third are cards under their respective settings; the second produces sibling deletions. With math clozes on, `==text==` inside `$…$` is not a math cloze. An existing schedule comment keeps a reviewed paragraph together, so changing to one-line clozes does not silently split its schedule.

## Cloze colours

A cloze in review is drawn in an accent colour, and so is a cloze in math. Your theme or a CSS snippet can change that colour with `--fs-cloze-color`, and the soft chip behind a hidden cloze with `--fs-cloze-background`. For example, a snippet in `.obsidian/snippets/` that makes clozes easier to read in light mode:

```css
.theme-light {
    --fs-cloze-color: #0b4f9c;
    --fs-cloze-background: #dbe8fb;
}
```

Turn the snippet on in **Settings → Appearance → CSS snippets**. Without either variable, clozes keep their usual colours.
