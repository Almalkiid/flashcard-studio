import { Deck } from "src/data/decks/deck";
import { DEFAULT_SETTINGS } from "src/data/settings-model";
import { ImportHost } from "src/import-export/anki-importer";

import { deckFromText } from "./deck-from-text";

/** An in-memory vault for the importer: notes and binary files by path. */
export class FakeHost implements ImportHost {
    texts = new Map<string, string>();
    binaries = new Map<string, Uint8Array>();
    folders = new Set<string>();
    /** Every write, in order, to check what was done and in which order. */
    log: string[] = [];

    constructor(private readonly settings = DEFAULT_SETTINGS) {}

    async getExportSource() {
        const root = new Deck("Root", null);
        for (const [path, text] of this.texts) await deckFromText(text, this.settings, path, root);
        return { root, settings: this.settings };
    }

    async exists(path: string): Promise<boolean> {
        return this.texts.has(path) || this.binaries.has(path) || this.folders.has(path);
    }

    async ensureFolder(path: string): Promise<void> {
        const parts = path.split("/").filter((part) => part !== "");
        for (let i = 1; i <= parts.length; i++) this.folders.add(parts.slice(0, i).join("/"));
    }

    async readText(path: string): Promise<string> {
        const text = this.texts.get(path);
        if (text === undefined) throw new Error(`No note at ${path}`);
        return text;
    }

    async createText(path: string, text: string): Promise<void> {
        if (this.texts.has(path)) throw new Error(`${path} exists`);
        this.log.push(`create ${path}`);
        this.texts.set(path, text);
    }

    async processText(path: string, transform: (text: string) => string): Promise<void> {
        this.log.push(`process ${path}`);
        this.texts.set(path, transform(await this.readText(path)));
    }

    async readBinary(path: string): Promise<Uint8Array> {
        const data = this.binaries.get(path);
        if (data === undefined) throw new Error(`No file at ${path}`);
        return data;
    }

    async createBinary(path: string, data: Uint8Array): Promise<void> {
        if (this.binaries.has(path)) throw new Error(`${path} exists`);
        this.log.push(`create ${path}`);
        this.binaries.set(path, data);
    }

    async listNotes(folder: string): Promise<string[]> {
        return Array.from(this.texts.keys()).filter(
            (path) => folder === "" || path.startsWith(folder + "/"),
        );
    }

    private seen = new Map<string, { text: string; mtime: number }>();
    private clock = 0;

    /** Every note with a counter as its mtime that moves when the note's text differs from the last listing. */
    async listAllNotes(): Promise<{ path: string; mtime: number; size: number }[]> {
        this.seen = new Map(
            Array.from(this.texts, ([path, text]) => {
                const before = this.seen.get(path);
                return [path, before?.text === text ? before : { text, mtime: ++this.clock }];
            }),
        );
        return Array.from(this.seen, ([path, { text, mtime }]) => ({
            path,
            mtime,
            size: text.length,
        }));
    }
}
