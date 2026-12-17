/**
 * Cards made in Anki: what the sync remembers of one is the card as it reads in the note, so nothing goes back to Anki
 * until somebody edits it, and a cloze can always be read once it is in a note.
 */
import { NOT_READ_BACK } from "src/anki-sync/apply-notes";
import { CURLY_CLOZE_PATTERN } from "src/import-export/anki-cloze";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { settings, setup } from "./sync-setup";

beforeAll(() => unitTestSetupStandardDataStoreAlgorithm(settings));

const P = "Flashcards/Imported/Spanish/Spanish.md";
const NOTE = "#flashcards/Spanish\n<!--anki-deck:Spanish-->\n\nz::y\n";
const CURLY = { clozePatterns: [...settings.clozePatterns, CURLY_CLOZE_PATTERN] };
const CLOZE = { Text: "{{c1::Paris}} is in France", "Back Extra": "" };

const corpus: [string, string, string, string][] = [
    ["a separator in the question", "Basic", "use std::cout in C++", "yes::no"],
    ["a line with only ?", "Basic", "line one<br>?<br>line two", "back"],
    ["a tag first", "Basic", "#hashtag first", "back"],
    ["a list", "Basic", "q", "<ul><li>one</li><li>two</li></ul>"],
    ["numbers", "Basic", "1. first", "2. second"],
    ["blank lines", "Basic", "a<br><br>b", "c<br><br><br>d"],
    ["character references", "Basic", "a &amp; b &lt; c", "x &gt; y"],
    ["stars and underscores", "Basic", "2 * 3 * 4", "a_b_c _d_"],
    ["code", "Basic", "q<pre><code>if a::b\n  c</code></pre>", "b"],
    ["maths", "Basic", "\\(a_1 + b_2\\)", "\\[x^2\\]"],
    ["a highlight", "Basic", "a ==b== c", "d"],
    ["a cloze with a hint", "Cloze", "{{c1::Paris}} is in {{c2::France::country}}", "extra"],
    ["a cloze with blank lines", "Cloze", "{{c1::a}}<br><br>b", "x<br><br>y"],
    ["a cloze with a separator", "Cloze", "{{c1::std::cout}} prints", ""],
    ["a cloze with a number left out", "Cloze", "{{c1::a}} {{c3::b}}", ""],
    ["a comment", "Basic", "a <!--x--> b", "c"],
    ["hard spaces", "Basic", "a&nbsp;b", "c&nbsp;"],
    ["a reversed card", "Basic (and reversed card)", "perro", "dog"],
    ["a line of dashes", "Basic", "q", "---"],
    ["a quote", "Basic", "&gt; q", "> z"],
    ["curly brackets", "Basic", "{{x}}", "a{{c1::b}}"],
    ["a schedule comment", "Basic", "a", "<!--SR:!2026-01-01,3,250-->b"],
    ["colours", "Basic", "what is std::cout", '<span style="color: red">a stream</span>'],
];

test.each(corpus)("%s: not rewritten in Anki by later syncs", async (_name, modelName, f, b) => {
    const { fake, vault, runner } = setup({ [P]: NOTE }, CURLY);
    const note = fake.addFakeNote({
        deck: "Spanish",
        modelName,
        fields: modelName === "Cloze" ? { Text: f, "Back Extra": b } : { Front: f, Back: b },
    });
    const control = fake.addFakeNote({ deck: "Spanish", fields: { Front: "plain", Back: "card" } });
    const before = JSON.stringify(note.fields);
    expect((await runner.syncNow()).pulled).toBe(2);
    const text = vault.texts.get(P);
    for (let pass = 0; pass < 2; pass++) {
        const later = await runner.syncNow();
        expect(later.pushed).toBe(0);
        expect(later.deletions).toEqual([]);
        expect(later.conflicts).toEqual([]);
    }
    expect(JSON.stringify(note.fields)).toBe(before);
    expect(vault.texts.get(P)).toBe(text);
    expect(text).toContain("plain");
    expect(control.fields).toEqual({ Front: "plain", Back: "card" });
});

test("a real edit in Obsidian of a card made in Anki still reaches Anki", async () => {
    const { fake, vault, runner } = setup({ [P]: NOTE });
    const note = fake.addFakeNote({
        deck: "Spanish",
        fields: { Front: "what is std::cout", Back: "a stream" },
    });
    await runner.syncNow();
    vault.texts.set(P, vault.texts.get(P).replace("a stream", "an output stream"));
    expect((await runner.syncNow()).pushed).toBe(1);
    expect(note.fields.Back).toBe("an output stream");
});

test("a cloze made in Anki can be read with the default settings", async () => {
    const { fake, vault, runner, over } = setup({ [P]: NOTE });
    const note = fake.addFakeNote({ deck: "Spanish", modelName: "Cloze", fields: { ...CLOZE } });
    expect((await runner.syncNow()).pulled).toBe(1);
    expect(over.clozePatterns).toEqual([...settings.clozePatterns, CURLY_CLOZE_PATTERN]);
    expect(over.convertCurlyBracketsToClozes).toBe(true);
    expect((await runner.syncNow()).deletions).toEqual([]);
    vault.texts.set(P, vault.texts.get(P).replace("is in France", "is the capital of France"));
    await runner.syncNow();
    expect(note.fields.Text).toBe("{{c1::Paris}} is the capital of France");
});

test("the cloze style is not touched when no cloze comes from Anki", async () => {
    const { fake, runner, over } = setup({ [P]: NOTE });
    fake.addFakeNote({ deck: "Spanish", fields: { Front: "plain", Back: "card" } });
    await runner.syncNow();
    expect(over.clozePatterns).toBeUndefined();
});

test("a cloze an earlier version left unreadable is not listed as deleted, and can be read again", async () => {
    const first = setup({ [P]: NOTE }, CURLY);
    const note = first.fake.addFakeNote({
        deck: "Spanish",
        modelName: "Cloze",
        fields: { ...CLOZE },
    });
    await first.runner.syncNow();
    // As 0.27.1 left it: the card and its link, and settings that cannot read it
    const { runner, vault, over } = setup({}, {}, first);
    expect((await runner.syncNow()).deletions).toEqual([]);
    expect(over.clozePatterns).toContain(CURLY_CLOZE_PATTERN);
    vault.texts.set(P, vault.texts.get(P).replace("is in France", "is the capital of France"));
    await runner.syncNow();
    expect(note.fields.Text).toBe("{{c1::Paris}} is the capital of France");
});

test("a card whose hidden line is still in its note is never listed as deleted", async () => {
    const { fake, vault, runner } = setup({ [P]: NOTE });
    fake.addFakeNote({ deck: "Spanish", fields: { Front: "plain", Back: "card" } });
    await runner.syncNow();
    const whole = vault.texts.get(P);
    vault.texts.set(P, whole.replace(/plain\n\?\ncard/, "no longer a card"));
    expect(vault.texts.get(P)).not.toBe(whole);
    const broken = await runner.syncNow();
    expect(broken.deletions).toEqual([]);
    expect(broken.notSyncedCards).toHaveLength(1);
    // Deleted with its hidden line: listed, as before
    vault.texts.set(
        P,
        NOTE +
            whole
                .slice(whole.indexOf("z::y\n") + 5)
                .split("plain")[0]
                .trimEnd(),
    );
    expect((await runner.syncNow()).deletions).toHaveLength(1);
});

test("a cloze brought in with the panel's button can be read with the default settings", async () => {
    const { fake, vault, runner, over } = setup({ [P]: NOTE });
    const fields = { ...CLOZE, "FS id": "fs-nobody" };
    fake.addFakeNote({ deck: "Spanish", modelName: "Cloze", fields });
    const { unlinked } = await runner.syncNow();
    expect(unlinked).toMatchObject([{ reason: "orphan-note" }]);
    expect(over.clozePatterns).toBeUndefined();
    await runner.resolve(unlinked[0], "bring-into-obsidian");
    expect(over.clozePatterns).toContain(CURLY_CLOZE_PATTERN);
    expect(vault.texts.get(P)).toContain("{{1;;Paris}} is in France");
    expect((await runner.syncNow()).deletions).toEqual([]);
});

test("a card from Anki that cannot be read as one card is reported and not written; the others are", async () => {
    // A code fence that is never closed takes in every line after it, the next cards too
    const { fake, vault, runner } = setup({ [P]: NOTE });
    fake.addFakeNote({ deck: "Spanish", fields: { Front: "open", Back: "b<br>```<br>c" } });
    const plain = fake.addFakeNote({
        deck: "Spanish",
        fields: { Front: "plain", Back: "card" },
    });
    for (let pass = 0; pass < 2; pass++) {
        const report = await runner.syncNow();
        expect(report.pulled).toBe(pass === 0 ? 1 : 0);
        expect(report.errors.join()).toContain(NOT_READ_BACK);
        expect(report.deletions).toEqual([]);
        expect(vault.texts.get(P)).toContain("plain\n?\ncard\n<!--anki:");
        expect(vault.texts.get(P)).not.toContain("open");
    }
    expect(plain.fields).toEqual({ Front: "plain", Back: "card" });
});

test.each(["Lückentext", "AnKingOverhaul"])(
    "a cloze made in Anki with the type %s is a cloze here too",
    async (modelName) => {
        const { fake, vault, runner } = setup({ [P]: NOTE });
        const fields = { Text: "{{c1::Paris}} is in France", Extra: "" };
        const note = fake.addFakeNote({ deck: "Spanish", modelName, fields: { ...fields } });
        expect(await runner.syncNow()).toMatchObject({ pulled: 1, errors: [] });
        expect(vault.texts.get(P)).toContain("{{1;;Paris}} is in France");
        expect(await runner.syncNow()).toMatchObject({ pushed: 0, deletions: [], unlinked: [] });
        expect(note.fields).toEqual(fields);
    },
);

test.each([
    [{ multilineCardEndMarker: "+++" }],
    [{ multilineCardStartMarker: "START", multilineCardEndMarker: "END" }],
])("cards made in Anki come in one by one with the markers %j", async (markers) => {
    const { fake, vault, runner } = setup({ [P]: NOTE }, markers);
    const made = [1, 2].map((n) => ({ Front: `plain ${n}`, Back: `card ${n}` }));
    const notes = made.map((fields) =>
        fake.addFakeNote({ deck: "Spanish", fields: { ...fields } }),
    );
    expect(await runner.syncNow()).toMatchObject({ pulled: 2, errors: [] });
    const cloze = fake.addFakeNote({ deck: "Spanish", modelName: "Cloze", fields: { ...CLOZE } });
    expect(await runner.syncNow()).toMatchObject({ pulled: 1, pushed: 0, errors: [] });
    const text = vault.texts.get(P);
    expect(await runner.syncNow()).toMatchObject({ pulled: 0, pushed: 0, deletions: [] });
    expect(vault.texts.get(P)).toBe(text);
    expect(notes.map((note) => note.fields)).toEqual(made);
    expect(cloze.fields).toEqual(CLOZE);
});

const OWN = "Notes/own.md";

test("taking a highlight away does not turn on the curly cloze style", async () => {
    const { fake, vault, runner, over } = setup({
        [OWN]: "#flashcards/Spanish\n\nz::y\n\nThe capital is ==Madrid==\n\nToday is {{date}} here\n",
    });
    await runner.syncNow();
    const notes = fake.notes.size;
    expect(notes).toBe(2);
    vault.texts.set(OWN, vault.texts.get(OWN).replace("==Madrid==", "Madrid"));
    const report = await runner.syncNow();
    expect(report.notSyncedCards).toMatchObject([{ reason: "unreadable" }]);
    expect(over.clozePatterns).toBeUndefined();
    expect(fake.notes.size).toBe(notes);
});

test("a card moved to another note and no longer read there is not listed as deleted", async () => {
    const OTHER = "Notes/other.md";
    const { vault, runner } = setup({
        [OWN]: "#flashcards/Spanish\n\nz::y\n\nhola::hello\n",
        [OTHER]: "#flashcards/Spanish\n\nx::y\n",
    });
    await runner.syncNow();
    const whole = vault.texts.get(OWN);
    const [card] = /hola::hello\n<!--anki:[^>]+-->\n/.exec(whole);
    vault.texts.set(OWN, whole.replace(card, ""));
    vault.texts.set(OTHER, vault.texts.get(OTHER) + "\n" + card.replace("::", " "));
    const report = await runner.syncNow();
    expect(report.deletions).toEqual([]);
    expect(report.notSyncedCards).toMatchObject([{ path: OTHER, reason: "unreadable" }]);
    vault.texts.set(OTHER, "#flashcards/Spanish\n\nx::y\n");
    expect((await runner.syncNow()).deletions.length).toBeGreaterThan(0);
});

test("a card from Anki does not run into an open last card of the note", async () => {
    const open = "open\n?\nlast answer";
    const { fake, vault, runner } = setup(
        { [P]: `${NOTE}\n${open}\n` },
        { multilineCardEndMarker: "+++" },
    );
    // The same question with another answer, so the open card gets no hidden line
    fake.addFakeNote({ deck: "Spanish", fields: { Front: "open", Back: "another answer" } });
    const fresh = fake.addFakeNote({ deck: "Spanish", fields: { Front: "new", Back: "card" } });
    await runner.syncNow();
    expect(vault.texts.get(P)).toContain(`${open}\n+++\n`);
    vault.texts.set(P, vault.texts.get(P).replace("last answer", "better answer"));
    await runner.syncNow();
    expect(fresh.fields).toEqual({ Front: "new", Back: "card" });
});

test.each(["open::last  \n", "open::last\t", "open::last\n<!--SR:!2026-12-22,5,250-->  \n"])(
    "cards from Anki come in when the note ends with the unlinked card %j",
    async (open) => {
        const { fake, vault, runner } = setup({ [P]: `${NOTE}\n${open}` });
        // The same question with another answer, so the last card gets no hidden line
        fake.addFakeNote({ deck: "Spanish", fields: { Front: "open", Back: "another answer" } });
        const fresh = fake.addFakeNote({ deck: "Spanish", fields: { Front: "new", Back: "card" } });
        await runner.syncNow();
        expect(vault.texts.get(P)).toContain("new\n?\ncard\n<!--anki:");
        expect(vault.texts.get(P)).toContain(open.trimEnd());
        expect(fresh.fields).toEqual({ Front: "new", Back: "card" });
    },
);
