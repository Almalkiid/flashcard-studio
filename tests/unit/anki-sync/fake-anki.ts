/**
 * AnkiConnect's request function (`AnkiRequest` in src/anki-sync/anki-connect.ts), written out so the end-to-end spec
 * can serve this fake without type-checking src/. The unit tests hand `request` to `AnkiConnect`, which checks it fits.
 */
type AnkiRequest = (p: {
    url: string;
    method: "POST";
    body: string;
    throw: false;
}) => Promise<{ status: number; text: string }>;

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

/** A card's scheduling fields, as `cardsInfo` reports them. */
export interface FakeCard {
    cardId: number;
    note: number;
    ord: number;
    /** 0 new, 1 learning, 2 review, 3 relearning. */
    type: number;
    /** -1 suspended, 0 new, 1 learning, 2 review, 3 day learning. */
    queue: number;
    /** Review and day-learning cards: Anki's day number; learning cards: epoch seconds. */
    due: number;
    interval: number;
    factor: number;
    reps: number;
    lapses: number;
    left: number;
    /** Epoch seconds. */
    mod: number;
    /** Left out to act as an AnkiConnect whose `cardsInfo` has no flags. */
    flags?: number;
    /** What `/api/v1` `cards.getMany` reports as `fsrsMemory`; null when FSRS is off. */
    fsrsMemory?: { difficulty: number; stabilityDays: number } | null;
}

/** One revlog row, as `getReviewsOfCards` reports it. */
export interface FakeReview {
    id: number;
    ease: number;
    ivl: number;
    lastIvl: number;
    factor: number;
    time: number;
    type: number;
}

type RpcHandler = (params: Record<string, unknown>) => unknown;

/** A JSON-RPC error of `/api/v1`, with its `data.type`. */
export class FakeRpcError extends Error {
    constructor(
        message: string,
        readonly type: string,
        readonly code = 1001,
    ) {
        super(message);
    }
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
    /** Card scheduling state by card id (cards made with `addFakeCard`). */
    readonly cards = new Map<number, FakeCard>();
    /** The deck of a card that is not in its note's deck (a note with cards in two decks, or a filtered deck). */
    readonly cardDecks = new Map<number, string>();
    /** Cards that sit in a filtered deck: `cardsInfo` reports that deck, `deck:filtered` finds them. */
    readonly filteredCards = new Set<number>();
    /** Review history by card id. */
    readonly revlog = new Map<number, FakeReview[]>();
    /** Answers recorded by `answerCards` and `scheduling.answer`, in order. */
    readonly answers: {
        cardId: number;
        ease: number;
        elapsedMs?: number;
        via: "rpc" | "legacy";
    }[] = [];
    /** True to act as Anki closed: every request is refused, as the connection is. */
    closed = false;
    /**
     * True to act as Anki killed while answering: a request during which `closed` turns true gets no reply (it fails as
     * the connection does), and a `multi` runs none of its actions after that point.
     */
    killMidRequest = false;
    /** The action of every request that reached Anki, in order (a `multi` once, not per sub-action). */
    readonly requests: string[] = [];
    /** Whether `/api/v1` exists (false: the port answers 404 there, as an older AnkiConnect). */
    rpc = true;
    readonly rpcHandlers = new Map<string, RpcHandler>();
    readonly rpcCalls: { method: string; params: Record<string, unknown> }[] = [];
    /** The time Anki writes on a new review, epoch milliseconds. */
    nowMs = 1_800_000_000_000;
    /** Anki's day number of today (what `prop:due` counts from). */
    todayIndex = 1000;
    private nextId = 1000;
    private clock = 100;
    private nextToken = 1;

    /** Adds a card's scheduling state; the card id must be on its note's `cards`. */
    addFakeCard(over: Partial<FakeCard> & { cardId: number; note: number }): FakeCard {
        const card: FakeCard = {
            ord: 0,
            type: 0,
            queue: 0,
            due: 1,
            interval: 0,
            factor: 0,
            reps: 0,
            lapses: 0,
            left: 0,
            mod: 10,
            flags: 0,
            ...over,
        };
        this.cards.set(card.cardId, card);
        return card;
    }

    /** Records an answer as Anki would: a revlog row at `nowMs`; false when Anki refuses the card. */
    private answer(cardId: number, ease: number): boolean {
        const card = this.cards.get(cardId);
        if (card === undefined || card.queue < 0) return false;
        const reviews = this.revlog.get(cardId) ?? [];
        reviews.push({
            id: this.nowMs,
            ease,
            ivl: card.interval,
            lastIvl: card.interval,
            factor: card.factor,
            time: 0,
            type: 1,
        });
        this.revlog.set(cardId, reviews);
        card.reps++;
        card.mod = Math.floor(this.nowMs / 1000);
        this.nowMs += 1000;
        return true;
    }

    private cardsOf(params: Record<string, unknown>): number[] {
        return (params.cards as (number | string)[]).map(Number);
    }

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
        this.on("modelFieldNames", (p) => {
            const model = this.models.get(p.modelName as string);
            if (model === undefined)
                throw new Error(`model was not found: ${p.modelName as string}`);
            return [...model.inOrderFields];
        });
        // Like AnkiConnect: the field is added to the type, and every note of the type gets it empty
        this.on("modelFieldAdd", (p) => {
            const model = this.models.get(p.modelName as string);
            if (model === undefined)
                throw new Error(`model was not found: ${p.modelName as string}`);
            const name = p.fieldName as string;
            if (model.inOrderFields.includes(name)) throw new Error("field already exists");
            model.inOrderFields.push(name);
            for (const note of this.notes.values())
                if (note.modelName === model.modelName) note.fields[name] = "";
            return null;
        });
        this.on("deckNames", () => [...this.decks]);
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
        // Like AnkiConnect 25 with Anki 25.09: every field and the tags are replaced by those given; a card whose place
        // the new type has keeps its id and history, a new place gets a new card, and a card with no place stays
        this.on("updateNoteModel", (p) => {
            const n = p.note as {
                id: number;
                modelName: string;
                fields: Record<string, string>;
                tags?: string[];
            };
            const note = this.notes.get(n.id);
            const model = this.models.get(n.modelName);
            if (note === undefined) throw new Error("Note was not found");
            if (model === undefined) throw new Error(`Model '${n.modelName}' not found`);
            note.modelName = n.modelName;
            note.fields = Object.fromEntries(
                model.inOrderFields.map((name) => [name, n.fields[name] ?? ""]),
            );
            note.tags = [...(n.tags ?? [])];
            note.mod = this.clock++;
            const places = model.isCloze
                ? [...note.fields.Text.matchAll(/\{\{c(\d+)::/g)].map(
                      (found) => Number(found[1]) - 1,
                  )
                : model.cardTemplates.map((_template, at) => at);
            const taken = new Set(note.cards.map((id) => this.cards.get(id)?.ord ?? 0));
            for (const ord of new Set(places)) {
                if (taken.has(ord)) continue;
                const cardId = note.noteId * 10 + ord;
                note.cards.push(cardId);
                this.addFakeCard({ cardId, note: note.noteId, ord });
            }
            return null;
        });
        this.on("deleteNotes", (p) => {
            for (const id of p.notes as number[]) {
                const note = this.notes.get(id);
                if (note === undefined) continue;
                for (const cardId of note.cards) this.cards.delete(cardId);
                this.notes.delete(id);
            }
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
        // Like real AnkiConnect: {} for a note id it does not have
        this.on("notesModTime", (p) =>
            (p.notes as number[]).map((id) => {
                const note = this.notes.get(id);
                return note === undefined ? {} : { noteId: note.noteId, mod: note.mod };
            }),
        );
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
                if (note === undefined) return {};
                const card = this.cards.get(id);
                const fields: Partial<FakeCard> = card === undefined ? {} : { ...card };
                delete fields.fsrsMemory;
                return {
                    ...fields,
                    cardId: id,
                    note: note.noteId,
                    deckName: this.cardDecks.get(id) ?? note.deck,
                };
            }),
        );
        this.on("getReviewsOfCards", (p) => {
            const out: Record<string, FakeReview[]> = {};
            for (const id of this.cardsOf(p)) out[String(id)] = [...(this.revlog.get(id) ?? [])];
            return out;
        });
        this.on("answerCards", (p) =>
            (p.answers as { cardId: number; ease: number }[]).map((a) => {
                const ok = this.answer(a.cardId, a.ease);
                if (ok) this.answers.push({ cardId: a.cardId, ease: a.ease, via: "legacy" });
                return ok;
            }),
        );
        const setSuspended = (ids: number[], suspended: boolean): boolean => {
            for (const id of ids) {
                const card = this.cards.get(id);
                if (card === undefined) continue;
                card.queue = suspended ? -1 : [0, 1, 2, 1][card.type];
                card.mod = Math.floor(this.nowMs / 1000);
            }
            return true;
        };
        this.on("suspend", (p) => setSuspended(this.cardsOf(p), true));
        this.on("unsuspend", (p) => setSuspended(this.cardsOf(p), false));
        this.on("setSpecificValueOfCard", (p) => {
            const card = this.cards.get(Number(p.card));
            if (card === undefined) throw new Error("Card was not found");
            const keys = p.keys as string[];
            const values = p.newValues as unknown[];
            keys.forEach((key, at) => {
                (card as unknown as Record<string, unknown>)[key] = Number(values[at]);
            });
            card.mod = Math.floor(this.nowMs / 1000);
            return keys.map(() => true);
        });
        this.on("findCards", (p) => {
            if (p.query === "deck:filtered") return [...this.filteredCards];
            // Like Anki: the cards in a deck or its subdecks, each card in its own deck
            const inDeck = /^deck:"((?:[^"\\]|\\.)*)"$/.exec(p.query as string);
            if (inDeck !== null) {
                const deck = inDeck[1].replace(/\\(.)/g, "$1");
                return [...this.notes.values()].flatMap((note) =>
                    note.cards.filter((id) => {
                        const at = this.cardDecks.get(id) ?? note.deck;
                        return at === deck || at.startsWith(deck + "::");
                    }),
                );
            }
            const filtered = /^cid:([\d,]+) deck:filtered$/.exec(p.query as string);
            if (filtered !== null)
                return filtered[1]
                    .split(",")
                    .map(Number)
                    .filter((id) => this.filteredCards.has(id));
            const found = /^cid:(\d+) prop:due<=(-?\d+)$/.exec(p.query as string);
            if (found === null)
                throw new Error(`fake findCards: unsupported query ${JSON.stringify(p.query)}`);
            const card = this.cards.get(Number(found[1]));
            const ok =
                card !== undefined &&
                (card.queue === 2 || card.queue === 3) &&
                card.due - this.todayIndex <= Number(found[2]);
            return ok ? [card.cardId] : [];
        });
        this.onRpc("scheduling.predict", (p) => {
            const cardId = Number(p.cardId);
            if (!this.cards.has(cardId)) throw new FakeRpcError("Card not found.", "notFound");
            return {
                cardId: String(cardId),
                source: "scheduler",
                stateToken: `tok-${this.nextToken++}`,
                answers: [],
            };
        });
        this.onRpc("scheduling.answer", (p) => {
            const cardId = Number(p.cardId);
            const ease = ["again", "hard", "good", "easy"].indexOf(p.rating as string) + 1;
            if (ease === 0) throw new FakeRpcError("bad rating", "invalidParams", -32602);
            if (typeof p.stateToken !== "string" || p.stateToken === "")
                throw new FakeRpcError("no token", "invalidParams", -32602);
            if (!this.cards.has(cardId)) throw new FakeRpcError("Card not found.", "notFound");
            if (!this.answer(cardId, ease))
                throw new FakeRpcError("Card is suspended.", "invalidState", 1009);
            this.answers.push({ cardId, ease, elapsedMs: p.elapsedMs as number, via: "rpc" });
            return { reviewId: String(this.nowMs - 1000) };
        });
        this.onRpc("cards.getMany", (p) => ({
            items: (p.ids as string[]).map((id, index) => {
                const card = this.cards.get(Number(id));
                if (card === undefined)
                    return {
                        index,
                        error: {
                            code: 1001,
                            message: "Card not found.",
                            data: { type: "notFound" },
                        },
                    };
                return {
                    index,
                    result: {
                        id: String(card.cardId),
                        scheduling: { fsrsMemory: card.fsrsMemory ?? null },
                    },
                };
            }),
        }));
        this.on("findNotes", (p) => {
            const byFsId = /^"FS id:((?:[^"\\]|\\.)*)"$/.exec(p.query as string);
            if (byFsId !== null) {
                const guid = byFsId[1].replace(/\\(.)/g, "$1");
                return [...this.notes.values()]
                    .filter((n) => n.fields["FS id"] === guid)
                    .map((n) => n.noteId);
            }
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
            // Per card, as Anki: a card not listed stays where it is; a filtered card listed is pulled out of its
            // filtered deck (it goes to the deck asked for)
            const moved = new Set(p.cards as number[]);
            for (const id of moved) {
                const note = this.noteOfCard(id);
                if (note === undefined) continue;
                for (const sibling of note.cards)
                    if (!moved.has(sibling) && !this.cardDecks.has(sibling))
                        this.cardDecks.set(sibling, note.deck);
                note.deck = p.deck as string;
                this.cardDecks.delete(id);
                this.filteredCards.delete(id);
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
                    // Killed mid-request: nothing after that point runs (the reply is lost, see `request`)
                    if (this.killMidRequest && this.closed)
                        return { result: null, error: "Anki was killed" };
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

    /** Register (or replace) a `/api/v1` JSON-RPC method. */
    onRpc(method: string, handler: RpcHandler): this {
        this.rpcHandlers.set(method, handler);
        return this;
    }

    private rpcReply(body: string): { status: number; text: string } {
        if (!this.rpc) return { status: 404, text: "Not Found" };
        const req = JSON.parse(body) as {
            id: unknown;
            method: string;
            params?: Record<string, unknown>;
        };
        const reply = (rest: object) => ({
            status: 200,
            text: JSON.stringify({ jsonrpc: "2.0", id: req.id, ...rest }),
        });
        this.rpcCalls.push({ method: req.method, params: req.params ?? {} });
        const handler = this.rpcHandlers.get(req.method);
        if (handler === undefined)
            return reply({ error: { code: -32601, message: "Method not found" } });
        try {
            return reply({ result: handler(req.params ?? {}) });
        } catch (e) {
            if (e instanceof FakeRpcError)
                return reply({
                    error: { code: e.code, message: e.message, data: { type: e.type } },
                });
            return reply({ error: { code: -32603, message: String(e) } });
        }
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
        if (this.closed) throw new Error("net::ERR_CONNECTION_REFUSED");
        if (p.url.endsWith("/api/v1")) return this.rpcReply(p.body);
        const body = JSON.parse(p.body) as { action: string; params?: Record<string, unknown> };
        this.requests.push(body.action);
        const reply = this.reply(body);
        if (this.killMidRequest && this.closed) throw new Error("net::ERR_CONNECTION_RESET");
        return reply;
    };

    private reply(body: { action: string; params?: Record<string, unknown> }): {
        status: number;
        text: string;
    } {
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
    }
}
