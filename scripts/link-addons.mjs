import { lstatSync, readlinkSync, realpathSync, readdirSync, statSync, symlinkSync, unlinkSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";

function inspect(path) {
    return lstatSync(path, { throwIfNoEntry: false });
}

export function linkAddons(buildDirectory, addonsDirectory, dryRun) {
    const build = realpathSync(buildDirectory);
    const addons = realpathSync(addonsDirectory);
    if (!statSync(build).isDirectory() || !statSync(addons).isDirectory() || build === addons) {
        throw new Error("Specify a build folder and a different existing AddOns folder");
    }
    // Remove links into this build whose folder no longer exists, such as a plugin removed from kumi.config.ts.
    for (const entry of readdirSync(addons, { withFileTypes: true })) {
        const destination = join(addons, entry.name);
        const link = inspect(destination);
        if (!link?.isSymbolicLink() || statSync(destination, { throwIfNoEntry: false }) !== undefined) continue;
        const target = resolve(addons, readlinkSync(destination));
        if (!target.toLowerCase().startsWith(build.toLowerCase() + sep)) continue;
        if (!dryRun) unlinkSync(destination);
        console.log(`Removed stale link ${destination}`);
    }
    const plan = [];
    let found = 0;
    for (const entry of readdirSync(build, { withFileTypes: true })) {
        if (!entry.isDirectory() || !/^[A-Za-z][A-Za-z0-9_-]*$/u.test(entry.name)) continue;
        const source = join(build, entry.name);
        if (!statSync(join(source, entry.name + ".toc"), { throwIfNoEntry: false })?.isFile()) continue;
        found++;
        const destination = join(addons, entry.name);
        const installed = inspect(destination);
        if (installed) {
            if (!installed.isSymbolicLink() || realpathSync(destination) !== source) {
                throw new Error(`Existing addon ${basename(destination)} at ${addons}. Choose another AddOns directory or move it first.`);
            }
            continue;
        }
        plan.push({ source, destination });
    }
    if (plan.length === 0) {
        if (found === 0) throw new Error("No built addon folders with matching TOC files");
        console.log("The addon links already point to this build.");
        return;
    }
    const created = [];
    try {
        for (const entry of plan) {
            if (!dryRun) {
                symlinkSync(entry.source, entry.destination, process.platform === "win32" ? "junction" : "dir");
                created.push(entry);
            }
            console.log(`${entry.destination} -> ${entry.source}`);
        }
    } catch (error) {
        for (const { source, destination } of created.reverse()) {
            if (inspect(destination)?.isSymbolicLink() && realpathSync(destination) === source) unlinkSync(destination);
        }
        throw error;
    }
}
