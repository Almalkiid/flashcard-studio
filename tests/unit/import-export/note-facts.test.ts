import { formatGuidComment } from "src/import-export/guid-comment";
import { FactsVault, NoteFactsCache } from "src/import-export/note-facts";

/** A vault in memory whose notes carry the mtime the test gives them, and that counts reads. */
class Vault implements FactsVault {
    texts = new Map<string, string>();
    mtimes = new Map<string, number>();
    reads = 0;

    set(path: string, text: string, mtime = 1): void {
        this.texts.set(path, text);
        this.mtimes.set(path, mtime);
    }

    async listNotes(): Promise<string[]> {
        return Array.from(this.texts.keys());
    }

    async listAllNotes(): Promise<{ path: string; mtime: number; size: number }[]> {
        return Array.from(this.texts, ([path, text]) => ({
            path,
            mtime: this.mtimes.get(path) ?? 0,
            size: text.length,
        }));
    }

    unreadable = new Set<string>();

    async readText(path: string): Promise<string> {
        this.reads++;
        if (this.unreadable.has(path)) throw new Error(`cannot read ${path}`);
        return this.texts.get(path) ?? "";
    }
}

const TAG = "#flashcards";
const card = (guid: string): string => `Q::A\n${formatGuidComment(guid)}`;

function fill(vault: Vault): void {
    vault.set(
        "Spanish/Verbs/Verbs.md",
        `#flashcards/Spanish\n<!--anki-deck:Spanish::Verbs-->\n\n${card("g1")}`,
    );
    vault.set(
        "Study/notes.md",
        `#flashcards/Study\n<!--anki-deck-extra:Spanish::Verbs-->\n\n${card("g2")}`,
    );
    vault.set("Old/Old.md", `#flashcards/Old\n\n${card("g3")}`);
    vault.set("Plain/page.md", `just text\n${card("g4")}`);
    vault.set("Plain/empty.md", "nothing");
}

describe("NoteFactsCache", () => {
    it("keeps a value worked out from a note's text until the note changes, per name", async () => {
        const vault = new Vault();
        fill(vault);
        const cache = new NoteFactsCache();
        await cache.read(vault, TAG);
        const lengthOf = (name: string) =>
            cache.derived(vault, "Old/Old.md", name, (text) => text.length);
        vault.reads = 0;
        const first = await lengthOf("length");
        expect(await lengthOf("length")).toBe(first);
        expect(vault.reads).toBe(1);
        // Another name (other settings) is worked out again
        await lengthOf("length, other settings");
        expect(vault.reads).toBe(2);

        await cache.read(vault, TAG);
        vault.reads = 0;
        await lengthOf("length, other settings");
        expect(vault.reads).toBe(0);

        vault.set("Old/Old.md", `${vault.texts.get("Old/Old.md") ?? ""}\nmore`, 2);
        await cache.read(vault, TAG);
        vault.reads = 0;
        expect(await lengthOf("length, other settings")).toBe(first + 5);
        expect(vault.reads).toBe(1);
    });

    it("tells whether line 1 of each note is a tag line", async () => {
        const vault = new Vault();
        fill(vault);
        vault.set("Front/Front.md", `---\na: 1\n---\n${card("g5")}`);
        const { facts } = await new NoteFactsCache().read(vault, TAG);
        const tagLine = Object.fromEntries(facts.map((fact) => [fact.path, fact.tagLine]));
        expect(tagLine["Old/Old.md"]).toBe(true);
        expect(tagLine["Front/Front.md"]).toBe(false);
    });

    it("tells which note holds each guid, every note of the vault included", async () => {
        const vault = new Vault();
        fill(vault);
        const { guidPaths } = await new NoteFactsCache().read(vault, TAG);
        expect(Object.fromEntries(guidPaths)).toEqual({
            "Spanish/Verbs/Verbs.md": ["g1"],
            "Study/notes.md": ["g2"],
            "Old/Old.md": ["g3"],
            "Plain/page.md": ["g4"],
        });
    });

    it("finds notes with a deck line anywhere in the vault", async () => {
        const vault = new Vault();
        fill(vault);
        const { facts } = await new NoteFactsCache().read(vault, TAG);
        const study = facts.find((fact) => fact.path === "Study/notes.md");
        expect(study?.line).toEqual({ kind: "extra", deck: "Spanish::Verbs" });
        expect(study?.tag).toBe("#flashcards/Study");
        expect(study?.guids).toEqual(["g2"]);
    });

    it("includes older notes, those named like their folder", async () => {
        const vault = new Vault();
        fill(vault);
        const { facts } = await new NoteFactsCache().read(vault, TAG);
        const old = facts.find((fact) => fact.path === "Old/Old.md");
        expect(old?.line).toBeNull();
        expect(old?.guids).toEqual(["g3"]);
        expect(facts.map((fact) => fact.path).sort()).toEqual([
            "Old/Old.md",
            "Spanish/Verbs/Verbs.md",
            "Study/notes.md",
        ]);
    });

    it("vaultGuids holds the guids of every note, including study notes", async () => {
        const vault = new Vault();
        fill(vault);
        const { vaultGuids } = await new NoteFactsCache().read(vault, TAG);
        expect(Array.from(vaultGuids).sort()).toEqual(["g1", "g2", "g3", "g4"]);
    });

    it("a warm pass reads no unchanged note", async () => {
        const vault = new Vault();
        fill(vault);
        const cache = new NoteFactsCache();
        expect((await cache.read(vault, TAG)).reads).toBe(5);
        expect((await cache.read(vault, TAG)).reads).toBe(0);
    });

    it("an edited, renamed or deleted note is read again or dropped", async () => {
        const vault = new Vault();
        fill(vault);
        const cache = new NoteFactsCache();
        await cache.read(vault, TAG);
        vault.set("Old/Old.md", `#flashcards/Old\n\n${card("g3")}\n${card("g5")}`, 2);
        const renamed = vault.texts.get("Plain/page.md") ?? "";
        vault.texts.delete("Plain/page.md");
        vault.set("Plain/moved.md", renamed);
        vault.texts.delete("Study/notes.md");
        const after = await cache.read(vault, TAG);
        expect(after.reads).toBe(2);
        expect(Array.from(after.vaultGuids).sort()).toEqual(["g1", "g3", "g4", "g5"]);
        expect(after.facts.map((fact) => fact.path)).not.toContain("Study/notes.md");
        expect((await cache.read(vault, TAG)).reads).toBe(0);
    });

    it("re-reads a note whose size changed at the same mtime", async () => {
        const vault = new Vault();
        fill(vault);
        const cache = new NoteFactsCache();
        await cache.read(vault, TAG);
        vault.set("Old/Old.md", `#flashcards/Old\n\n${card("g3")}\n${card("g6")}`, 1);
        const after = await cache.read(vault, TAG);
        expect(after.reads).toBe(1);
        expect(after.vaultGuids.has("g6")).toBe(true);
    });

    it("a cold cache gives the same facts as a warm one", async () => {
        const vault = new Vault();
        fill(vault);
        const warm = new NoteFactsCache();
        await warm.read(vault, TAG);
        const second = await warm.read(vault, TAG);
        const cold = await new NoteFactsCache().read(vault, TAG);
        const byPath = (a: { path: string }, b: { path: string }): number =>
            a.path < b.path ? -1 : 1;
        expect([...second.facts].sort(byPath)).toEqual([...cold.facts].sort(byPath));
        expect(second.vaultGuids).toEqual(cold.vaultGuids);
    });

    it("a changed flashcard tag gives the tags of the new one on unchanged notes", async () => {
        const vault = new Vault();
        vault.set("Old/Old.md", `#cards/Old\n\n${card("g3")}`);
        const cache = new NoteFactsCache();
        expect((await cache.read(vault, "#flashcards")).facts[0].tag).toBeNull();
        expect((await cache.read(vault, "#cards")).facts[0].tag).toBe("#cards/Old");
    });

    it("a note that cannot be read rejects the read, and the next read retries it", async () => {
        const vault = new Vault();
        fill(vault);
        const cache = new NoteFactsCache();
        await cache.read(vault, TAG);
        vault.set("Old/Old.md", `#flashcards/Old\n\n${card("g3")}\n${card("g5")}`, 2);
        vault.unreadable.add("Old/Old.md");
        await expect(cache.read(vault, TAG)).rejects.toThrow("cannot read");
        vault.unreadable.clear();
        const after = await cache.read(vault, TAG);
        expect(after.reads).toBe(1);
        expect(after.vaultGuids.has("g5")).toBe(true);
        expect(after.facts.find((fact) => fact.path === "Old/Old.md")?.guids).toEqual(["g3", "g5"]);
    });
});
