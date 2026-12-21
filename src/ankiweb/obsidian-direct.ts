/**
 * AnkiWebDirect as the plugin runs it in Obsidian: requests through `requestUrl` (desktop and phones alike), the copy
 * of the collection in a file of its own for this device beside the plugin, and the sign-in in Obsidian's secret
 * storage, which stays on this device.
 */
import { type App, type DataAdapter, requestUrl } from "obsidian";

import { clientVersionString, type HttpPost } from "src/ankiweb/client";
import {
    type AccountStorage,
    type AnkiWebAccount,
    AnkiWebDirect,
    type CopyStorage,
} from "src/ankiweb/direct-sync";
import { loadSql } from "src/import-export/sql-loader";
import { t } from "src/lang/translate";

/** The id of the secret that holds the AnkiWeb sign-in (the host key, never the password). */
export const ANKIWEB_SECRET_ID = "flashcard-studio-ankiweb";

/** One POST through Obsidian, which is not held to the page's CORS rules. */
export const obsidianPost: HttpPost = async (url, headers, body) => {
    const reply = await requestUrl({
        url,
        method: "POST",
        headers,
        body: body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer,
        throw: false,
    });
    const lower: Record<string, string> = {};
    for (const [name, value] of Object.entries(reply.headers ?? {}))
        lower[name.toLowerCase()] = value;
    return { status: reply.status, headers: lower, body: new Uint8Array(reply.arrayBuffer) };
};

/** The copy of the collection: one file per device, so that a vault synced between devices never mixes two copies. */
export function adapterCopy(adapter: DataAdapter, folder: string, deviceId: string): CopyStorage {
    const dir = `${folder}/ankiweb`;
    const path = `${dir}/collection-${deviceId.replace(/[^\w-]/g, "_")}.anki2`;
    return {
        read: async () =>
            (await adapter.exists(path)) ? new Uint8Array(await adapter.readBinary(path)) : null,
        write: async (bytes) => {
            if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
            await adapter.writeBinary(
                path,
                bytes.buffer.slice(
                    bytes.byteOffset,
                    bytes.byteOffset + bytes.byteLength,
                ) as ArrayBuffer,
            );
        },
        remove: async () => {
            if (await adapter.exists(path)) await adapter.remove(path);
        },
    };
}

/** The sign-in as JSON in a secret; anything else there counts as signed out. */
export function secretAccount(app: App): AccountStorage {
    return {
        get: () => {
            const text = app.secretStorage.getSecret(ANKIWEB_SECRET_ID);
            if (!text) return null;
            try {
                const value = JSON.parse(text) as Partial<AnkiWebAccount>;
                return typeof value.username === "string" &&
                    typeof value.hostKey === "string" &&
                    typeof value.endpoint === "string"
                    ? { username: value.username, hostKey: value.hostKey, endpoint: value.endpoint }
                    : null;
            } catch {
                return null;
            }
        },
        set: (account) =>
            app.secretStorage.setSecret(ANKIWEB_SECRET_ID, account ? JSON.stringify(account) : ""),
    };
}

/** Asks whether to replace the copy that has unsent changes with AnkiWeb's collection. */
export async function askToDownload(app: App): Promise<boolean> {
    // The dialog's code is loaded only when AnkiWeb asks for this, which is seldom
    const { ConfirmationModal } =
        await import("src/ui/obsidian-ui-components/modals/confirm-modal");
    return new Promise((resolve) => {
        let yes = false;
        new ConfirmationModal(
            app,
            t("ANKIWEB_FULL_SYNC_TITLE"),
            t("ANKIWEB_FULL_SYNC_BODY"),
            "",
            () => {
                yes = true;
            },
            () => resolve(yes),
        ).open();
    });
}

export function obsidianAnkiWeb(
    app: App,
    pluginFolder: string,
    deviceId: string,
    pluginVersion: string,
    platform: string,
): AnkiWebDirect {
    return new AnkiWebDirect({
        post: obsidianPost,
        clientVersion: clientVersionString(pluginVersion, platform),
        sql: loadSql,
        copy: adapterCopy(app.vault.adapter, pluginFolder, deviceId),
        account: secretAccount(app),
        confirmDownload: () => askToDownload(app),
    });
}
