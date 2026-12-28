// Build a Kumi addon and its plugins from kumi.config.ts.
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { linkAddonPackage } from "../builder/link-addon-package.mjs";
import { writeGeneratedText } from "../builder/generated-output.mjs";

const sdkPackage = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).name;
const ADDON_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,62}$/u;
const PLUGIN_ID = /^[a-z][a-z0-9-]{0,30}$/u;
const GLOBAL_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;
const DEFAULT_INTERFACE = { retail: 120107, forever: 16001 };
const MANIFEST = "KumiAddon.lua";
const SHARED = "KumiShared.lua";
const LINK_STAMP = "kumi-cli-link";
const quote = JSON.stringify;
const luaString = text => '"' + text.replace(/["\\\x00-\x1f\x7f]/gu, char =>
    char === '"' || char === "\\" ? "\\" + char : "\\" + String(char.charCodeAt(0)).padStart(3, "0")) + '"';

function inside(base, path) {
    const child = relative(base, path);
    return child !== "" && !isAbsolute(child) && child !== ".." && !child.startsWith("../") && !child.startsWith("..\\");
}

function problem(message) {
    return new Error("kumi.config.ts: " + message);
}

function text(value, field, required = false) {
    if (value === undefined && !required) return undefined;
    if (typeof value !== "string" || value.trim() === "" || /[\r\n]/u.test(value)) throw problem(field + " must be one line of text");
    return value.trim();
}

function sourceFile(workspace, src, value, field) {
    if (typeof value !== "string") throw problem(field + " must name a TypeScript file");
    const requested = resolve(workspace, value);
    if (!/\.(ts|tsx)$/u.test(requested) || requested.endsWith(".d.ts") || !existsSync(requested)) {
        throw problem(field + " must be an existing TypeScript file: " + value);
    }
    const file = realpathSync(requested);
    if (!inside(src, file) || !lstatSync(file).isFile()) throw problem(field + " must be inside src");
    return file;
}

function interfaces(value, field) {
    const list = Array.isArray(value) ? value : [value];
    if (!list.length || !list.every(number => Number.isSafeInteger(number) && number > 0)) {
        throw problem(field + " must be a positive interface number or a list of them");
    }
    return list.join(", ");
}

// Find the exported @Module classes of a plugin file without running it.
function moduleExports(workspace, file) {
    const ts = createRequire(join(workspace, "package.json"))("typescript");
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2020, true);
    const names = [];
    for (const statement of source.statements) {
        if (!ts.isClassDeclaration(statement) || !statement.name) continue;
        const exported = ts.getModifiers(statement)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword);
        const decorated = ts.getDecorators(statement)?.some(decorator => {
            const call = decorator.expression;
            return ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === "Module";
        });
        if (exported && decorated) names.push(statement.name.text);
    }
    return names;
}

/** Read and validate kumi.config.ts. */
export async function readProject(workspace) {
    const path = join(workspace, "kumi.config.ts");
    if (!existsSync(path)) throw new Error("Add kumi.config.ts to the project root. Run kumi init to see an example.");
    const { default: config } = await import(pathToFileURL(path).href + "?t=" + Date.now());
    if (config === null || typeof config !== "object") throw problem("export the config object as default");
    const addon = config.addon;
    if (addon === null || typeof addon !== "object") throw problem("add an addon section");
    const name = text(addon.name, "addon.name", true);
    if (!ADDON_NAME.test(name)) throw problem("addon.name must start with a letter and use letters, digits, _ or -");
    for (const field of ["savedVariables", "savedVariablesPerCharacter"]) {
        if (addon[field] !== undefined && (typeof addon[field] !== "string" || !GLOBAL_NAME.test(addon[field]))) {
            throw problem("addon." + field + " must be a Lua global name such as " + name.replace(/[^A-Za-z0-9_]/gu, "") + "DB");
        }
    }
    if (addon.optionalDependencies !== undefined && (!Array.isArray(addon.optionalDependencies)
        || !addon.optionalDependencies.every(item => typeof item === "string" && ADDON_NAME.test(item)))) {
        throw problem("addon.optionalDependencies must list addon folder names");
    }
    const icon = text(addon.icon, "addon.icon");
    if (icon !== undefined && (!existsSync(join(workspace, icon)) || icon.includes(".."))) {
        throw problem("addon.icon must name a texture inside the project, such as Assets/Art/Icon.tga");
    }
    const textureCompression = config.textureCompression ?? [];
    if (!Array.isArray(textureCompression) || textureCompression.some(pattern => typeof pattern !== "string" || !pattern.trim())) {
        throw problem("textureCompression must be an array of non-empty glob patterns");
    }
    const pluginState = config.pluginState ?? "account";
    if (pluginState !== "account" && pluginState !== "character") throw problem('pluginState must be "account" or "character"');

    const entries = config.plugins ?? {};
    if (entries === null || typeof entries !== "object" || Array.isArray(entries)) throw problem("plugins must map plugin IDs to plugins");
    const src = realpathSync(join(workspace, "src"));
    const devEntry = config.devEntry === undefined ? undefined : sourceFile(workspace, src, config.devEntry, "devEntry");
    const plugins = Object.keys(entries).sort().map(id => {
        const field = "plugins." + id;
        if (!PLUGIN_ID.test(id)) throw problem(field + ": use lowercase letters, digits and dashes for a plugin ID");
        const entry = entries[id];
        if (entry === null || typeof entry !== "object") throw problem(field + " must be an object");
        const file = sourceFile(workspace, src, entry.module, field + ".module");
        const exported = moduleExports(workspace, file);
        let symbol = entry.export;
        if (symbol !== undefined) {
            if (!exported.includes(symbol)) throw problem(field + ".export: " + entry.module + " has no exported @Module class " + symbol);
        } else if (exported.length === 1) {
            symbol = exported[0];
        } else {
            throw problem(field + ".module: " + entry.module + (exported.length
                ? " exports several @Module classes. Name one with export: " + exported.join(" or ")
                : " must export a class decorated with @Module"));
        }
        const load = entry.load ?? "startup";
        if (load !== "startup" && load !== "demand") throw problem(field + '.load must be "startup" or "demand"');
        if (entry.enabled !== undefined && typeof entry.enabled !== "boolean") throw problem(field + ".enabled must be true or false");
        const moduleKey = "addon/" + relative(workspace, file).replaceAll("\\", "/");
        return {
            id, file, export: symbol, load, enabled: entry.enabled !== false,
            title: text(entry.title, field + ".title", true), notes: text(entry.notes, field + ".notes"),
            addon: name + "_" + id, moduleKey, folderKey: moduleKey.slice(0, moduleKey.lastIndexOf("/") + 1),
        };
    });
    for (const plugin of plugins) {
        for (const other of plugins) {
            if (other !== plugin && plugin.folderKey.startsWith(other.folderKey)) {
                throw problem("plugins." + plugin.id + " sits inside the folder of plugin " + other.id + ". Give each plugin its own folder.");
            }
        }
    }
    return {
        name, pluginState, plugins, icon, devEntry, textureCompression,
        addon: {
            title: text(addon.title, "addon.title", true), notes: text(addon.notes, "addon.notes"),
            author: text(addon.author, "addon.author"), version: text(addon.version, "addon.version"),
            interface: addon.interface ?? {}, savedVariables: addon.savedVariables,
            savedVariablesPerCharacter: addon.savedVariablesPerCharacter, optionalDependencies: addon.optionalDependencies ?? [],
        },
    };
}

export function interfaceFor(project, target, toc) {
    if (toc !== undefined) return toc;
    const configured = project.addon.interface[target];
    return configured === undefined ? String(DEFAULT_INTERFACE[target]) : interfaces(configured, "addon.interface." + target);
}

function iconPath(project) {
    return project.icon === undefined ? undefined
        : "Interface\\AddOns\\" + project.name + "\\" + project.icon.replace(/\.(tga|blp|png)$/iu, "").replaceAll("/", "\\");
}

/** The main addon's TOC. */
export function mainToc(project, interfaceVersion, files) {
    const { addon } = project;
    const lines = ["## Interface: " + interfaceVersion, "## Title: " + addon.title];
    if (addon.notes) lines.push("## Notes: " + addon.notes);
    if (addon.author) lines.push("## Author: " + addon.author);
    if (addon.version) lines.push("## Version: " + addon.version);
    const icon = iconPath(project);
    if (icon) lines.push("## IconTexture: " + icon);
    if (addon.savedVariables) lines.push("## SavedVariables: " + addon.savedVariables);
    if (addon.savedVariablesPerCharacter) lines.push("## SavedVariablesPerCharacter: " + addon.savedVariablesPerCharacter);
    if (addon.optionalDependencies.length) lines.push("## OptionalDeps: " + addon.optionalDependencies.join(", "));
    return [...lines, "", ...files, ""].join("\n");
}

/** A plugin's TOC: a dependency of the main addon, grouped under it in the addon list. */
export function pluginToc(project, plugin, interfaceVersion) {
    const { addon } = project;
    const lines = ["## Interface: " + interfaceVersion, "## Title: " + addon.title + ": " + plugin.title];
    if (plugin.notes) lines.push("## Notes: " + plugin.notes);
    if (addon.author) lines.push("## Author: " + addon.author);
    if (addon.version) lines.push("## Version: " + addon.version);
    const icon = iconPath(project);
    if (icon) lines.push("## IconTexture: " + icon);
    lines.push("## Dependencies: " + project.name, "## Group: " + project.name, "## X-Kumi-Plugin: " + plugin.id);
    if (plugin.load === "demand") lines.push("## LoadOnDemand: 1");
    if (!plugin.enabled) lines.push("## DefaultState: disabled");
    return [...lines, "", plugin.addon + ".lua", ""].join("\n");
}

/** Lua that publishes the addon's settings and plugin list to its own runtime. */
export function manifestLua(project) {
    const plugins = project.plugins.map(plugin => "    { id = " + quote(plugin.id) + ", addon = " + quote(plugin.addon)
        + ", title = " + quote(plugin.title) + ", notes = " + quote(plugin.notes ?? "") + ", load = " + quote(plugin.load) + " },");
    const optional = (field, value) => value === undefined ? [] : ["    " + field + " = " + quote(value) + ","];
    const variables = project.styleVariables?.size ? [
        "    styleVariables = {",
        ...Array.from(project.styleVariables, ([name, value]) => `        [${luaString(name)}] = ${luaString(value)},`),
        "    },",
    ] : [];
    return [
        "-- Generated by kumi build.",
        "local name, owner = ...",
        "if name ~= " + quote(project.name) + " or type(owner) ~= 'table' then error('Load " + project.name + " as its own addon', 0) end",
        "if rawget(owner, 'KumiAddon') ~= nil then error('Duplicate Kumi manifest for ' .. name, 0) end",
        "local plugins = {",
        ...plugins,
        "}",
        "local manifest = {",
        "    name = name,",
        ...optional("savedVariables", project.addon.savedVariables),
        ...optional("savedVariablesPerCharacter", project.addon.savedVariablesPerCharacter),
        ...variables,
        "    pluginState = " + quote(project.pluginState) + ",",
        "    plugins = plugins,",
        "    registered = {},",
        "    failures = {},",
        "    started = false,",
        "}",
        "rawset(owner, 'KumiAddon', manifest)",
        ...(project.plugins.length === 0 ? [] : [
            "local hosts = rawget(_G, 'KumiAddonHosts')",
            "if hosts == nil then hosts = {}; rawset(_G, 'KumiAddonHosts', hosts) end",
            "if type(hosts) ~= 'table' or hosts[name] ~= nil then error('Kumi addon collision for ' .. name, 0) end",
            "local declared = {}",
            "for _, plugin in ipairs(plugins) do declared[plugin.addon] = plugin end",
            "-- A plugin receives the addon table only while WoW loads it: at startup, or inside load() for a demand plugin.",
            "hosts[name] = function(addon)",
            "    local plugin = declared[addon]",
            "    if plugin == nil then return nil end",
            "    if plugin.load == 'demand' then",
            "        if manifest.loading ~= addon then return nil end",
            "    elseif manifest.started then",
            "        return nil",
            "    end",
            "    return owner",
            "end",
        ]),
        "",
    ].join("\n");
}

function wrapPlugin(project, plugin, body) {
    const owner = quote(project.name);
    return [
        "-- Generated by kumi build. Plugin " + plugin.id + " of " + project.name + ".",
        "local name = ...",
        "local hosts = rawget(_G, 'KumiAddonHosts')",
        "local host = type(hosts) == 'table' and hosts[" + owner + "] or nil",
        "local owner = type(host) == 'function' and host(name) or nil",
        "if name ~= " + quote(plugin.addon) + " or type(owner) ~= 'table' then",
        "    error(" + quote(plugin.addon + " is a plugin of " + project.name + ". Enable " + project.name + " and reload the UI.") + ", 0)",
        "end",
        "local manifest = rawget(owner, 'KumiAddon')",
        "local function initialize(...)",
        body,
        "end",
        "local ok, failure = pcall(initialize, " + owner + ", owner)",
        "if not ok then",
        "    manifest.failures[" + quote(plugin.id) + "] = tostring(failure)",
        "    error(failure, 0)",
        "end",
        "",
    ].join("\n");
}

function inventoryFile(workspace) {
    return join(workspace, "build", "kumi", "outputs.json");
}

function previousOutputs(workspace, name) {
    const path = inventoryFile(workspace);
    if (!existsSync(path)) return [];
    const outputs = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(outputs) || outputs.some(folder => typeof folder !== "string" || !ADDON_NAME.test(folder)
        || !(folder === name || folder.startsWith(name + "_")))) {
        return [];
    }
    return outputs;
}

/** Generate the typed plugin map and the TypeScript entry of each plugin. */
export async function writePluginSources(workspace, project) {
    const generated = join(workspace, "build", "kumi");
    const entries = join(generated, "plugins");
    mkdirSync(entries, { recursive: true });
    const keep = new Set();
    for (const plugin of project.plugins) {
        const entry = join(entries, plugin.id + ".ts");
        let specifier = relative(entries, plugin.file).replaceAll("\\", "/").replace(/\.(ts|tsx)$/u, "");
        if (!specifier.startsWith(".")) specifier = "./" + specifier;
        await writeGeneratedText(entry, [
            "// Generated by kumi build.",
            "import { " + plugin.export + " as Module } from " + quote(specifier) + ";",
            "import { registerPlugin } from " + quote(sdkPackage + "/wow/plugins") + ";",
            "registerPlugin(" + quote(plugin.id) + ", Module);",
            "",
        ].join("\n"));
        keep.add(plugin.id + ".ts");
    }
    for (const file of readdirSync(entries)) if (!keep.has(file)) rmSync(join(entries, file), { force: true });
    const imports = project.plugins.map(plugin => {
        let specifier = relative(generated, plugin.file).replaceAll("\\", "/").replace(/\.(ts|tsx)$/u, "");
        if (!specifier.startsWith(".")) specifier = "./" + specifier;
        return "    " + quote(plugin.id) + ": typeof import(" + quote(specifier) + ")." + plugin.export + ";";
    });
    await writeGeneratedText(join(generated, "plugins.d.ts"), [
        "// Generated by kumi check and kumi build: the plugins declared in kumi.config.ts.",
        "import type {} from \"@kumi/wow\";",
        "declare module \"@kumi/wow\" {",
        "    interface KumiPlugins {",
        ...imports,
        "    }",
        "}",
        "",
    ].join("\n"));
}

/** Build every addon folder in a staging area, then swap them into build/addons. */
export async function buildProject(workspace, project, interfaceVersion, pack, mode = "release") {
    if (mode === "dev" && project.devEntry === undefined) throw problem("set devEntry to build in dev mode");
    const entry = mode === "dev" ? relative(workspace, project.devEntry).replaceAll("\\", "/") : "src/app/main.ts";
    const output = join(workspace, "build", "addons");
    const generated = join(workspace, "build", "kumi");
    mkdirSync(output, { recursive: true });
    mkdirSync(generated, { recursive: true });
    await writePluginSources(workspace, project);
    const stage = mkdtempSync(join(generated, "stage-"));
    try {
        const main = join(stage, project.name);
        mkdirSync(main);
        const mainLua = project.name + ".lua";
        await writeGeneratedText(join(main, MANIFEST), manifestLua(project));
        const assetsDir = relative(workspace, main);
        if (project.plugins.length === 0) {
            pack(["compile", entry, "--tsconfig", "tsconfig.json", "--addon-entry",
                "--addon-assets-dir", assetsDir, "--compile-output", relative(workspace, join(main, mainLua))]);
            await writeGeneratedText(join(main, project.name + ".toc"), mainToc(project, interfaceVersion, [MANIFEST, mainLua]));
        } else {
            const common = ["--tsconfig", "tsconfig.json", "--addon-entry", "--addon-link", LINK_STAMP,
                "--addon-fragments", "--addon-assets-dir", assetsDir];
            const chunks = [];
            const command = [];
            const compile = (entry, chunk, lua, plugin) => {
                const fragment = join(stage, chunk + ".fragment");
                if (!plugin) command.push("compile", entry, ...common, "--compile-output", relative(workspace, fragment));
                else command.push("--addon-chunk", entry, relative(workspace, fragment));
                chunks.push({ fragment, lua, name: chunk, lazyModule: plugin?.moduleKey, ownedFolder: plugin?.folderKey, pluginId: plugin?.id });
            };
            compile(entry, project.name, join(main, mainLua));
            for (const plugin of project.plugins) {
                const folder = join(stage, plugin.addon);
                mkdirSync(folder);
                compile(relative(workspace, join(generated, "plugins", plugin.id + ".ts")), plugin.addon,
                    join(folder, plugin.addon + ".lua"), plugin);
                await writeGeneratedText(join(folder, plugin.addon + ".toc"), pluginToc(project, plugin, interfaceVersion));
            }
            pack(command);
            const linkStart = performance.now();
            await linkAddonPackage(chunks, join(main, SHARED), false, LINK_STAMP);
            if (process.env.KUMI_BUILD_TIMING) console.log("Kumi link " + Math.round(performance.now() - linkStart) + " ms");
            for (const plugin of project.plugins) {
                const lua = join(stage, plugin.addon, plugin.addon + ".lua");
                await writeGeneratedText(lua, wrapPlugin(project, plugin, readFileSync(lua, "utf8")));
            }
            for (const chunk of chunks) rmSync(chunk.fragment, { force: true });
            await writeGeneratedText(join(main, project.name + ".toc"), mainToc(project, interfaceVersion, [SHARED, MANIFEST, mainLua]));
        }
        const assetStart = performance.now();
        const assets = join(workspace, "Assets");
        if (existsSync(assets)) cpSync(assets, join(main, "Assets"), { recursive: true });
        const bindings = join(workspace, "Bindings.xml");
        if (existsSync(bindings)) cpSync(bindings, join(main, "Bindings.xml"));
        for (const [path, data] of project.styleImageAssets ?? []) {
            const destination = join(main, path);
            mkdirSync(dirname(destination), { recursive: true });
            writeFileSync(destination, data);
        }

        if (process.env.KUMI_BUILD_TIMING) console.log("Kumi assets " + Math.round(performance.now() - assetStart) + " ms");
        // Replace whole folders so files from an older build cannot linger, then drop folders of removed plugins.
        const folders = [project.name, ...project.plugins.map(plugin => plugin.addon)];
        const previous = previousOutputs(workspace, project.name);
        const backup = mkdtempSync(join(generated, "previous-"));
        const saved = [], installed = [];
        try {
            for (const folder of new Set([...folders, ...previous])) {
                if (!existsSync(join(output, folder))) continue;
                renameSync(join(output, folder), join(backup, folder));
                saved.push(folder);
            }
            for (const folder of folders) {
                renameSync(join(stage, folder), join(output, folder));
                installed.push(folder);
            }
            await writeGeneratedText(inventoryFile(workspace), JSON.stringify(folders) + "\n");
        } catch (error) {
            for (const folder of installed.reverse()) renameSync(join(output, folder), join(stage, folder));
            for (const folder of saved) renameSync(join(backup, folder), join(output, folder));
            throw error;
        }
        rmSync(backup, { recursive: true, force: true });
        for (const folder of folders) console.log("Addon available at " + join("build", "addons", folder));
        return folders;
    } finally {
        rmSync(stage, { recursive: true, force: true });
    }
}
