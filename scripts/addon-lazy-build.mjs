import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, rmSync, unlinkSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { linkAddonPackage } from "../builder/link-addon-package.mjs";
import { writeGeneratedText } from "../builder/generated-output.mjs";

const sdkPackage = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).name;
const idPattern = /^[a-z][a-z0-9-]*$/u;
const buildStamp = "kumi-cli-lazy";
const shared = "KumiShared.lua";
const manifest = "KumiLazy.lua";

function inside(base, path) {
    const child = relative(base, path);
    return child !== "" && !isAbsolute(child) && child !== ".." && !child.startsWith("../") && !child.startsWith("..\\");
}

export async function readLazyModules(workspace, name) {
    const path = join(workspace, "kumi.config.ts");
    if (!existsSync(path)) return [];
    const { default: config } = await import(pathToFileURL(path).href);
    const entries = config?.build?.lazyModules;
    if (entries === undefined) return [];
    if (entries === null || typeof entries !== "object" || Array.isArray(entries)) throw new Error("build.lazyModules must be a record");
    return Object.keys(entries).sort().map(id => {
        if (!idPattern.test(id)) throw new Error("Invalid lazy module id " + id);
        const entry = entries[id];
        if (typeof entry?.module !== "string" || typeof entry.export !== "string" || !/^[A-Za-z_$][\w$]*$/u.test(entry.export)) {
            throw new Error("Lazy module " + id + " needs a TypeScript module path and a named export");
        }
        const src = resolve(workspace, "src");
        const requested = resolve(workspace, entry.module);
        if (!inside(src, requested) || !/\.(ts|tsx)$/u.test(requested) || requested.endsWith(".d.ts") || !existsSync(requested)) {
            throw new Error("Lazy module " + id + " must point to a TypeScript file under src");
        }
        const file = realpathSync(requested);
        if (!inside(realpathSync(src), file) || !lstatSync(file).isFile()) throw new Error("Invalid file for lazy module " + id);
        return { id, file, export: entry.export, addon: name + "_" + id };
    });
}

function ownershipFile(workspace, name) {
    return join(workspace, "build", "lazy-modules", name + ".json");
}

function previousOutputs(workspace, name) {
    const path = ownershipFile(workspace, name);
    if (!existsSync(path)) return [];
    const outputs = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(outputs) || outputs.some(addon => typeof addon !== "string"
        || !addon.startsWith(name + "_") || !idPattern.test(addon.slice(name.length + 1)))) {
        throw new Error("Invalid generated lazy-module output inventory");
    }
    return outputs;
}

export async function cleanLazyOutputs(workspace, name, keep = []) {
    const previous = previousOutputs(workspace, name);
    const addons = join(workspace, "build", "addons");
    for (const addon of previous) {
        if (keep.includes(addon)) continue;
        const entry = join(workspace, "build", "lazy-modules", addon.slice(name.length + 1) + ".ts");
        if (lstatSync(entry, { throwIfNoEntry: false })?.isFile()) unlinkSync(entry);
        const folder = join(addons, addon);
        if (!lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) continue;
        for (const file of [addon + ".toc", addon + ".lua"]) {
            const path = join(folder, file);
            if (lstatSync(path, { throwIfNoEntry: false })?.isFile()) unlinkSync(path);
        }
        try { rmdirSync(folder); } catch (error) {
            if (error.code !== "ENOTEMPTY" && error.code !== "EEXIST") throw error;
        }
    }
    if (!keep.length) {
        if (!previous.length) return;
        for (const file of [shared, manifest]) {
            const path = join(addons, name, file);
            if (lstatSync(path, { throwIfNoEntry: false })?.isFile()) unlinkSync(path);
        }
        unlinkSync(ownershipFile(workspace, name));
        return;
    }
    await writeGeneratedText(ownershipFile(workspace, name), JSON.stringify(keep) + "\n");
}

function bootstrap(name, entries) {
    const quote = JSON.stringify;
    const records = entries.map(({ id, addon }) => "    [" + quote(id) + "] = { addon = " + quote(addon) + " },").join("\n");
    return [
        "local name, owner = ...",
        "if name ~= " + quote(name) + " or type(owner) ~= 'table' then error('Invalid Kumi LoadOnDemand owner', 0) end",
        "local registry = rawget(_G, 'KumiLazyAddons')",
        "if registry == nil then registry = {}; rawset(_G, 'KumiLazyAddons', registry) end",
        "if type(registry) ~= 'table' or (registry[name] ~= nil and registry[name] ~= owner) then",
        "    error('Kumi LoadOnDemand owner collision for ' .. name, 0)",
        "end",
        "registry[name] = owner",
        "rawset(owner, 'KumiLazyModules', {",
        records,
        "})",
        "",
    ].join("\n");
}

function wrapEntry(name, addon, body) {
    return [
        "local name = ...",
        "local owners = rawget(_G, 'KumiLazyAddons')",
        "local owner = type(owners) == 'table' and owners[" + JSON.stringify(name) + "]",
        "if name ~= " + JSON.stringify(addon) + " or type(owner) ~= 'table' then",
        "    error('Load " + name + " before ' .. tostring(name), 0)",
        "end",
        "local function initialize(...)",
        body,
        "end",
        "initialize(" + JSON.stringify(name) + ", owner)",
        "",
    ].join("\n");
}

export async function buildLazyAddons(workspace, name, toc, interfaceVersion, entries, pack) {
    const output = join("build", "addons");
    const previous = previousOutputs(workspace, name);
    const main = join(workspace, output, name);
    const lines = toc.split(/\r?\n/u);
    const mainFile = name + ".lua";
    if (lines.filter(line => line.trim() === mainFile).length !== 1
        || lines.some(line => [manifest, shared].includes(line.trim()))) {
        throw new Error("The TOC must list " + mainFile + " once and leave " + manifest + " and " + shared + " to Kumi");
    }
    if (!previous.length && [manifest, shared].some(file => existsSync(join(main, file)))) {
        throw new Error("Existing files in " + main + " conflict with Kumi's generated lazy-module files");
    }
    for (const { addon } of entries) {
        const path = lstatSync(join(workspace, output, addon), { throwIfNoEntry: false });
        if (path && (!path.isDirectory() || !previous.includes(addon))) {
            throw new Error("Existing addon folder " + addon + " conflicts with a generated lazy module");
        }
    }

    const generated = join(workspace, "build", "lazy-modules");
    mkdirSync(generated, { recursive: true });
    const stage = mkdtempSync(join(generated, "stage-"));
    try {
        const host = join(stage, name);
        mkdirSync(host);
        const common = ["--tsconfig", "tsconfig.json", "--addon-entry", "--addon-link", buildStamp,
            "--addon-fragments", "--addon-assets-dir", relative(workspace, host)];
        const chunks = [];
        function compile(entry, addon, lua, lazyModule) {
            const fragment = join(stage, addon + ".fragment");
            pack(["compile", entry, ...common, "--compile-output", relative(workspace, fragment)]);
            chunks.push({ fragment, lua, lazyModule });
        }
        compile("src/app/main.ts", name, join(host, mainFile));
        for (const item of entries) {
            const entry = join(generated, item.id + ".ts");
            let specifier = relative(generated, item.file).replaceAll("\\", "/").replace(/\.(ts|tsx)$/u, "");
            if (!specifier.startsWith(".")) specifier = "./" + specifier;
            const source = [
                "import { " + item.export + " as Module } from " + JSON.stringify(specifier) + ";",
                "import { registerLazyModule } from " + JSON.stringify(sdkPackage + "/wow/lazy-modules") + ";",
                "registerLazyModule(" + JSON.stringify(item.id) + ", Module);",
                "",
            ].join("\n");
            await writeGeneratedText(entry, source);
            const folder = join(stage, item.addon);
            mkdirSync(folder);
            const lua = item.addon + ".lua";
            compile(relative(workspace, entry), item.addon, join(folder, lua),
                "addon/" + relative(workspace, item.file).replaceAll("\\", "/"));
            await writeGeneratedText(join(folder, item.addon + ".toc"), [
                "## Interface: " + interfaceVersion,
                "## Title: " + item.addon,
                "## LoadOnDemand: 1",
                "## Dependencies: " + name,
                "",
                lua,
                "",
            ].join("\n"));
        }
        await linkAddonPackage(chunks, join(host, shared), false, buildStamp);
        for (const { addon } of entries) {
            const lua = join(stage, addon, addon + ".lua");
            await writeGeneratedText(lua, wrapEntry(name, addon, readFileSync(lua, "utf8")));
        }
        await writeGeneratedText(join(host, manifest), bootstrap(name, entries));
        await writeGeneratedText(join(host, name + ".toc"), lines.flatMap(line =>
            line.trim() === mainFile ? [shared, manifest, line] : [line]).join("\n"));
        const assets = join(workspace, "Assets");
        if (existsSync(assets)) cpSync(assets, join(host, "Assets"), { recursive: true });
        for (const addon of [name, ...entries.map(entry => entry.addon)]) {
            cpSync(join(stage, addon), join(workspace, output, addon), { recursive: true });
        }
        await cleanLazyOutputs(workspace, name, entries.map(entry => entry.addon));
        for (const { addon } of entries) console.log("LoadOnDemand addon available at " + join(output, addon));
    } finally {
        rmSync(stage, { recursive: true, force: true });
    }
}
