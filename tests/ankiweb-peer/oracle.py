"""
Anki's own scheduler as a test oracle for src/ankiweb/local-scheduler.ts.

    ANKI_TEST_MODE=1 python oracle.py <empty folder> '<json cases>'

ANKI_TEST_MODE turns off Anki's interval fuzz, so results are exact. Each case gives a card's scheduling
columns (and FSRS memory state), optional preset changes (legacy JSON keys, e.g. {"new": {"delays": [1, 10]}}) and a rating. For
each case the card is set up in a fresh collection, answered with Anki's scheduler, and reported with the
timing and preset Anki used. Prints one JSON document on stdout.
"""
import base64
import json
import os
import sys
import time

from anki.collection import Collection


def merge(into: dict, changes: dict) -> None:
    for key, value in changes.items():
        if isinstance(value, dict) and isinstance(into.get(key), dict):
            merge(into[key], value)
        else:
            into[key] = value


def run_case(folder: str, index: int, case: dict) -> dict:
    col = Collection(os.path.join(folder, f"case{index}.anki2"))
    try:
        if case.get("fsrs"):
            col.set_config("fsrs", True)
        if case.get("shortTermWithSteps"):
            col.set_config("fsrsShortTermWithStepsEnabled", True)
        conf = col.decks.get_config(1)
        merge(conf, case.get("preset", {}))
        col.decks.update_config(conf)
        note = col.new_note(col.models.by_name("Basic"))
        note["Front"] = "front"
        col.add_note(note, 1)
        cid = note.cards()[0].id
        card = case["card"]
        today = col.sched.today
        due = card["due"]
        if card.get("dueFromToday") is not None:
            due = today + card["dueFromToday"]
        col.db.execute(
            "update cards set type=?, queue=?, due=?, ivl=?, factor=?, reps=?, lapses=?, left=? where id=?",
            card["type"], card["queue"], due, card["ivl"], card["factor"], card["reps"], card["lapses"],
            card["left"], cid,
        )
        data = {}
        if card.get("memory"):
            data["s"], data["d"] = card["memory"]
        if card.get("lrtDaysAgo") is not None:
            data["lrt"] = int(time.time()) - int(card["lrtDaysAgo"] * 86400)
        col.db.execute("update cards set data=? where id=?", json.dumps(data) if data else "", cid)
        data_before = col.db.scalar("select data from cards where id=?", cid)
        before = col.get_card(cid)
        now = time.time()
        before.start_timer()
        col.sched.answerCard(before, case["rating"])
        after = col.get_card(cid)
        revlog = col.db.first(
            "select ease, ivl, lastIvl, factor, type from revlog where cid = ? order by id desc", cid
        )
        proto = col._backend.get_deck_config(1).config.SerializeToString()
        return {
            "now": now,
            "today": today,
            "dayCutoff": col.sched.day_cutoff,
            "crt": col.crt,
            "rollover": col.get_config("rollover", None),
            "creationOffset": col.get_config("creationOffset", None),
            "localOffset": col.get_config("localOffset", None),
            "due": due,
            "dataBefore": data_before,
            "presetJson": col.decks.get_config(1),
            "presetProto": base64.b64encode(proto).decode(),
            "after": {
                "type": after.type,
                "queue": after.queue,
                "due": after.due,
                "ivl": after.ivl,
                "factor": after.factor,
                "reps": after.reps,
                "lapses": after.lapses,
                "left": after.left,
                "tags": col.get_note(after.nid).tags,
                "data": col.db.scalar("select data from cards where id=?", cid),
            },
            "revlog": dict(zip(["ease", "ivl", "lastIvl", "factor", "type"], revlog)),
        }
    finally:
        col.close()


def main() -> None:
    folder = sys.argv[1]
    cases = json.loads(sys.argv[2])
    os.makedirs(folder, exist_ok=True)
    print(json.dumps([run_case(folder, index, case) for index, case in enumerate(cases)]))


if __name__ == "__main__":
    main()
