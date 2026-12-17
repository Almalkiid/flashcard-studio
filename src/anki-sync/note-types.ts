import type { AnkiConnect } from "src/anki-sync/anki-connect";
import { CARD_CSS, CLOZE_CSS, STOCK_NOTETYPE_NAMES } from "src/import-export/anki-exporter";
import type { ExportKind, LinkedCard } from "src/import-export/export-collector";

const PREFIX = "Flashcard Studio ";
const FS_ID_FIELD = "FS id";
const BASIC_BACK = "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}";

interface ModelSpec {
    modelName: string;
    inOrderFields: string[];
    css: string;
    isCloze: boolean;
    cardTemplates: { Name: string; Front: string; Back: string }[];
}

// Templates and CSS are the ones the .apkg exporter uses. `FS id` is a field only: no template shows it.
const SPECS: ModelSpec[] = [
    {
        modelName: PREFIX + STOCK_NOTETYPE_NAMES.basic,
        inOrderFields: ["Front", "Back", "FS id"],
        css: CARD_CSS,
        isCloze: false,
        cardTemplates: [{ Name: "Card 1", Front: "{{Front}}", Back: BASIC_BACK }],
    },
    {
        modelName: PREFIX + STOCK_NOTETYPE_NAMES.reversed,
        inOrderFields: ["Front", "Back", "FS id"],
        css: CARD_CSS,
        isCloze: false,
        cardTemplates: [
            { Name: "Card 1", Front: "{{Front}}", Back: BASIC_BACK },
            {
                Name: "Card 2",
                Front: "{{Back}}",
                Back: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Front}}",
            },
        ],
    },
    {
        modelName: PREFIX + STOCK_NOTETYPE_NAMES.cloze,
        inOrderFields: ["Text", "Back Extra", "FS id"],
        css: CARD_CSS + CLOZE_CSS,
        isCloze: true,
        cardTemplates: [
            { Name: "Cloze", Front: "{{cloze:Text}}", Back: "{{cloze:Text}}<br>\n{{Back Extra}}" },
        ],
    },
];

/**
 * Creates the plugin's own note types in Anki when missing. An existing one is left as it is, except that one with no
 * `FS id` field gets it (added last): the .apkg export makes types of the same names with only the text fields, and
 * AnkiConnect drops a field the type does not have without an error, so the sync could not tell its notes apart.
 */
export async function ensureNoteTypes(client: AnkiConnect): Promise<void> {
    const existing = new Set(await client.call<string[]>("modelNames"));
    for (const spec of SPECS) {
        if (!existing.has(spec.modelName)) {
            await client.call("createModel", spec);
            continue;
        }
        const fields = await client.call<string[]>("modelFieldNames", {
            modelName: spec.modelName,
        });
        if (!fields.includes(FS_ID_FIELD))
            await client.call("modelFieldAdd", {
                modelName: spec.modelName,
                fieldName: FS_ID_FIELD,
                index: fields.length,
            });
    }
}

export function modelFor(kind: ExportKind): string {
    return PREFIX + STOCK_NOTETYPE_NAMES[kind];
}

/** The kind of card a note of a type makes: by the plugin's own types, else by the type's name. */
export function kindOfModel(modelName: string): ExportKind {
    if (modelName === modelFor("cloze") || /cloze/i.test(modelName)) return "cloze";
    if (modelName === modelFor("reversed") || /revers/i.test(modelName)) return "reversed";
    return "basic";
}

const OWN_KINDS: ExportKind[] = ["basic", "reversed", "cloze"];

/** Whether a note type is one of the plugin's own (see {@link ensureNoteTypes}). */
export const isOwnModel = (modelName: string): boolean =>
    OWN_KINDS.some((kind) => modelFor(kind) === modelName);

/**
 * Whether a card of a kind can be written into a note of a type. The plugin's own types are for one kind each. Any other
 * type fits when its name says the kind, or when the card had this kind at the last sync (`linkedKind`: a name like
 * "Vocabulary" does not tell); for a link from before that was recorded, only a cloze is told from the rest.
 */
export function kindFits(kind: ExportKind, modelName: string, linkedKind?: ExportKind): boolean {
    const named = kindOfModel(modelName);
    if (isOwnModel(modelName)) return named === kind;
    if (named === kind && /basic|revers|cloze/i.test(modelName)) return true;
    if (linkedKind !== undefined) return linkedKind === kind;
    return (named === "cloze") === (kind === "cloze");
}

/** The Anki note fields for a card. The card must already have a guid. */
export function fieldsFor(
    card: LinkedCard,
    html: { front: string; back: string },
): Record<string, string> {
    if (card.guid === null) throw new Error("fieldsFor: card has no guid; assign one first");
    if (card.kind === "cloze")
        return { Text: html.front, "Back Extra": html.back, "FS id": card.guid };
    return { Front: html.front, Back: html.back, "FS id": card.guid };
}
