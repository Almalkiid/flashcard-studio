import type { AnkiRequest } from "src/anki-sync/anki-connect";

type Handler = (params: Record<string, unknown>) => unknown;

export interface FakeModel {
    modelName: string;
    inOrderFields: string[];
    css: string;
    isCloze: boolean;
    cardTemplates: { Name: string; Front: string; Back: string }[];
}

/** An in-memory AnkiConnect for tests. Later tasks register more actions with `on`. */
export class FakeAnki {
    version = 6;
    profile = "User 1";
    readonly handlers = new Map<string, Handler>();
    /** Note types by name, as `createModel` stored them. */
    readonly models = new Map<string, FakeModel>();
    readonly calls: { action: string; params: Record<string, unknown> }[] = [];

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
