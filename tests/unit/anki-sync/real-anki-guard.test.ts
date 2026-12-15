import { assertThrowawayAnkiUrl } from "./real-anki-guard";

describe("assertThrowawayAnkiUrl", () => {
    test("accepts a local port that is not 8765", () => {
        expect(() => assertThrowawayAnkiUrl("http://127.0.0.1:8766")).not.toThrow();
        expect(() => assertThrowawayAnkiUrl("http://localhost:8766")).not.toThrow();
    });

    test("refuses 8765, a missing port, a remote host and a URL that is not one", () => {
        expect(() => assertThrowawayAnkiUrl("http://127.0.0.1:8765")).toThrow(/8765/);
        expect(() => assertThrowawayAnkiUrl("http://127.0.0.1")).toThrow(/port/);
        expect(() => assertThrowawayAnkiUrl("http://192.168.1.5:8766")).toThrow(/local/);
        expect(() => assertThrowawayAnkiUrl("http://example.com:8766")).toThrow(/local/);
        expect(() => assertThrowawayAnkiUrl("not a url")).toThrow();
    });
});
