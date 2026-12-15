import {
    DeckLine,
    findDeckLine,
    findDeckName,
    formatDeckLine,
    setDeckLine,
} from "src/import-export/guid-comment";

const tag = "#flashcards/Spanish";

describe("deck lines", () => {
    test.each<DeckLine>([
        { kind: "owner", deck: "Spanish" },
        { kind: "extra", deck: "Spanish" },
        { kind: "mixed" },
        { kind: "none" },
    ])("each kind round-trips through formatDeckLine and findDeckLine: %j", (line) => {
        expect(findDeckLine(`${tag}\n${formatDeckLine(line)}\n\nq::a\n`)).toEqual(line);
    });

    test("the formats are the documented ones", () => {
        expect(formatDeckLine({ kind: "owner", deck: "Spanish" })).toBe("<!--anki-deck:Spanish-->");
        expect(formatDeckLine({ kind: "extra", deck: "Spanish" })).toBe(
            "<!--anki-deck-extra:Spanish-->",
        );
        expect(formatDeckLine({ kind: "mixed" })).toBe("<!--anki-deck-mixed-->");
        expect(formatDeckLine({ kind: "none" })).toBe("<!--anki-deck-none-->");
    });

    test("a name with :, |, -- and non-Latin letters round-trips", () => {
        const deck = "A::B | C -- D --> العربية 日本";
        for (const kind of ["owner", "extra"] as const) {
            const text = `${tag}\n${formatDeckLine({ kind, deck })}\n`;
            expect(text.split("\n")[1]).not.toContain("--> ");
            expect(findDeckLine(text)).toEqual({ kind, deck });
        }
    });

    test("a hand-edited deck line with spaces and other case is read", () => {
        expect(findDeckLine(`${tag}\n<!-- anki-deck:Spanish -->\n`)).toEqual({
            kind: "owner",
            deck: "Spanish",
        });
        expect(findDeckLine(`${tag}\n<!-- ANKI-DECK-EXTRA : Spanish -->\n`)).toEqual({
            kind: "extra",
            deck: "Spanish",
        });
        expect(findDeckLine(`${tag}\n<!-- Anki-Deck-Mixed -->\n`)).toEqual({ kind: "mixed" });
        expect(findDeckLine(`${tag}\n<!--anki-deck-none -->\n`)).toEqual({ kind: "none" });
    });

    test("a deck line below line 2 is not a deck line", () => {
        expect(findDeckLine(`${tag}\n\n<!--anki-deck:Spanish-->\n`)).toBeNull();
        expect(findDeckLine(`${tag}\nq::a\n<!--anki-deck:Spanish-->\n`)).toBeNull();
        expect(findDeckLine(`<!--anki-deck:Spanish-->\n${tag}\n`)).toBeNull();
        expect(findDeckName(`${tag}\n\n<!--anki-deck:Spanish-->\n`)).toBeNull();
    });

    test("findDeckName reads the owner only", () => {
        expect(findDeckName(`${tag}\n<!--anki-deck:Spanish-->\n`)).toBe("Spanish");
        expect(findDeckName(`${tag}\n<!--anki-deck-extra:Spanish-->\n`)).toBeNull();
        expect(findDeckName(`${tag}\n<!--anki-deck-mixed-->\n`)).toBeNull();
    });

    test("CRLF is read", () => {
        expect(findDeckLine(`${tag}\r\n<!--anki-deck:Spanish-->\r\n\r\nq::a\r\n`)).toEqual({
            kind: "owner",
            deck: "Spanish",
        });
    });

    test("setDeckLine replaces an existing line and keeps the rest of the note byte-identical, including CRLF", () => {
        const rest = "\r\n\r\nq::a\r\n<!--anki:g1-->\r\n";
        expect(
            setDeckLine(`${tag}\r\n<!--anki-deck:Spanish-->${rest}`, {
                kind: "extra",
                deck: "Latin",
            }),
        ).toBe(`${tag}\r\n<!--anki-deck-extra:Latin-->${rest}`);
        expect(setDeckLine(`${tag}\n<!--anki-deck:Spanish-->\n\nq::a\n`, { kind: "mixed" })).toBe(
            `${tag}\n<!--anki-deck-mixed-->\n\nq::a\n`,
        );
    });

    test("a deck line with spaces or a tab around it is read", () => {
        for (const raw of [
            " <!--anki-deck:Spanish-->",
            "<!--anki-deck:Spanish--> ",
            "\t<!--anki-deck:Spanish-->  \r",
        ])
            expect(findDeckLine(`${tag}\n${raw}\n\nq::a\n`)).toEqual({
                kind: "owner",
                deck: "Spanish",
            });
        expect(findDeckLine(`${tag}\n  <!--anki-deck-mixed-->\n`)).toEqual({ kind: "mixed" });
    });

    test("setDeckLine replaces a deck line with spaces around it, never adds a second", () => {
        const text = `${tag}\n <!--anki-deck:Spanish--> \n\nq::a\n`;
        const after = setDeckLine(text, { kind: "extra", deck: "Spanish" });
        expect(after).toBe(`${tag}\n<!--anki-deck-extra:Spanish-->\n\nq::a\n`);
        expect(after.match(/anki-deck/g)).toHaveLength(1);
    });

    test("setDeckLine inserts after the tag line when there is none", () => {
        expect(setDeckLine(`${tag}\n\nq::a\n`, { kind: "none" })).toBe(
            `${tag}\n<!--anki-deck-none-->\n\nq::a\n`,
        );
        expect(setDeckLine(`${tag}\r\n\r\nq::a\r\n`, { kind: "none" })).toBe(
            `${tag}\r\n<!--anki-deck-none-->\r\n\r\nq::a\r\n`,
        );
        expect(setDeckLine(tag, { kind: "none" })).toBe(`${tag}\n<!--anki-deck-none-->`);
    });
});
