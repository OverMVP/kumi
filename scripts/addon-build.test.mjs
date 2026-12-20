import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { linkAddonPackage } from "../builder/link-addon-package.mjs";
import { buildProject, interfaceFor, mainToc, manifestLua, pluginToc } from "./addon-build.mjs";

const project = {
    name: "Sessions",
    pluginState: "character",
    icon: "Assets/Art/Icon.tga",
    addon: {
        title: "Dungeon Sessions", notes: "Runs, bosses and loot", author: "Kumi", version: "1.0.0",
        interface: { forever: [16001, 16002] }, savedVariables: "SessionsDB", savedVariablesPerCharacter: "SessionsCharDB",
        optionalDependencies: ["BugSack"],
    },
    plugins: [
        { id: "timer", addon: "Sessions_timer", title: "Timer", notes: "Run timer", load: "startup", enabled: true },
        { id: "history", addon: "Sessions_history", title: "History", load: "demand", enabled: false },
    ],
};

test("writes the main TOC from kumi.config.ts", () => {
    const toc = mainToc(project, interfaceFor(project, "forever"), ["KumiShared.lua", "KumiAddon.lua", "Sessions.lua"]);
    assert.equal(toc, [
        "## Interface: 16001, 16002",
        "## Title: Dungeon Sessions",
        "## Notes: Runs, bosses and loot",
        "## Author: Kumi",
        "## Version: 1.0.0",
        "## IconTexture: Interface\\AddOns\\Sessions\\Assets\\Art\\Icon",
        "## SavedVariables: SessionsDB",
        "## SavedVariablesPerCharacter: SessionsCharDB",
        "## OptionalDeps: BugSack",
        "",
        "KumiShared.lua",
        "KumiAddon.lua",
        "Sessions.lua",
        "",
    ].join("\n"));
    assert.equal(interfaceFor(project, "retail"), "120107");
    assert.equal(interfaceFor({ addon: { interface: {} } }, "forever"), "16001");
    assert.equal(interfaceFor(project, "forever", "16003"), "16003");
});

test("groups each plugin under the main addon", () => {
    const timer = pluginToc(project, project.plugins[0], "16001");
    assert.match(timer, /^## Title: Dungeon Sessions: Timer$/mu);
    assert.match(timer, /^## Dependencies: Sessions$/mu);
    assert.match(timer, /^## Group: Sessions$/mu);
    assert.match(timer, /^## X-Kumi-Plugin: timer$/mu);
    assert.doesNotMatch(timer, /LoadOnDemand|DefaultState/u);
    const history = pluginToc(project, project.plugins[1], "16001");
    assert.match(history, /^## LoadOnDemand: 1$/mu);
    assert.match(history, /^## DefaultState: disabled$/mu);
    assert.match(history, /\nSessions_history\.lua\n$/u);
});

test("publishes settings and plugins in the manifest", () => {
    const lua = manifestLua(project);
    assert.match(lua, /savedVariables = "SessionsDB"/u);
    assert.match(lua, /savedVariablesPerCharacter = "SessionsCharDB"/u);
    assert.match(lua, /pluginState = "character"/u);
    assert.match(lua, /\{ id = "history", addon = "Sessions_history", title = "History", notes = "", load = "demand" \}/u);
    assert.match(lua, /if manifest\.loading ~= addon then return nil end/u);
    const single = manifestLua({ ...project, plugins: [] });
    assert.doesNotMatch(single, /KumiAddonHosts/u);
});

test("writes root CSS variables into the private addon manifest", () => {
    const lua = manifestLua({ ...project, styleVariables: new Map([
        ["--accent", "#ee5555"], ["--edge", "var(--accent)"], ["--quoted", "'a\\b'"],
    ]) });
    assert.match(lua, /\["--accent"\] = "#ee5555",/u);
    assert.match(lua, /\["--edge"\] = "var\(--accent\)",/u);
    assert.ok(lua.includes(String.raw`["--quoted"] = "'a\\b'",`));
});

test("packages native binding commands at the addon root", async t => {
    const workspace = mkdtempSync(join(tmpdir(), "kumi-bindings-"));
    t.after(() => rmSync(workspace, { recursive: true, force: true }));
    const config = { ...project, plugins: [] };
    const bindings = "<Bindings><Binding name=\"TEST_OPEN\">TestDispatch()</Binding></Bindings>\n";
    const source = join(workspace, "Bindings.xml");
    const output = join(workspace, "build", "addons", project.name, "Bindings.xml");
    const pack = args => writeFileSync(join(workspace, args[args.indexOf("--compile-output") + 1]), "-- fixture\n");

    writeFileSync(source, bindings);
    await buildProject(workspace, config, "16001", pack);
    assert.equal(readFileSync(output, "utf8"), bindings);
    rmSync(source);
    await buildProject(workspace, config, "16001", pack);
    assert.equal(existsSync(output), false);
});

test("uses the dev entry only when building in dev mode", async t => {
    const workspace = mkdtempSync(join(tmpdir(), "kumi-dev-entry-"));
    t.after(() => rmSync(workspace, { recursive: true, force: true }));
    const config = { ...project, plugins: [], devEntry: join(workspace, "src", "app", "main.dev.ts") };
    const output = join(workspace, "build", "addons", project.name, project.name + ".lua");
    const pack = args => writeFileSync(join(workspace, args[args.indexOf("--compile-output") + 1]), args[1]);

    await buildProject(workspace, config, "16001", pack, "dev");
    assert.equal(readFileSync(output, "utf8"), "src/app/main.dev.ts");
    await buildProject(workspace, config, "16001", pack);
    assert.equal(readFileSync(output, "utf8"), "src/app/main.ts");
    await assert.rejects(() => buildProject(workspace, { ...config, devEntry: undefined }, "16001", pack, "dev"), /set devEntry/u);
    assert.equal(readFileSync(output, "utf8"), "src/app/main.ts");
});

test("keeps the previous package when entry fragments disagree on a module fingerprint", async t => {
    const workspace = mkdtempSync(join(tmpdir(), "kumi-linked-"));
    t.after(() => rmSync(workspace, { recursive: true, force: true }));
    const shared = join(workspace, "KumiShared.lua");
    const main = { name: "Sessions", fragment: join(workspace, "Sessions.fragment"), lua: join(workspace, "Sessions.lua") };
    const plugin = { name: "Sessions_timer", fragment: join(workspace, "Timer.fragment"), lua: join(workspace, "Timer.lua") };
    function fragment(path, fingerprint, factory) {
        const fields = ["", "", "", '"sdk/src/elements.ts"', fingerprint, "", factory, ""];
        const packet = [Buffer.from("kumi-addon-fragments-1\n")];
        for (const field of fields) {
            const value = Buffer.from(field);
            const size = Buffer.alloc(4);
            size.writeUInt32LE(value.length);
            packet.push(size, value);
        }
        writeFileSync(path, Buffer.concat(packet));
    }

    for (const path of [shared, main.lua, plugin.lua]) writeFileSync(path, "-- previous build\n");
    fragment(main.fragment, "a".repeat(64), "function() return 1 end");
    fragment(plugin.fragment, "b".repeat(64), "function() return 2 end");
    await assert.rejects(() => linkAddonPackage([main, plugin], shared),
        /Native Kumi module mismatch for "sdk\/src\/elements\.ts" between Sessions and Sessions_timer/u);
    for (const path of [shared, main.lua, plugin.lua]) assert.equal(readFileSync(path, "utf8"), "-- previous build\n");

    fragment(plugin.fragment, "a".repeat(64), "function() return 2 end");
    await linkAddonPackage([main, plugin], shared);
    assert.equal(readFileSync(main.lua, "utf8"), "function() return 1 end");
    assert.equal(readFileSync(plugin.lua, "utf8"), "function() return 2 end");
});

test("linked plugins reuse host slots but keep their own startup and UI context", async t => {
    const workspace = mkdtempSync(join(tmpdir(), "kumi-slots-"));
    t.after(() => rmSync(workspace, { recursive: true, force: true }));
    const header = 'local nativeBuild = "test"\n';
    const hash = "a".repeat(64);
    function entry(name, lazyModule) {
        const fragment = join(workspace, name + ".fragment");
        const fields = [header, header, "", '"shared"', JSON.stringify(hash),
            'nativeContext.addonUi = ui\nmodules[1] = cachedNativeModule("shared", "' + hash
                + '")\nif modules[1] == nil then\n    modules[1] = initializeNativeModule("shared", "' + hash + '", ',
            "function() return {} end", ", nil, nativeContext)\nend\n", JSON.stringify(name), JSON.stringify(hash), "", name + "()", ""];
        const bytes = [Buffer.from("kumi-addon-fragments-1\n")];
        for (const field of fields) {
            const size = Buffer.alloc(4);
            size.writeUInt32LE(Buffer.byteLength(field));
            bytes.push(size, Buffer.from(field));
        }
        writeFileSync(fragment, Buffer.concat(bytes));
        return { fragment, lua: join(workspace, name + ".lua"), lazyModule };
    }
    const host = entry("host"), plugin = entry("plugin", "plugin");
    const shared = join(workspace, "KumiShared.lua");
    await linkAddonPackage([host, plugin], shared, false, "test");
    assert.match(readFileSync(host.lua, "utf8"), /nativeRegistry.coreModules = modules\nhost\(\)/);
    const code = readFileSync(plugin.lua, "utf8");
    assert.match(code, /nativeContext.addonUi = ui\nmodules\[1\] = core\[1\]\nplugin\(\)/);
    assert.doesNotMatch(code, /cachedNativeModule/);
    await linkAddonPackage([host, plugin], shared, true, "test");
});
