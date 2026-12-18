import type { Collection as AnkiCollection } from "ankipack";
import { unzipSync, zipSync } from "fflate";
import { decompress } from "fzstd";
import type { SqlJsStatic } from "sql.js";

import { studyDataByNote } from "src/import-export/anki-progress";
import {
    ANKI_DECK_SEPARATOR,
    AnkiImportError,
    AnkiNote,
    NoteKind,
} from "src/import-export/anki-types";
import { protoNumber, protoString, readProtoFields } from "src/import-export/protobuf-lite";
import { readZipDirectory, readZipEntry, ZipEntry } from "src/import-export/zip-directory";
import { t } from "src/lang/translate";
import { escapeRegex } from "src/utils/text";

/** An opened Anki package: its notes, and a way to take media files out of it one at a time. */
export interface AnkiPackage {
    notes: AnkiNote[];
    /** Names of the media files in the package. */
    mediaNames: string[];
    /** Extracts one media file, or returns null when the package has no such file. */
    readMedia(name: string): Uint8Array | null;
}

/** Anki's internal separator between the levels of a deck name (the manual's `::` is only how Anki displays it). */
const INTERNAL_DECK_SEPARATOR = "\u001f";
const FIELD_SEPARATOR = "\u001f";

const isZstd = (data: Uint8Array): boolean =>
    data.length >= 4 &&
    data[0] === 0x28 &&
    data[1] === 0xb5 &&
    data[2] === 0x2f &&
    data[3] === 0xfd;

/** Media names by the number the package stores each file under. Old packages have JSON, current ones protobuf. */
function readMediaIndex(index: Uint8Array | undefined): Map<string, string> {
    const names = new Map<string, string>();
    if (index === undefined || index.length === 0) return names;

    if (isZstd(index)) {
        const entries = readProtoFields(decompress(index)).filter((item) => item.field === 1);
        entries.forEach((entry, position) => {
            const name = protoString(readProtoFields(entry.value as Uint8Array), 1);
            if (name !== "") names.set(name.normalize("NFC"), String(position));
        });
        return names;
    }

    const parsed = JSON.parse(new TextDecoder().decode(index)) as Record<string, unknown>;
    for (const [key, name] of Object.entries(parsed)) {
        if (typeof name === "string" && name !== "") names.set(name.normalize("NFC"), key);
    }
    return names;
}

interface NoteTypeInfo {
    name: string;
    cloze: boolean;
    fieldNames: string[];
    templateQuestions: string[];
}

function shows(question: string, field: string): boolean {
    return new RegExp(`\\{\\{(?:[^{}:]+:)*${escapeRegex(field)}\\}\\}`).test(question);
}

/** What shape of card a note type makes: see NoteKind. */
function classifyNoteType(info: NoteTypeInfo): NoteKind {
    if (info.cloze) return "cloze";
    const { fieldNames, templateQuestions } = info;
    if (fieldNames.length !== 2) return "other";
    if (templateQuestions.length === 1) return "basic";

    const reversed =
        templateQuestions.length === 2 &&
        shows(templateQuestions[0], fieldNames[0]) &&
        !shows(templateQuestions[0], fieldNames[1]) &&
        shows(templateQuestions[1], fieldNames[1]) &&
        !shows(templateQuestions[1], fieldNames[0]);
    return reversed ? "reversed" : "other";
}

/** Content conversion can flatten a custom template. Only move its history if the
 * question and answer fields still face the same way after that conversion. */
function supportsProgress(info: NoteTypeInfo, answers: string[]): boolean {
    const { fieldNames, templateQuestions } = info;
    const kind = classifyNoteType(info);
    if (kind === "other") return false;
    if (kind === "cloze") {
        const field = `{{cloze:${fieldNames[0]}}}`;
        return (
            templateQuestions.length === 1 &&
            templateQuestions[0].includes(field) &&
            answers[0].includes(field)
        );
    }
    return templateQuestions.every(
        (question, index) =>
            shows(question, fieldNames[index]) &&
            !shows(question, fieldNames[1 - index]) &&
            shows(answers[index], fieldNames[1 - index]),
    );
}

function toImportError(error: unknown): AnkiImportError {
    const code = (error as { code?: string }).code;
    if (code === "unsupported-schema") {
        return new AnkiImportError(t("ANKI_IMPORT_ERR_UNSUPPORTED"), "unsupported");
    }
    const detail = error instanceof Error ? error.message : JSON.stringify(error);
    return new AnkiImportError(t("ANKI_IMPORT_ERR_UNREADABLE", { detail }), "invalid-file");
}

/**
 * Opens an `.apkg` or `.colpkg` file (all three layouts Anki has written) and reads its notes.
 *
 * Only the collection database and the media index are unpacked. The media files stay compressed inside the archive
 * and come out one at a time through `readMedia`, so a package with hundreds of megabytes of media does not have to
 * fit in memory twice, which matters on a phone. Where each file is in the archive is read once, so that taking out
 * one does not go through all the others.
 *
 * The database is read by ankipack. Its own reader unpacks every media file up front, so it is handed a copy of the
 * archive that holds only the collection.
 */
export async function openAnkiPackage(
    bytes: Uint8Array,
    SQL: SqlJsStatic,
    withProgress = false,
): Promise<AnkiPackage> {
    let core: Record<string, Uint8Array>;
    let files: Map<string, ZipEntry>;
    try {
        core = unzipSync(bytes, {
            filter: (file) =>
                file.name === "meta" ||
                file.name === "media" ||
                file.name.startsWith("collection."),
        });
        files = readZipDirectory(bytes);
    } catch {
        throw new AnkiImportError(t("ANKI_IMPORT_ERR_NOT_A_PACKAGE"), "not-a-package");
    }
    if (!Object.keys(core).some((name) => name.startsWith("collection."))) {
        throw new AnkiImportError(t("ANKI_IMPORT_ERR_NOT_A_PACKAGE"), "not-a-package");
    }

    const { media: mediaIndex, ...collectionEntries } = core;
    const { Collection } = await import("ankipack");

    let collection: AnkiCollection;
    let mediaKeys: Map<string, string>;
    try {
        collection = Collection.open(zipSync(collectionEntries, { level: 0 }), SQL);
        mediaKeys = readMediaIndex(mediaIndex);
    } catch (error) {
        throw toImportError(error);
    }

    const { data } = collection;
    const deckNames = new Map<number, string>(
        data.decks.map((deck) => [
            deck.id,
            deck.name.split(INTERNAL_DECK_SEPARATOR).join(ANKI_DECK_SEPARATOR),
        ]),
    );

    const noteTypes = new Map<number, NoteTypeInfo>();
    const unsupported = new Set<number>();
    for (const noteType of data.notetypes) {
        const templates = data.templates
            .filter((template) => template.ntid === noteType.id)
            .sort((a, b) => a.ord - b.ord)
            .map((template) => readProtoFields(template.config));
        const info = {
            name: noteType.name,
            cloze: protoNumber(readProtoFields(noteType.config), 1) === 1,
            fieldNames: data.fields
                .filter((field) => field.ntid === noteType.id)
                .sort((a, b) => a.ord - b.ord)
                .map((field) => field.name),
            templateQuestions: templates.map((template) => protoString(template, 1)),
        };
        noteTypes.set(noteType.id, info);
        if (
            withProgress &&
            !supportsProgress(
                info,
                templates.map((template) => protoString(template, 2)),
            )
        )
            unsupported.add(noteType.id);
    }

    // A note lives in the deck of its first card (a card in a filtered deck counts for the deck it came from)
    const deckOfNote = new Map<number, { ord: number; deck: number; ordinals: number[] }>();
    for (const card of data.cards) {
        const known = deckOfNote.get(card.nid);
        const ordinals = known?.ordinals ?? [];
        ordinals.push(card.ord);
        if (known === undefined || card.ord < known.ord) {
            deckOfNote.set(card.nid, {
                ord: card.ord,
                deck: card.odid !== 0 ? card.odid : card.did,
                ordinals,
            });
        }
    }

    const study = withProgress ? studyDataByNote(data) : undefined;
    const notes: AnkiNote[] = [];
    for (const row of data.notes) {
        const noteType = noteTypes.get(row.mid);
        const owner = deckOfNote.get(row.id);
        // A note without cards or a note type is not something Anki shows either
        if (noteType === undefined || owner === undefined) continue;
        const progress = study?.get(row.id);
        if (progress && unsupported.has(row.mid)) progress.unsupportedTemplate = true;
        notes.push({
            guid: row.guid,
            ...(progress ? { study: progress } : {}),
            deck: deckNames.get(owner.deck) ?? "Default",
            cardOrdinals: owner.ordinals,
            kind: classifyNoteType(noteType),
            noteTypeName: noteType.name,
            fieldNames: noteType.fieldNames,
            fields: row.flds.split(FIELD_SEPARATOR),
            tags: row.tags.split(/\s+/).filter((tag) => tag !== ""),
        });
    }

    const modernLayout = mediaIndex !== undefined && isZstd(mediaIndex);
    return {
        notes,
        mediaNames: Array.from(mediaKeys.keys()),
        readMedia(name: string): Uint8Array | null {
            const key = mediaKeys.get(name);
            const entry = key === undefined ? undefined : files.get(key);
            if (entry === undefined) return null;
            const stored = readZipEntry(bytes, entry);
            return modernLayout && isZstd(stored) ? decompress(stored) : stored;
        },
    };
}
