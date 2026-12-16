import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("the Lua localization and page-order fixture also passes on TypeScript", () => {
    execFileSync(process.execPath, ["--experimental-transform-types", "--import", "./tests/support/ts-resolve.mjs",
        "tests/lua/localized-values.ts"], { cwd: fileURLToPath(new URL("../", import.meta.url)) });
});
