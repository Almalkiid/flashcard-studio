/**
 * GitHub blocks `pull_request_target` on public repositories by default since December 2026: a workflow on it never
 * starts ("startup failure"), and the PR title check failed that way on every pull request from 3 December. No workflow
 * here needs it, so none may use it.
 */
import { readdirSync, readFileSync } from "fs";
import * as path from "path";

const dir = path.resolve(__dirname, "../../../.github/workflows");
const workflows = readdirSync(dir).filter((name) => /\.ya?ml$/.test(name));

describe("GitHub workflows", () => {
    it("finds the workflows", () => {
        expect(workflows.length).toBeGreaterThan(0);
    });

    it.each(workflows)("%s does not use pull_request_target", (name) => {
        const text = readFileSync(path.join(dir, name), "utf8");
        expect(text).not.toMatch(/^\s*pull_request_target\s*:/m);
    });
});
