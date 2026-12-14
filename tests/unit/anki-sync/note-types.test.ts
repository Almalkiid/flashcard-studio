import { AnkiConnect } from "src/anki-sync/anki-connect";
import { ensureNoteTypes, fieldsFor, modelFor } from "src/anki-sync/note-types";
import type { LinkedCard } from "src/import-export/export-collector";

import { FakeAnki } from "./fake-anki";

const setup = (): { fake: FakeAnki; client: AnkiConnect } => {
    const fake = new FakeAnki();
    return { fake, client: new AnkiConnect("http://127.0.0.1:8765", fake.request) };
};
const created = (fake: FakeAnki): number =>
    fake.calls.filter((c) => c.action === "createModel").length;

describe("ensureNoteTypes", () => {
    test("creates the three types once, then nothing", async () => {
        const { fake, client } = setup();
        await ensureNoteTypes(client);
        expect(created(fake)).toBe(3);
        expect([...fake.models.keys()].sort()).toEqual([
            "Flashcard Studio Basic",
            "Flashcard Studio Basic (and reversed card)",
            "Flashcard Studio Cloze",
        ]);
        await ensureNoteTypes(client);
        expect(created(fake)).toBe(3);
        expect(fake.models.get("Flashcard Studio Cloze")?.isCloze).toBe(true);
        expect(
            fake.models.get("Flashcard Studio Basic (and reversed card)")?.cardTemplates,
        ).toHaveLength(2);
        expect(fake.models.get("Flashcard Studio Cloze")?.inOrderFields).toEqual([
            "Text",
            "Back Extra",
            "FS id",
        ]);
    });

    test("leaves an existing type with an extra field as it is", async () => {
        const { fake, client } = setup();
        const own = {
            modelName: "Flashcard Studio Basic",
            inOrderFields: ["Front", "Back", "FS id", "Mine"],
            css: "",
            isCloze: false,
            cardTemplates: [] as { Name: string; Front: string; Back: string }[],
        };
        fake.models.set(own.modelName, own);
        await ensureNoteTypes(client);
        expect(fake.models.get("Flashcard Studio Basic")).toBe(own);
        expect(own.inOrderFields).toContain("Mine");
        expect(created(fake)).toBe(2);
    });

    test("existing type without FS id gets the field (a type the .apkg export made)", async () => {
        const { fake, client } = setup();
        fake.models.set("Flashcard Studio Basic", {
            modelName: "Flashcard Studio Basic",
            inOrderFields: ["Front", "Back"],
            css: "",
            isCloze: false,
            cardTemplates: [{ Name: "Card 1", Front: "{{Front}}", Back: "{{Back}}" }],
        });
        const exported = fake.addFakeNote({
            modelName: "Flashcard Studio Basic",
            fields: { Front: "hola", Back: "hello" },
        });
        await ensureNoteTypes(client);
        expect(fake.models.get("Flashcard Studio Basic")?.inOrderFields).toEqual([
            "Front",
            "Back",
            "FS id",
        ]);
        expect(exported.fields).toEqual({ Front: "hola", Back: "hello", "FS id": "" });
        expect(created(fake)).toBe(2);
        // Once added, it is not added again
        await ensureNoteTypes(client);
        expect(fake.calls.filter((c) => c.action === "modelFieldAdd")).toHaveLength(1);
    });

    test("templates never show FS id", async () => {
        const { fake, client } = setup();
        await ensureNoteTypes(client);
        for (const m of fake.models.values())
            for (const t of m.cardTemplates) {
                expect(t.Front).not.toContain("FS id");
                expect(t.Back).not.toContain("FS id");
            }
    });
});

describe("modelFor / fieldsFor", () => {
    const card = (kind: string, guid: string | null): LinkedCard =>
        ({ kind, guid }) as unknown as LinkedCard;
    test("model names", () => {
        expect(modelFor("basic")).toBe("Flashcard Studio Basic");
        expect(modelFor("reversed")).toBe("Flashcard Studio Basic (and reversed card)");
        expect(modelFor("cloze")).toBe("Flashcard Studio Cloze");
    });
    test("fields", () => {
        const html = { front: "<b>f</b>", back: "b" };
        expect(fieldsFor(card("basic", "g1"), html)).toEqual({
            Front: "<b>f</b>",
            Back: "b",
            "FS id": "g1",
        });
        expect(fieldsFor(card("reversed", "g1"), html)).toEqual({
            Front: "<b>f</b>",
            Back: "b",
            "FS id": "g1",
        });
        expect(fieldsFor(card("cloze", "g2"), html)).toEqual({
            Text: "<b>f</b>",
            "Back Extra": "b",
            "FS id": "g2",
        });
    });
    test("throws without a guid", () => {
        expect(() => fieldsFor(card("basic", null), { front: "", back: "" })).toThrow();
    });
});
