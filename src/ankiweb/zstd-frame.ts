/**
 * The zstd framing AnkiWeb's sync protocol (version 11) uses for every request and response body.
 *
 * Responses are real zstd and are decoded with fzstd. Requests only have to be valid zstd, not small, so they are
 * written as a frame of raw (stored) blocks: no compressor is needed, and the server decodes them like any other frame.
 * Collection uploads are already mostly incompressible SQLite pages, and everything else is a small JSON document.
 */

const MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
/** Frame header descriptor: no content size, multi-segment, no checksum, no dictionary. */
const DESCRIPTOR = 0x00;
/** Window descriptor for a 1 MiB window (exponent 10, mantissa 0), so any decoder accepts the frame. */
const WINDOW = 0x50;
/** The largest block zstd allows. */
const MAX_BLOCK = 128 * 1024;

/** Wraps `data` in a zstd frame of raw blocks. */
export function encodeZstdStored(data: Uint8Array): Uint8Array {
    const blocks = Math.max(1, Math.ceil(data.length / MAX_BLOCK));
    const out = new Uint8Array(MAGIC.length + 2 + blocks * 3 + data.length);
    out.set(MAGIC, 0);
    out[4] = DESCRIPTOR;
    out[5] = WINDOW;
    let at = 6;
    for (let i = 0; i < blocks; i++) {
        const start = i * MAX_BLOCK;
        const size = Math.min(MAX_BLOCK, data.length - start);
        const last = i === blocks - 1 ? 1 : 0;
        // Block header, little-endian: bit 0 last block, bits 1-2 type (0 = raw), bits 3-23 size
        const header = last | (size << 3);
        out[at] = header & 0xff;
        out[at + 1] = (header >>> 8) & 0xff;
        out[at + 2] = (header >>> 16) & 0xff;
        at += 3;
        out.set(data.subarray(start, start + size), at);
        at += size;
    }
    return out;
}

/** Decodes a zstd body. An empty body (some error replies) decodes to nothing. */
export async function decodeZstd(data: Uint8Array): Promise<Uint8Array> {
    if (data.length === 0) return data;
    const { decompress } = await import("fzstd");
    return decompress(data);
}

export function isZstd(data: Uint8Array): boolean {
    return data.length >= 4 && MAGIC.every((byte, i) => data[i] === byte);
}
