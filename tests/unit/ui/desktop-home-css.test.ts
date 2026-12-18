import * as fs from "fs";

const css = fs.readFileSync(
    "src/ui/obsidian-ui-components/content-container/desktop/desktop-home.css",
    "utf8",
);

/** The declarations of `& th { ... }` inside the `.fs-dh-table { ... }` rule. */
function tableHeadingRule(): string {
    const table = css.slice(css.indexOf("\n.fs-dh-table {"));
    const start = table.indexOf("& th {");
    expect(start).toBeGreaterThan(-1);
    return table.slice(start, table.indexOf("}", start));
}

describe("the deck table headings on the desktop home", () => {
    test("stay on one line, as the cells below them do, so Japanese headings do not break between characters", () => {
        expect(tableHeadingRule()).toMatch(/white-space:\s*nowrap;/);
    });
});
