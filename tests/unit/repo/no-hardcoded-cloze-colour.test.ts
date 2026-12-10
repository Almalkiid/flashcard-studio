/**
 * The cloze colour comes from one place, so that a theme or a CSS snippet can change it with --fs-cloze-color (#56).
 * The marker colour the cloze markup writes into a card's text lives in src/cards/cloze-colour.ts; style sheets use it
 * only as the fallback of the variable.
 */
import { execFileSync } from "child_process";
import { readFileSync } from "fs";
import * as path from "path";

const root = path.resolve(__dirname, "../../..");
const files = execFileSync("git", ["ls-files", "src"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.(ts|tsx|css)$/.test(file) && file !== "src/cards/cloze-colour.ts");

describe("the cloze colour", () => {
    it.each(files)("%s does not write the cloze colour itself", (file) => {
        const text = readFileSync(path.join(root, file), "utf8").replace(
            /var\(--fs-cloze-color, #2196f3\)/g,
            "",
        );
        expect(text).not.toMatch(/#2196f3/i);
    });
});
