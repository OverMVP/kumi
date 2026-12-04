import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");
const starterCopy = join(root, "templates", "addon", ".agents", "skills", "kumi-review");
const sdkCopy = join(root, ".agents", "skills", "kumi-review");

function listFiles(folder) {
    return readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => relative(folder, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
        .sort();
}

test("the SDK review skill is the same as the one kumi init ships", () => {
    const files = listFiles(starterCopy);
    assert.deepEqual(listFiles(sdkCopy), files);
    for (const file of files) {
        assert.equal(readFileSync(join(sdkCopy, file), "utf8"), readFileSync(join(starterCopy, file), "utf8"), file);
    }
});

test("every reference the review skill links exists", () => {
    const skill = readFileSync(join(starterCopy, "SKILL.md"), "utf8");
    const links = [...skill.matchAll(/\]\((references\/[^)]+)\)/g)].map(match => match[1]);
    assert.ok(links.length >= 4);
    const files = listFiles(starterCopy);
    for (const link of links) assert.ok(files.includes(link), link);
});
