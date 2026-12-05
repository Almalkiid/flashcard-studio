/**
 * Every math cloze card side goes through real MathJax (4.1.3, as in Obsidian 1.15.1) with Obsidian's TeX
 * packages, and must parse without an error. Comparing text alone missed issue #50, where the answer side
 * of a `cases` card put `&` inside a colour group and MathJax stopped with "Misplaced &".
 */
import "@mathjax/src/cjs/input/tex/base/BaseConfiguration.js";
import "@mathjax/src/cjs/input/tex/ams/AmsConfiguration.js";
import "@mathjax/src/cjs/input/tex/newcommand/NewcommandConfiguration.js";
import "@mathjax/src/cjs/input/tex/noundefined/NoUndefinedConfiguration.js";
import "@mathjax/src/cjs/input/tex/configmacros/ConfigMacrosConfiguration.js";
import "@mathjax/src/cjs/input/tex/require/RequireConfiguration.js";
import "@mathjax/src/cjs/input/tex/action/ActionConfiguration.js";
import "@mathjax/src/cjs/input/tex/amscd/AmsCdConfiguration.js";
import "@mathjax/src/cjs/input/tex/bbox/BboxConfiguration.js";
import "@mathjax/src/cjs/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "@mathjax/src/cjs/input/tex/braket/BraketConfiguration.js";
import "@mathjax/src/cjs/input/tex/cancel/CancelConfiguration.js";
import "@mathjax/src/cjs/input/tex/cases/CasesConfiguration.js";
import "@mathjax/src/cjs/input/tex/centernot/CenternotConfiguration.js";
import "@mathjax/src/cjs/input/tex/color/ColorConfiguration.js";
import "@mathjax/src/cjs/input/tex/colortbl/ColortblConfiguration.js";
import "@mathjax/src/cjs/input/tex/empheq/EmpheqConfiguration.js";
import "@mathjax/src/cjs/input/tex/enclose/EncloseConfiguration.js";
import "@mathjax/src/cjs/input/tex/extpfeil/ExtpfeilConfiguration.js";
import "@mathjax/src/cjs/input/tex/gensymb/GensymbConfiguration.js";
import "@mathjax/src/cjs/input/tex/html/HtmlConfiguration.js";
import "@mathjax/src/cjs/input/tex/mathtools/MathtoolsConfiguration.js";
import "@mathjax/src/cjs/input/tex/mhchem/MhchemConfiguration.js";
import "@mathjax/src/cjs/input/tex/tagformat/TagFormatConfiguration.js";
import "@mathjax/src/cjs/input/tex/textcomp/TextcompConfiguration.js";
import "@mathjax/src/cjs/input/tex/unicode/UnicodeConfiguration.js";
import "@mathjax/src/cjs/input/tex/upgreek/UpgreekConfiguration.js";
import "@mathjax/src/cjs/input/tex/verb/VerbConfiguration.js";
import { liteAdaptor } from "@mathjax/src/cjs/adaptors/liteAdaptor.js";
import { STATE } from "@mathjax/src/cjs/core/MathItem.js";
import { RegisterHTMLHandler } from "@mathjax/src/cjs/handlers/html.js";
import { TeX } from "@mathjax/src/cjs/input/tex.js";
import { mathjax } from "@mathjax/src/cjs/mathjax.js";

import { CardFrontBackUtil } from "src/cards/expand";
import { CardType } from "src/data/data-structures/card/question";
import { findMathSpans } from "src/math/math-spans";

import { settingsWith } from "../storage/helpers";

/** Obsidian's own list (app.js, 1.15.1) on top of MathJax's defaults, without `noerrors`, which hides
 * errors, and `bussproofs` (proof trees), which needs a typesetting step that a parse check does not run. */
const PACKAGES = [
    ...["base", "ams", "newcommand", "noundefined", "configmacros", "require"],
    ...["action", "amscd", "bbox", "boldsymbol", "braket", "cancel", "cases"],
    ...["centernot", "color", "colortbl", "empheq", "enclose", "extpfeil", "gensymb", "html"],
    ...["mathtools", "mhchem", "tagformat", "textcomp", "unicode", "upgreek", "verb"],
];

RegisterHTMLHandler(liteAdaptor());
const page = mathjax.document("", {
    InputJax: new TeX({
        packages: PACKAGES,
        formatError: (_jax: unknown, error: Error) => {
            throw error;
        },
    }),
});

/** MathJax's error for the formula, or null when it parses. */
function mathJaxError(tex: string, display: boolean): string | null {
    try {
        page.convert(tex, { display, end: STATE.COMPILED }); // parse to MathML, no output
        return null;
    } catch (error) {
        return (error as Error).message;
    }
}

/** Each formula on every side of every card the note makes. */
function formulas(note: string): { card: string; tex: string; display: boolean }[] {
    const sides = CardFrontBackUtil.expand(
        CardType.Cloze,
        note,
        settingsWith({ latexClozes: true }),
    ).flatMap((card, i) => [
        { card: `card ${i + 1} front`, text: card.front },
        { card: `card ${i + 1} back`, text: card.back },
    ]);
    return sides.flatMap(({ card, text }) =>
        findMathSpans(text).map((span) => {
            const raw = text.slice(span.start, span.end);
            const display = raw.startsWith("$$");
            const tex = display ? raw.slice(2, -2) : raw.slice(1, -1);
            return { card, tex, display };
        }),
    );
}

const NOTES: [string, string][] = [
    ["simple answer", String.raw`$\cloze{x^2}{square}$ and $\frac{\cloze{a}}{b}$`],
    [
        "cases, one cloze per row (issue #50)",
        String.raw`$$
u[n]= \begin{cases} \cloze[1]{ 1,  & n\geq 0 }{ ??? } \\ \cloze[1]{ 0,  & n<0 }{ ??? } \end{cases}
$$`,
    ],
    [
        "cases, separate cards per row",
        String.raw`$$f(x)=\begin{cases} \cloze{x & x\ge 0} \\ \cloze{-x & x<0}{negative} \end{cases}$$`,
    ],
    [
        "matrix, one cell and a whole row",
        String.raw`$$\begin{pmatrix} \cloze{a} & b \\ \cloze{c & d}{row} \end{pmatrix}$$`,
    ],
    [
        "aligned, across the alignment mark",
        String.raw`$$\begin{aligned} \cloze{f(x) &= x^2 + 2x}{expand} \\ &= x(x+2) \end{aligned}$$`,
    ],
    [
        "array, several rows with spacing",
        String.raw`$$\begin{array}{cc} \cloze{1 & 2 \\[2pt] 3 & 4}{all} \end{array}$$`,
    ],
    [
        "a whole nested matrix as the answer",
        String.raw`$$A=\cloze{\begin{bmatrix} 1 & 0 \\ 0 & 1 \end{bmatrix}}{identity}$$`,
    ],
    [
        "escaped ampersand in text",
        String.raw`$\cloze{\text{Q\&A}}{abbr}$ and $\begin{cases}\cloze[1]{a}&\cloze[2]{b}\end{cases}$`,
    ],
];

describe("MathJax accepts every math cloze card side", () => {
    test.each(NOTES)("%s", (_name, note) => {
        const found = formulas(note);
        expect(found.length).toBeGreaterThan(0);
        const errors = found
            .map((f) => ({ ...f, error: mathJaxError(f.tex, f.display) }))
            .filter((f) => f.error !== null);
        expect(errors).toEqual([]);
    });

    test("the check itself catches the issue #50 error", () => {
        expect(
            mathJaxError(String.raw`\begin{cases}{\color{blue}{1, & n}}\end{cases}`, true),
        ).toMatch(/Misplaced &/);
    });
});
