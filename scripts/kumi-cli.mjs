#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
    constants,
    copyFileSync,
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { linkAddons } from "./link-addons.mjs";

const sdk = fileURLToPath(new URL("../", import.meta.url));
const { name, version } = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8"));
const template = join(sdk, "templates", "addon");
const usage = `Usage:
  kumi init <AddonName>
  kumi check [--types-only | --fix]  (--fix formats with Prettier before checks)
  kumi format [--check]
  kumi build [--target retail|forever] [--toc number] [--mode dev|release]
  kumi link <AddOns-dir> [--dry-run]
  kumi --version`;

const TEMPLATE_TEXT_EXTENSIONS = new Set([".css", ".json", ".md", ".mjs", ".scss", ".toc", ".ts", ".tsx"]);

async function init(destination) {
    const target = resolve(destination);
    const addon = basename(target);
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,62}$/u.test(addon)) throw new Error("Use a folder name such as MyAddon");
    const replacements = {
        __ADDON_NAME__: addon,
        __ADDON_DB__: addon.replace(/[^A-Za-z0-9_]/g, "_") + "DB",
        __PROJECT_NAME__: addon.toLowerCase(),
        __KUMI_PACKAGE__: name,
        __KUMI_VERSION__: version,
        __ADDON_SLASH__: addon.toLowerCase().replace(/[^a-z0-9]/gu, ""),
    };
    const fill = (text) =>
        text.replace(
            /__(ADDON_NAME|ADDON_DB|ADDON_SLASH|PROJECT_NAME|KUMI_PACKAGE|KUMI_VERSION)__/gu,
            (key) => replacements[key],
        );
    function copy(from, to) {
        for (const entry of readdirSync(from, { withFileTypes: true })) {
            const source = join(from, entry.name);
            const output = join(to, entry.name === "gitignore" ? ".gitignore" : fill(entry.name));
            if (entry.isDirectory()) {
                mkdirSync(output);
                copy(source, output);
            } else if (entry.isFile()) {
                if (entry.name === "gitignore" || TEMPLATE_TEXT_EXTENSIONS.has(extname(entry.name))) {
                    writeFileSync(output, fill(readFileSync(source, "utf8")), { flag: "wx" });
                } else {
                    copyFileSync(source, output, constants.COPYFILE_EXCL);
                }
            }
        }
    }
    mkdirSync(target);
    copy(template, target);
    const { prepareStyles } = await import("./addon-project.mjs");
    prepareStyles(target, addon);
    linkClaudeSkills(target);
    console.log(`Created ${addon}. Run npm install, then npm run check and npm run build from its directory.`);
}

/** `.agents/skills` is the project's one skills folder; Claude Code finds it through a `.claude/skills` link. */
function linkClaudeSkills(project) {
    const skills = join(project, ".agents", "skills");
    if (!existsSync(skills)) return;
    const link = join(project, ".claude", "skills");
    if (existsSync(link)) return;
    mkdirSync(join(project, ".claude"), { recursive: true });
    try {
        if (process.platform === "win32") symlinkSync(skills, link, "junction");
        else symlinkSync(join("..", ".agents", "skills"), link, "dir");
    } catch (error) {
        console.warn(
            `Could not link .claude/skills to .agents/skills (${error.message}). Create the link by hand to use the skills in Claude Code.`,
        );
    }
}

function run(command, args, env) {
    const result = spawnSync(command, args, { stdio: "inherit", env, windowsHide: true });
    if (result.error) {
        if (command === "cargo" && result.error.code === "ENOENT")
            throw new Error("Install Rust with Cargo on PATH to build Lua");
        throw result.error;
    }
    if (result.status !== 0)
        throw Object.assign(new Error("Kumi subprocess failed"), { exitStatus: result.status ?? 1 });
}

function createPackRunner(workspace) {
    const target = join(workspace, "build", "toolchain");
    const env = { ...process.env, CARGO_TARGET_DIR: target, CARGO_BUILD_JOBS: "1", UV_THREADPOOL_SIZE: "1" };
    const packer = join(target, "debug", process.platform === "win32" ? "kumi-pack.exe" : "kumi-pack");
    let ready = false;
    return (args, buildMode, textureCompression = [], client = "retail") => {
        if (!ready) {
            run(
                "cargo",
                ["build", "--locked", "--jobs", "1", "--manifest-path", join(sdk, "builder", "Cargo.toml")],
                env,
            );
            ready = true;
        }
        run(
            packer,
            [
                ...(args.includes("--workspace") ? [] : ["--workspace", workspace]),
                ...(args.includes("compile") && !args.includes("--sdk-root") ? ["--sdk-root", sdk] : []),
                ...args,
            ],
            { ...env, KUMI_ADDON_MODE: buildMode ?? "", KUMI_ADDON_TARGET: client, KUMI_TEXTURE_COMPRESSION: JSON.stringify(textureCompression) },
        );
    };
}

function link(args) {
    const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: { "dry-run": { type: "boolean" } },
    });
    if (positionals.length === 1) linkAddons(join("build", "addons"), positionals[0], values["dry-run"]);
    else if (positionals.length === 2) linkAddons(positionals[0], positionals[1], values["dry-run"]);
    else throw new Error(usage);
}

const [command, ...args] = process.argv.slice(2);
try {
    if (command === "--version") console.log(version);
    else if (command === undefined || command === "--help" || command === "-h") console.log(usage);
    else if (command === "init" && args.length === 1 && !args[0].startsWith("-")) await init(args[0]);
    else if (command === "format") {
        const { formatAddon } = await import("./addon-project.mjs");
        formatAddon(process.cwd(), args, run);
    } else if (command === "check" || command === "build") {
        const { checkAddon, buildAddon } = await import("./addon-project.mjs");
        const workspace = process.cwd();
        const pack = createPackRunner(workspace);
        if (command === "check") {
            if (!(await checkAddon(workspace, args, pack, run))) process.exitCode = 1;
        } else await buildAddon(workspace, args, pack);
    } else if (command === "pack" && args.length > 0) createPackRunner(process.cwd())(args);
    else if (command === "link") link(args);
    else throw new Error(usage);
} catch (error) {
    if (error.exitStatus === undefined) {
        console.error(
            `kumi: ${error.code === "EEXIST" ? "The destination already exists. Choose a new directory." : error.message}`,
        );
    }
    process.exitCode = error.exitStatus ?? 1;
}
