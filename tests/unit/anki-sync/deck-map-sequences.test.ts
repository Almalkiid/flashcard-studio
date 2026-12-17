/**
 * Sequences of imports and syncs over the shared deck map (spec "Tests", items 2 and 3): each test snapshots the whole
 * vault, the whole fake Anki and the sync state before and after, and checks the exact differences, so that nothing is
 * lost, written twice, or moved between Anki decks unasked.
 */
import { SyncAction } from "src/anki-sync/plan-sync";
import { SyncReport } from "src/anki-sync/sync-runner";
import { importNotes, ImportResult, MediaSource, NO_MEDIA } from "src/import-export/anki-importer";
import { AnkiNote } from "src/import-export/anki-types";
import {
    DeckLine,
    decodeGuid,
    findDeckLine,
    formatDeckLine,
    formatGuidComment,
} from "src/import-export/guid-comment";

import { FakeHost } from "../import-export/helpers/fake-host";
import { simpleHtmlToMarkdown } from "../import-export/helpers/simple-html-to-markdown";
import { unitTestSetupStandardDataStoreAlgorithm } from "../support/setup";
import { FakeAnki, FakeNote } from "./fake-anki";
import { MemoryAdapter, settings, setup } from "./sync-setup";

beforeAll(() => {
    unitTestSetupStandardDataStoreAlgorithm(settings);
});

afterEach(() => {
    jest.restoreAllMocks();
});

const IMPORTED = "Flashcards/Imported";
const C = `${IMPORTED}/C-/C-.md`;
const C2 = `${IMPORTED}/C- 2/C- 2.md`;
const owner = (deck: string): string => formatDeckLine({ kind: "owner", deck });
const g = formatGuidComment;

// ---------------------------------------------------------------------------------------------------------------
// Snapshots

interface VaultCard {
    text: string;
    guid: string | null;
    schedule: string | null;
    media: string[];
}

interface VaultNote {
    tag: string;
    line: string | null;
    cards: VaultCard[];
}

interface AnkiCardSnap {
    id: number;
    deck: string | null;
    type: number;
    queue: number;
    due: number;
    interval: number;
    factor: number;
    reps: number;
    lapses: number;
    flags: number | undefined;
    reviews: number[];
}

interface AnkiNoteSnap {
    front: string;
    fields: string;
    fsId: string | null;
    deck: string;
    tags: string;
    media: string[];
    cards: AnkiCardSnap[];
}

/** A link record as the sync keeps it: its Anki note, the hashes and mod it was last in step with, its accepted deck. */
interface LinkSnap {
    noteId: number;
    ankiMod: number;
    obsidianHash: string;
    ankiMarkdownHash: string;
    acceptedDeck?: string;
}

interface Snapshot {
    vault: Map<string, VaultNote>;
    files: string[];
    anki: Map<number, AnkiNoteSnap>;
    decks: string[];
    ankiMedia: string[];
    links: Map<string, LinkSnap>;
}

type Env = ReturnType<typeof setup>;

const lineText = (line: DeckLine | null): string | null => {
    if (line === null) return null;
    return line.kind === "owner" || line.kind === "extra" ? `${line.kind} ${line.deck}` : line.kind;
};

/** A note's cards: its blocks between blank lines after the tag line and the deck line, each with its comments. */
function vaultNote(text: string): VaultNote {
    const lines = text.split("\n");
    const line = findDeckLine(text);
    const body = lines.slice(line === null ? 1 : 2).join("\n");
    const cards = body
        .split(/\n\s*\n/)
        .map((block) => block.trim())
        .filter((block) => block !== "")
        .map((block): VaultCard => {
            const guid = /<!--anki:([^>]+)-->/.exec(block);
            const schedule = /<!--SR:[^>]*-->/.exec(block);
            const cardText = block
                .replace(/\n?<!--anki:[^>]+-->/g, "")
                .replace(/\s*<!--SR:[^>]*-->/g, "")
                .trim();
            return {
                text: cardText,
                guid: guid === null ? null : decodeGuid(guid[1]),
                schedule: schedule === null ? null : schedule[0],
                media: [...cardText.matchAll(/!\[\[([^\]]+)\]\]/g)].map((m) => m[1]),
            };
        });
    return { tag: lines[0], line: lineText(line), cards };
}

/** Every card of the vault and of Anki, with what the sync keeps of each, and the sync state's links. */
async function snapshot(env: Pick<Env, "vault" | "fake" | "store">): Promise<Snapshot> {
    const { vault, fake, store } = env;
    const notes = new Map<string, VaultNote>();
    for (const [path, text] of [...vault.texts].sort(([a], [b]) => (a < b ? -1 : 1)))
        notes.set(path, vaultNote(text));
    const anki = new Map<number, AnkiNoteSnap>();
    for (const note of [...fake.notes.values()].sort((a, b) => a.noteId - b.noteId)) {
        const values = Object.values(note.fields);
        anki.set(note.noteId, {
            front: note.fields.Front ?? values[0] ?? "",
            fields: JSON.stringify(
                Object.fromEntries(Object.entries(note.fields).filter(([k]) => k !== "FS id")),
            ),
            fsId: note.fields["FS id"] ?? null,
            deck: note.deck,
            tags: [...note.tags].sort().join(" "),
            media: values.flatMap((value) =>
                [...value.matchAll(/src="([^"]+)"|\[sound:([^\]]+)\]/g)].map((m) => m[1] ?? m[2]),
            ),
            cards: note.cards.map((id): AnkiCardSnap => {
                const card = fake.cards.get(id);
                return {
                    id,
                    // Only a card not in its note's deck (a note with cards in two decks)
                    deck: fake.cardDecks.get(id) ?? null,
                    type: card?.type ?? 0,
                    queue: card?.queue ?? 0,
                    due: card?.due ?? 0,
                    interval: card?.interval ?? 0,
                    factor: card?.factor ?? 0,
                    reps: card?.reps ?? 0,
                    lapses: card?.lapses ?? 0,
                    flags: card?.flags,
                    reviews: (fake.revlog.get(id) ?? []).map((review) => review.id),
                };
            }),
        });
    }
    const state = await store.load("User 1");
    const links = new Map(
        Object.entries(state.links)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([guid, link]): [string, LinkSnap] => {
                const kept: LinkSnap = {
                    noteId: link.noteId,
                    ankiMod: link.ankiMod,
                    obsidianHash: link.obsidianHash,
                    ankiMarkdownHash: link.ankiMarkdownHash,
                };
                if (link.acceptedDeck !== undefined) kept.acceptedDeck = link.acceptedDeck;
                return [guid, kept];
            }),
    );
    return {
        vault: notes,
        files: [...vault.binaries.keys()].sort(),
        anki,
        decks: [...fake.decks].sort(),
        ankiMedia: [...fake.media.keys()].sort(),
        links,
    };
}

const cardLabel = (card: VaultCard): string => JSON.stringify(card.text);

/** Every difference between two snapshots, one line each, sorted: what a sequence changed, and nothing else. */
function changes(before: Snapshot, after: Snapshot): string[] {
    const out: string[] = [];
    for (const [path, note] of after.vault) {
        const old = before.vault.get(path);
        if (old === undefined) {
            out.push(
                `vault + ${path} [${note.tag}] [${note.line ?? "no line"}] ${note.cards
                    .map((card) => `${cardLabel(card)}${card.guid === null ? " (no guid)" : ""}`)
                    .join(" ")}`,
            );
            continue;
        }
        if (old.tag !== note.tag) out.push(`vault ~ ${path} tag ${old.tag} -> ${note.tag}`);
        if (old.line !== note.line)
            out.push(`vault ~ ${path} line ${old.line ?? "none"} -> ${note.line ?? "none"}`);
        const left = [...old.cards];
        for (const card of note.cards) {
            const at = left.findIndex((was) => was.text === card.text);
            if (at < 0) {
                out.push(`vault ~ ${path} + card ${cardLabel(card)}`);
                continue;
            }
            const was = left.splice(at, 1)[0];
            if (was.guid !== card.guid)
                out.push(
                    `vault ~ ${path} card ${cardLabel(card)} guid ${was.guid ?? "none"} -> ${card.guid === null ? "none" : was.guid === null ? "new" : card.guid}`,
                );
            if (was.schedule !== card.schedule)
                out.push(`vault ~ ${path} card ${cardLabel(card)} schedule`);
        }
        for (const card of left) out.push(`vault ~ ${path} - card ${cardLabel(card)}`);
    }
    for (const path of before.vault.keys()) if (!after.vault.has(path)) out.push(`vault - ${path}`);
    for (const file of after.files) if (!before.files.includes(file)) out.push(`file + ${file}`);
    for (const file of before.files) if (!after.files.includes(file)) out.push(`file - ${file}`);

    const label = (note: AnkiNoteSnap): string => JSON.stringify(note.front);
    for (const [id, note] of after.anki) {
        const old = before.anki.get(id);
        if (old === undefined) {
            out.push(
                `anki + ${label(note)} in ${note.deck}${note.fsId === null ? "" : " with FS id"}`,
            );
            continue;
        }
        if (old.deck !== note.deck)
            out.push(`anki ~ ${label(note)} deck ${old.deck} -> ${note.deck}`);
        if (old.fields !== note.fields) out.push(`anki ~ ${label(note)} fields`);
        if (old.fsId !== note.fsId)
            out.push(`anki ~ ${label(note)} FS id ${old.fsId ?? "none"} -> ${note.fsId ?? "none"}`);
        if (old.tags !== note.tags) out.push(`anki ~ ${label(note)} tags`);
        if (JSON.stringify(old.cards) !== JSON.stringify(note.cards))
            out.push(`anki ~ ${label(note)} cards`);
    }
    for (const [id, note] of before.anki)
        if (!after.anki.has(id)) out.push(`anki - ${label(note)}`);
    for (const deck of after.decks)
        if (!before.decks.includes(deck)) out.push(`anki + deck ${deck}`);
    for (const deck of before.decks)
        if (!after.decks.includes(deck)) out.push(`anki - deck ${deck}`);
    for (const name of after.ankiMedia)
        if (!before.ankiMedia.includes(name)) out.push(`anki + media ${name}`);
    for (const name of before.ankiMedia)
        if (!after.ankiMedia.includes(name)) out.push(`anki - media ${name}`);

    const linkLabel = (snap: Snapshot, noteId: number): string => {
        const note = snap.anki.get(noteId);
        return note === undefined ? `#${noteId}` : label(note);
    };
    for (const [guid, link] of after.links) {
        const old = before.links.get(guid);
        const target = linkLabel(after, link.noteId);
        if (old === undefined) out.push(`link + ${target}`);
        else if (old.noteId !== link.noteId) out.push(`link ~ ${target} note`);
        else {
            if (old.acceptedDeck !== link.acceptedDeck)
                out.push(`link ~ ${target} accepted ${link.acceptedDeck ?? "none"}`);
            if (
                old.ankiMod !== link.ankiMod ||
                old.obsidianHash !== link.obsidianHash ||
                old.ankiMarkdownHash !== link.ankiMarkdownHash
            )
                out.push(`link ~ ${target} record`);
        }
    }
    for (const [guid, link] of before.links)
        if (!after.links.has(guid)) out.push(`link - ${linkLabel(before, link.noteId)}`);
    return out.sort();
}

// ---------------------------------------------------------------------------------------------------------------
// Packages and passes

const pkgNote = (guid: string, deck: string, front: string, back = "answer"): AnkiNote => ({
    guid,
    deck,
    kind: "basic",
    noteTypeName: "Basic",
    fieldNames: ["Front", "Back"],
    fields: [front, back],
    tags: [],
});

const importInto = (
    host: FakeHost,
    notes: AnkiNote[],
    media: MediaSource = NO_MEDIA,
    targetFolder = IMPORTED,
): Promise<ImportResult> =>
    importNotes(
        notes,
        media,
        { targetFolder, basicStyle: "multi", keepTags: true },
        { host, htmlToMarkdown: simpleHtmlToMarkdown, flashcardTag: "#flashcards" },
    );

/** The AnkiConnect actions that change Anki. */
const WRITES = new Set([
    "addNote",
    "addNotes",
    "updateNoteFields",
    "deleteNotes",
    "changeDeck",
    "createDeck",
    "addTags",
    "removeTags",
    "storeMediaFile",
    "setSpecificValueOfCard",
    "suspend",
    "unsuspend",
    "answerCards",
    "createModel",
    "modelFieldAdd",
]);
const ankiWrites = (fake: FakeAnki): string[] =>
    fake.calls.filter((call) => WRITES.has(call.action)).map((call) => call.action);
const changeDecks = (fake: FakeAnki) => fake.calls.filter((call) => call.action === "changeDeck");

async function pass(env: Env): Promise<SyncReport> {
    const report = await env.runner.syncNow();
    expect(report.errors).toEqual([]);
    return report;
}

const reasonsOf = (actions: SyncAction[]): string[] =>
    actions.map((action) => (action.kind === "unlinked" ? action.reason : action.kind)).sort();

/** What a report lists for the user, without the Anki notes' details. */
const listed = (report: SyncReport) => ({
    deckNotes: report.deckNotes.map((entry) =>
        entry.kind === "deck-note" ? `${entry.path} ${entry.outcome} ${entry.reason}` : entry.kind,
    ),
    unlinked: reasonsOf(report.unlinked),
    previews: report.previews.map((entry) =>
        entry.kind === "pull-preview" ? `${entry.deck} ${entry.notes.length}` : entry.kind,
    ),
    deletions: reasonsOf(report.deletions),
    conflicts: report.conflicts.length,
});

const noteOf = (fake: FakeAnki, front: string): FakeNote => {
    const note = [...fake.notes.values()].find((n) => n.fields.Front === front);
    if (note === undefined) throw new Error(`no Anki note ${front}`);
    return note;
};

// ---------------------------------------------------------------------------------------------------------------

/** Links every deck tag in the vault, as a user who ticks each imported deck. */
function linkAll(env: Env): void {
    env.over.ankiLinkedDecks = [
        ...new Set(
            [...env.vault.texts.values()].map((text) => text.split(/\s/)[0].replace(/^#/, "")),
        ),
    ];
}

/** The Anki notes a package's notes are, as exported from Anki (no FS id). */
function ankiHas(fake: FakeAnki, notes: AnkiNote[]): FakeNote[] {
    return notes.map((note) =>
        fake.addFakeNote({
            deck: note.deck,
            fields: { Front: note.fields[0], Back: note.fields[1] },
        }),
    );
}

const NOTHING_LISTED: ReturnType<typeof listed> = {
    deckNotes: [],
    unlinked: [],
    previews: [],
    deletions: [],
    conflicts: 0,
};

const DOG = new Uint8Array([1, 2, 3]);
const MEDIA: MediaSource = {
    mediaNames: ["dog.png"],
    readMedia: (name) => (name === "dog.png" ? DOG : null),
};

const PACKAGE = [
    pkgNote("s1", "Spanish", "hola", "hello"),
    pkgNote("s2", "Spanish", "perro", 'dog <img src="dog.png">'),
    pkgNote("v1", "Spanish::Verbs", "comer", "to eat"),
    pkgNote("c1", "C#", "x", "y"),
    pkgNote("c2", "C?", "q", "a"),
];

describe("deck map sequences", () => {
    test("import the same package ten times: the first writes each deck's note once, the other nine write nothing", async () => {
        const env = setup({});
        const before = await snapshot(env);
        const first = await importInto(env.vault, PACKAGE, MEDIA);
        expect(first).toMatchObject({
            cards: 5,
            decks: 4,
            duplicates: 0,
            held: [],
            refusedDecks: [],
        });
        const once = await snapshot(env);
        expect(changes(before, once)).toEqual([
            `file + ${IMPORTED}/attachments/dog.png`,
            `vault + ${C2} [#flashcards/C-2] [owner C?] "q\\n?\\na"`,
            `vault + ${C} [#flashcards/C] [owner C#] "x\\n?\\ny"`,
            `vault + ${IMPORTED}/Spanish/Spanish.md [#flashcards/Spanish] [owner Spanish] "hola\\n?\\nhello" "perro\\n?\\ndog ![[dog.png]]"`,
            `vault + ${IMPORTED}/Spanish/Verbs/Verbs.md [#flashcards/Spanish/Verbs] [owner Spanish::Verbs] "comer\\n?\\nto eat"`,
        ]);
        expect(once.vault.get(`${IMPORTED}/Spanish/Spanish.md`)?.cards[1].media).toEqual([
            "dog.png",
        ]);
        for (let run = 2; run <= 10; run++) {
            env.vault.log.length = 0;
            const again = await importInto(env.vault, PACKAGE, MEDIA);
            expect(again).toMatchObject({
                cards: 0,
                decks: 0,
                duplicates: 5,
                mediaFiles: 0,
                held: [],
            });
            expect(env.vault.log).toEqual([]);
        }
        expect(changes(once, await snapshot(env))).toEqual([]);
    });

    test("sync ten times with no change: no write to the vault, to Anki or to the sync state", async () => {
        const older = "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n";
        const env = setup(
            {
                [C]: older,
                [`${IMPORTED}/Spanish/Spanish.md`]: `#flashcards/Spanish\n${owner("Spanish")}\n\nhola::hello\n${g("s1")}\n`,
                "Notes/french.md": "#flashcards/French\n\nbonjour::hello\n",
            },
            { ankiLinkedDecks: ["flashcards/C", "flashcards/Spanish", "flashcards/French"] },
        );
        // C is held (C? and C# share its path), Spanish is owned, French gets its card pushed on the first pass
        env.fake.addFakeNote({ deck: "C?", fields: { Front: "q", Back: "a" } });
        env.fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        env.fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "s1" },
        });
        env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "bye" } });
        const first = await pass(env);
        expect(first).toMatchObject({ pushed: 1, pulled: 1 });
        const settled = await snapshot(env);
        const report = listed(first);
        // The sync state's file: pass 2 clears the `recheck` mark the first pass's writes set on their records (a
        // change, written once); from pass 3 on it is never written
        let stateWrites: jest.SpyInstance[] = [];
        for (let run = 2; run <= 10; run++) {
            if (run === 3)
                stateWrites = ["write", "remove", "rename"].map((method) =>
                    jest.spyOn(MemoryAdapter.prototype, method as "write"),
                );
            env.vault.log.length = 0;
            env.fake.calls.length = 0;
            const again = await pass(env);
            expect(env.vault.log).toEqual([]);
            expect(ankiWrites(env.fake)).toEqual([]);
            expect(again).toMatchObject({ pushed: 0, pulled: 0, reviewsSent: 0 });
            expect(listed(again)).toEqual(report);
        }
        expect(stateWrites).toHaveLength(3);
        for (const spy of stateWrites) expect(spy).not.toHaveBeenCalled();
        expect(changes(settled, await snapshot(env))).toEqual([]);
        expect(env.vault.texts.get(C)).toBe(older);
    });

    test("import C# then C?, and C? then C#, then sync: the same result by deck; each deck one note, linked, nothing pulled or moved", async () => {
        const notes = { "C#": pkgNote("c1", "C#", "x", "y"), "C?": pkgNote("c2", "C?", "q", "a") };
        const cardOf = { "C#": '"x\\n?\\ny"', "C?": '"q\\n?\\na"' };
        /** Each deck's note as the deck line names it: its tag, and its cards with their guids. */
        const byDeck = (snap: Snapshot) =>
            new Map([...snap.vault.values()].map((note) => [note.line, note.cards]));
        const results: Snapshot[] = [];
        for (const [first, second] of [
            ["C#", "C?"],
            ["C?", "C#"],
        ] as const) {
            const env = setup({});
            const before = await snapshot(env);
            await importInto(env.vault, [notes[first]]);
            await importInto(env.vault, [notes[second]]);
            const imported = await snapshot(env);
            // The deck imported first takes the plain path; the second is numbered around it
            expect(changes(before, imported)).toEqual([
                `vault + ${C2} [#flashcards/C-2] [owner ${second}] ${cardOf[second]}`,
                `vault + ${C} [#flashcards/C] [owner ${first}] ${cardOf[first]}`,
            ]);
            linkAll(env);
            ankiHas(env.fake, Object.values(notes));
            const ready = await snapshot(env);
            const report = await pass(env);
            expect(listed(report)).toEqual(NOTHING_LISTED);
            expect(report).toMatchObject({ pulled: 0, pushed: 0 });
            expect(changeDecks(env.fake)).toEqual([]);
            const synced = await snapshot(env);
            expect(changes(ready, synced)).toEqual(['link + "q"', 'link + "x"']);
            results.push(synced);
        }
        expect(byDeck(results[1])).toEqual(byDeck(results[0]));
        expect([...results[1].anki.values()]).toEqual([...results[0].anki.values()]);
    });

    test("child deck imported before its parent: the same notes, paths and tags as parent first; sync pulls nothing", async () => {
        const parent = pkgNote("s1", "Spanish", "hola", "hello");
        const child = pkgNote("v1", "Spanish::Verbs", "comer", "to eat");
        const runs: Snapshot[] = [];
        for (const order of [
            [child, parent],
            [parent, child],
        ]) {
            const env = setup({});
            const before = await snapshot(env);
            for (const note of order)
                expect((await importInto(env.vault, [note])).held).toEqual([]);
            const imported = await snapshot(env);
            expect(changes(before, imported)).toEqual([
                `vault + ${IMPORTED}/Spanish/Spanish.md [#flashcards/Spanish] [owner Spanish] "hola\\n?\\nhello"`,
                `vault + ${IMPORTED}/Spanish/Verbs/Verbs.md [#flashcards/Spanish/Verbs] [owner Spanish::Verbs] "comer\\n?\\nto eat"`,
            ]);
            linkAll(env);
            ankiHas(env.fake, [parent, child]);
            const ready = await snapshot(env);
            const report = await pass(env);
            expect(listed(report)).toEqual(NOTHING_LISTED);
            expect(report).toMatchObject({ pulled: 0, pushed: 0 });
            expect(changes(ready, await snapshot(env))).toEqual([
                'link + "comer"',
                'link + "hola"',
            ]);
            runs.push(imported);
        }
        expect(runs[0].vault).toEqual(runs[1].vault);
    });

    test("import with Anki closed, then sync once Anki is open: the cards are linked, nothing pulled, pushed or moved", async () => {
        const env = setup({});
        env.fake.closed = true;
        const closed = await env.runner.syncNow();
        expect(env.statuses[env.statuses.length - 1]).toBe("not-running");
        expect(closed.pulled + closed.pushed).toBe(0);
        const notes = [
            pkgNote("s1", "Spanish", "hola", "hello"),
            pkgNote("s2", "Spanish", "adios", "bye"),
            pkgNote("f1", "French", "bonjour", "hello"),
        ];
        await importInto(env.vault, notes);
        linkAll(env);
        await env.runner.syncNow();
        const imported = await snapshot(env);
        env.fake.closed = false;
        // The package came from this Anki: the same notes, with no FS id
        ankiHas(env.fake, notes);
        const ready = await snapshot(env);
        expect(changes(imported, ready)).toEqual([
            'anki + "adios" in Spanish',
            'anki + "bonjour" in French',
            'anki + "hola" in Spanish',
            "anki + deck French",
            "anki + deck Spanish",
        ]);
        const report = await pass(env);
        expect(listed(report)).toEqual(NOTHING_LISTED);
        expect(report).toMatchObject({ pulled: 0, pushed: 0 });
        expect(changeDecks(env.fake)).toEqual([]);
        const synced = await snapshot(env);
        expect(changes(ready, synced)).toEqual([
            'link + "adios"',
            'link + "bonjour"',
            'link + "hola"',
        ]);
        env.vault.log.length = 0;
        env.fake.calls.length = 0;
        await pass(env);
        expect(env.vault.log).toEqual([]);
        expect(ankiWrites(env.fake)).toEqual([]);
    });

    test("a deck note renamed with its folder keeps its deck: new Anki cards and a new import go into it, no second note", async () => {
        const env = setup({});
        await importInto(env.vault, [pkgNote("s1", "Spanish", "hola", "hello")]);
        linkAll(env);
        ankiHas(env.fake, [pkgNote("s1", "Spanish", "hola", "hello")]);
        await pass(env);
        const from = `${IMPORTED}/Spanish/Spanish.md`;
        const to = `${IMPORTED}/Languages/Español/Español.md`;
        env.vault.texts.set(to, env.vault.texts.get(from) ?? "");
        env.vault.texts.delete(from);
        const renamed = await snapshot(env);
        env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "gato", Back: "cat" } });
        const ready = await snapshot(env);
        const report = await pass(env);
        expect(listed(report)).toEqual(NOTHING_LISTED);
        expect(report).toMatchObject({ pulled: 1, pushed: 0 });
        expect(changes(ready, await snapshot(env))).toEqual([
            'link + "gato"',
            `vault ~ ${to} + card "gato\\n?\\ncat"`,
        ]);
        const imported = await importInto(env.vault, [
            pkgNote("s1", "Spanish", "hola", "hello"),
            pkgNote("s3", "Spanish", "perro", "dog"),
        ]);
        expect(imported).toMatchObject({ cards: 1, duplicates: 1, notePaths: [to], held: [] });
        const after = await snapshot(env);
        expect(changes(renamed, after)).toEqual([
            'anki + "gato" in Spanish',
            'link + "gato"',
            `vault ~ ${to} + card "gato\\n?\\ncat"`,
            `vault ~ ${to} + card "perro\\n?\\ndog"`,
        ]);
        expect([...after.vault.keys()]).toEqual([to]);
    });

    test("the same card text in several decks: each card is linked to the Anki note of its own deck, nothing pulled or pushed", async () => {
        const notes = [
            pkgNote("b1", "Biology", "cell", "unit of life"),
            pkgNote("h1", "Chemistry", "cell", "unit of life"),
            pkgNote("p1", "Physics", "cell", "unit of life"),
        ];
        const env = setup({});
        await importInto(env.vault, notes);
        linkAll(env);
        const anki = ankiHas(env.fake, notes);
        const ready = await snapshot(env);
        const report = await pass(env);
        expect(listed(report)).toEqual(NOTHING_LISTED);
        expect(report).toMatchObject({ pulled: 0, pushed: 0 });
        expect(changes(ready, await snapshot(env))).toEqual([
            'link + "cell"',
            'link + "cell"',
            'link + "cell"',
        ]);
        const links = (await env.store.load("User 1")).links;
        expect(["b1", "h1", "p1"].map((guid) => links[guid]?.noteId)).toEqual(
            anki.map((note) => note.noteId),
        );
    });

    test("one card moved to another deck in Anki is moved back on the next sync; nothing else changes", async () => {
        const notes = ["heart", "lung", "liver", "kidney"].map((organ, at) =>
            pkgNote(`m${at}`, "Medicine", organ, "organ"),
        );
        const env = setup({});
        await importInto(env.vault, notes);
        linkAll(env);
        ankiHas(env.fake, notes);
        env.fake.decks.add("Biology");
        await pass(env);
        const linked = await snapshot(env);
        noteOf(env.fake, "lung").deck = "Biology";
        const report = await pass(env);
        expect(report.movedBack).toEqual([{ deck: "Medicine", front: "lung" }]);
        expect(listed(report)).toEqual(NOTHING_LISTED);
        expect(changes(linked, await snapshot(env))).toEqual([]);
        expect((await pass(env)).movedBack).toEqual([]);
    });

    test("a deck deleted in Anki and made again with the same name: listed, nothing written twice, the deck keeps its note", async () => {
        const notes = [
            pkgNote("s1", "Spanish", "hola", "hello"),
            pkgNote("s2", "Spanish", "adios", "bye"),
        ];
        const env = setup({});
        await importInto(env.vault, notes);
        linkAll(env);
        const anki = ankiHas(env.fake, notes);
        await pass(env);
        const linked = await snapshot(env);
        const path = `${IMPORTED}/Spanish/Spanish.md`;

        // Deleted in Anki: its cards are listed as gone, the note waits (its deck is not in Anki), nothing moves
        env.fake.handlers.get("deleteNotes")?.({ notes: anki.map((note) => note.noteId) });
        env.fake.decks.delete("Spanish");
        const deleted = await snapshot(env);
        const gone = await pass(env);
        expect(listed(gone)).toEqual({
            ...NOTHING_LISTED,
            deckNotes: [`${path} unresolved deck-not-in-anki`],
            deletions: ["gone-in-anki", "gone-in-anki"],
        });
        expect(changes(deleted, await snapshot(env))).toEqual([]);
        expect(changes(linked, deleted)).toEqual([
            'anki - "adios"',
            'anki - "hola"',
            "anki - deck Spanish",
        ]);

        // Made again: one card as before (the deck imported into Anki again), one new
        env.fake.decks.add("Spanish");
        const hola = env.fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello" },
        });
        env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "gato", Back: "cat" } });
        const ready = await snapshot(env);
        const back = await pass(env);
        expect(back.pulled).toBe(1);
        expect(listed(back)).toEqual({
            ...NOTHING_LISTED,
            unlinked: ["already-in-vault"],
            deletions: ["gone-in-anki", "gone-in-anki"],
        });
        expect(changes(ready, await snapshot(env))).toEqual([
            'link + "gato"',
            `vault ~ ${path} + card "gato\\n?\\ncat"`,
        ]);

        // Link it: its card is linked to the new note, and only adios is still listed as gone
        await env.runner.resolve(back.unlinked[0], "link-existing");
        const settled = await pass(env);
        expect(listed(settled)).toEqual({ ...NOTHING_LISTED, deletions: ["gone-in-anki"] });
        expect((await env.store.load("User 1")).links.s1.noteId).toBe(hola.noteId);
        const after = await snapshot(env);
        expect(after.vault.get(path)?.cards.map((card) => card.text)).toEqual([
            "hola\n?\nhello",
            "adios\n?\nbye",
            "gato\n?\ncat",
        ]);
    });

    /**
     * A vault and Anki with every kind of deck note: C- held (C? and C# share its path), a 0.26 Spanish note that the
     * sync stamps (with a new Anki card to pull into it), and an owned French note with a new card to push.
     */
    function world() {
        const env = setup(
            {
                [C]: "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n",
                [`${IMPORTED}/Spanish/Spanish.md`]:
                    "#flashcards/Spanish\n\nhola::hello\n<!--anki:s1-->\n",
                [`${IMPORTED}/French/French.md`]: `#flashcards/French\n${owner("French")}\n\nbonjour::hello\n${g("f1")}\n\nchat::cat\n`,
            },
            { ankiLinkedDecks: ["flashcards/C", "flashcards/Spanish", "flashcards/French"] },
        );
        env.fake.addFakeNote({ deck: "C?", fields: { Front: "q", Back: "a" } });
        env.fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
        env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "gato", Back: "cat" } });
        env.fake.addFakeNote({
            deck: "French",
            fields: { Front: "bonjour", Back: "hello", "FS id": "f1" },
        });
        return env;
    }
    const HELD_C = "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n";

    /** Closes Anki right after its `k`-th answer: every later request is refused, as when Anki quits mid-pass. */
    function closeAfter(fake: FakeAnki, k: number): void {
        let calls = 0;
        for (const [action, handler] of [...fake.handlers]) {
            fake.on(action, (params) => {
                const result = handler(params);
                if (++calls === k) fake.closed = true;
                return result;
            });
        }
    }

    test("Anki going away at any point of a pass: nothing is stamped, moved or written for held decks; the next pass ends as one clean pass", async () => {
        const clean = world();
        const initial = await snapshot(clean);
        clean.fake.calls.length = 0;
        const report = await pass(clean);
        expect(report).toMatchObject({ pulled: 1, pushed: 1 });
        expect(listed(report).deckNotes).toEqual([`${C} unresolved no-evidence`]);
        const expected = changes(initial, await snapshot(clean));
        expect(expected).toEqual([
            'anki + "chat" in French with FS id',
            'link + "bonjour"',
            'link + "chat"',
            'link + "gato"',
            'link + "hola"',
            `vault ~ ${IMPORTED}/French/French.md card "chat::cat" guid none -> new`,
            `vault ~ ${IMPORTED}/Spanish/Spanish.md + card "gato\\n?\\ncat"`,
            `vault ~ ${IMPORTED}/Spanish/Spanish.md line none -> owner Spanish`,
        ]);
        const total = clean.fake.calls.length;
        expect(total).toBeGreaterThan(10);

        for (let k = 1; k < total; k++) {
            const env = world();
            const before = await snapshot(env);
            closeAfter(env.fake, k);
            await env.runner.syncNow();
            // The pass was cut: Anki went away before it ended
            expect(env.fake.closed).toBe(true);
            // Held decks: their note untouched, no note made for them, none of their cards moved or added
            expect(env.vault.texts.get(C)).toBe(HELD_C);
            expect(env.vault.texts.has(C2)).toBe(false);
            const held = changes(before, await snapshot(env)).filter((line) =>
                /C[#?]|C-/.test(line),
            );
            expect({ k, held }).toEqual({ k, held: [] });
            expect(changeDecks(env.fake)).toEqual([]);
            // Anki back: the next pass ends where one clean pass ends
            env.fake.closed = false;
            await pass(env);
            expect({ k, changes: changes(before, await snapshot(env)) }).toEqual({
                k,
                changes: expected,
            });
        }
    });

    test("restart with a cold cache: a new runner over the same vault, Anki and sync state makes the same decisions and writes nothing", async () => {
        const env = world();
        await pass(env);
        const warm = await pass(env);
        const settled = await snapshot(env);
        const restarted = setup({}, env.over, env);
        env.vault.log.length = 0;
        env.fake.calls.length = 0;
        const cold = await pass(restarted);
        expect(listed(cold)).toEqual(listed(warm));
        expect(listed(cold).deckNotes).toEqual([`${C} unresolved no-evidence`]);
        expect(cold.deckNotes).toEqual(warm.deckNotes);
        expect(env.vault.log).toEqual([]);
        expect(ankiWrites(env.fake)).toEqual([]);
        expect(changes(settled, await snapshot(env))).toEqual([]);
    });

    test("settle by hand, then sync: the choice is kept on every later pass and after a restart", async () => {
        const BODY =
            "\nq1::a1\n<!--anki:g1-->\n\nq2::a2\n<!--anki:g2-->\n\nq3::a3\n<!--anki:g3-->\n";
        const env = setup(
            { [C]: `#flashcards/C${BODY}` },
            { ankiLinkedDecks: ["flashcards/C", "flashcards/C-2"] },
        );
        env.fake.addFakeNote({ deck: "C#", fields: { Front: "q1", Back: "a1", "FS id": "g1" } });
        env.fake.addFakeNote({ deck: "C#", fields: { Front: "q2", Back: "a2", "FS id": "g2" } });
        env.fake.addFakeNote({ deck: "C?", fields: { Front: "q3", Back: "a3", "FS id": "g3" } });
        const first = await pass(env);
        expect(listed(first).deckNotes).toEqual([`${C} mixed several-decks`]);
        const before = await snapshot(env);
        await env.runner.resolve(first.deckNotes[0], "this-deck:C#");
        const settled = await snapshot(env);
        expect(changes(before, settled)).toEqual([
            'anki ~ "q3" deck C? -> C#',
            `vault ~ ${C} line none -> owner C#`,
        ]);
        for (let run = 0; run < 3; run++) {
            env.vault.log.length = 0;
            env.fake.calls.length = 0;
            const report = await pass(env);
            expect(listed(report)).toEqual(NOTHING_LISTED);
            expect(env.vault.log).toEqual([]);
            expect(ankiWrites(env.fake)).toEqual([]);
        }
        const restarted = setup({}, env.over, env);
        expect(listed(await pass(restarted))).toEqual(NOTHING_LISTED);
        // C#'s new cards now go into the note; C? (released by nothing, never the note's) gets a note of its own
        env.fake.addFakeNote({ deck: "C#", fields: { Front: "q4", Back: "a4" } });
        env.fake.addFakeNote({ deck: "C?", fields: { Front: "z", Back: "new" } });
        const more = await snapshot(env);
        const report = await pass(restarted);
        expect(report.pulled).toBe(2);
        expect(changes(more, await snapshot(env))).toEqual([
            'link + "q4"',
            'link + "z"',
            `vault + ${C2} [#flashcards/C-2] [owner C?] "z\\n?\\nnew"`,
            `vault ~ ${C} + card "q4\\n?\\na4"`,
        ]);
        expect(
            changes(settled, await snapshot(env)).filter((line) => line.includes("deck")),
        ).toEqual([]);
    });

    test("an import interrupted at any write, then run again, ends as one import", async () => {
        const french = `${IMPORTED}/French/French.md`;
        const files = {
            [C]: HELD_C,
            // A 0.26 French note: every card of it is in the package, so the import stamps it
            [french]: "#flashcards/French\n\nbonjour::hello\n<!--anki:f1-->\n",
        };
        const notes = [
            ...PACKAGE.filter((note) => !note.deck.startsWith("C")),
            pkgNote("c1", "C#", "x", "y"),
            pkgNote("f1", "French", "bonjour", "hello"),
            pkgNote("f2", "French", "chat", "cat"),
        ];
        const clean = setup(files);
        const initial = await snapshot(clean);
        const once = await importInto(clean.vault, notes, MEDIA);
        expect(once.held.map((entry) => entry.deck)).toEqual(["C#"]);
        const expected = await snapshot(clean);
        expect(changes(initial, expected)).toEqual([
            `file + ${IMPORTED}/attachments/dog.png`,
            `vault + ${IMPORTED}/Spanish/Spanish.md [#flashcards/Spanish] [owner Spanish] "hola\\n?\\nhello" "perro\\n?\\ndog ![[dog.png]]"`,
            `vault + ${IMPORTED}/Spanish/Verbs/Verbs.md [#flashcards/Spanish/Verbs] [owner Spanish::Verbs] "comer\\n?\\nto eat"`,
            `vault ~ ${french} + card "chat\\n?\\ncat"`,
            `vault ~ ${french} line none -> owner French`,
        ]);
        const writes = clean.vault.log.length;
        expect(writes).toBe(4);

        for (let k = 1; k <= writes; k++) {
            const env = setup(files);
            const { vault } = env;
            let count = 0;
            const failAt =
                <A extends unknown[]>(write: (...args: A) => Promise<void>) =>
                async (...args: A): Promise<void> => {
                    if (++count === k) throw new Error("Obsidian closed");
                    return write(...args);
                };
            const real = {
                createText: vault.createText.bind(vault),
                processText: vault.processText.bind(vault),
                createBinary: vault.createBinary.bind(vault),
            };
            vault.createText = failAt(real.createText);
            vault.processText = failAt(real.processText);
            vault.createBinary = failAt(real.createBinary);
            await expect(importInto(vault, notes, MEDIA)).rejects.toThrow("Obsidian closed");
            Object.assign(vault, real);
            const retry = await importInto(vault, notes, MEDIA);
            expect(retry.held.map((entry) => entry.deck)).toEqual(["C#"]);
            expect({ k, after: await snapshot(env) }).toEqual({ k, after: expected });
        }
    });

    // The same sequence with the accepted decks set by hand: sync-runner.test.ts, "the leeches sequence"
    test("leeches: five cards moved to Archive, 'leave these cards where they are', sync three times: listed once, owned throughout, never moved", async () => {
        const organs = ["heart", "lung", "liver", "kidney", "brain", "skin", "bone", "blood"];
        const notes = organs.map((organ, at) => pkgNote(`m${at}`, "Medicine", organ, "organ"));
        const path = `${IMPORTED}/Medicine/Medicine.md`;
        const env = setup({});
        await importInto(env.vault, notes);
        linkAll(env);
        ankiHas(env.fake, notes);
        env.fake.decks.add("Archive");
        await pass(env);
        const linked = await snapshot(env);
        for (const organ of organs.slice(0, 5)) noteOf(env.fake, organ).deck = "Archive";
        const moved = await snapshot(env);
        expect(changes(linked, moved)).toEqual(
            organs
                .slice(0, 5)
                .map((organ) => `anki ~ "${organ}" deck Medicine -> Archive`)
                .sort(),
        );

        const first = await pass(env);
        expect(listed(first)).toEqual({ ...NOTHING_LISTED, unlinked: ["whole-note-move"] });
        expect(first.movedBack).toEqual([]);
        expect(changes(moved, await snapshot(env))).toEqual([]);
        await env.runner.resolve(first.unlinked[0], "leave-cards");
        const left = await snapshot(env);
        expect(changes(moved, left)).toEqual(
            organs
                .slice(0, 5)
                .map((organ) => `link ~ "${organ}" accepted Archive`)
                .sort(),
        );
        for (let run = 0; run < 3; run++) {
            env.vault.log.length = 0;
            env.fake.calls.length = 0;
            const report = await pass(env);
            expect(listed(report)).toEqual(NOTHING_LISTED);
            expect(report.movedBack).toEqual([]);
            expect(env.vault.log).toEqual([]);
            expect(ankiWrites(env.fake)).toEqual([]);
        }
        expect(changes(left, await snapshot(env))).toEqual([]);
        expect(left.vault.get(path)?.line).toBe("owner Medicine");
        // Owned throughout: a new Medicine card is still pulled into the note
        env.fake.addFakeNote({ deck: "Medicine", fields: { Front: "eye", Back: "organ" } });
        expect((await pass(env)).pulled).toBe(1);
        expect(changes(left, await snapshot(env))).toEqual([
            'anki + "eye" in Medicine',
            'link + "eye"',
            `vault ~ ${path} + card "eye\\n?\\norgan"`,
        ]);
    });

    test("after a sync stamps C?, an import of C# alone gives C- 2, the note a sync would give it (importer and sync agree)", async () => {
        const older = "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n";
        const linkedDecks = { ankiLinkedDecks: ["flashcards/C", "flashcards/C-2"] };
        const stampedBySync = async () => {
            const env = setup({ [C]: older }, linkedDecks);
            env.fake.addFakeNote({ deck: "C?", fields: { Front: "q", Back: "a" } });
            await pass(env);
            expect(env.vault.texts.get(C)?.split("\n")[1]).toBe(owner("C?"));
            return env;
        };
        // The import
        const imported = await stampedBySync();
        const before = await snapshot(imported);
        const result = await importInto(imported.vault, [pkgNote("x1", "C#", "x", "y")]);
        expect(result).toMatchObject({ notePaths: [C2], held: [] });
        expect(changes(before, await snapshot(imported))).toEqual([
            `vault + ${C2} [#flashcards/C-2] [owner C#] "x\\n?\\ny"`,
        ]);
        // The sync, with C# made in Anki instead
        const synced = await stampedBySync();
        const ready = await snapshot(synced);
        synced.fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        const report = await pass(synced);
        expect(report.pulled).toBe(1);
        expect(changes(ready, await snapshot(synced))).toEqual([
            'anki + "x" in C#',
            "anki + deck C#",
            'link + "x"',
            `vault + ${C2} [#flashcards/C-2] [owner C#] "x\\n?\\ny"`,
        ]);
        // And after the import, a sync with C# in Anki links the imported card: no second note, nothing pulled
        imported.fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        const both = await snapshot(imported);
        const after = await pass(imported);
        expect(after).toMatchObject({ pulled: 0, pushed: 0 });
        expect(listed(after)).toEqual(NOTHING_LISTED);
        expect(changes(both, await snapshot(imported))).toEqual(['link + "x"']);
    });

    test("S1b over stored state: a later sync, from the state the first left and with a text match for C#'s card, keeps C# held and the note unresolved", async () => {
        const older = "#flashcards/C\n\nq::a\n<!--anki:Abc-->\n";
        const env = setup({ [C]: older }, { ankiLinkedDecks: ["flashcards/C", "flashcards/C-2"] });
        env.fake.addFakeNote({ deck: "C?", fields: { Front: "q", Back: "a" } });
        const sharp = env.fake.addFakeNote({ deck: "C#", fields: { Front: "x", Back: "y" } });
        const first = await pass(env);
        expect(listed(first).deckNotes).toEqual([`${C} unresolved no-evidence`]);
        const afterFirst = await snapshot(env);
        // The first pass wrote no stamp and no link
        expect(env.vault.texts.get(C)).toBe(older);
        expect(afterFirst.links.size).toBe(0);

        // A new runner from that state: the same entry, nothing written
        const second = setup({}, env.over, env);
        const again = await pass(second);
        expect(listed(again)).toEqual(listed(first));
        expect(changes(afterFirst, await snapshot(env))).toEqual([]);

        // The note gets a card that is an exact match of C#'s card, and C# a new card: still held, still unresolved
        const withMatch = `${older}\nx::y\n<!--anki:Xg-->\n`;
        env.vault.texts.set(C, withMatch);
        env.fake.addFakeNote({ deck: "C#", fields: { Front: "z", Back: "new" } });
        const ready = await snapshot(env);
        env.fake.calls.length = 0;
        for (let run = 0; run < 2; run++) {
            const later = await pass(second);
            expect(listed(later).deckNotes).toEqual([`${C} unresolved no-evidence`]);
            expect(later).toMatchObject({ pulled: 0, pushed: 0 });
            // Its cards are not offered to Anki, nor linked to C#'s note by their text
            expect(later.notSyncedCards).toEqual([
                { path: C, line: 2, guid: "Abc", reason: "no-single-deck" },
                { path: C, line: 5, guid: "Xg", reason: "no-single-deck" },
            ]);
        }
        expect(changes(ready, await snapshot(env))).toEqual([]);
        expect(env.vault.texts.get(C)).toBe(withMatch);
        expect(sharp.deck).toBe("C#");
        expect(changeDecks(env.fake)).toEqual([]);
        expect(ankiWrites(env.fake)).toEqual([]);
    });

    // Settled by ruling R18: nothing is guessed. Both cards fit the subdeck's Anki note (the parent's tree holds the
    // subdeck), so neither is linked and both wait under Fix by hand: never two links, nothing added to Anki.
    test("owner deck A and A::Sub, each with an owned note holding the same card text: the subdeck's Anki note is never linked to two cards, nothing is added twice", async () => {
        const top = `${IMPORTED}/Anatomy/Anatomy.md`;
        const sub = `${IMPORTED}/Anatomy/Heart/Heart.md`;
        const env = setup(
            {
                [top]: `#flashcards/Anatomy\n${owner("Anatomy")}\n\natrium::upper chamber\n`,
                [sub]: `#flashcards/Anatomy/Heart\n${owner("Anatomy::Heart")}\n\natrium::upper chamber\n`,
            },
            { ankiLinkedDecks: ["flashcards/Anatomy"] },
        );
        env.fake.decks.add("Anatomy");
        const twin = env.fake.addFakeNote({
            deck: "Anatomy::Heart",
            fields: { Front: "atrium", Back: "upper chamber" },
        });
        const before = await snapshot(env);
        for (let run = 0; run < 3; run++) {
            const report = await pass(env);
            expect(listed(report)).toEqual({
                ...NOTHING_LISTED,
                unlinked: ["ambiguous-match", "ambiguous-match"],
            });
            expect(
                report.unlinked.map((action) =>
                    action.kind === "unlinked" && action.reason === "ambiguous-match"
                        ? [action.card.sourcePath, action.noteIds]
                        : null,
                ),
            ).toEqual([
                [top, [twin.noteId]],
                [sub, [twin.noteId]],
            ]);
            expect(report).toMatchObject({ pushed: 0, pulled: 0 });
        }
        // Nothing linked, nothing written: both cards wait, listed, for the user to link one
        expect((await env.store.load("User 1")).links).toEqual({});
        expect(changes(before, await snapshot(env))).toEqual([]);
        expect(env.fake.calls.filter((call) => call.action === "addNote")).toEqual([]);
    });
});

describe("the adversarial review's cases, as sequences", () => {
    // I2 (a 0.26 import-only user's first sync): sync-runner.test.ts, "a 0.26 import-only user's first sync settles
    // unedited decks with no entries". I4 (retag): "a retag moves nothing". N1 (deck renamed in Anki with a 0.26 note):
    // "a rename with no record and no FS id is seen by the card's text". N-A (line edited to another deck; many cards
    // moved): "a deck line edited to another existing deck lists the move" and the leeches sequence above. N-C: "a
    // pull-add into a hinted deck is a preview only when ... (N-C)". R1's typo: "a typo in the deck line moves nothing".

    test("C1: a deck note moved by hand out of the import folder, then the package imported again: new cards go into it, none twice", async () => {
        const env = setup({});
        const pkg = [
            pkgNote("s1", "Spanish", "hola", "hello"),
            pkgNote("s2", "Spanish", "adios", "bye"),
        ];
        await importInto(env.vault, pkg.slice(0, 1));
        const moved = "Study/My Spanish.md";
        env.vault.texts.set(moved, env.vault.texts.get(`${IMPORTED}/Spanish/Spanish.md`) ?? "");
        env.vault.texts.delete(`${IMPORTED}/Spanish/Spanish.md`);
        const before = await snapshot(env);
        const again = await importInto(env.vault, pkg);
        expect(again).toMatchObject({ cards: 1, duplicates: 1, notePaths: [moved], held: [] });
        expect(changes(before, await snapshot(env))).toEqual([
            `vault ~ ${moved} + card "adios\\n?\\nbye"`,
        ]);
    });

    test("C2a: a 0.26 split of one deck into Spanish and Spanish 2: Spanish's note is stamped, Spanish 2's waits; no card twice", async () => {
        const spanish2 = `${IMPORTED}/Spanish 2/Spanish 2.md`;
        const env = setup(
            {
                [`${IMPORTED}/Spanish/Spanish.md`]:
                    "#flashcards/Spanish\n\nhola::hello\n<!--anki:s1-->\n",
                [spanish2]: "#flashcards/Spanish-2\n\nadios::bye\n<!--anki:s2-->\n",
            },
            { ankiLinkedDecks: ["flashcards/Spanish", "flashcards/Spanish-2"] },
        );
        env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
        env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "bye" } });
        env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "gato", Back: "cat" } });
        const before = await snapshot(env);
        for (let run = 0; run < 2; run++) {
            const report = await pass(env);
            expect(listed(report)).toEqual({
                ...NOTHING_LISTED,
                deckNotes: [`${spanish2} unresolved no-evidence`],
                unlinked: ["already-in-vault"],
            });
        }
        expect(changes(before, await snapshot(env))).toEqual([
            'link + "gato"',
            'link + "hola"',
            `vault ~ ${IMPORTED}/Spanish/Spanish.md + card "gato\\n?\\ncat"`,
            `vault ~ ${IMPORTED}/Spanish/Spanish.md line none -> owner Spanish`,
        ]);
    });

    test("C2b: two 0.26 decks merged into one in Anki: both notes wait, the merged deck is held, nothing is pulled or moved", async () => {
        const env = setup(
            {
                [`${IMPORTED}/Spanish/Spanish.md`]:
                    "#flashcards/Spanish\n\nhola::hello\n<!--anki:s1-->\n",
                [`${IMPORTED}/French/French.md`]:
                    "#flashcards/French\n\nbonjour::hello\n<!--anki:f1-->\n",
            },
            {
                ankiLinkedDecks: [
                    "flashcards/Spanish",
                    "flashcards/French",
                    "flashcards/Languages",
                ],
            },
        );
        env.fake.addFakeNote({ deck: "Languages", fields: { Front: "hola", Back: "hello" } });
        env.fake.addFakeNote({ deck: "Languages", fields: { Front: "bonjour", Back: "hello" } });
        env.fake.addFakeNote({ deck: "Languages", fields: { Front: "ciao", Back: "hi" } });
        const before = await snapshot(env);
        const report = await pass(env);
        expect(listed(report)).toEqual({
            ...NOTHING_LISTED,
            deckNotes: [
                `${IMPORTED}/French/French.md unresolved no-evidence`,
                `${IMPORTED}/Spanish/Spanish.md unresolved no-evidence`,
            ],
        });
        expect(changes(before, await snapshot(env))).toEqual([]);
        expect(changeDecks(env.fake)).toEqual([]);
    });

    test("C2c: a deck renamed in Anki, then its package imported with Anki closed, then sync: the new deck gets a note of its own, the old note waits, nothing twice", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const espanol = `${IMPORTED}/Espanol/Espanol.md`;
        const env = setup(
            { [path]: `#flashcards/Spanish\n${owner("Spanish")}\n\nhola::hello\n${g("s1")}\n` },
            { ankiLinkedDecks: ["flashcards/Spanish", "flashcards/Espanol"] },
        );
        const hola = env.fake.addFakeNote({
            deck: "Spanish",
            fields: { Front: "hola", Back: "hello", "FS id": "s1" },
        });
        await pass(env);
        hola.deck = "Espanol";
        env.fake.decks.add("Espanol");
        env.fake.decks.delete("Spanish");
        env.fake.closed = true;
        const before = await snapshot(env);
        const imported = await importInto(env.vault, [
            pkgNote("s1", "Espanol", "hola", "hello"),
            pkgNote("s2", "Espanol", "gato", "cat"),
        ]);
        expect(imported).toMatchObject({ cards: 1, duplicates: 1, notePaths: [espanol], held: [] });
        expect(changes(before, await snapshot(env))).toEqual([
            `vault + ${espanol} [#flashcards/Espanol] [owner Espanol] "gato\\n?\\ncat"`,
        ]);
        env.fake.closed = false;
        env.fake.addFakeNote({ deck: "Espanol", fields: { Front: "gato", Back: "cat" } });
        const ready = await snapshot(env);
        const report = await pass(env);
        expect(listed(report)).toEqual({
            ...NOTHING_LISTED,
            deckNotes: [`${path} unresolved deck-not-in-anki`],
        });
        expect(report).toMatchObject({ pulled: 0, pushed: 0 });
        expect(changes(ready, await snapshot(env))).toEqual(['link + "gato"']);
        expect(changeDecks(env.fake)).toEqual([]);
    });

    test("C3a: a new edition under a new name in Anki: the 0.26 note waits, the new deck is held, nothing is pulled", async () => {
        const path = `${IMPORTED}/Biology/Biology.md`;
        const env = setup(
            {
                [path]: "#flashcards/Biology\n\ncell::unit of life\n<!--anki:b1-->\n\natom::smallest unit\n<!--anki:b2-->\n",
            },
            { ankiLinkedDecks: ["flashcards/Biology", "flashcards/Biology-2e"] },
        );
        env.fake.addFakeNote({
            deck: "Biology 2e",
            fields: { Front: "cell", Back: "unit of life" },
        });
        env.fake.addFakeNote({
            deck: "Biology 2e",
            fields: { Front: "atom", Back: "smallest unit" },
        });
        env.fake.addFakeNote({
            deck: "Biology 2e",
            fields: { Front: "gene", Back: "unit of heredity" },
        });
        const before = await snapshot(env);
        const report = await pass(env);
        expect(listed(report)).toEqual({
            ...NOTHING_LISTED,
            deckNotes: [`${path} unresolved no-evidence`],
        });
        expect(report.deckNotes[0]).toMatchObject({
            hints: [expect.objectContaining({ deck: "Biology 2e" })],
        });
        expect(changes(before, await snapshot(env))).toEqual([]);
    });

    test("C3b: a 0.26 deck split into subdecks in Anki: the note stays its deck's (stamped), nothing moves or is pulled", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const env = setup(
            {
                [path]: "#flashcards/Spanish\n\nhola::hello\n<!--anki:s1-->\n\ncomer::to eat\n<!--anki:s2-->\n",
            },
            { ankiLinkedDecks: ["flashcards/Spanish"] },
        );
        env.fake.decks.add("Spanish");
        env.fake.addFakeNote({ deck: "Spanish::Nouns", fields: { Front: "hola", Back: "hello" } });
        env.fake.addFakeNote({
            deck: "Spanish::Verbs",
            fields: { Front: "comer", Back: "to eat" },
        });
        const before = await snapshot(env);
        for (let run = 0; run < 2; run++) {
            const report = await pass(env);
            expect(listed(report)).toEqual(NOTHING_LISTED);
            expect(report.movedBack).toEqual([]);
        }
        expect(changes(before, await snapshot(env))).toEqual([
            'link + "comer"',
            'link + "hola"',
            `vault ~ ${path} line none -> owner Spanish`,
        ]);
    });

    test("I1: hand-written cards in a 0.26 note decide nothing: the note is stamped by its guid cards, the hand-written card is sent to its deck", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const env = setup(
            { [path]: "#flashcards/Spanish\n\nhola::hello\n<!--anki:s1-->\n\nmine::my own card\n" },
            { ankiLinkedDecks: ["flashcards/Spanish"] },
        );
        env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello" } });
        const before = await snapshot(env);
        const report = await pass(env);
        expect(listed(report)).toEqual(NOTHING_LISTED);
        expect(report).toMatchObject({ pulled: 0, pushed: 1 });
        expect(changes(before, await snapshot(env))).toEqual([
            'anki + "mine" in Spanish with FS id',
            'link + "hola"',
            'link + "mine"',
            `vault ~ ${path} card "mine::my own card" guid none -> new`,
            `vault ~ ${path} line none -> owner Spanish`,
        ]);
    });

    test("I5: sibling subdecks imported together: each its own note; each takes its own deck's new Anki cards", async () => {
        const env = setup({});
        const pkg = [
            pkgNote("v1", "Spanish::Verbs", "comer", "to eat"),
            pkgNote("n1", "Spanish::Nouns", "perro", "dog"),
        ];
        await importInto(env.vault, pkg);
        linkAll(env);
        ankiHas(env.fake, pkg);
        env.fake.addFakeNote({ deck: "Spanish::Verbs", fields: { Front: "ir", Back: "to go" } });
        env.fake.addFakeNote({ deck: "Spanish::Nouns", fields: { Front: "gato", Back: "cat" } });
        const before = await snapshot(env);
        const report = await pass(env);
        expect(listed(report)).toEqual(NOTHING_LISTED);
        expect(changes(before, await snapshot(env))).toEqual([
            'link + "comer"',
            'link + "gato"',
            'link + "ir"',
            'link + "perro"',
            `vault ~ ${IMPORTED}/Spanish/Nouns/Nouns.md + card "gato\\n?\\ncat"`,
            `vault ~ ${IMPORTED}/Spanish/Verbs/Verbs.md + card "ir\\n?\\nto go"`,
        ]);
    });

    test("N2: an unrelated Anki deck with the same name, and edited 0.26 cards: one bulk entry, no stamp, nothing pulled", async () => {
        const path = `${IMPORTED}/Chemistry/Chemistry.md`;
        const env = setup(
            {
                [path]: "#flashcards/Chemistry\n\natom::smallest unit\n<!--anki:c1-->\n\nion::charged atom\n<!--anki:c2-->\n",
            },
            { ankiLinkedDecks: ["flashcards/Chemistry"] },
        );
        env.fake.addFakeNote({
            deck: "Chemistry",
            fields: { Front: "atom", Back: "smallest unit" },
        });
        env.fake.addFakeNote({
            deck: "Chemistry",
            fields: { Front: "ion", Back: "an atom with a charge" },
        });
        env.fake.addFakeNote({
            deck: "Chemistry",
            fields: { Front: "acid", Back: "proton donor" },
        });
        const before = await snapshot(env);
        for (let run = 0; run < 2; run++) {
            const report = await pass(env);
            expect(listed(report)).toEqual({
                ...NOTHING_LISTED,
                deckNotes: [`${path} unresolved text-short`],
            });
            expect(report.deckNotes[0]).toMatchObject({
                bulk: true,
                hints: [{ deck: "Chemistry", cards: 1 }],
            });
            expect(report.pulled).toBe(0);
        }
        expect(changes(before, await snapshot(env))).toEqual([]);
    });

    test("N4: a note settled as none keeps its linked cards syncing; its released deck's new card is a preview", async () => {
        const path = `${IMPORTED}/Physics/Physics.md`;
        const env = setup(
            {
                [path]: `#flashcards/Physics\n${owner("Physics")}\n\nforce::mass times acceleration\n${g("p1")}\n`,
            },
            { ankiLinkedDecks: ["flashcards/Physics"] },
        );
        const force = env.fake.addFakeNote({
            deck: "Physics",
            fields: { Front: "force", Back: "mass times acceleration", "FS id": "p1" },
        });
        await pass(env);
        env.vault.texts.set(
            path,
            (env.vault.texts.get(path) ?? "").replace(
                owner("Physics"),
                formatDeckLine({ kind: "none" }),
            ),
        );
        force.fields.Back = "F = ma";
        force.mod = 100_000;
        env.fake.addFakeNote({
            deck: "Physics",
            fields: { Front: "energy", Back: "work capacity" },
        });
        const before = await snapshot(env);
        for (let run = 0; run < 2; run++) {
            const report = await pass(env);
            expect(listed(report)).toEqual({ ...NOTHING_LISTED, previews: ["Physics 1"] });
        }
        expect(changes(before, await snapshot(env))).toEqual([
            'link ~ "force" record',
            `vault ~ ${path} + card "force::F = ma"`,
            `vault ~ ${path} - card "force::mass times acceleration"`,
        ]);
        expect(force.deck).toBe("Physics");
    });

    test("N5: a package with part of a 0.26 note's cards, then sync: the import adds its new card unstamped, the sync stamps the note", async () => {
        const path = `${IMPORTED}/Spanish/Spanish.md`;
        const env = setup(
            {
                [path]: "#flashcards/Spanish\n\nhola::hello\n<!--anki:s1-->\n\nadios::bye\n<!--anki:s2-->\n",
            },
            { ankiLinkedDecks: ["flashcards/Spanish"] },
        );
        const pkg = [
            pkgNote("s1", "Spanish", "hola", "hello"),
            pkgNote("s3", "Spanish", "gato", "cat"),
        ];
        const before = await snapshot(env);
        const imported = await importInto(env.vault, pkg);
        expect(imported).toMatchObject({ cards: 1, duplicates: 1, notePaths: [path], held: [] });
        const afterImport = await snapshot(env);
        expect(changes(before, afterImport)).toEqual([`vault ~ ${path} + card "gato\\n?\\ncat"`]);
        ankiHas(env.fake, [...pkg, pkgNote("s2", "Spanish", "adios", "bye")]);
        const ready = await snapshot(env);
        const report = await pass(env);
        expect(listed(report)).toEqual(NOTHING_LISTED);
        expect(report).toMatchObject({ pulled: 0, pushed: 0 });
        expect(changes(ready, await snapshot(env))).toEqual([
            'link + "adios"',
            'link + "gato"',
            'link + "hola"',
            `vault ~ ${path} line none -> owner Spanish`,
        ]);
    });

    test("an Anki note with cards in two decks makes its 0.26 note mixed: listed, nothing moved or stamped", async () => {
        const env = setup(
            { [C]: "#flashcards/C\n\nq::a\n<!--anki:g1-->\n" },
            { ankiLinkedDecks: ["flashcards/C"] },
        );
        env.fake.addFakeNote({
            deck: "C#",
            fields: { Front: "q", Back: "a", "FS id": "g1" },
            cards: [50, 51],
        });
        env.fake.cardDecks.set(51, "C?");
        env.fake.decks.add("C?");
        const before = await snapshot(env);
        const report = await pass(env);
        expect(listed(report)).toEqual({
            ...NOTHING_LISTED,
            deckNotes: [`${C} mixed several-decks`],
        });
        // The card is linked by its FS id (linked cards of a mixed note sync); nothing else changes
        expect(changes(before, await snapshot(env))).toEqual(['link + "q"']);
        expect(changeDecks(env.fake)).toEqual([]);
    });

    test("N3 and N-B: kept as mixed, then new Anki cards (edited, repeated, new) and a hand-written card: a preview, nothing pulled or sent", async () => {
        const BODY = "\nq1::a1\n<!--anki:g1-->\n\nq2::a2\n<!--anki:g2-->\n";
        const env = setup(
            { [C]: `#flashcards/C${BODY}` },
            { ankiLinkedDecks: ["flashcards/C", "flashcards/C-2"] },
        );
        env.fake.addFakeNote({ deck: "C#", fields: { Front: "q1", Back: "a1", "FS id": "g1" } });
        env.fake.addFakeNote({ deck: "C?", fields: { Front: "q2", Back: "a2", "FS id": "g2" } });
        const first = await pass(env);
        expect(listed(first).deckNotes).toEqual([`${C} mixed several-decks`]);
        await env.runner.resolve(first.deckNotes[0], "mixed");
        env.vault.texts.set(C, `${env.vault.texts.get(C) ?? ""}\nhand::written\n`);
        env.fake.addFakeNote({ deck: "C#", fields: { Front: "q1", Back: "a1 edited" } });
        env.fake.addFakeNote({ deck: "C#", fields: { Front: "q2", Back: "a2" } });
        env.fake.addFakeNote({ deck: "C#", fields: { Front: "new", Back: "card" } });
        const before = await snapshot(env);
        for (let run = 0; run < 2; run++) {
            const report = await pass(env);
            expect(listed(report)).toEqual({ ...NOTHING_LISTED, previews: ["C# 3"] });
            expect(
                report.previews.map((entry) =>
                    entry.kind === "pull-preview"
                        ? entry.sameQuestion.map((note) => note.fieldsMarkdown.front)
                        : [],
                ),
            ).toEqual([["q1", "q2"]]);
            expect(report).toMatchObject({ pulled: 0, pushed: 0 });
            expect(report.notSyncedCards).toEqual([{ path: C, line: 8, reason: "no-single-deck" }]);
        }
        expect(changes(before, await snapshot(env))).toEqual([]);
    });

    for (const what of ["renamed", "merged", "deleted"] as const)
        test(`R1: a stamped deck ${what} in Anki: the note waits, nothing moves, its new hand-written card is not sent`, async () => {
            const path = `${IMPORTED}/Medicine/Medicine.md`;
            const env = setup(
                {
                    [path]: `#flashcards/Medicine\n${owner("Medicine")}\n\nheart::pump\n${g("m1")}\n\nlung::breathe\n${g("m2")}\n`,
                },
                { ankiLinkedDecks: ["flashcards/Medicine"] },
            );
            const notes = [
                env.fake.addFakeNote({
                    deck: "Medicine",
                    fields: { Front: "heart", Back: "pump", "FS id": "m1" },
                }),
                env.fake.addFakeNote({
                    deck: "Medicine",
                    fields: { Front: "lung", Back: "breathe", "FS id": "m2" },
                }),
            ];
            env.fake.decks.add("Biology");
            await pass(env);
            env.vault.texts.set(path, `${env.vault.texts.get(path) ?? ""}\nnew::hand\n`);
            if (what === "renamed") {
                for (const note of notes) note.deck = "Med";
                env.fake.decks.add("Med");
            } else if (what === "merged") {
                for (const note of notes) note.deck = "Biology";
            } else {
                env.fake.handlers.get("deleteNotes")?.({ notes: notes.map((note) => note.noteId) });
            }
            env.fake.decks.delete("Medicine");
            const before = await snapshot(env);
            env.fake.calls.length = 0;
            const report = await pass(env);
            expect(listed(report)).toEqual({
                ...NOTHING_LISTED,
                deckNotes: [`${path} unresolved deck-not-in-anki`],
                deletions: what === "deleted" ? ["gone-in-anki", "gone-in-anki"] : [],
            });
            expect(report.notSyncedCards).toEqual([{ path, line: 9, reason: "no-single-deck" }]);
            expect(ankiWrites(env.fake)).toEqual([]);
            expect(changes(before, await snapshot(env))).toEqual([]);
        });

    for (const choice of ["mixed", "none"] as const)
        test(`R2: a 0.26 user (no link records) renames a deck in Anki and settles the note as ${choice}: no card comes in twice`, async () => {
            const path = `${IMPORTED}/Spanish/Spanish.md`;
            const espanol = `${IMPORTED}/Espanol/Espanol.md`;
            const env = setup(
                {
                    [path]: "#flashcards/Spanish\n\nhola::hello\n<!--anki:s1-->\n\nadios::bye\n<!--anki:s2-->\n",
                },
                { ankiLinkedDecks: ["flashcards/Spanish", "flashcards/Espanol"] },
            );
            env.fake.decks.add("Spanish");
            env.fake.addFakeNote({ deck: "Espanol", fields: { Front: "adios", Back: "bye" } });
            env.fake.addFakeNote({ deck: "Espanol", fields: { Front: "hola", Back: "hello, hi" } });
            env.fake.addFakeNote({ deck: "Espanol", fields: { Front: "gato", Back: "cat" } });
            const before = await snapshot(env);
            const first = await pass(env);
            expect(listed(first)).toEqual({
                ...NOTHING_LISTED,
                deckNotes: [`${path} unresolved moved-cards`],
            });
            expect(first.pulled).toBe(0);
            await env.runner.resolve(first.deckNotes[0], choice);
            const settled = await snapshot(env);
            expect(changes(before, settled)).toEqual([`vault ~ ${path} line none -> ${choice}`]);
            // Released: the renamed deck's first new cards are a preview; the unedited card is listed, not pulled
            for (let run = 0; run < 2; run++) {
                const report = await pass(env);
                expect(listed(report)).toEqual({
                    ...NOTHING_LISTED,
                    unlinked: ["already-in-vault"],
                    previews: ["Espanol 2"],
                });
                expect(report.pulled).toBe(0);
            }
            expect(changes(settled, await snapshot(env))).toEqual([]);
            // Accepted: the previewed cards come in once, into a note of their own
            const preview = (await pass(env)).previews[0];
            await env.runner.resolve(preview, "add-preview");
            const after = await snapshot(env);
            expect(changes(settled, after)).toEqual([
                'link + "gato"',
                'link + "hola"',
                `vault + ${espanol} [#flashcards/Espanol] [owner Espanol] "hola\\n?\\nhello, hi" "gato\\n?\\ncat"`,
            ]);
            const again = await pass(env);
            expect(listed(again)).toEqual({ ...NOTHING_LISTED, unlinked: ["already-in-vault"] });
            expect(changes(after, await snapshot(env))).toEqual([]);
        });

    test("R3: a card moved in Anki to another deck takes its note out of the bulk entry: its own entry; the edited note stays in the bulk", async () => {
        const spanish = `${IMPORTED}/Spanish/Spanish.md`;
        const french = `${IMPORTED}/French/French.md`;
        const env = setup(
            {
                [spanish]:
                    "#flashcards/Spanish\n\nhola::hello\n<!--anki:s1-->\n\nadios::bye\n<!--anki:s2-->\n",
                [french]:
                    "#flashcards/French\n\nbonjour::hello\n<!--anki:f1-->\n\nchat::cat\n<!--anki:f2-->\n",
            },
            { ankiLinkedDecks: ["flashcards/Spanish", "flashcards/French"] },
        );
        env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "hola", Back: "hello there" } });
        env.fake.addFakeNote({ deck: "Spanish", fields: { Front: "adios", Back: "bye" } });
        env.fake.addFakeNote({ deck: "French", fields: { Front: "bonjour", Back: "good day" } });
        // Moved to German in Anki by hand
        env.fake.addFakeNote({ deck: "German", fields: { Front: "chat", Back: "cat" } });
        env.fake.addFakeNote({ deck: "German", fields: { Front: "Hund", Back: "dog" } });
        const before = await snapshot(env);
        const report = await pass(env);
        expect(
            report.deckNotes.map((entry) =>
                entry.kind === "deck-note" ? [entry.path, entry.reason, entry.bulk === true] : [],
            ),
        ).toEqual([
            [french, "moved-cards", false],
            [spanish, "text-short", true],
        ]);
        expect(report.pulled).toBe(0);
        expect(changes(before, await snapshot(env))).toEqual([]);
    });

    test("edited cards moved by hand into a deck that has an owned note: the edited card is a preview, the unedited one is listed, nothing twice", async () => {
        const spanish = `${IMPORTED}/Spanish/Spanish.md`;
        const espanol = `${IMPORTED}/Espanol/Espanol.md`;
        const env = setup(
            {
                [spanish]:
                    "#flashcards/Spanish\n\nhola::hello\n<!--anki:s1-->\n\nadios::bye\n<!--anki:s2-->\n",
                [espanol]: `#flashcards/Espanol\n${owner("Espanol")}\n\nperro::dog\n${g("e1")}\n`,
            },
            { ankiLinkedDecks: ["flashcards/Spanish", "flashcards/Espanol"] },
        );
        env.fake.decks.add("Spanish");
        env.fake.addFakeNote({
            deck: "Espanol",
            fields: { Front: "perro", Back: "dog", "FS id": "e1" },
        });
        env.fake.addFakeNote({ deck: "Espanol", fields: { Front: "hola", Back: "hello, hi" } });
        env.fake.addFakeNote({ deck: "Espanol", fields: { Front: "adios", Back: "bye" } });
        env.fake.addFakeNote({ deck: "Espanol", fields: { Front: "gato", Back: "cat" } });
        const before = await snapshot(env);
        const report = await pass(env);
        expect(listed(report)).toEqual({
            ...NOTHING_LISTED,
            deckNotes: [`${spanish} unresolved moved-cards`],
            unlinked: ["already-in-vault"],
            previews: ["Espanol 1"],
        });
        expect(report.pulled).toBe(1);
        expect(changes(before, await snapshot(env))).toEqual([
            'link + "gato"',
            'link + "perro"',
            `vault ~ ${espanol} + card "gato\\n?\\ncat"`,
        ]);
        expect(changeDecks(env.fake)).toEqual([]);
    });
});

describe("a 0.26 import whose card text the importer adjusted: its note settles on its first sync, the card waits to be linked (R22)", () => {
    const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    const cases: {
        what: string;
        note: AnkiNote;
        media: MediaSource;
        files?: Record<string, Uint8Array>;
    }[] = [
        {
            what: "a picture whose name another vault file has (written as 'flag 2.png')",
            note: pkgNote("g1", "Geo", 'Flag? <img src="flag.png">', "France"),
            media: { mediaNames: ["flag.png"], readMedia: () => PNG },
            files: { [`${IMPORTED}/attachments/flag.png`]: new Uint8Array([9, 9]) },
        },
        {
            what: "a picture referred to percent-encoded",
            note: pkgNote("g1", "Geo", 'Flag? <img src="my%20flag.png">', "France"),
            media: { mediaNames: ["my flag.png"], readMedia: () => PNG },
        },
        {
            what: "a card text with the card separator in it",
            note: pkgNote("g1", "Geo", "std::vector", "a growable array"),
            media: NO_MEDIA,
        },
    ];
    for (const { what, note, media, files } of cases) {
        test(`${what}: the note is owned, the card is listed once to link (never linked by itself); nothing pulled, pushed or written twice`, async () => {
            const path = `${IMPORTED}/Geo/Geo.md`;
            const env = setup({});
            for (const [file, data] of Object.entries(files ?? {}))
                env.vault.binaries.set(file, data);
            await importInto(env.vault, [note], media);
            // As 0.26 wrote it: no deck line
            const text = env.vault.texts.get(path) ?? "";
            env.vault.texts.set(
                path,
                text
                    .split("\n")
                    .filter((line) => !line.startsWith("<!--anki-deck"))
                    .join("\n"),
            );
            linkAll(env);
            ankiHas(env.fake, [note]);
            const ready = await snapshot(env);
            const report = await pass(env);
            expect(listed(report)).toEqual({ ...NOTHING_LISTED, unlinked: ["already-in-vault"] });
            expect(report.unlinked[0]).toMatchObject({ path, differs: true });
            expect(report).toMatchObject({ pulled: 0, pushed: 0 });
            expect(changes(ready, await snapshot(env))).toEqual([
                `vault ~ ${path} line none -> owner Geo`,
            ]);
            // Listed again, once, until the user links it; nothing else is written meanwhile
            const settled = await snapshot(env);
            const again = await pass(env);
            expect(listed(again)).toEqual({ ...NOTHING_LISTED, unlinked: ["already-in-vault"] });
            expect(changes(settled, await snapshot(env))).toEqual([]);
            await env.runner.resolve(again.unlinked[0], "link-existing");
            // A package's note type has no FS id field: the link is the sync state's record alone
            expect(changes(settled, await snapshot(env))).toEqual([
                `link + ${JSON.stringify(note.fields[0])}`,
            ]);
            env.vault.log.length = 0;
            env.fake.calls.length = 0;
            const linked = await pass(env);
            expect(listed(linked)).toEqual(NOTHING_LISTED);
            expect(env.vault.log).toEqual([]);
            expect(ankiWrites(env.fake)).toEqual([]);
        });
    }
});
