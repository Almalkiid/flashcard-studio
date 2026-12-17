/**
 * A card whose kind (basic, reversed, cloze) is no longer its Anki note's: neither side's text is written until the
 * user changes the note's type, with the panel's button when no Anki card or field is lost by it, else in Anki.
 */
import { cardHash } from "src/anki-sync/card-text";
import { modelFor } from "src/anki-sync/note-types";
import { SyncAction } from "src/anki-sync/plan-sync";
import { choicesFor } from "src/anki-sync/resolve";

import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeNote } from "./fake-anki";
import { settings, setup } from "./sync-setup";

beforeAll(() => unitTestSetupStandardDataStoreAlgorithm(settings));

const A = "Notes/a.md";
const CONTROL = "plain::card";
const TEXT = {
    basic: "hola::hello",
    reversed: "hola:::hello",
    cloze: "The capital is ==Madrid==",
};
type Kind = keyof typeof TEXT;

/** A linked card of a kind with its Anki cards (one per place, in review), and a control card. */
async function linked(kind: Kind) {
    const made = setup({ [A]: `#flashcards/Spanish\n\n${TEXT[kind]}\n\n${CONTROL}\n` });
    const { fake, vault, runner } = made;
    await runner.syncNow();
    const note = [...fake.notes.values()].find((one) => one.fields.Front !== "plain");
    const control = [...fake.notes.values()].find((one) => one.fields.Front === "plain");
    const ords = kind === "reversed" ? [0, 1] : [0];
    note.cards = ords.map((ord) => note.noteId * 10 + ord);
    for (const ord of ords)
        fake.addFakeCard({
            cardId: note.cards[ord],
            note: note.noteId,
            ord,
            type: 2,
            queue: 2,
            due: fake.todayIndex + 5,
            interval: 5,
            factor: 2500,
            reps: 7,
        });
    await runner.syncNow();
    const edit = (from: string, to: string) => {
        const before = vault.texts.get(A);
        vault.texts.set(A, before.replace(from, to));
        expect(vault.texts.get(A)).not.toBe(before);
    };
    return { ...made, note, control, edit };
}

const waiting = (actions: SyncAction[]) =>
    actions.filter((one) => one.kind === "unlinked" && one.reason === "type-changed");
const fieldsOf = (note: FakeNote) => JSON.stringify([note.modelName, note.fields, note.tags]);

const pairs: [Kind, Kind, boolean][] = [
    ["basic", "reversed", true],
    ["basic", "cloze", true],
    ["cloze", "basic", true],
    ["cloze", "reversed", true],
    ["reversed", "basic", false],
    ["reversed", "cloze", false],
];

test.each(pairs)("%s to %s: waits, and is never reported as sent", async (from, to, offered) => {
    const { fake, vault, runner, note, control, edit } = await linked(from);
    const before = fieldsOf(note);
    edit(TEXT[from], TEXT[to]);
    const text = vault.texts.get(A);
    for (let pass = 0; pass < 2; pass++) {
        const report = await runner.syncNow();
        expect([report.pushed, report.pulled, report.errors]).toEqual([0, 0, []]);
        const [entry] = waiting(report.unlinked);
        expect(choicesFor(entry)).toEqual(offered ? ["change-type"] : []);
        expect(fieldsOf(note)).toBe(before);
        expect(vault.texts.get(A)).toBe(text);
    }
    // The other card goes on as before
    edit(CONTROL, "plain::new card");
    expect((await runner.syncNow()).pushed).toBe(1);
    expect(control.fields.Back).toBe("new card");
    expect(fake.calls.some((call) => call.action === "updateNoteModel")).toBe(false);
});

test.each(pairs.filter(([, , offered]) => offered))(
    "%s to %s: the button changes the type, and keeps the tags and the card's history",
    async (from, to) => {
        const { fake, runner, note, edit } = await linked(from);
        note.tags.push("made-in-anki");
        const [card] = note.cards;
        edit(TEXT[from], TEXT[to]);
        const [entry] = waiting((await runner.syncNow()).unlinked);
        await runner.resolve(entry, "change-type");
        expect(note.modelName).toBe(modelFor(to));
        expect(Object.values(note.fields).join()).toContain(to === "cloze" ? "Madrid" : "hola");
        expect(note.fields["FS id"]).toMatch(/^fs-/);
        expect(note.tags).toContain("made-in-anki");
        expect(note.cards).toHaveLength(to === "reversed" ? 2 : 1);
        expect(fake.cards.get(card)).toMatchObject({ reps: 7, interval: 5 });
        const after = await runner.syncNow();
        expect([after.pushed, after.pulled, after.errors]).toEqual([0, 0, []]);
        expect(after.unlinked).toEqual([]);
    },
);

test("an Anki edit made while the card waits does not overwrite the note", async () => {
    const { fake, vault, runner, note, edit } = await linked("cloze");
    edit(TEXT.cloze, "What is blue?::the sky");
    await runner.syncNow();
    const text = vault.texts.get(A);
    note.fields.Text = "The capital of Spain is {{c1::Madrid}}";
    note.mod += 1000;
    const report = await runner.syncNow();
    expect(vault.texts.get(A)).toBe(text);
    expect(report.conflicts).toEqual([]);
    expect(waiting(report.unlinked)).toHaveLength(1);
    expect(fake.notes.size).toBe(2);
});

test("the button writes nothing when Anki's note changed since it was listed", async () => {
    const { runner, note, edit } = await linked("basic");
    edit(TEXT.basic, TEXT.cloze);
    const [entry] = waiting((await runner.syncNow()).unlinked);
    note.fields.Back = "edited in Anki";
    note.mod += 1000;
    const before = fieldsOf(note);
    await expect(runner.resolve(entry, "change-type")).rejects.toThrow(/changed/);
    expect(fieldsOf(note)).toBe(before);
});

test("undoing the edit ends the wait, with nothing written to Anki", async () => {
    const { runner, note, edit } = await linked("basic");
    const before = fieldsOf(note);
    edit(TEXT.basic, TEXT.cloze);
    await runner.syncNow();
    edit(TEXT.cloze, TEXT.basic);
    const report = await runner.syncNow();
    expect(report.unlinked).toEqual([]);
    expect(report.pushed).toBe(0);
    expect(fieldsOf(note)).toBe(before);
});

test("once the type is changed by hand in Anki, the text goes there", async () => {
    const { fake, runner, note, edit } = await linked("reversed");
    edit(TEXT.reversed, "hola::good morning");
    await runner.syncNow();
    // Anki's own "Change Note Type": the second card is gone
    note.modelName = modelFor("basic");
    fake.cards.delete(note.cards.pop());
    note.mod += 1000;
    const report = await runner.syncNow();
    expect([report.pushed, report.unlinked, report.errors]).toEqual([1, [], []]);
    expect(note.fields.Back).toBe("good morning");
});

test("a note of the user's own type is not changed when another field of it has text", async () => {
    const { runner, note, edit } = await linked("basic");
    // As a card paired with a note made in Anki
    note.modelName = "Vocabulary";
    note.fields = {
        Word: "hola",
        Meaning: "hello",
        Example: "Hola, Ana",
        "FS id": note.fields["FS id"],
    };
    note.mod += 1000;
    await runner.syncNow();
    edit(TEXT.basic, TEXT.cloze);
    const [entry] = waiting((await runner.syncNow()).unlinked);
    expect(choicesFor(entry)).toEqual([]);
    expect(note.fields.Example).toBe("Hola, Ana");
});

test("a reversed card paired with a type of the user's own, whatever its name, is not listed", async () => {
    const { runner, note, edit } = await linked("reversed");
    note.modelName = "Vocabulary";
    note.mod += 1000;
    expect(waiting((await runner.syncNow()).unlinked)).toEqual([]);
    edit("hola:::hello", "hola:::hi");
    expect((await runner.syncNow()).pushed).toBe(1);
    expect(note.fields.Back).toBe("hi");
    edit("hola:::hi", "hola::hi");
    expect(waiting((await runner.syncNow()).unlinked)).toHaveLength(1);
});

test("an AnkiConnect that cannot change types says so, and nothing is written", async () => {
    const { fake, runner, note, edit } = await linked("basic");
    fake.handlers.delete("updateNoteModel");
    edit(TEXT.basic, TEXT.cloze);
    const [entry] = waiting((await runner.syncNow()).unlinked);
    const before = fieldsOf(note);
    await expect(runner.resolve(entry, "change-type")).rejects.toThrow(/Update AnkiConnect/);
    expect(fieldsOf(note)).toBe(before);
});

test("an unedited cloze of a type with another name, linked by an earlier version, is not listed", async () => {
    const { runner, note, store, edit } = await linked("cloze");
    note.modelName = "Lückentext";
    note.fields = { Text: note.fields.Text, Extra: "", "FS id": note.fields["FS id"] };
    note.mod += 1000;
    const state = await store.load("User 1");
    for (const link of Object.values(state.links)) delete link.kind;
    await store.save(state);
    expect((await runner.syncNow()).unlinked).toEqual([]);
    edit("The capital is", "Spain's capital is");
    expect((await runner.syncNow()).pushed).toBe(1);
    expect(note.fields.Text).toBe("Spain's capital is {{c1::Madrid}}");
});

test("a copy of another kind, deleted again, leaves the card as it was", async () => {
    const { vault, runner, note } = await linked("basic");
    note.modelName = "Vocabulary";
    note.mod += 1000;
    await runner.syncNow();
    const text = vault.texts.get(A);
    const [line] = /<!--anki:[^>]+-->/.exec(text.slice(text.indexOf("hola")));
    vault.texts.set(A, `${text}\nhola:::hello\n${line}\n`);
    await runner.syncNow();
    vault.texts.set(A, text);
    expect((await runner.syncNow()).unlinked).toEqual([]);
});

test("the button writes nothing when the card changed in the note since it was listed", async () => {
    const { runner, note, edit } = await linked("basic");
    edit(TEXT.basic, TEXT.reversed);
    const [entry] = waiting((await runner.syncNow()).unlinked);
    edit(TEXT.reversed, TEXT.basic);
    const before = fieldsOf(note);
    await expect(runner.resolve(entry, "change-type")).rejects.toThrow(/Sync again/);
    expect(fieldsOf(note)).toBe(before);
});

test("many waiting cards cost no more requests than one", async () => {
    const requests = async (count: number) => {
        const lines = Array.from({ length: count }, (_, at) => `q${at}::a${at}`);
        const { fake, vault, runner } = setup({
            [A]: `#flashcards/Spanish\n\n${lines.join("\n\n")}\n`,
        });
        await runner.syncNow();
        vault.texts.set(A, vault.texts.get(A).replace(/(q\d+)::/g, "$1:::"));
        await runner.syncNow();
        const before = fake.requests.length;
        expect(waiting((await runner.syncNow()).unlinked)).toHaveLength(count);
        return fake.requests.length - before;
    };
    expect(await requests(60)).toBe(await requests(1));
});

test("an answer to a waiting card is kept without an error, and sent once the type is changed", async () => {
    const { fake, vault, runner, edit, entries } = await linked("basic");
    vault.texts.set(
        A,
        vault.texts.get(A).replace(/(hola::hello\n<!--SR:[^>]*?)-->/, "$1,id=abcd1234-->"),
    );
    edit(TEXT.basic, TEXT.reversed);
    await runner.syncNow();
    const entry = { c: "abcd1234", t: Date.now() + 10, r: 3, ms: 1000, f: A };
    entries.push({ device: "mac", entry } as (typeof entries)[number]);
    const held = await runner.syncNow();
    expect([held.errors, held.reviewsSent]).toEqual([[], 0]);
    await runner.resolve(waiting(held.unlinked)[0], "change-type");
    expect((await runner.syncNow()).reviewsSent).toBe(1);
    expect((await runner.syncNow()).reviewsSent).toBe(0);
    expect(fake.answers).toHaveLength(1);
});

test.each(["Lückentext", "Vocabulary"])(
    "an unedited card an earlier version brought in as basic from cloze text (%s) is not listed",
    async (modelName) => {
        const { vault, runner, note, store } = await linked("basic");
        note.modelName = modelName;
        note.fields = { Front: "{{c1::Paris}} is in France", Back: "the capital" };
        note.mod += 1000;
        // As that version wrote it: the separator in the text protected
        const front = "{{c1:&#58;Paris}} is in France";
        vault.texts.set(A, vault.texts.get(A).replace("hola::hello", `${front}\n?\nthe capital`));
        const state = await store.load("User 1");
        const obsidianHash = cardHash(front, "the capital");
        const ankiMarkdownHash = cardHash(note.fields.Front, note.fields.Back);
        const link = Object.values(state.links).find((one) => one.noteId === note.noteId);
        Object.assign(link, {
            obsidianHash,
            ankiMarkdownHash,
            ankiMod: note.mod,
            kind: undefined,
        });
        await store.save(state);
        const before = fieldsOf(note);
        for (let pass = 0; pass < 2; pass++)
            expect(await runner.syncNow()).toMatchObject({ unlinked: [], pushed: 0, errors: [] });
        expect(fieldsOf(note)).toBe(before);
        // Its kind is known now, so a real change still waits
        vault.texts.set(A, vault.texts.get(A).replace("\n?\n", "\n??\n"));
        expect(waiting((await runner.syncNow()).unlinked)).toHaveLength(1);
    },
);
