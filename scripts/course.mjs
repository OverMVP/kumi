// Materialize a chapter from the same files a reader edits. Each stage extends the previous one.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export function applyGuideDiff(file, code) {
    const lines = code.trimEnd().split("\n");
    const side = sign => lines.filter(line => line[0] !== sign).map(line => line.slice(1)).join("\n");
    const source = readFileSync(file, "utf8").replaceAll("\r", "");
    assert.equal(source.split(side("+")).length, 2, "Guide diff must match one location in " + file);
    writeFileSync(file, source.replace(side("+"), () => side("-")));
}

export function* buildCourse(root, project) {
    const guide = name => readFileSync(join(root, name), "utf8").replaceAll("\r", "");
    const stages = guide("docs/course.md").split(/^## \d+\. /m).slice(1);
    assert.equal(stages.length, 9);
    const blocks = page => [...page.matchAll(/^\*\*\x60(src\/(?:\w+\/)+\w+(?:\.\w+)+)\x60\*\*\n\n\x60{3}(ts|tsx|css|diff)\n([^]*?)^\x60{3}/gm)];
    function add(list, count) {
        assert.equal(list.length, count, "Missing course files");
        for (const [, file, lang, body] of list) {
            const target = join(project, file);
            mkdirSync(dirname(target), { recursive: true });
            if (lang === "diff") applyGuideDiff(target, body);
            else writeFileSync(target, body);
        }
    }
    const counts = [2, 0, 0, 4, 2, 4, 6, 2, 1];
    for (const [index, chapter] of stages.entries()) {
        if (index === 0) add(blocks(guide("docs/components.md")).filter(([, file]) => file.includes("/CheckButton.")), 2);
        if (index === 1) add(blocks(guide("docs/styling.md").split("## Anchoring a HUD")[0]), 2);
        if (index === 2) add(blocks(guide("README.md").split("## Target health HUD")[1].split("\n## ")[0]), 8);
        add(blocks(chapter), counts[index]);
        yield chapter.split("\n")[0];
    }
}
