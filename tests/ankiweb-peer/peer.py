"""
A second sync client for the AnkiWeb integration tests, built on Anki's own Python package.

It plays the part of Anki on another device: it makes changes and syncs them to the same server
that Flashcard Studio syncs with, or syncs and reports what it sees.

    python peer.py <collection folder> <server url> <user> <password> <command> [json args]

Commands print one JSON document on stdout.
"""
import hashlib
import json
import os
import sys
import time

from anki.collection import Collection
from anki.sync_pb2 import SyncCollectionResponse


def main() -> None:
    folder, server, user, password, command = sys.argv[1:6]
    args = json.loads(sys.argv[6]) if len(sys.argv) > 6 else {}
    os.makedirs(folder, exist_ok=True)
    col = Collection(os.path.join(folder, "collection.anki2"))
    try:
        auth = col.sync_login(user, password, server)
        out = run(col, auth, command, args)
        print(json.dumps(out))
    finally:
        col.close()


def sync(col: Collection, auth, prefer: str = "download") -> str:
    res = col.sync_collection(auth, False)
    req = res.required
    if req in (SyncCollectionResponse.FULL_SYNC, SyncCollectionResponse.FULL_DOWNLOAD, SyncCollectionResponse.FULL_UPLOAD):
        upload = req == SyncCollectionResponse.FULL_UPLOAD or (req == SyncCollectionResponse.FULL_SYNC and prefer == "upload")
        col.close_for_full_sync()
        col.full_upload_or_download(auth=auth, server_usn=res.server_media_usn, upload=upload)
        col.reopen(after_full_sync=True)
        return "full-upload" if upload else "full-download"
    return SyncCollectionResponse.ChangesRequired.Name(req)


def sync_media(col: Collection, auth) -> None:
    col.sync_media(auth)
    # The media sync runs in the background; the status call raises if it failed
    for _ in range(600):
        if not col.media_sync_status().active:
            return
        time.sleep(0.05)
    raise SystemExit("media sync did not finish")


def media(col: Collection) -> dict:
    folder = col.media.dir()
    out = {}
    for name in sorted(os.listdir(folder)):
        path = os.path.join(folder, name)
        if os.path.isfile(path):
            with open(path, "rb") as handle:
                out[name] = hashlib.sha1(handle.read()).hexdigest()
    return out


def snapshot(col: Collection) -> dict:
    notes = {}
    for nid in col.find_notes(""):
        note = col.get_note(nid)
        notes[str(nid)] = {"guid": note.guid, "fields": list(note.fields), "tags": note.tags}
    cards = {}
    for cid in col.find_cards(""):
        card = col.get_card(cid)
        cards[str(cid)] = {"nid": card.nid, "did": card.did, "type": card.type, "queue": card.queue, "reps": card.reps}
    decks = {str(d.id): d.name for d in col.decks.all_names_and_ids()}
    revlog = [list(r) for r in col.db.all("select id, cid, ease from revlog order by id")]
    return {"notes": notes, "cards": cards, "decks": decks, "revlog": revlog}


def run(col: Collection, auth, command: str, args: dict):
    if command == "seed":
        # Gives an empty account a first collection: one Basic note in a "Spanish" deck
        res = col.sync_collection(auth, False)
        if res.required == SyncCollectionResponse.FULL_DOWNLOAD:
            return {"sync": sync(col, auth), **snapshot(col)}
        note = col.new_note(col.models.by_name("Basic"))
        note.fields[0], note.fields[1] = "hola", "hello"
        col.add_note(note, col.decks.id("Spanish"))
        return {"sync": sync(col, auth, "upload"), **snapshot(col)}
    if command == "sync":
        return {"sync": sync(col, auth, args.get("prefer", "download")), **snapshot(col)}
    if command == "add":
        sync(col, auth)
        deck = col.decks.id(args.get("deck", "Default"))
        note = col.new_note(col.models.by_name(args.get("notetype", "Basic")))
        for i, value in enumerate(args["fields"]):
            note.fields[i] = value
        note.tags = args.get("tags", [])
        col.add_note(note, deck)
        return {"sync": sync(col, auth), "note": note.id, **snapshot(col)}
    if command == "edit":
        sync(col, auth)
        note = col.get_note(int(args["note"]))
        for i, value in enumerate(args["fields"]):
            note.fields[i] = value
        col.update_note(note)
        return {"sync": sync(col, auth), **snapshot(col)}
    if command == "review":
        sync(col, auth)
        card = col.get_card(int(args["card"]))
        card.start_timer()
        col.sched.answerCard(card, int(args.get("ease", 3)))
        return {"sync": sync(col, auth), **snapshot(col)}
    if command == "delete":
        sync(col, auth)
        col.remove_notes([int(args["note"])])
        return {"sync": sync(col, auth), **snapshot(col)}
    if command == "add-deck":
        sync(col, auth)
        did = col.decks.id(args["name"])
        return {"sync": sync(col, auth), "deck": did, **snapshot(col)}
    if command == "rename-deck":
        sync(col, auth)
        deck = col.decks.get(int(args["deck"]))
        col.decks.rename(deck, args["name"])
        return {"sync": sync(col, auth), **snapshot(col)}
    if command == "force-full":
        # A schema change, as editing a note type's fields in Anki makes: the next sync must be a full one
        sync(col, auth)
        col.mod_schema(check=False)
        return {"sync": sync(col, auth, "upload"), **snapshot(col)}
    if command == "media":
        sync(col, auth)
        sync_media(col, auth)
        return {"media": media(col)}
    if command == "add-media":
        sync(col, auth)
        sync_media(col, auth)
        name = col.media.write_data(args["name"], args["text"].encode())
        sync_media(col, auth)
        return {"name": name, "media": media(col)}
    if command == "delete-media":
        sync(col, auth)
        sync_media(col, auth)
        col.media.trash_files([args["name"]])
        sync_media(col, auth)
        return {"media": media(col)}
    raise SystemExit(f"unknown command {command}")


if __name__ == "__main__":
    main()
