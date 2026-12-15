import { DeckMapInput, resolveDeckMap, TextMatch } from "src/import-export/deck-map";
import { DeckLine } from "src/import-export/guid-comment";
import { NoteFacts } from "src/import-export/note-facts";

const FOLDER = "Anki";

function note(
    path: string,
    guids: string[],
    line: DeckLine | null = null,
    tag: string | null = null,
): NoteFacts {
    return { path, line, tag, guids };
}

function input(over: Partial<DeckMapInput>): DeckMapInput {
    return {
        folder: FOLDER,
        flashcardTag: "flashcards",
        facts: [],
        knownDecks: [],
        evidence: new Map(),
        textMatches: new Map(),
        complete: false,
        vaultTags: [],
        ...over,
    };
}

function matches(entries: [string, string[]][]): TextMatch[] {
    return entries.map(([guid, decks]) => ({ guid, decks }));
}

const owner = (deck: string): DeckLine => ({ kind: "owner", deck });

describe("resolveDeckMap: rule 1, deck lines", () => {
    test("an owner line owns", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Study/Spanish.md", ["g1"], owner("Spanish"), "flashcards/spanish")],
                knownDecks: ["Spanish"],
            }),
        );
        const result = map.notes.get("Study/Spanish.md");
        expect(result?.outcome).toBe("owned");
        expect(result?.deck).toBe("Spanish");
        expect(result?.reason).toBeUndefined();
        expect(result?.candidates).toEqual([]);
        expect(map.stamps).toEqual([]);
        expect(map.decks.get("Spanish")).toEqual({
            deck: "Spanish",
            path: "Study/Spanish.md",
            tag: "flashcards/spanish",
            status: "owned",
        });
    });

    test("two owner lines for one deck are a conflict", () => {
        const map = resolveDeckMap(
            input({
                facts: [
                    note("A/A.md", ["g1"], owner("Spanish")),
                    note("B/B.md", ["g2"], owner("spanish")),
                ],
                knownDecks: ["Spanish"],
            }),
        );
        for (const path of ["A/A.md", "B/B.md"]) {
            const result = map.notes.get(path);
            expect(result?.outcome).toBe("conflict");
            expect(result?.deck).toBe("Spanish");
            expect(result?.reason).toBe("two-owners");
            expect(result?.candidates).toEqual(["Spanish"]);
        }
        expect(map.stamps).toEqual([]);
        expect(map.decks.has("Spanish")).toBe(false);
    });

    test("an extra line is extra and never a conflict", () => {
        const map = resolveDeckMap(
            input({
                facts: [
                    note("A/A.md", ["g1"], owner("Spanish")),
                    note("B/B.md", ["g2"], { kind: "extra", deck: "Spanish" }),
                    note("C/C.md", ["g3"], { kind: "extra", deck: "Spanish" }),
                ],
                knownDecks: ["Spanish"],
            }),
        );
        expect(map.notes.get("A/A.md")?.outcome).toBe("owned");
        for (const path of ["B/B.md", "C/C.md"]) {
            const result = map.notes.get(path);
            expect(result?.outcome).toBe("extra");
            expect(result?.deck).toBe("Spanish");
            expect(result?.reason).toBeUndefined();
            expect(result?.candidates).toEqual([]);
        }
        expect(map.stamps).toEqual([]);
    });

    test("mixed and none lines are settled", () => {
        const map = resolveDeckMap(
            input({
                facts: [
                    note("Anki/C-/C-.md", ["g1"], { kind: "mixed" }),
                    note("Anki/D/D.md", ["g2"], { kind: "none" }),
                ],
                knownDecks: ["C#", "C?", "D"],
                evidence: new Map([
                    ["g1", ["C#"]],
                    ["g2", ["D"]],
                ]),
                complete: true,
                ankiDecks: new Set(["C#", "C?", "D"]),
            }),
        );
        const mixed = map.notes.get("Anki/C-/C-.md");
        expect(mixed?.outcome).toBe("mixed");
        expect(mixed?.deck).toBeUndefined();
        expect(mixed?.reason).toBeUndefined();
        expect(mixed?.candidates).toEqual([]);
        const none = map.notes.get("Anki/D/D.md");
        expect(none?.outcome).toBe("none");
        expect(none?.deck).toBeUndefined();
        expect(none?.reason).toBeUndefined();
        expect(none?.candidates).toEqual([]);
        expect(map.stamps).toEqual([]);
    });

    test("on sync, an owner line naming a deck not in Anki is unresolved (deck-not-in-anki)", () => {
        const map = resolveDeckMap(
            input({
                facts: [
                    note("Anki/Spanish/Spanish.md", ["g1", "g2"], owner("Spanish")),
                    note("Anki/Typo/Typo.md", ["g3"], { kind: "extra", deck: "Spanihs" }),
                ],
                knownDecks: ["Español", "Spanish", "Spanihs"],
                evidence: new Map([
                    ["g1", ["Español"]],
                    ["g2", ["Español"]],
                ]),
                complete: true,
                ankiDecks: new Set(["Español"]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("unresolved");
        expect(result?.deck).toBe("Spanish");
        expect(result?.reason).toBe("deck-not-in-anki");
        expect(result?.candidates).toEqual(["Spanish"]);
        expect(result?.evidenceDecks).toEqual(["Español"]);
        const extra = map.notes.get("Anki/Typo/Typo.md");
        expect(extra?.outcome).toBe("unresolved");
        expect(extra?.reason).toBe("deck-not-in-anki");
        expect(map.stamps).toEqual([]);
        expect(map.decks.has("Spanish")).toBe(false);
    });

    test("an empty deck name counts as no deck line", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/Spanish/Spanish.md", ["g1"], owner(""))],
                knownDecks: ["Spanish"],
                evidence: new Map([["g1", ["Spanish"]]]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("owned");
        expect(result?.deck).toBe("Spanish");
        expect(map.stamps).toEqual([{ path: "Anki/Spanish/Spanish.md", line: owner("Spanish") }]);
    });
});

describe("resolveDeckMap: rule 2, older notes", () => {
    test("a guid-less older note is ignored", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/Spanish/Spanish.md", [])],
                knownDecks: ["Spanish"],
                complete: true,
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("ignored");
        expect(result?.deck).toBeUndefined();
        expect(result?.reason).toBeUndefined();
        expect(result?.candidates).toEqual([]);
        expect(map.stamps).toEqual([]);
    });

    test("every guid evidenced for one candidate D with no other note: owned and stamped", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/Spanish/Spanish.md", ["g1", "g2"], null, "flashcards/spanish")],
                knownDecks: ["Spanish", "French"],
                evidence: new Map([
                    ["g1", ["Spanish"]],
                    ["g2", ["Spanish"]],
                ]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("owned");
        expect(result?.deck).toBe("Spanish");
        expect(result?.reason).toBeUndefined();
        expect(result?.candidates).toEqual(["Spanish"]);
        expect(result?.evidenceDecks).toEqual(["Spanish"]);
        expect(map.stamps).toEqual([{ path: "Anki/Spanish/Spanish.md", line: owner("Spanish") }]);
        expect(map.decks.get("Spanish")?.path).toBe("Anki/Spanish/Spanish.md");
        expect(map.decks.get("Spanish")?.tag).toBe("flashcards/spanish");
    });

    test("on import, some guids outside the package: owned for this import, not stamped", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/Spanish/Spanish.md", ["g1", "g2"])],
                knownDecks: ["Spanish"],
                evidence: new Map([["g1", ["Spanish"]]]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("owned");
        expect(result?.deck).toBe("Spanish");
        expect(result?.reason).toBeUndefined();
        expect(result?.candidates).toEqual(["Spanish"]);
        expect(map.stamps).toEqual([]);
        expect(map.decks.get("Spanish")?.status).toBe("owned");
    });

    test("candidate already owns another note: unresolved (owner-has-note), extra offered", () => {
        const map = resolveDeckMap(
            input({
                facts: [
                    note("Study/Spanish.md", ["g9"], owner("Spanish")),
                    note("Anki/Spanish/Spanish.md", ["g1"]),
                ],
                knownDecks: ["Spanish"],
                evidence: new Map([["g1", ["Spanish"]]]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("unresolved");
        expect(result?.deck).toBeUndefined();
        expect(result?.reason).toBe("owner-has-note");
        expect(result?.candidates).toEqual(["Spanish"]);
        // the deck its extra line would name
        expect(result?.evidenceDecks).toEqual(["Spanish"]);
        expect(map.notes.get("Study/Spanish.md")?.outcome).toBe("owned");
        expect(map.stamps).toEqual([]);
    });

    test("evidence for two decks: mixed (several-decks)", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/C-/C-.md", ["g1", "g2"])],
                knownDecks: ["C#", "C?"],
                evidence: new Map([
                    ["g1", ["C#"]],
                    ["g2", ["C?"]],
                ]),
            }),
        );
        const result = map.notes.get("Anki/C-/C-.md");
        expect(result?.outcome).toBe("mixed");
        expect(result?.deck).toBeUndefined();
        expect(result?.reason).toBe("several-decks");
        expect(result?.candidates).toEqual(["C#", "C?"]);
        expect(result?.evidenceDecks).toEqual(["C#", "C?"]);
        expect(map.stamps).toEqual([]);
    });

    test("evidence for a non-candidate deck: unresolved (other-deck), never stamped with it", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/Spanish/Spanish.md", ["g1", "g2"])],
                knownDecks: ["Spanish", "Español"],
                evidence: new Map([
                    ["g1", ["Español"]],
                    ["g2", ["Español"]],
                ]),
                complete: true,
                ankiDecks: new Set(["Español"]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("unresolved");
        expect(result?.deck).toBeUndefined();
        expect(result?.reason).toBe("other-deck");
        expect(result?.candidates).toEqual(["Spanish"]);
        expect(result?.evidenceDecks).toEqual(["Español"]);
        expect(map.stamps).toEqual([]);
        expect(map.decks.size).toBe(0);
    });

    test("subdeck evidence counts for its candidate ancestor", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/Spanish/Spanish.md", ["g1", "g2"])],
                knownDecks: ["Spanish", "Spanish::Verbs"],
                evidence: new Map([
                    ["g1", ["Spanish"]],
                    ["g2", ["Spanish::Verbs"]],
                ]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("owned");
        expect(result?.deck).toBe("Spanish");
        expect(result?.reason).toBeUndefined();
        expect(result?.candidates).toEqual(["Spanish"]);
        expect(result?.evidenceDecks).toEqual(["Spanish"]);
        expect(map.stamps).toEqual([{ path: "Anki/Spanish/Spanish.md", line: owner("Spanish") }]);
    });

    test("filtered-deck evidence is ignored", () => {
        // A deck that is not known (a filtered deck the caller left out) is no evidence: it neither makes the note
        // mixed nor counts for the note's own deck
        const map = resolveDeckMap(
            input({
                facts: [
                    note("Anki/Spanish/Spanish.md", ["g1", "g2"]),
                    note("Anki/French/French.md", ["g3"]),
                ],
                knownDecks: ["Spanish", "French"],
                evidence: new Map([
                    ["g1", ["Spanish"]],
                    ["g2", ["Filtered Deck 1"]],
                    ["g3", ["Filtered Deck 1"]],
                ]),
            }),
        );
        const spanish = map.notes.get("Anki/Spanish/Spanish.md");
        expect(spanish?.outcome).toBe("owned");
        expect(spanish?.deck).toBe("Spanish");
        expect(spanish?.reason).toBeUndefined();
        expect(spanish?.candidates).toEqual(["Spanish"]);
        expect(spanish?.evidenceDecks).toEqual(["Spanish"]);
        const french = map.notes.get("Anki/French/French.md");
        expect(french?.outcome).toBe("unresolved");
        expect(french?.reason).toBe("no-evidence");
        expect(french?.evidenceDecks).toEqual([]);
        // g2 has no usable evidence, so the import does not know all of the note's cards: owned, not stamped
        expect(map.stamps).toEqual([]);
    });

    test("on sync with no evidence, one candidate, every card one exact text match in that deck: owned and stamped", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/Spanish/Spanish.md", ["g1", "g2"])],
                knownDecks: ["Spanish", "Spanish::Verbs", "French"],
                textMatches: new Map([
                    [
                        "Anki/Spanish/Spanish.md",
                        matches([
                            ["g1", ["Spanish"]],
                            ["g2", ["Spanish::Verbs"]],
                        ]),
                    ],
                ]),
                complete: true,
                ankiDecks: new Set(["Spanish", "Spanish::Verbs", "French"]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("owned");
        expect(result?.deck).toBe("Spanish");
        expect(result?.reason).toBeUndefined();
        expect(result?.candidates).toEqual(["Spanish"]);
        expect(result?.evidenceDecks).toEqual([]);
        expect(map.stamps).toEqual([{ path: "Anki/Spanish/Spanish.md", line: owner("Spanish") }]);
    });

    test("on sync, a text match never makes a second owner: unresolved (owner-has-note)", () => {
        const map = resolveDeckMap(
            input({
                facts: [
                    note("Study/Spanish.md", ["g9"], owner("Spanish")),
                    note("Anki/Spanish/Spanish.md", ["g1"]),
                ],
                knownDecks: ["Spanish"],
                textMatches: new Map([["Anki/Spanish/Spanish.md", matches([["g1", ["Spanish"]]])]]),
                complete: true,
                ankiDecks: new Set(["Spanish"]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("unresolved");
        expect(result?.deck).toBeUndefined();
        expect(result?.reason).toBe("owner-has-note");
        expect(result?.candidates).toEqual(["Spanish"]);
        expect(map.stamps).toEqual([]);
        expect(map.decks.get("Spanish")?.path).toBe("Study/Spanish.md");
    });

    test("a note named like its folder outside the folder being written is ignored", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Elsewhere/Spanish/Spanish.md", ["g1"])],
                knownDecks: ["Spanish"],
                evidence: new Map([["g1", ["Spanish"]]]),
            }),
        );
        expect(map.notes.get("Elsewhere/Spanish/Spanish.md")?.outcome).toBe("ignored");
        expect(map.stamps).toEqual([]);
    });

    test("two older notes at paths differing in case or Unicode form: one owner, the other owner-has-note", () => {
        const decomposed = "Espan\u0303ol";
        const cases: { facts: NoteFacts[]; deck: string; complete: boolean }[] = [
            {
                facts: [
                    note("Anki/Spanish/Spanish.md", ["g1"]),
                    note("Anki/spanish/spanish.md", ["g2"]),
                ],
                deck: "Spanish",
                complete: false,
            },
            {
                facts: [
                    note("Anki/Español/Español.md", ["g1"]),
                    note(`Anki/${decomposed}/${decomposed}.md`, ["g2"]),
                ],
                deck: "Español",
                complete: true,
            },
        ];
        for (const { facts, deck, complete } of cases) {
            for (const order of [facts, facts.slice().reverse()]) {
                // by evidence, and on sync by text
                for (const byText of [false, true]) {
                    const map = resolveDeckMap(
                        input({
                            facts: order,
                            knownDecks: [deck],
                            evidence: byText
                                ? new Map()
                                : new Map([
                                      ["g1", [deck]],
                                      ["g2", [deck]],
                                  ]),
                            textMatches: new Map(
                                facts.map((f) => [f.path, matches([[f.guids[0], [deck]]])]),
                            ),
                            complete: complete || byText,
                            ankiDecks: complete || byText ? new Set([deck]) : undefined,
                        }),
                    );
                    const outcomes = facts.map((f) => map.notes.get(f.path));
                    expect(outcomes.map((r) => r?.outcome).sort()).toEqual(["owned", "unresolved"]);
                    const owned = outcomes.find((r) => r?.outcome === "owned");
                    const other = outcomes.find((r) => r?.outcome === "unresolved");
                    expect(other?.reason).toBe("owner-has-note");
                    expect(map.stamps).toEqual([{ path: owned?.path, line: owner(deck) }]);
                    expect(map.decks.get(deck)?.path).toBe(owned?.path);
                    // the first path in sorted order owns, whatever the input order
                    expect(owned?.path).toBe(facts.map((f) => f.path).sort()[0]);
                }
            }
        }
    });

    test("on sync, text short: unresolved (text-short, bulk)", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/Spanish/Spanish.md", ["g1", "g2", "g3"])],
                knownDecks: ["Spanish"],
                textMatches: new Map([
                    [
                        "Anki/Spanish/Spanish.md",
                        // g2 was edited (no match); g3 is a repeated question (two matches); g1 has no entry at all
                        matches([
                            ["g2", []],
                            ["g3", ["Spanish", "Spanish"]],
                        ]),
                    ],
                ]),
                complete: true,
                ankiDecks: new Set(["Spanish"]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("unresolved");
        expect(result?.deck).toBeUndefined();
        expect(result?.reason).toBe("text-short");
        expect(result?.bulk).toBe(true);
        expect(result?.candidates).toEqual(["Spanish"]);
        expect(result?.hintDecks).toEqual(["Spanish"]);
        expect(map.stamps).toEqual([]);
    });

    test("on sync, a card matches another deck exactly: unresolved (moved-cards), not bulk", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/Spanish/Spanish.md", ["g1", "g2"])],
                knownDecks: ["Spanish", "Archive"],
                textMatches: new Map([
                    [
                        "Anki/Spanish/Spanish.md",
                        matches([
                            ["g1", ["Spanish"]],
                            ["g2", ["Archive"]],
                        ]),
                    ],
                ]),
                complete: true,
                ankiDecks: new Set(["Spanish", "Archive"]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("unresolved");
        expect(result?.deck).toBeUndefined();
        expect(result?.reason).toBe("moved-cards");
        expect(result?.bulk).toBeUndefined();
        expect(result?.candidates).toEqual(["Spanish"]);
        expect(result?.hintDecks).toEqual(["Archive", "Spanish"]);
        expect(map.stamps).toEqual([]);
    });

    test("on import with no evidence: unresolved (no-evidence) even with one candidate", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/Spanish/Spanish.md", ["g1"])],
                knownDecks: ["Spanish"],
                // text matches are never read on import
                textMatches: new Map([["Anki/Spanish/Spanish.md", matches([["g1", ["Spanish"]]])]]),
            }),
        );
        const result = map.notes.get("Anki/Spanish/Spanish.md");
        expect(result?.outcome).toBe("unresolved");
        expect(result?.deck).toBeUndefined();
        expect(result?.reason).toBe("no-evidence");
        expect(result?.candidates).toEqual(["Spanish"]);
        expect(result?.hintDecks).toEqual([]);
        expect(map.stamps).toEqual([]);
    });

    test("two candidates and no evidence: unresolved", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/C-/C-.md", ["g1"])],
                knownDecks: ["C?", "C#"],
                textMatches: new Map([["Anki/C-/C-.md", matches([["g1", ["C#"]]])]]),
                complete: true,
                ankiDecks: new Set(["C#", "C?"]),
            }),
        );
        const result = map.notes.get("Anki/C-/C-.md");
        expect(result?.outcome).toBe("unresolved");
        expect(result?.deck).toBeUndefined();
        expect(result?.reason).toBe("no-evidence");
        expect(result?.candidates).toEqual(["C#", "C?"]);
        expect(result?.hintDecks).toEqual(["C#"]);
        expect(map.stamps).toEqual([]);
    });

    test("an Anki note with cards in two decks gives evidence for both", () => {
        const map = resolveDeckMap(
            input({
                facts: [note("Anki/C-/C-.md", ["g1"])],
                knownDecks: ["C#", "C?"],
                evidence: new Map([["g1", ["C#", "C?"]]]),
            }),
        );
        const result = map.notes.get("Anki/C-/C-.md");
        expect(result?.outcome).toBe("mixed");
        expect(result?.deck).toBeUndefined();
        expect(result?.reason).toBe("several-decks");
        expect(result?.candidates).toEqual(["C#", "C?"]);
        expect(result?.evidenceDecks).toEqual(["C#", "C?"]);
        expect(map.stamps).toEqual([]);
    });
});

describe("resolveDeckMap: properties", () => {
    function shuffled<T>(items: T[], seed: number): T[] {
        const out = items.slice();
        let state = seed;
        for (let i = out.length - 1; i > 0; i--) {
            state = (state * 1103515245 + 12345) % 2147483648;
            const j = state % (i + 1);
            [out[i], out[j]] = [out[j], out[i]];
        }
        return out;
    }

    test("the same output for shuffled facts, decks and evidence", () => {
        const facts = [
            note("Anki/C-/C-.md", ["g1", "g2"]),
            note("Anki/Spanish/Spanish.md", ["g3"]),
            note("Anki/French/French.md", ["g4"]),
            note("Study/German.md", ["g5"], owner("German")),
            note("Other/German 2.md", ["g6"], owner("German")),
            note("Anki/Italian/Italian.md", ["g7"]),
        ];
        const decks = ["C#", "C?", "Spanish", "French", "German", "Italian", "Español"];
        const evidence: [string, string[]][] = [
            ["g1", ["C#"]],
            ["g2", ["C#"]],
            ["g3", ["Español"]],
            ["g4", ["French", "French"]],
            ["g7", ["Italian::Verbs", "Italian"]],
        ];
        const run = (seed: number) =>
            resolveDeckMap(
                input({
                    facts: shuffled(facts, seed),
                    knownDecks: shuffled(decks, seed + 1),
                    evidence: new Map(
                        shuffled(evidence, seed + 2).map(([g, d]) => [g, shuffled(d, seed)]),
                    ),
                }),
            );
        const plain = (map: ReturnType<typeof resolveDeckMap>) => ({
            notes: Array.from(map.notes),
            decks: Array.from(map.decks),
            stamps: map.stamps,
        });
        const first = plain(run(1));
        expect(first.notes.length).toBe(6);
        for (let seed = 2; seed < 20; seed++) expect(plain(run(seed))).toEqual(first);
    });

    test("deck names differing in case or Unicode form are one deck", () => {
        const decomposed = "Español"; // "Español" with a combining tilde
        const map = resolveDeckMap(
            input({
                facts: [
                    note("Anki/Español/Español.md", ["g1", "g2"]),
                    note("Study/Spanish.md", ["g3"], owner("SPANISH")),
                    note("Study/Spanish 2.md", ["g4"], owner("spanish")),
                ],
                knownDecks: ["Español", "Spanish"],
                evidence: new Map([
                    ["g1", ["español"]],
                    ["g2", [decomposed]],
                ]),
            }),
        );
        const result = map.notes.get("Anki/Español/Español.md");
        expect(result?.outcome).toBe("owned");
        expect(result?.deck).toBe("Español");
        expect(result?.candidates).toEqual(["Español"]);
        expect(result?.evidenceDecks).toEqual(["Español"]);
        expect(map.stamps).toEqual([{ path: "Anki/Español/Español.md", line: owner("Español") }]);
        expect(map.notes.get("Study/Spanish.md")?.outcome).toBe("conflict");
        expect(map.notes.get("Study/Spanish 2.md")?.outcome).toBe("conflict");
    });
});
