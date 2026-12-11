/**
 * The colour the cloze markup writes into a card's text: an inline style on text clozes, `\color` in math clozes. It
 * is a marker more than a colour. A drawn card swaps it for a class (`fs-cloze-accent`, `fs-cloze-math`) whose colour
 * is `--fs-cloze-color`, which a theme or a CSS snippet can set (#56). The card's text keeps the marker, because card
 * texts are compared and exported as they are.
 */
export const CLOZE_MARKER_COLOUR = "#2196f3";
