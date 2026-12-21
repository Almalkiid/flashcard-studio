/**
 * Direct sync with AnkiWeb, with no Anki app: Flashcard Studio signs in to AnkiWeb itself, keeps its own copy of the
 * collection on this device, and runs the card sync against that copy (LocalAnki). Around each card-sync pass:
 *
 * - before it, the copy takes in what changed on AnkiWeb (a normal sync; the whole collection on the first sync, or
 *   when AnkiWeb asks for a full sync);
 * - after it, the copy sends what the pass changed, then syncs media; the copy is saved.
 *
 * Without a network the pass still runs on the copy, and its changes go to AnkiWeb with the next sync that reaches it.
 * Only AnkiWeb's host key is kept (in Obsidian's secret storage), never the password.
 */
import type { SqlJsStatic } from "sql.js";

import type { AnkiRequest } from "src/anki-sync/anki-connect";
import { AnkiWebClient, AnkiWebError, DEFAULT_ENDPOINT, type HttpPost } from "src/ankiweb/client";
import { LocalAnki } from "src/ankiweb/local-anki";
import { type LocalCollection, openLocalCollection } from "src/ankiweb/local-collection";
import { ensureMediaTables, fetchMediaFiles, mediaSync } from "src/ankiweb/media-sync";
import { localMeta, normalSync } from "src/ankiweb/normal-sync";

/** What is kept of a sign-in: no password. */
export interface AnkiWebAccount {
    username: string;
    hostKey: string;
    endpoint: string;
}

/** Where the copy of the collection is kept on this device. */
export interface CopyStorage {
    read(): Promise<Uint8Array | null>;
    write(bytes: Uint8Array): Promise<void>;
    remove(): Promise<void>;
}

/** Where the sign-in is kept (Obsidian's secret storage). */
export interface AccountStorage {
    get(): AnkiWebAccount | null;
    set(account: AnkiWebAccount | null): void;
}

export interface DirectSyncOptions {
    post: HttpPost;
    clientVersion: string;
    sql: () => Promise<SqlJsStatic>;
    copy: CopyStorage;
    account: AccountStorage;
    /**
     * AnkiWeb asked for a full sync while this copy has changes not sent yet. True to replace the copy with AnkiWeb's
     * collection (the unsent changes are lost, and card edits from Obsidian among them may then come back to the notes
     * as AnkiWeb has them), false to stop and wait.
     */
    confirmDownload: () => Promise<boolean>;
    nowMs?: () => number;
}

/** The profile name the card sync keeps its state under for an AnkiWeb account. */
export const profileFor = (username: string): string => `AnkiWeb: ${username}`;

export class DirectSyncError extends Error {}

export class AnkiWebDirect {
    private col: LocalCollection | null = null;
    private local: LocalAnki | null = null;
    private web: AnkiWebClient | null = null;

    constructor(private readonly options: DirectSyncOptions) {}

    get account(): AnkiWebAccount | null {
        return this.options.account.get();
    }

    /** Signs in to AnkiWeb and keeps the host key. The password is used for this one call only. */
    async signIn(username: string, password: string): Promise<AnkiWebAccount> {
        const client = new AnkiWebClient(this.options.post, {
            clientVersion: this.options.clientVersion,
            endpoint: DEFAULT_ENDPOINT,
        });
        const { hostKey, endpoint } = await client.login(username.trim(), password);
        const before = this.account;
        const account = { username: username.trim(), hostKey, endpoint };
        // Another account's copy is of no use to this one
        if (before && before.username.toLowerCase() !== account.username.toLowerCase())
            await this.forgetCopy();
        this.options.account.set(account);
        this.web = null;
        return account;
    }

    /** Forgets the sign-in and this device's copy of the collection. */
    async signOut(): Promise<void> {
        this.options.account.set(null);
        await this.forgetCopy();
    }

    /** The transport for `new AnkiConnect(url, request)`: the copy, once a pass has opened it. */
    readonly request: AnkiRequest = (params) => {
        if (!this.local)
            return Promise.resolve({
                status: 200,
                text: JSON.stringify({ result: null, error: "Not signed in to AnkiWeb" }),
            });
        return this.local.request(params);
    };

    /** Before a card-sync pass: opens the copy and takes in AnkiWeb's changes. */
    async beforePass(): Promise<void> {
        const account = this.requireAccount();
        const web = this.client(account);
        await this.open(web);
        try {
            const result = await normalSync(web, this.db(), { nowMs: this.options.nowMs });
            if (result.decision.kind === "full") await this.fullDownload(web, true);
        } catch (error) {
            // Offline: the pass runs on the copy; its changes wait for the next sync that reaches AnkiWeb
            if (error instanceof AnkiWebError && error.kind === "unavailable") return;
            throw error;
        }
    }

    /** After a card-sync pass: sends the pass's changes and syncs media, then saves the copy. */
    async afterPass(): Promise<void> {
        const web = this.client(this.requireAccount());
        try {
            const result = await normalSync(web, this.db(), { nowMs: this.options.nowMs });
            if (result.decision.kind === "full") await this.fullDownload(web, true);
            await mediaSync(web, this.db());
        } finally {
            await this.save();
        }
    }

    /** Saves the copy and lets it go (when the plugin unloads). */
    async close(): Promise<void> {
        if (this.col) await this.save();
        this.col?.close();
        this.col = null;
        this.local = null;
    }

    private requireAccount(): AnkiWebAccount {
        const account = this.account;
        if (!account) throw new DirectSyncError("Sign in to AnkiWeb in the settings to sync.");
        return account;
    }

    private client(account: AnkiWebAccount): AnkiWebClient {
        if (!this.web)
            this.web = new AnkiWebClient(this.options.post, {
                clientVersion: this.options.clientVersion,
                endpoint: account.endpoint,
                hostKey: account.hostKey,
                // AnkiWeb moved the account: remember where
                onEndpointChange: (endpoint) => {
                    const current = this.account;
                    if (current) this.options.account.set({ ...current, endpoint });
                },
            });
        return this.web;
    }

    private db() {
        if (!this.col) throw new DirectSyncError("The copy of the collection is not open.");
        return this.col.db;
    }

    /** Opens the saved copy, or downloads the collection when this device has none yet. */
    private async open(web: AnkiWebClient): Promise<void> {
        if (this.col) return;
        const saved = await this.options.copy.read();
        if (saved) {
            this.use(openLocalCollection(saved, await this.options.sql()), web);
            return;
        }
        await this.fullDownload(web, false);
    }

    private use(col: LocalCollection, web: AnkiWebClient): void {
        ensureMediaTables(col.db);
        this.col?.close();
        this.col = col;
        this.local = new LocalAnki(col.db, {
            profile: profileFor(this.requireAccount().username),
            nowMs: this.options.nowMs,
            fetchMedia: (names) => fetchMediaFiles(web, col.db, names),
        });
    }

    /**
     * Replaces the copy with AnkiWeb's collection. Asks first when the copy has changes not sent yet; media waiting to
     * be sent is kept.
     */
    private async fullDownload(web: AnkiWebClient, replacing: boolean): Promise<void> {
        const old = this.col;
        if (replacing && old) {
            const meta = localMeta(old.db);
            const unsent = meta.modified > meta.lastSync;
            if (unsent && !(await this.options.confirmDownload()))
                throw new DirectSyncError(
                    "AnkiWeb needs a full sync: sync stopped until you choose to download AnkiWeb's collection.",
                );
        }
        const col = openLocalCollection(await web.download(), await this.options.sql());
        col.markInSync();
        ensureMediaTables(col.db);
        if (old) {
            const pending = old.db.exec(
                "SELECT name, data, sha1, pending FROM fs_media WHERE pending = 1 OR data IS NOT NULL",
            )[0];
            for (const row of pending?.values ?? [])
                col.db.run(
                    "INSERT OR REPLACE INTO fs_media (name, data, sha1, pending) VALUES (?, ?, ?, ?)",
                    row,
                );
        }
        this.use(col, web);
        await this.save();
    }

    private async save(): Promise<void> {
        if (this.col) await this.options.copy.write(this.col.exportOriginal());
    }

    private async forgetCopy(): Promise<void> {
        this.col?.close();
        this.col = null;
        this.local = null;
        this.web = null;
        await this.options.copy.remove();
    }
}
