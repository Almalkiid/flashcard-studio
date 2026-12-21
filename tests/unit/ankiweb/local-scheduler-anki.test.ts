/**
 * @jest-environment node
 *
 * The local scheduler against Anki's own, answer by answer: tests/ankiweb-peer/oracle.py sets up each card in a
 * collection of Anki's, answers it with Anki's scheduler (fuzz off), and reports the result and the preset used.
 *
 * Needs ANKI_PEER_PYTHON (a Python with Anki's `anki` package); skipped without it.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    answerCard,
    dayTiming,
    deckOptionsFromJson,
    deckOptionsFromProto,
    type Rating,
    type SchedulingFields,
} from "src/ankiweb/local-scheduler";

const python = process.env.ANKI_PEER_PYTHON ?? "";
const run = python ? describe : describe.skip;
const ORACLE = join(__dirname, "../../ankiweb-peer/oracle.py");

type CardInput = Omit<SchedulingFields, "id" | "data"> & { dueFromToday?: number };

interface Case {
    name: string;
    card: CardInput;
    preset?: Record<string, unknown>;
    rating: Rating;
}

interface OracleResult {
    now: number;
    today: number;
    dayCutoff: number;
    crt: number;
    rollover: number | null;
    creationOffset: number | null;
    localOffset: number | null;
    due: number;
    presetJson: Record<string, unknown>;
    presetProto: string;
    after: Omit<SchedulingFields, "id" | "data"> & { tags: string[] };
    revlog: { ease: number; ivl: number; lastIvl: number; factor: number; type: number };
}

const newCard: CardInput = {
    type: 0,
    queue: 0,
    due: 1,
    ivl: 0,
    factor: 0,
    reps: 0,
    lapses: 0,
    left: 0,
};
const learning = (left: number): CardInput => ({ ...newCard, type: 1, queue: 1, reps: 1, left });
const review = (ivl: number, factor: number, dueFromToday: number, lapses = 0): CardInput => ({
    type: 2,
    queue: 2,
    due: 0,
    dueFromToday,
    ivl,
    factor,
    reps: 5,
    lapses,
    left: 0,
});
const relearning = (left: number, ivl: number): CardInput => ({
    ...review(ivl, 2300, 0, 1),
    type: 3,
    queue: 1,
    left,
});

const STATES: Omit<Case, "rating">[] = [
    { name: "new", card: newCard },
    { name: "learning, first step", card: learning(2) },
    { name: "learning, last step", card: learning(1) },
    { name: "review on time", card: review(10, 2500, 0) },
    { name: "review four days late", card: review(10, 2500, -4) },
    { name: "review at the lowest ease", card: review(1, 1300, 0) },
    { name: "review of a long interval", card: review(400, 2700, -30) },
    { name: "relearning", card: relearning(1, 3) },
    {
        name: "relearning, first of two steps",
        card: relearning(2, 3),
        preset: { lapse: { delays: [10, 60] } },
    },
    {
        name: "review with a leech that suspends",
        card: review(20, 2000, 0, 7),
        preset: { lapse: { leechFails: 8, leechAction: 0 } },
    },
    {
        name: "review with a leech that tags",
        card: review(20, 2000, 0, 11),
        preset: { lapse: { leechFails: 8, leechAction: 1 } },
    },
    {
        name: "review with changed multipliers",
        card: review(30, 2500, -3),
        preset: {
            rev: { ivlFct: 0.8, hardFactor: 1.0, ease4: 1.5, maxIvl: 50 },
            lapse: { mult: 0.5, minInt: 2 },
        },
    },
    {
        name: "new, one learning step",
        card: newCard,
        preset: { new: { delays: [5], ints: [2, 6, 0], initialFactor: 2300 } },
    },
    { name: "new, no learning steps", card: newCard, preset: { new: { delays: [] } } },
    {
        name: "learning, steps over a day",
        card: learning(2),
        preset: { new: { delays: [1440, 2880] } },
    },
    {
        name: "review, no relearning steps",
        card: review(8, 2500, 0),
        preset: { lapse: { delays: [] } },
    },
];

const CASES: Case[] = STATES.flatMap((state) =>
    ([1, 2, 3, 4] as Rating[]).map((rating) => ({ ...state, rating })),
);

run("the local scheduler and Anki's", () => {
    let results: OracleResult[] = [];
    let folder = "";

    beforeAll(() => {
        folder = mkdtempSync(join(tmpdir(), "fs-oracle-"));
        const out = execFileSync(
            python,
            [
                ORACLE,
                folder,
                JSON.stringify(CASES.map(({ card, preset, rating }) => ({ card, preset, rating }))),
            ],
            { env: { ...process.env, ANKI_TEST_MODE: "1" }, encoding: "utf8", maxBuffer: 1 << 26 },
        );
        results = JSON.parse(out) as OracleResult[];
    }, 120_000);

    afterAll(() => rmSync(folder, { recursive: true, force: true }));

    it("read the same options from Anki's protobuf and its legacy JSON", () => {
        for (const result of results)
            expect(deckOptionsFromProto(Buffer.from(result.presetProto, "base64"))).toEqual(
                deckOptionsFromJson(result.presetJson),
            );
    });

    it("count the day as Anki does", () => {
        for (const result of results)
            expect(
                dayTiming({
                    crtSecs: result.crt,
                    nowSecs: Math.floor(result.now),
                    rolloverHour: result.rollover ?? 4,
                    creationOffset: result.creationOffset,
                    currentOffset:
                        result.localOffset ?? new Date(result.now * 1000).getTimezoneOffset(),
                }),
            ).toEqual({ daysElapsed: result.today, nextDayAt: result.dayCutoff });
    });

    it.each(CASES.map((item, index) => [`${item.name}, rating ${item.rating}`, index]))(
        "%s",
        (_name, index) => {
            const result = results[index];
            const input = CASES[index];
            const nowMs = Math.round(result.now * 1000);
            const { dueFromToday: _, ...fields } = input.card;
            const mine = answerCard({
                card: { ...fields, due: result.due, id: 1, data: "" },
                options: deckOptionsFromProto(Buffer.from(result.presetProto, "base64")),
                rating: input.rating,
                timing: { daysElapsed: result.today, nextDayAt: result.dayCutoff },
                nowMs,
                takenMs: 1000,
                fuzz: null,
            });
            const { tags, ...anki } = result.after;
            const { id: _id, data: _data, ...card } = mine.card;
            if (anki.queue === 1) {
                // A due time in seconds: Anki took its own clock a moment after the oracle read it
                expect(Math.abs(card.due - anki.due)).toBeLessThanOrEqual(2);
                card.due = anki.due;
            }
            expect(card).toEqual(anki);
            const { id: _rid, cid: _cid, time: _time, ...revlog } = mine.revlog;
            expect(revlog).toEqual(result.revlog);
            expect(mine.leeched).toBe(tags.includes("leech"));
        },
    );
});
