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
