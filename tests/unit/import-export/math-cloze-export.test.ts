/**
 * @jest-environment node
 */
import { applyToNotes } from "src/anki-sync/apply-notes";
import { parserOptionsFromSettings } from "src/cards/parse";
import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { convertAnkiClozes, CURLY_CLOZE_PATTERN, splitClozes } from "src/import-export/anki-cloze";
import { buildApkg, buildTextExport } from "src/import-export/anki-exporter";
import { importNotes } from "src/import-export/anki-importer";
import { openAnkiPackage } from "src/import-export/anki-package-reader";
import { convertClozesToAnki } from "src/import-export/export-cloze";
import { collectExportNotes, collectLinkedCards } from "src/import-export/export-collector";
import { fieldToMarkdown } from "src/import-export/field-to-markdown";
import { markdownToHtml } from "src/import-export/markdown-to-html";
import { loadSql } from "src/import-export/sql-loader";
import { parseTextFile, textFileToNotes } from "src/import-export/text-file-parser";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { deckFromText } from "./helpers/deck-from-text";
import { FakeHost } from "./helpers/fake-host";
import { simpleHtmlToMarkdown } from "./helpers/simple-html-to-markdown";

const settings = {
    ...DEFAULT_SETTINGS,
    clozePatterns: [...DEFAULT_SETTINGS.clozePatterns, CURLY_CLOZE_PATTERN],
    latexClozes: true,
};
const convert = (source: string) => convertClozesToAnki(source, settings.clozePatterns, true);

beforeAll(() => unitTestSetupStandardDataStoreAlgorithm(settings));

describe("math cloze export (#84)", () => {
    test("mixed clozes keep pre-macro package guids while exporting every deletion", async () => {
        // Same vault text and ids as an export made by the previous converter.
        const source = [
            "#flashcards/Spanish",
            "$x=\\cloze{2}{root}$ and ==answer==",
            "==Country== $\\cloze{2}$",
            "==Country== $\\cloze{2}$",
            "$x=\\cloze{2}{root}$ and ==answer==\n<!--anki:pinned-->",
        ].join("\n\n");
        const deck = await deckFromText(source, settings);
        const guids = ["cw-12ca3dad39cfe3", "cw-19a00ed68875ae", "cw-19a00ed68875ae-2", "pinned"];
        const host = { resolve: (): string | null => null, read: async () => new Uint8Array() };
        const SQL = await loadSql();
        for (const personal of [false, true]) {
            const { notes } = await collectExportNotes(deck, settings, personal);
            expect(notes.map((n) => n.guid)).toEqual(guids);
            expect(notes[0].front).toBe("$x={{c2::2::root}}$ and {{c1::answer}}");
            expect(notes[1].front).toBe("{{c1::Country}} ${{c2::2}}$");
            const { bytes } = await buildApkg(notes, host, SQL, personal ? [] : undefined);
            const pack = await openAnkiPackage(bytes, SQL);
            expect(pack.notes.map((n) => n.guid)).toEqual(guids);
        }
    });

    test("the inline formula and multiline matrix become real cards in both export formats", async () => {
        const matrix =
            "\\begin{bmatrix}\n1 \\\\\n2\n\\end{bmatrix}+\\begin{bmatrix}\n3 \\\\\n4 \\\\\n\\end{bmatrix}= ";
        const answer = "\\begin{bmatrix}\n4 \\\\\n6\n\\end{bmatrix} ";
        const input = [
            "#flashcards/Math",
            "Inline $1+1=\\cloze{2}$",
            "$$\n" + matrix + "\\cloze{" + answer + "}\n$$",
            "Other::Card",
        ].join("\n\n");
        const deck = await deckFromText(input, settings);
        const { notes, skipped } = await collectExportNotes(deck, settings);
        expect(skipped).toBe(0);
        expect(notes.map((n) => n.kind)).toEqual(["cloze", "cloze", "basic"]);
        const host = { resolve: (): string | null => null, read: async () => new Uint8Array() };
        const SQL = await loadSql();
        const { bytes } = await buildApkg(notes, host, SQL);
        const pack = await openAnkiPackage(bytes, SQL);
        const expected = [
            "Inline \\(1+1={{c1::2}}\\)",
            "\\[" + matrix + "{{c1::" + answer + "}}\\]",
            "Other",
        ];
        expect(pack.notes.map((n) => n.fields[0])).toEqual(expected);
        const { Collection } = await import("ankipack");
        expect(Collection.open(bytes, SQL).data.cards.map((c) => c.ord)).toEqual([0, 0, 0]);
        const file = parseTextFile(buildTextExport(notes, host).text);
        expect(textFileToNotes(file, "unused").map((n) => n.fields[0])).toEqual(expected);

        // With math masking enabled, importing curly clozes inside TeX would drop the cards again.
        const vault = new FakeHost();
        const result = await importNotes(
            pack.notes,
            pack,
            { targetFolder: "Imported", basicStyle: "multi", keepTags: true },
            {
                host: vault,
                flashcardTag: "#flashcards",
                htmlToMarkdown: simpleHtmlToMarkdown,
                parserOptions: parserOptionsFromSettings(settings),
            },
        );
        expect(result).toMatchObject({ cards: 3, skipped: 0 });
        const [imported] = vault.texts.values();
        expect(imported).toContain("\\cloze[1]{2}{}");
        const again = await collectExportNotes(await deckFromText(imported, settings), settings);
        expect(again.notes.map((n) => n.guid)).toEqual(notes.map((n) => n.guid));
        expect(again.notes[1].front).toContain("{{c1::\\begin{bmatrix}");
    });

    test("plain math hints survive Anki rendering and import without changing note identity", async () => {
        const source =
            "#flashcards/Spanish\n\n$\\cloze{2}{Numerator & denominator}$\n\n$\\cloze{x}{Width #1}$";
        const { notes } = await collectExportNotes(await deckFromText(source, settings), settings);
        expect(notes[0].guid).toBe("cw-59a66612742d3");
        const host = { resolve: (): string | null => null, read: async () => new Uint8Array() };
        const SQL = await loadSql();
        const { bytes } = await buildApkg(notes, host, SQL);
        const pack = await openAnkiPackage(bytes, SQL);
        expect(pack.notes.map((note) => note.fields[0])).toEqual([
            "\\({{c1::2::\\text{Numerator &amp; denominator}{} }}\\)",
            "\\({{c1::x::\\text{Width #1}{} }}\\)",
        ]);
        const vault = new FakeHost();
        await importNotes(
            pack.notes,
            pack,
            { targetFolder: "Imported", basicStyle: "multi", keepTags: true },
            {
                host: vault,
                flashcardTag: "#flashcards",
                htmlToMarkdown: simpleHtmlToMarkdown,
                parserOptions: parserOptionsFromSettings(settings),
            },
        );
        const [imported] = vault.texts.values();
        expect(imported).toContain("\\cloze[1]{2}{Numerator & denominator}");
        expect(imported).toContain("\\cloze[1]{x}{Width #1}");
        expect(markdownToHtml("$a&b+{{c1::x::\\text{A \\& B} }}$", { embed: () => null })).toBe(
            "\\(a&amp;b+{{c1::x::\\text{A \\&amp; B} }}\\)",
        );
    });

    test("Anki keeps each unbraced TeX argument together on the question and answer", async () => {
        const source = [
            "#flashcards/Math",
            "$x^\\cloze{12}$",
            "$x_ \\cloze{n+1}$",
            "$\\sqrt\\cloze{x}$",
            "$\\sqrt[3]\\cloze{a+b}$",
            "$\\frac{1}\\cloze{n+1}$",
            "$\\frac\\cloze{12}{}\\cloze{34}$",
            "$x^\\cloze[aa]{n+1} + y_\\cloze[as]{n+2}$",
            "$x^{\\cloze{12}}$",
        ].join("\n\n");
        const { notes } = await collectExportNotes(await deckFromText(source, settings), settings);
        const host = { resolve: (): string | null => null, read: async () => new Uint8Array() };
        const SQL = await loadSql();
        const { bytes } = await buildApkg(notes, host, SQL);
        const pack = await openAnkiPackage(bytes, SQL);
        const file = parseTextFile(buildTextExport(notes, host).text);
        const expected = [
            "\\(x^&#123;{{c1::12}}&#125;\\)",
            "\\(x_ &#123;{{c1::n+1}}&#125;\\)",
            "\\(\\sqrt&#123;{{c1:: x}}&#125;\\)",
            "\\(\\sqrt[3]&#123;{{c1::a+b}}&#125;\\)",
            "\\(\\frac{1}&#123;{{c1::n+1}}&#125;\\)",
            "\\(\\frac&#123;{{c1::12}}&#125;&#123;{{c2::34}}&#125;\\)",
            "\\(x^&#123;{{c1::{{c2::n+1}}}}&#125; + y_&#123;{{c1::n+2}}&#125;\\)",
            "\\(x^{{{c1::12}}}\\)",
        ];
        expect(pack.notes.map((n) => n.fields[0])).toEqual(expected);
        expect(textFileToNotes(file, "unused").map((n) => n.fields[0])).toEqual(expected);
        // Sync must read exactly the original Markdown, including any author-supplied braces.
        const context = {
            htmlToMarkdown: simpleHtmlToMarkdown,
            resolveMedia: (): string | null => null,
        };
        expect(pack.notes.map((n) => fieldToMarkdown(n.fields[0], context))).toEqual(
            notes.map((n) => n.front),
        );
        expect(pack.notes.map((n) => n.guid)).toEqual(notes.map((n) => n.guid));
    });

    test("a cloze spanning matrix cells or rows keeps the alignment separators exposed", () => {
        const convertMath = (body: string) =>
            markdownToHtml(convert("$\\begin{pmatrix}a^{2}\\cloze{" + body + "}\\end{pmatrix}$"), {
                embed: () => null,
            });
        expect(convertMath("+1 & 2")).toContain("a^{2}{{c1::+1 &amp; 2}}");
        expect(convertMath("+1 \\\\ 2")).toContain("a^{2}{{c1::+1 \\\\ 2}}");
    });

    test.each(["A & 50\\%", "use #1 \\& #2", "50% discount", "item\\_id #3"])(
        "plain label %s stays in text mode even with escaped punctuation",
        (hint) => {
            const front = convert("$x^\\cloze{12}{" + hint + "}$");
            const html = markdownToHtml(front, { embed: () => null });
            expect(html).toContain("\\text{" + hint.replace(/&/g, "&amp;") + "}{} ");
            const context = {
                htmlToMarkdown: simpleHtmlToMarkdown,
                resolveMedia: (): string | null => null,
            };
            expect(fieldToMarkdown(html, context)).toBe(front);
        },
    );

    test("escaped currency signs cannot split a cloze across Anki math delimiters", async () => {
        const source = "#flashcards/Math\n\nCost $\\cloze{\\$20}$ and $\\text{US\\$} \\cloze{30}$";
        const { notes } = await collectExportNotes(await deckFromText(source, settings), settings);
        const host = { resolve: (): string | null => null, read: async () => new Uint8Array() };
        const SQL = await loadSql();
        const { bytes } = await buildApkg(notes, host, SQL);
        const expected = "Cost \\({{c1::\\$20}}\\) and \\(\\text{US\\$} {{c2::30}}\\)";
        const pack = await openAnkiPackage(bytes, SQL);
        expect(pack.notes.map((n) => n.fields[0])).toEqual([expected]);
        const file = parseTextFile(buildTextExport(notes, host).text);
        expect(textFileToNotes(file, "unused").map((n) => n.fields[0])).toEqual([expected]);
    });

    test("a sync edit to a formula writes a readable macro without changing its guid", async () => {
        const text = "#flashcards/Math\n\n$x=\\cloze{2}$\n<!--anki:g1-->\n";
        const host = new FakeHost();
        host.texts.set("Notes/a.md", text);
        const { cards } = await collectLinkedCards(await deckFromText(text, settings), settings, [
            "Math",
        ]);
        const result = await applyToNotes(
            host,
            [
                {
                    kind: "pull-update",
                    card: cards[0],
                    note: {
                        noteId: 1,
                        fsId: "g1",
                        deck: "Math",
                        modelName: "Flashcard Studio Cloze",
                        fieldsMarkdown: { front: "$x={{c1::3::root}}$", back: "" },
                        tags: [],
                        mod: 8,
                    },
                },
            ],
            {
                settings,
                targetFolder: "Imported",
                flashcardTag: "#flashcards",
                htmlToMarkdown: simpleHtmlToMarkdown,
            },
        );
        expect(result.failed).toEqual([]);
        expect(host.texts.get("Notes/a.md")).toBe(
            text.replace("\\cloze{2}", "\\cloze[1]{3}{root}"),
        );
    });

    test("only deletions inside math become macros, and only with math masking on", () => {
        const source = "$x={{c1::a}}$ and {{c2::value}} then $y={{c1::b}}$";
        const marked = convertAnkiClozes(source, true);
        expect(marked).toBe("$x=\\cloze[1]{a}{}$ and {{2;;value}} then $y=\\cloze[1]{b}{}$");
        expect(convert(marked)).toBe(source);
        expect(convertAnkiClozes(source)).toBe("$x={{1;;a}}$ and {{2;;value}} then $y={{1;;b}}$");
    });

    test("macro and prose deletions use the same numbering as the review and sync", async () => {
        const text = "$x=\\cloze{2}{root}$ and ==answer==";
        expect(convert(text)).toBe("$x={{c2::2::root}}$ and {{c1::answer}}");
        const deck = await deckFromText("#flashcards/Math\n\n" + text, settings);
        const { cards, notSynced } = await collectLinkedCards(deck, settings, ["Math"]);
        expect(notSynced).toEqual([]);
        expect(cards).toHaveLength(1);
        expect(cards[0]).toMatchObject({
            front: convert(text),
            clozeNumbers: [1, 2],
            srSegments: 2,
        });
    });

    test("numbered and overlapping groups keep their ordinals and hints", () => {
        expect(convert("$a=\\cloze[2]{1},b=\\cloze[1]{2}{hint}$")).toBe(
            "$a={{c2::1}},b={{c1::2::hint}}$",
        );
        expect(convert("$\\cloze[aa]{x} + \\cloze[as]{y}$")).toBe(
            "${{c1::{{c2::x}}}} + {{c1::y}}$",
        );
    });

    test("TeX braces cannot close Anki's deletion early or create extra curly clozes", () => {
        const output = convert("$\\frac{{a}}{b}=\\cloze{\\sqrt{\\frac{1}{2}}}$");
        expect(splitClozes(output)).toEqual([
            "$\\frac{{a}}{b}=",
            { text: "\\sqrt{\\frac{1}{2} } ", ids: [1], hint: "" },
            "$",
        ]);
    });

    test("revealing a formula cannot merge a command with its neighbouring letter", () => {
        expect(convert("$\\sin\\cloze{x} + \\cloze{\\alpha}y$")).toBe(
            "$\\sin{{c1:: x}} + {{c2::\\alpha }}y$",
        );
    });

    test("disabled or malformed macros alone never make cards", () => {
        expect(convertClozesToAnki("$\\cloze{2}$", settings.clozePatterns)).toBeNull();
        expect(convert("$\\cloze{broken$")).toBeNull();
        expect(convert("$\\frac{{a}}{b}$")).toBeNull();
    });

    test("display math preserves line breaks, double backslashes and embedded operators", () => {
        const html = (s: string) => markdownToHtml(s, { embed: () => null });
        expect(html("Top\n$$\r\na & b \\\\\r\n- x < y\n$$\nBottom")).toBe(
            "Top<br>\\[a &amp; b \\\\\n- x &lt; y\\]<br>Bottom",
        );
        expect(html("~~~\n$$\n1\n$$\n~~~")).toBe("<pre><code>$$\n1\n$$</code></pre>");
    });
});

describe("spaces export adds next to TeX commands come off again on import", () => {
    test.each([
        ["$\\alpha\\cloze[1]{b}{}$", "$\\alpha{{c1:: b}}$"],
        ["$\\cloze[1]{\\beta}{}x$", "${{c1::\\beta }}x$"],
        ["$\\cloze[1]{\\beta}{h}x$", "${{c1::\\beta ::h}}x$"],
        ["$\\cloze[aa]{\\beta}{}x$", "${{c1::{{c2::\\beta }}}}x$"],
    ])("%s round-trips through Anki unchanged", (vault, anki) => {
        expect(convert(vault)).toBe(anki);
        expect(convertAnkiClozes(anki, true)).toBe(vault);
    });
    test("a space the person typed in the formula is kept", () => {
        expect(convertAnkiClozes("$x = {{c1:: b}}$", true)).toBe("$x = \\cloze[1]{ b}{}$");
    });
});
