import { cardHash, newGuid } from "src/anki-sync/card-text";

describe("cardHash", () => {
    it("ignores an SR comment, an anki comment and trailing spaces", () => {
        const plain = cardHash("Q", "A");
        expect(cardHash("Q  ", "A <!--SR:!2026-01-01,3,250-->")).toBe(plain);
        expect(cardHash("Q\n<!--anki:x-->", "A \n")).toBe(plain);
    });

    it("differs when the text differs and does not mix front into back", () => {
        expect(cardHash("Q", "A")).not.toBe(cardHash("Q", "B"));
        expect(cardHash("QA", "")).not.toBe(cardHash("Q", "A"));
    });
});

describe("newGuid", () => {
    it("is fs- and twelve base36 characters", () => {
        expect(newGuid()).toMatch(/^fs-[0-9a-z]{12}$/);
    });
});
