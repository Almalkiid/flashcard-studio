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

type CardInput = Omit<SchedulingFields, "id" | "data"> & {
    dueFromToday?: number;
    /** FSRS stability and difficulty. */
    memory?: [number, number];
    lrtDaysAgo?: number;
};

interface Case {
    name: string;
    card: CardInput;
    preset?: Record<string, unknown>;
    fsrs?: boolean;
    shortTermWithSteps?: boolean;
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
    dataBefore: string;
    presetJson: Record<string, unknown>;
    presetProto: string;
    after: Omit<SchedulingFields, "id"> & { tags: string[] };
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

const fsrs = (card: CardInput, memory: [number, number] | undefined, lrtDaysAgo?: number) => ({
    ...card,
    memory,
    lrtDaysAgo,
});
const FSRS5 = [
    0.4072, 1.1829, 3.1262, 15.4722, 7.2102, 0.5316, 1.0651, 0.0234, 1.616, 0.1544, 1.0824, 1.9813,
    0.0953, 0.2975, 2.2042, 0.2407, 2.9466, 0.5034, 0.6567,
];
const FSRS6 = [
    0.2172, 1.1771, 3.2602, 16.1507, 7.0114, 0.57, 2.0966, 0.0069, 1.5261, 0.112, 1.0178, 1.849,
    0.1133, 0.3127, 2.2934, 0.2191, 3.0004, 0.7536, 0.3332, 0.1437, 0.2,
];
const FSRS_STATES: Omit<Case, "rating">[] = [
    { name: "FSRS: new", card: newCard },
    { name: "FSRS: learning, same day", card: fsrs(learning(1), [0.5, 5], 0) },
    { name: "FSRS: review on time", card: fsrs(review(10, 2500, 0), [12.3, 6.2], 10) },
    { name: "FSRS: review overdue", card: fsrs(review(7, 2300, -23), [5, 8], 30) },
    { name: "FSRS: relearning", card: fsrs(relearning(1, 3), [1.2, 7], 0) },
    {
        name: "FSRS: review, no relearning steps",
        card: fsrs(review(20, 2500, 0), [20, 4], 25),
        preset: { lapse: { delays: [] } },
    },
    {
        name: "FSRS: relearning, no further steps",
        card: fsrs(relearning(1, 4), [2.5, 6.5], 1),
        preset: { lapse: { delays: [10] } },
    },
    { name: "FSRS: new, no learning steps", card: newCard, preset: { new: { delays: [] } } },
    {
        name: "FSRS: learning, short-term with steps",
        card: fsrs(learning(1), [0.3, 6], 0),
        shortTermWithSteps: true,
    },
    {
        name: "FSRS: review, FSRS-5 parameters",
        card: fsrs(review(15, 2500, -2), [14, 5.5], 17),
        preset: { fsrsParams5: FSRS5 },
    },
    {
        name: "FSRS: review, own FSRS-6 parameters and retention",
        card: fsrs(review(40, 2500, 0), [45, 3.2], 40),
        preset: { fsrsParams6: FSRS6, desiredRetention: 0.85, rev: { maxIvl: 60 } },
    },
    {
        name: "FSRS: learning, FSRS-6 parameters, next day",
        card: fsrs(learning(1), [1.1, 5], 1),
        preset: { fsrsParams6: FSRS6, desiredRetention: 0.95 },
    },
    {
        name: "FSRS: review, FSRS-4.5 parameters",
        card: fsrs(review(12, 2500, -1), [11, 6.8], 13),
        preset: {
            fsrsWeights: [
                0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367,
                1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755,
            ],
        },
    },
].map((state) => ({ ...state, fsrs: true }));

const CASES: Case[] = [...STATES, ...FSRS_STATES].flatMap((state) =>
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
                JSON.stringify(
                    CASES.map(({ card, preset, rating, fsrs, shortTermWithSteps }) => ({
                        card,
                        preset,
                        rating,
                        fsrs,
                        shortTermWithSteps,
                    })),
                ),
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
            const { dueFromToday: _, memory: _m, lrtDaysAgo: _l, ...fields } = input.card;
            const options = deckOptionsFromProto(Buffer.from(result.presetProto, "base64"));
            const mine = answerCard({
                card: { ...fields, due: result.due, id: 1, data: result.dataBefore },
                options,
                rating: input.rating,
                timing: { daysElapsed: result.today, nextDayAt: result.dayCutoff },
                nowMs,
                takenMs: 1000,
                fuzz: null,
                fsrs: input.fsrs
                    ? {
                          params: options.fsrsParams,
                          desiredRetention: options.desiredRetention,
                          shortTermWithSteps: input.shortTermWithSteps === true,
                          lastReviewSecs: null,
                      }
                    : null,
            });
            const { tags, data: ankiData, ...anki } = result.after;
            const { id: _id, data, ...card } = mine.card;
            // The answer time: Anki's clock, a moment after the oracle read it
            const { lrt: ankiLrt, ...ankiRest } = JSON.parse(ankiData || "{}") as { lrt?: number };
            const { lrt, ...rest } = JSON.parse(data) as { lrt?: number };
            expect(Math.abs((lrt ?? 0) - (ankiLrt ?? 0))).toBeLessThanOrEqual(2);
            expect(rest).toEqual(ankiRest);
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
