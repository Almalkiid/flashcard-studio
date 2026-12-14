import type { AnkiRequest } from "src/anki-sync/anki-connect";

type Handler = (params: Record<string, unknown>) => unknown;

export interface FakeModel {
    modelName: string;
    inOrderFields: string[];
    css: string;
    isCloze: boolean;
    cardTemplates: { Name: string; Front: string; Back: string }[];
}

export interface FakeNote {
    noteId: number;
    modelName: string;
    /** Field values by name, in the note type's order. */
    fields: Record<string, string>;
    tags: string[];
    deck: string;
    mod: number;
    cards: number[];
}

/** An in-memory AnkiConnect for tests. Later tasks register more actions with `on`. */
export class FakeAnki {
    version = 6;
    profile = "User 1";
    readonly handlers = new Map<string, Handler>();
    /** Note types by name, as `createModel` stored them. */
    readonly models = new Map<string, FakeModel>();
    readonly calls: { action: string; params: Record<string, unknown> }[] = [];
    readonly notes = new Map<number, FakeNote>();
    readonly decks = new Set<string>(["Default"]);
    /** Media files by name, as base64 text. */
    readonly media = new Map<string, string>();
    private nextId = 1000;
    private clock = 100;

    /** Adds a note directly, as if it had been made in Anki. */
    addFakeNote(over: Partial<FakeNote> & { fields: Record<string, string> }): FakeNote {
        const noteId = over.noteId ?? this.nextId++;
        const note: FakeNote = {
            noteId,
            modelName: "Basic",
            tags: [],
            deck: "Default",
            mod: this.clock++,
            cards: [noteId * 10],
            ...over,
        };
        this.notes.set(noteId, note);
        this.decks.add(note.deck);
        return note;
    }

    private noteOfCard(cardId: number): FakeNote | undefined {
        return [...this.notes.values()].find((n) => n.cards.includes(cardId));
    }

    constructor() {
        this.on("version", () => this.version);
        this.on("getActiveProfile", () => this.profile);
        this.on("modelNames", () => [...this.models.keys()]);
        this.on("createModel", (p) => {
            const name = p.modelName as string;
            if (this.models.has(name)) throw new Error("Model name already exists");
            const model: FakeModel = {
                modelName: name,
                inOrderFields: p.inOrderFields as string[],
                css: (p.css as string | undefined) ?? "",
                isCloze: p.isCloze === true,
                cardTemplates: p.cardTemplates as FakeModel["cardTemplates"],
            };
            this.models.set(name, model);
            return model;
        });
        this.on("createDeck", (p) => {
            this.decks.add(p.deck as string);
            return 1;
        });
        this.on("addNote", (p) => {
            const n = p.note as {
                deckName: string;
                modelName: string;
                fields: Record<string, string>;
                tags?: string[];
            };
            const model = this.models.get(n.modelName);
            if (model === undefined) throw new Error(`model was not found: ${n.modelName}`);
            if (!this.decks.has(n.deckName)) throw new Error(`deck was not found: ${n.deckName}`);
            const fields: Record<string, string> = {};
            for (const name of model.inOrderFields) fields[name] = n.fields[name] ?? "";
            return this.addFakeNote({
                modelName: n.modelName,
                deck: n.deckName,
                fields,
                tags: n.tags ?? [],
            }).noteId;
        });
        this.on("updateNoteFields", (p) => {
            const n = p.note as { id: number; fields: Record<string, string> };
            const note = this.notes.get(n.id);
            if (note === undefined) throw new Error("Note was not found");
            for (const [name, value] of Object.entries(n.fields)) {
                if (!(name in note.fields)) throw new Error(`no field ${name}`);
                note.fields[name] = value;
            }
            note.mod = this.clock++;
            return null;
        });
        this.on("addTags", (p) => {
            for (const id of p.notes as number[]) {
                const note = this.notes.get(id);
                if (note === undefined) continue;
                for (const tag of (p.tags as string).split(" ").filter((t) => t !== ""))
                    if (!note.tags.includes(tag)) note.tags.push(tag);
            }
            return null;
        });
        this.on("notesInfo", (p) =>
            (p.notes as number[]).map((id) => {
                const note = this.notes.get(id);
                if (note === undefined) return {};
                const fields: Record<string, { value: string; order: number }> = {};
                Object.entries(note.fields).forEach(([name, value], order) => {
                    fields[name] = { value, order };
                });
                return {
                    noteId: note.noteId,
                    modelName: note.modelName,
                    tags: [...note.tags],
                    fields,
                    mod: note.mod,
                    cards: [...note.cards],
                };
            }),
        );
        this.on("cardsInfo", (p) =>
            (p.cards as number[]).map((id) => {
                const note = this.noteOfCard(id);
                return note === undefined
                    ? {}
                    : { cardId: id, note: note.noteId, deckName: note.deck };
            }),
        );
        this.on("findNotes", (p) => {
            const found = /^deck:"((?:[^"\\]|\\.)*)"$/.exec(p.query as string);
            if (found === null)
                throw new Error(`fake findNotes: unsupported query ${JSON.stringify(p.query)}`);
            const deck = found[1].replace(/\\(.)/g, "$1");
            return [...this.notes.values()]
                .filter((n) => n.deck === deck || n.deck.startsWith(deck + "::"))
                .map((n) => n.noteId);
        });
        this.on("changeDeck", (p) => {
            this.decks.add(p.deck as string);
            for (const id of p.cards as number[]) {
                const note = this.noteOfCard(id);
                if (note !== undefined) note.deck = p.deck as string;
            }
            return null;
        });
        this.on("storeMediaFile", (p) => {
            this.media.set(p.filename as string, p.data as string);
            return p.filename;
        });
        // Like real AnkiConnect: false for a file the media folder does not have
        this.on("retrieveMediaFile", (p) => this.media.get(p.filename as string) ?? false);
        // Like real AnkiConnect: each sub-action is answered as a {result, error} envelope.
        this.on("multi", (p) =>
            (p.actions as { action: string; params?: Record<string, unknown> }[]).map(
                (a): { result: unknown; error: string | null } => {
                    try {
                        if (!this.handlers.has(a.action))
                            throw new Error(`unsupported action: ${a.action}`);
                        return {
                            result: this.run(a.action, a.params ?? {}),
                            error: null,
                        };
                    } catch (e) {
                        return { result: null, error: e instanceof Error ? e.message : String(e) };
                    }
                },
            ),
        );
    }

    /** Register (or replace) an action. */
    on(action: string, handler: Handler): this {
        this.handlers.set(action, handler);
        return this;
    }

    private run(action: string, params: Record<string, unknown>): unknown {
        this.calls.push({ action, params });
        const handler = this.handlers.get(action);
        if (handler === undefined) return null;
        return handler(params);
    }

    readonly request: AnkiRequest = async (p) => {
        const body = JSON.parse(p.body) as { action: string; params?: Record<string, unknown> };
        if (!this.handlers.has(body.action)) {
            return {
                status: 200,
                text: JSON.stringify({ result: null, error: `unsupported action: ${body.action}` }),
            };
        }
        try {
            const result = this.run(body.action, body.params ?? {});
            return { status: 200, text: JSON.stringify({ result, error: null }) };
        } catch (e) {
            return {
                status: 200,
                text: JSON.stringify({
                    result: null,
                    error: e instanceof Error ? e.message : String(e),
                }),
            };
        }
    };
}
