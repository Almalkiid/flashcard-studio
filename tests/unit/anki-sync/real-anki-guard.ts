/**
 * The real-Anki tests change the Anki they talk to, so they only run against a throwaway Anki on this machine: a
 * loopback host and an explicit port that is not 8765 (AnkiConnect's default, the port of an Anki in use).
 */
export function assertThrowawayAnkiUrl(url: string): void {
    const parsed = new URL(url);
    if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost")
        throw new Error(
            `ANKI_REAL_URL must be a local address (127.0.0.1 or localhost), not ${url}`,
        );
    if (parsed.port === "")
        throw new Error(`ANKI_REAL_URL needs an explicit port of a throwaway Anki, not ${url}`);
    if (parsed.port === "8765")
        throw new Error("ANKI_REAL_URL must not use port 8765, the port of an Anki in use");
}
