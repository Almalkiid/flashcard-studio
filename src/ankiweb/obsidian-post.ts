import { requestUrl } from "obsidian";

import type { HttpPost } from "src/ankiweb/client";

/**
 * Sends AnkiWeb requests through Obsidian's `requestUrl`, which is not bound by the browser's cross-origin rules and
 * works on desktop and on phones.
 */
export const obsidianPost: HttpPost = async (url, headers, body) => {
    const reply = await requestUrl({
        url,
        method: "POST",
        headers,
        body: body.slice().buffer,
        throw: false,
    });
    const lowered: Record<string, string> = {};
    for (const [name, value] of Object.entries(reply.headers)) lowered[name.toLowerCase()] = value;
    return { status: reply.status, headers: lowered, body: new Uint8Array(reply.arrayBuffer) };
};
