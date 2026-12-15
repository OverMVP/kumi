import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const frontend = join(root, "builder", "src", "project-front.mjs");
const entry = join(root, "tests", "support", "dev-build.ts");

test("addon modes fold the SDK guard through aliases and preserve unrelated identifiers", () => {
    for (const mode of ["dev", "release"]) {
        const output = execFileSync(process.execPath, [frontend, entry, root, root, "", "addon"], {
            cwd: root, encoding: "utf8", env: { ...process.env, KUMI_ADDON_MODE: mode },
        });
        const contains = value => output.includes(Buffer.from(value).toString("hex"));
        assert.equal(contains("diagnostic marker"), mode === "dev");
        assert.equal(contains("devMark"), mode === "dev");
        assert.equal(contains("readDevGauges"), mode === "dev");
        assert.equal(contains("release marker"), mode === "release");
        assert.equal(contains("ordinary parameter"), true);
    }
});
