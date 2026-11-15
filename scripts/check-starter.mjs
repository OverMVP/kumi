import { spawnSync } from "node:child_process";
import { copyFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const usage = "npm run check:starter -- --docs <Retail Blizzard UI export> [--skip-install]";

function run(command, args, env = process.env) {
    const { error, status, signal } = spawnSync(command, args, {
        cwd: root,
        env,
        stdio: "inherit",
        windowsHide: true,
    });
    if (error) throw error;
    if (signal) console.error("Starter check step interrupted by " + signal);
    return status ?? 1;
}

function checkStarter(args) {
    const { values } = parseArgs({
        args,
        options: { docs: { type: "string" }, "skip-install": { type: "boolean" } },
    });
    const npm = process.env.npm_execpath;
    if (!values.docs || !npm) throw new Error("Usage: " + usage);
    const docs = resolve(root, values.docs);
    if (!statSync(docs, { throwIfNoEntry: false })?.isDirectory()) {
        throw new Error("Blizzard documentation export directory not found: " + docs);
    }

    // Run npm's CLI with Node so Windows does not need to spawn npm.cmd through a shell.
    const runNpm = (...args) => run(process.execPath, [npm, ...args]);
    const mode = values["skip-install"] ? "preinstalled dependencies (clean install skipped)" : "npm ci";
    console.log("Starter check using " + mode);
    if (!values["skip-install"]) {
        const status = runNpm("ci");
        if (status) return status;
    }
    const tsc = join(root, "node_modules/typescript/bin/tsc");
    const tstl = join(root, "node_modules/typescript-to-lua/dist/tstl.js");
    if (![tsc, tstl].every(file => statSync(file, { throwIfNoEntry: false })?.isFile())) {
        throw new Error("This checkout needs its local TypeScript and TypeScriptToLua dependencies.");
    }

    const rust = run("cargo", ["run", "--locked", "--manifest-path", "builder/Cargo.toml", "--", "wow-api", "--docs", docs], {
        ...process.env,
        CARGO_TARGET_DIR: join(root, "build", "rust"),
    });
    if (rust) return rust;
    const check = runNpm("run", "check");
    if (check) return check;
    const starter = run(process.execPath, [tstl, "-p", "tsconfig.starter.json"]);
    if (starter) return starter;

    copyFileSync(join(root, "examples/starter/KumiStarter.toc"), join(root, "build/starter/KumiStarter/KumiStarter.toc"));
    const lua = runNpm("run", "test:lua", "--", "--require-lua");
    if (lua) return lua;
    console.log("Starter check passed using " + mode);
    return 0;
}

try {
    process.exitCode = checkStarter(process.argv.slice(2));
} catch (error) {
    console.error("Starter check failed: " + error.message);
    process.exitCode = 1;
}
