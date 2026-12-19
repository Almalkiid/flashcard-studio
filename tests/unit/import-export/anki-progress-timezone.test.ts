/** @jest-environment node */
import { ReviewLogEntry, serializeEntry } from "src/data/review-log/review-log-entry";
import { ReviewLogStore } from "src/data/review-log/review-log-store";
import { writeImportedReviews } from "src/import-export/anki-progress";

import { FakeHost } from "./helpers/fake-host";

const folder = "Reviews";
const answer: ReviewLogEntry = {
    t: Date.UTC(2024, 1, 29, 23, 30),
    c: "ak1",
    r: 3,
    k: 1,
    ivl: 3,
    li: 1,
    ms: 1500,
    f: "Spanish.md",
    dk: "Spanish",
};
const log = (row: ReviewLogEntry) =>
    ReviewLogStore.header("anki-import") + serializeEntry(row) + "\n";

test.each([
    [answer.t, "2024-03"],
    [Date.UTC(2025, 0, 1, 0, 30), "2024-12"],
] as const)(
    "resuming in UTC respects an answer from a different local month at %i",
    async (t, month) => {
        const host = new FakeHost();
        const row = { ...answer, t };
        const otherMonth = folder + "/" + month + " anki-import.md";
        host.texts.set(otherMonth, log(row));
        for (const preview of [true, false]) {
            await writeImportedReviews(host, folder, [{ ...row, f: "Moved.md" }], preview);
            expect(host.log).toEqual([]);
            expect(host.texts).toEqual(new Map([[otherMonth, log(row)]]));
            await expect(
                writeImportedReviews(host, folder, [{ ...row, r: 4 }], preview),
            ).rejects.toThrow(/conflict/i);
            expect(host.log).toEqual([]);
        }
    },
);

test("a retry writes only missing answers and never changes device logs", async () => {
    const host = new FakeHost();
    const march = folder + "/2024-03 anki-import.md";
    const device = folder + "/2024-03 phone.md";
    const missing = { ...answer, c: "ak2" };
    host.texts.set(march, log(answer));
    host.texts.set(device, log({ ...missing, r: 4 }).replace("anki-import", "phone"));
    const before = new Map(host.texts);
    await writeImportedReviews(host, folder, [answer, missing]);
    before.set(folder + "/2024-02 anki-import.md", log(missing));
    expect(host.texts).toEqual(before);
});

test("a verified answer in the adjacent month cannot hide a local conflict", async () => {
    const host = new FakeHost();
    host.texts.set(folder + "/2024-03 anki-import.md", log(answer));
    host.texts.set(folder + "/2024-02 anki-import.md", log({ ...answer, r: 4 }));
    await expect(writeImportedReviews(host, folder, [answer])).rejects.toThrow(/conflict/i);
    expect(host.log).toEqual([]);
});
