// Check the starter end to end: pack the SDK, create a project from the archive, check, build and run it under the WoW mock.
// Usage: npm run check:starter -- [--target forever|retail] [--offline] [--keep]
import { spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const area = mkdtempSync(join(tmpdir(), "kumi-starter-"));
const project = join(area, "KumiCheck");
const npm = process.env.npm_execpath;

function run(command, args, cwd = root) {
    const { error, status } = spawnSync(command, args, { cwd, stdio: "inherit", windowsHide: true });
    if (error) throw error;
    if (status !== 0) throw new Error(command + " " + args.join(" ") + " failed");
}

function runNpm(args, cwd) {
    if (!npm) throw new Error("Run this script through npm: npm run check:starter");
    run(process.execPath, [npm, ...args], cwd);
}

function hasLupa() {
    const probe = "import sys, os; p = os.environ.get('KUMI_PYLIBS'); p and sys.path.insert(0, p); from lupa.lua51 import LuaRuntime";
    return spawnSync("python", ["-I", "-c", probe], { stdio: "ignore", windowsHide: true, env: process.env }).status === 0;
}

const { values } = parseArgs({ args: process.argv.slice(2), options: {
    target: { type: "string", default: "forever" }, offline: { type: "boolean" }, keep: { type: "boolean" },
} });
const install = ["install", "--no-audit", "--no-fund", ...(values.offline ? ["--offline"] : [])];

try {
    console.log("Starter workspace", area);
    const packed = spawnSync(process.execPath, [npm, "pack", "--json", "--pack-destination", area], {
        cwd: root, encoding: "utf8", windowsHide: true,
    });
    if (packed.status !== 0) throw new Error("npm pack failed:\n" + packed.stderr);
    const archive = join(area, JSON.parse(packed.stdout)[0].filename);
    run(process.execPath, [join(root, "scripts", "kumi-cli.mjs"), "init", project]);
    runNpm(["pkg", "set", "devDependencies.@overmvp/kumi=file:" + archive], project);
    runNpm(install, project);
    // Use this project's own Cargo target. Another active build may hold the checkout binary open.
    runNpm(["run", "check"], project);
    run(process.execPath, ["scripts/check-hot-path-work.mjs"], project);
    copyFileSync(join(root, "examples/CombatParts.tsx"), join(project, "src/app/CombatParts.tsx"));
    appendFileSync(join(project, "src/app/main.dev.ts"), '\nimport "./CombatParts";\n');
    for (const mode of ["dev", "release"]) {
        runNpm(["run", "build", "--", "--target", values.target, "--mode", mode], project);
        const plugin = readFileSync(join(project, "build", "addons", "KumiCheck_playtime", "KumiCheck_playtime.lua"), "utf8");
        if (!/^modules\[\d+\] = core\[\d+\]$/m.test(plugin)) {
            throw new Error(mode + " starter plugin did not reuse any host module slots");
        }
    }
    if (hasLupa()) run("python", ["-I", "-X", "utf8", join(root, "tests", "wow-mock", "smoke.py"), join(project, "build", "addons")]);
    else console.log("Skipped the Lua smoke run: install Python lupa or set KUMI_PYLIBS.");
    console.log("Starter check passed.");
    if (!values.keep) rmSync(area, { recursive: true, force: true });
} catch (error) {
    console.error("Starter check failed: " + error.message);
    process.exitCode = 1;
}
