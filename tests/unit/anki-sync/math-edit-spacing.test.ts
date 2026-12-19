import { restoreMathSpacing } from "src/import-export/export-cloze";
import { formatGuidComment } from "src/import-export/guid-comment";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { settings, setup } from "./sync-setup";

beforeAll(() => unitTestSetupStandardDataStoreAlgorithm(settings));
const A = "Notes/a.md";

test.each([
    ["$\\cloze{\\text{The {x}}^2}$", "$\\cloze[1]{\\text{The {z}}^2}{}$"],
    ["$\\cloze{\\text{The {x} }^2}$", "$\\cloze[1]{\\text{The {z} }^2}{}$"],
    ["$\\sin\\cloze{x}+\\cloze{\\alpha}y$", "$\\sin\\cloze[1]{z}{}+\\cloze[2]{\\alpha}{}y$"],
    [
        "$x=\\cloze{\\sqrt{\\frac{1}{2}}}{\\text{root}}$",
        "$x=\\cloze[1]{\\sqrt{\\frac{1}{3}}}{\\text{root}}$",
    ],
    ["$\\sin\\cloze{ x}+\\cloze{\\alpha }y$", "$\\sin\\cloze[1]{ z}{}+\\cloze[2]{\\alpha }{}y$"],
    ["$\\cloze{\\text{ x } }{ user hint }$", "$\\cloze[1]{\\text{ z } }{ user hint }$"],
    ["$\\sqrt\\cloze{x}$ and ==answer==", "$\\sqrt\\cloze[2]{z}{}$ and ==1;;answer=="],
])(
    "an Anki edit keeps authored spaces without exporting padding to the note: %s",
    async (source, expected) => {
        const over = { latexClozes: true };
        const { runner, vault, fake, store } = setup(
            { [A]: "#flashcards/Spanish\n\n" + source + "\n" },
            over,
        );
        expect(await runner.syncNow()).toMatchObject({ pushed: 1, errors: [] });
        const [remote] = fake.notes.values();
        const guid = remote.fields["FS id"];
        remote.fields.Text =
            "Edit " + remote.fields.Text.replace(/\bx\b(?!=)/g, "z").replace("{2}", "{3}");
        remote.mod = 100_000;
        expect(await runner.syncNow()).toMatchObject({ pulled: 1, pushed: 0, errors: [] });
        expect(vault.texts.get(A)).toBe(
            "#flashcards/Spanish\n\nEdit " + expected + "\n" + formatGuidComment(guid) + "\n",
        );
        vault.log.length = 0;
        expect(await setup({}, over, { fake, vault, store }).runner.syncNow()).toMatchObject({
            pulled: 0,
            pushed: 0,
            errors: [],
            conflicts: [],
        });
        expect(vault.log).toEqual([]);
    },
);

test("restore just the brace gaps originally inserted by the exporter", () => {
    const source = "$\\cloze{\\sqrt{a^{2}}+\\sqrt{b^{2} }}{}$";
    const pulled = "$\\cloze[1]{\\sqrt{a^{3} }+\\sqrt{b^{2} } }{}$";
    expect(restoreMathSpacing(source, pulled)).toBe(
        source.replace("\\cloze{", "\\cloze[1]{").replace("a^{2}", "a^{3}"),
    );
});

test.each([
    "$\\cos x+\\cloze[1]{ x}{}$",
    "$\\sin\\cloze[2]{ x}{}$",
    "$\\sin\\cloze[1]{ x}{}+\\cloze[2]{ z}{}$",
    "$\\sin\\cloze[1]{  x}{}$",
])("preserve received spacing where the source is ambiguous: %s", (pulled) => {
    expect(restoreMathSpacing("$\\sin\\cloze[1]{x}{}$", pulled)).toBe(pulled);
});
