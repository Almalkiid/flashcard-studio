/** The guide's code cloze example is what people copy: it has to make the cards the guide says it makes. */
import { readFileSync } from "fs";
import * as path from "path";

import { CardFrontBackUtil } from "src/cards/expand";
import { parse, parserOptionsFromSettings } from "src/cards/parse";
import { cloneDefaultSettings } from "src/data/settings-model";

test("the guide's example is one question with two cards, under the default settings", () => {
    const guide = readFileSync(path.resolve(__dirname, "../../../docs/docs/cloze.md"), "utf8");
    const section = guide.slice(guide.indexOf("## Clozes in code"));
    const example = /````markdown\n([\s\S]*?)\n````/.exec(section)?.[1] ?? "";
    const settings = cloneDefaultSettings();
    const questions = parse(example, parserOptionsFromSettings(settings));
    expect(questions.map((question) => question.text)).toEqual([example]);
    const [{ cardType, text }] = questions;
    expect(CardFrontBackUtil.expand(cardType, text, settings)).toHaveLength(2);
});
