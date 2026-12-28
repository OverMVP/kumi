import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const sdk = fileURLToPath(new URL("../", import.meta.url));

// Deliberately opt in. Standard projects own src, Assets and the generated trees.
// External source roots, local forks of other dependencies and environment-driven
// configuration must build without this cache.
export function fingerprint(root, names, seed) {
    const hash = createHash("sha256").update(seed);
    function visit(path) {
        const file = join(root, path);
        if (!existsSync(file)) return;
        const stat = lstatSync(file);
        if (stat.isSymbolicLink()) throw new Error("Untracked link " + path);
        if (stat.isDirectory()) {
            for (const name of readdirSync(file).sort()) visit(join(path, name));
        } else if (stat.isFile()) {
            const data = readFileSync(file);
            hash.update(JSON.stringify([path, data.length])).update(data);
        }
    }
    for (const name of names) visit(name);
    return hash.digest("hex");
}

export function projectCache(workspace, project, mode, target, toc) {
    if (process.env.KUMI_BUILD_CACHE !== "1" || process.env.KUMI_JSX_REPORT) return;
    const state = join(workspace, "build", "kumi", "verified-build.json");
    const roots = ["src", "Assets", "Bindings.xml", "build/types", "build/styles", "build/style-types", "build/routes",
        "build/kumi/plugins", "build/kumi/plugins.d.ts", "tsconfig.json", "kumi.config.ts", "package.json",
        "package-lock.json", "pnpm-lock.yaml", "node_modules/typescript/package.json"];
    const packageFiles = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).files;
    const seed = JSON.stringify([process.version, workspace, target, mode, toc, project.name, project.plugins, project.addon, project.textureCompression]);
    const outputs = ["build/addons", "build/kumi/outputs.json"];
    try {
        const version = fingerprint(sdk, ["package.json", ...packageFiles.filter(file => file !== "builder"),
            "builder/src", "builder/Cargo.toml", "builder/Cargo.lock",
            ...readdirSync(join(sdk, "builder")).filter(file => file.endsWith(".mjs")).map(file => "builder/" + file)], seed);
        const inputs = fingerprint(workspace, roots, version);
        const previous = existsSync(state) && JSON.parse(readFileSync(state, "utf8"));
        if (previous?.inputs === inputs && previous.outputs === fingerprint(workspace, outputs, inputs)) return { hit: true };
        return { hit: false, save() {
            if (inputs === fingerprint(workspace, roots, version)) {
                writeFileSync(state, JSON.stringify({ inputs, outputs: fingerprint(workspace, outputs, inputs) }));
            }
        } };
    } catch (problem) {
        console.warn("Kumi cache bypassed:", problem.message);
    }
}
