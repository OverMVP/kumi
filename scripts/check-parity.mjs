import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const allowlistFile = "parity-allowlist.json";
const initialExceptions = new Set([
    "AGENTS.md",
    "CHANGELOG.md",
    "docs/history/2026-11-15-retired-branches.md",
    "docs/releasing.md",
]);

function git(directory, args) {
    return execFileSync("git", args, { cwd: directory, encoding: "utf8", windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
}

function exceptionPaths(source) {
    const exceptions = JSON.parse(source);
    if (exceptions === null || typeof exceptions !== "object" || Array.isArray(exceptions)) {
        throw new Error(`${allowlistFile} must map paths to reasons`);
    }
    for (const [path, reason] of Object.entries(exceptions)) {
        if (typeof reason !== "string" || reason.trim() === "" || /[\r\n]/.test(reason)) {
            throw new Error(`${allowlistFile}: ${path} needs a one-line reason`);
        }
    }
    return new Set(Object.keys(exceptions));
}

function rejectAllowlistGrowth(current, previous) {
    for (const path of current) {
        if (!previous.has(path)) throw new Error(`${allowlistFile} grew at ${path}`);
    }
}

function allowlist(directory) {
    const current = exceptionPaths(readFileSync(resolve(directory, allowlistFile), "utf8"));
    rejectAllowlistGrowth(current, initialExceptions);
    const prefix = git(directory, ["rev-parse", "--show-prefix"]).trim();
    const revisions = git(directory, ["log", "--first-parent", "-2", "--format=%H", "--", allowlistFile]).trim().split(/\s+/).filter(Boolean);
    let last = initialExceptions;
    for (const revision of revisions.reverse()) {
        const recorded = exceptionPaths(git(directory, ["show", `${revision}:${prefix}${allowlistFile}`]));
        rejectAllowlistGrowth(recorded, last);
        last = recorded;
    }
    rejectAllowlistGrowth(current, last);
    return current;
}

function inventory(directory) {
    const tracked = new Map();
    for (const entry of git(directory, ["ls-files", "--stage", "-z", "--", "."]).split("\0")) {
        if (!entry) continue;
        const tab = entry.indexOf("\t");
        const path = entry.slice(tab + 1);
        const [, hash, stage] = entry.slice(0, tab).split(" ");
        if (stage !== "0") throw new Error(`Unmerged tracked file ${path}`);
        tracked.set(path, hash);
    }
    const deleted = git(directory, ["diff", "--cached", "--diff-filter=D", "--name-only", "-z", "--relative", "--", "."]);
    for (const path of deleted.split("\0")) if (path) tracked.set(path, null);
    const changed = git(directory, ["diff", "--name-only", "-z", "--relative", "--", "."]);
    for (const path of changed.split("\0")) {
        if (!tracked.has(path)) continue;
        tracked.set(path, existsSync(resolve(directory, path)) ? git(directory, ["hash-object", "--path", path, "--", path]).trim() : null);
    }
    return tracked;
}

export function checkFrameworkParity(left, right) {
    const allowed = allowlist(left);
    const peerAllowed = allowlist(right);
    const local = inventory(left);
    const peer = inventory(right);
    const paths = new Set([...local.keys(), ...peer.keys()]);
    const differences = [];
    let exceptions = 0;
    for (const path of paths) {
        if (local.get(path) === peer.get(path)) continue;
        if (allowed.has(path) && peerAllowed.has(path)) exceptions++;
        else differences.push(path);
    }
    if (paths.size === 0) throw new Error("The two Kumi checkouts have no tracked files");
    if (differences.length > 0) throw new Error(`Kumi source differs in ${differences.length} tracked paths:\n${differences.sort().join("\n")}`);
    return { files: paths.size, exceptions };
}

function run() {
    const directory = fileURLToPath(new URL("../", import.meta.url));
    const prefix = git(directory, ["rev-parse", "--show-prefix"]).trim();
    const standalone = prefix === "";
    const explicitPeer = process.env.KUMI_PARITY_PEER;
    const peerDirectory = explicitPeer === undefined ? resolve(directory, standalone ? "../kumi-ui/kumi" : "../../kumi")
        : resolve(process.cwd(), explicitPeer);
    if (peerDirectory === resolve(directory)) throw new Error("KUMI_PARITY_PEER must name the other Kumi checkout");
    if (!existsSync(peerDirectory)) {
        const reason = process.env.KUMI_PARITY_SKIP?.replace(/\s+/g, " ").trim();
        if (!standalone && reason) {
            console.log(`SKIP (Kumi parity peer not found. Reason: ${reason})`);
            return;
        }
        if (standalone && explicitPeer === undefined) {
            console.log(`Kumi parity SKIPPED: peer not found at ${peerDirectory}`);
            return;
        }
        throw new Error(`Kumi parity needs the other checkout at ${peerDirectory}. Set KUMI_PARITY_PEER to its Kumi source directory.`);
    }
    if (git(directory, ["rev-parse", "--show-toplevel"]).trim() === git(peerDirectory, ["rev-parse", "--show-toplevel"]).trim()) {
        throw new Error("KUMI_PARITY_PEER must name the other Kumi checkout");
    }
    const { files, exceptions } = checkFrameworkParity(directory, peerDirectory);
    console.log(`${files} tracked paths, ${exceptions} documented differences`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try { run(); }
    catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
