// Check the starter end to end: pack the SDK, create a project from the archive, check, build and run it under the WoW mock.
// Usage: npm run check:starter -- [--target forever|retail] [--offline] [--keep] [--readme] [--course 1..9|all]
import { applyGuideDiff, buildCourse } from "./course.mjs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { findLupa } from "./lupa.mjs";

const python = findLupa();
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

const { values } = parseArgs({ args: process.argv.slice(2), options: {
    course: { type: "string" }, target: { type: "string", default: "forever" }, readme: { type: "boolean" }, offline: { type: "boolean" }, keep: { type: "boolean" },
} });
const install = ["install", "--no-audit", "--no-fund", ...(values.offline ? ["--offline"] : [])];

// Compare the setup guides with a real init, then check the documented edit and standalone examples.
function checkFirstRun() {
    const guide = name => readFileSync(join(root, "docs", name + ".md"), "utf8").replaceAll("\r", "");
    const source = file => readFileSync(join(project, file), "utf8").replaceAll("\r", "");
    const snippet = name => guide(name).split("```ts\n")[1].split("```")[0];
    assert.equal(snippet("configuration").replaceAll("MyAddon", "KumiCheck"), source("kumi.config.ts"));
    assert.equal(snippet("project-structure"), source("src/app/main.ts"));
    const service = "src/modules/greeting/services/greeting.service.ts";
    const edit = snippet("getting-started");
    const original = edit.replace('"Hey there"', '"Hi"');
    assert.equal(source(service).split(original).length, 2, "Expected the starter's OPENERS declaration");
    writeFileSync(join(project, service), source(service).replace(original, edit));

    for (const name of ["best-practices", "reactivity-and-hooks"]) {
        const files = [...guide(name).matchAll(/^\*\*`(src\/[\w/]+\.tsx?)`\*\*\n\n```tsx?\n([^]*?)^```/gm)];
        assert.equal(files.length, 5, "Expected five standalone examples in " + name);
        for (const [, file, code] of files) {
            const path = join(project, file);
            mkdirSync(dirname(path), { recursive: true });
            writeFileSync(path, code, { flag: "wx" });
        }
    }
    const chapters = {
        "modules-and-services": ["ts", "tsx"],
        stores: ["ts", "diff", "diff", "tsx", "diff", "diff"],
        forms: ["ts", "css", "tsx", "diff", "diff"],
        styling: ["css", "tsx"],
        animation: ["ts", "diff", "diff", "diff"],
        search: ["ts", "css", "tsx", "diff", "diff", "diff", "diff", "diff", "diff", "diff", "diff"],
        components: ["css", "tsx", "diff", "diff", "diff", "css", "tsx", "tsx", "css", "tsx"],
    };
    for (const [name, kinds] of Object.entries(chapters)) {
        // The optional target badge belongs to the README walkthrough below.
        const end = name === "styling" ? "## Anchoring a HUD" : name === "modules-and-services" ? "## A module" : undefined;
        const chapter = end === undefined ? guide(name) : guide(name).split(end + "\n")[0];
        const blocks = [...chapter.matchAll(/^\*\*`(src\/(?:\w+\/)+\w+(?:\.\w+)+)`\*\*\n\n```(ts|tsx|css|diff)\n([^]*?)^```/gm)];
        assert.deepEqual(blocks.map(block => block[2]), kinds, "Check the file labels in " + name);
        for (const [, file, kind, code] of blocks) {
            const path = join(project, file);
            if (kind === "diff") {
                applyGuideDiff(path, code);
                continue;
            }
            if (kind === "ts" && name !== "search" && name !== "modules-and-services") {
                const example = join(root, "examples", file.split("/").at(-1));
                assert.equal(code, readFileSync(example, "utf8").replaceAll("\r", ""), "Keep the Lua-tested example in sync");
            }
            const replaceCounter = name === "components" && file === "src/modules/greeting/ui/AttemptCounter.tsx";
            if (replaceCounter) assert.ok(source(file).includes("counter.increment()"), "Expected the original counter");
            const replaceSettings = name === "styling" && file === "src/modules/greeting/widgets/GreetingSettings.tsx";
            if (replaceSettings) assert.ok(source(file).includes("greeting.updateSettings"), "Expected the starter settings form");
            writeFileSync(path, code, { flag: replaceCounter || replaceSettings ? "w" : "wx" });
        }
    }
    const bindings = guide("reactivity-and-hooks").split("```xml\n")[1].split("```")[0];
    writeFileSync(join(project, "Bindings.xml"), bindings, { flag: "wx" });
    const commands = "src/app/commands.store.ts";
    writeFileSync(join(project, commands), 'import { useSettingsShortcut } from "./useSettingsShortcut";\n'
        + source(commands).replace("    const window = useWindow();", "    useSettingsShortcut();\n    const window = useWindow();"));
    const home = "src/modules/greeting/widgets/GreetingOverview.tsx";
    writeFileSync(join(project, home), 'import { WaveButton } from "../ui/WaveButton";\n'
        + 'import { GreetingPreview } from "../ui/GreetingPreview";\n'
        + source(home).replace("            <GreetingCard ", "            <WaveButton />\n            <GreetingPreview />\n            <GreetingCard "));
    const store = source("src/modules/greeting/model/greeting.store.ts");
    assert.ok(store.includes(snippet("best-practices").trim()), "Verify the computed example in its store");
}

// Apply the documented edits to a clean project. Each step must work before the next one is added.
function installPerformanceGuides() {
    for (const guide of ["devtools", "runtime-performance"]) {
        const markdown = readFileSync(join(root, "docs/" + guide + ".md"), "utf8").replaceAll("\r", "");
        const blocks = [...markdown.matchAll(/^\*\*\x60(src\/[\w/.]+\.ts)\x60\*\*\n\n\x60{3}ts\n([^]*?)^\x60{3}/gm)];
        assert.equal(blocks.length, 2, guide);
        for (const [, file, body] of blocks) {
            const target = join(project, file);
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, body);
        }
    }
    const services = join(project, "src/modules/inventory/services");
    mkdirSync(services, { recursive: true });
    writeFileSync(join(services, "backpack.ts"), readFileSync(join(root, "examples/backpack.ts")));
}

function installHudGuides() {
    const read = file => readFileSync(join(root, file), "utf8").replaceAll("\r", "");
    const example = name => read("examples/" + name + ".tsx").replace("createElement, ", "");
    for (const [guide, languages] of [
        ["minimap", ["css", "tsx", "diff", "diff"]],
        ["wow-api", ["css", "tsx", "tsx", "diff", "diff"]],
    ]) {
        const markdown = read("docs/" + guide + ".md");
        const blocks = [...markdown.matchAll(/^\*\*\x60(src\/app\/[\w/.]+)\x60\*\*\n\n\x60{3}(ts|tsx|css|diff)\n([^]*?)^\x60{3}/gm)];
        assert.deepEqual(blocks.map(block => block[2]), languages, guide);
        for (const [, file, lang, body] of blocks) {
            if (file.endsWith("/CombatParts.tsx")) assert.equal(body, example("CombatParts"));
            if (lang === "diff") applyGuideDiff(join(project, file), body);
            else writeFileSync(join(project, file), body, { flag: "wx" });
        }
    }
    if (values.readme) {
        const ui = join(project, "src/modules/target/ui");
        writeFileSync(join(ui, "UnitHealth.tsx"), example("UnitHealth"));
        writeFileSync(join(ui, "TargetHud.tsx"), [
            'import { TargetReadout } from "./UnitHealth";',
            'import styles from "./TargetHud.module.css";',
            '',
            'export function TargetHud() {',
            '    return <TargetReadout styles={styles} />;',
            '}',
            '',
        ].join("\n"));
    }
    runNpm(["run", "check"], project);
}

function checkReadme() {
    checkFirstRun();
    const markdown = readFileSync(join(root, "README.md"), "utf8").replaceAll("\r", "");
    // Typecheck the opening examples against the same freshly generated project as the HUD guide.
    for (const component of ["Counter", "Wallet"]) {
        const sample = markdown.split("\x60\x60\x60tsx\n").slice(1)
            .map(block => block.split("\x60\x60\x60")[0])
            .find(code => code.includes("export function " + component + "()"));
        assert.ok(sample, "Missing README component " + component);
        writeFileSync(join(project, "src/modules/greeting/ui", component + ".tsx"), sample, { flag: "wx" });
    }
    const section = markdown.split("## Target health HUD\n")[1]?.split("\n## ")[0];
    assert.ok(section, "README target HUD walkthrough is missing");
    const steps = section.split(/^### \d+\. /m).slice(1);
    assert.equal(steps.length, 3, "Expected registration, target binding and health bar");
    mkdirSync(join(project, "src/modules/target/ui"), { recursive: true });
    const files = {
        ts: "src/modules/target/target.module.ts",
        tsx: "src/modules/target/ui/TargetHud.tsx",
        css: "src/modules/target/ui/TargetHud.module.css",
        diff: "src/app/app.module.ts",
    };
    const guide = readFileSync(join(root, "docs/styling.md"), "utf8").replaceAll("\r", "");
    const anchors = guide.split("## Anchoring a HUD\n")[1]?.split("\n## ")[0];
    assert.ok(anchors, "Missing anchor example");
    const samples = [...anchors.matchAll(/^```(css|tsx)\n([^]*?)^```/gm)];
    assert.deepEqual(samples.map(block => block[1]), ["css", "tsx"]);
    writeFileSync(join(project, "src/modules/target/ui/TargetBadge.module.css"), samples[0][2]);
    writeFileSync(join(project, "src/modules/target/ui/TargetBadge.tsx"), samples[1][2]);
    for (const [index, step] of steps.entries()) {
        console.log("README", step.split("\n")[0]);
        const blocks = [...step.matchAll(/^\*\*`([^`\n]+)`\*\*\n\n```(ts|tsx|css|diff)\n([^]*?)^```/gm)];
        assert.deepEqual(blocks.map(match => match[2]), [["css", "tsx", "ts", "diff", "diff"], ["tsx"], ["css", "tsx"]][index]);
        for (const [, filename, kind, code] of blocks) {
            assert.equal(filename, files[kind], "README file label must match the starter path");
            const file = join(project, filename);
            if (kind !== "diff") {
                writeFileSync(file, code);
                continue;
            }
            applyGuideDiff(file, code);
        }
        runNpm(["run", "check"], project);
        runNpm(["run", "build", "--", "--target", values.target], project);
        if (index === 0) {
            const output = join(project, "build/addons");
            const addon = readFileSync(join(output, "KumiCheck/KumiCheck.lua"), "utf8");
            assert.match(addon, /"Hey there"/, "First-run edit should reach the Lua bundle");
            assert.match(addon, /"Waves: "/, "Home should include the reactive button");
            assert.match(addon, /"Add attempt"/, "Home should include the shared counter");
            assert.match(addon, /"Discard draft"/, "Home should include the linked form");
            assert.match(addon, /"Review #"/, "Home should include the keyed review buttons");
            const bindings = readFileSync(join(output, "KumiCheck/Bindings.xml"), "utf8");
            assert.ok(bindings.includes("MyAddon_OnBinding") && addon.includes("MyAddon_OnBinding"), "Binding dispatcher");
            const toc = readFileSync(join(output, "KumiCheck_playtime/KumiCheck_playtime.toc"), "utf8");
            for (const line of ["Dependencies: KumiCheck", "Group: KumiCheck", "X-Kumi-Plugin: playtime"]) {
                assert.ok(toc.split(/\r?\n/).includes("## " + line), line);
            }
            const destination = join(area, "Interface/AddOns");
            mkdirSync(destination, { recursive: true });
            runNpm(["run", "link", "--", destination, "--dry-run"], project);
        }
        if (python) run(python, [
            "-I", "-X", "utf8", join(root, "tests/wow-mock/smoke.py"), join(project, "build/addons"), "--starter-guides",
        ]);
        if (python && index === 0) run(python, [
            "-I", "-X", "utf8", join(root, "tests/wow-mock/smoke.py"), join(project, "build/addons"),
            "--starter-guides", "--without-playtime", "--reload",
        ]);
    }
    if (!python) console.log("Skipped README Lua smoke runs. Install Python lupa or set KUMI_PYLIBS.");
}

// The fixture has 256 gray levels on X and 256 alpha levels on Y.
function installTextureProbe() {
    const png = readFileSync(join(root, "tests/support/texture-alpha.png"));
    writeFileSync(join(project, "src/app/texture-alpha.png"), png);
    const config = join(project, "kumi.config.ts");
    writeFileSync(config, readFileSync(config, "utf8").replace("export default {",
        'export default {\n    textureCompression: ["src/app/texture-alpha.png"],'));
    const hash = createHash("sha256").update(png).digest("hex");
    const forever = values.target === "forever";
    const file = hash + (forever ? ".tga" : ".blp");
    return () => {
        const dir = join(project, "build/addons/KumiCheck");
        const data = readFileSync(join(dir, "KumiGenerated/Assets", file));
        const lua = ["KumiShared.lua", "KumiCheck.lua"].map(name => readFileSync(join(dir, name), "utf8")).join("\n");
        assert.ok(lua.includes(file), "Lua must reference the emitted texture");
        if (forever) {
            assert.ok(!lua.includes(hash + ".blp"), "The linked module must use the final TGA path");
            assert.equal(data.length, 18 + 256 * 256 * 4);
            assert.deepEqual([...data.subarray(18, 22)], [0, 0, 0, 255]);
            assert.deepEqual([...data.subarray(-4)], [255, 255, 255, 0]);
        } else {
            assert.equal(data.toString("ascii", 0, 4), "BLP2");
            assert.equal(data[8], 1, "Retail retains indexed color");
        }
    };
}

function devBuild(cache) {
    const env = { ...process.env, KUMI_BUILD_CACHE: cache ? "1" : "0", KUMI_BUILD_TIMING: "1" };
    delete env.KUMI_JSX_REPORT;
    const result = spawnSync(process.execPath, [npm, "run", "build", "--", "--target", values.target, "--mode", "dev"],
        { cwd: project, env, encoding: "utf8", windowsHide: true });
    const log = result.stdout + result.stderr;
    console.log(log);
    if (result.status !== 0) throw result.error ?? new Error("Dev build failed");
    const files = ["KumiCheck/KumiShared.lua", "KumiCheck/KumiCheck.lua", "KumiCheck_playtime/KumiCheck_playtime.lua"];
    return { log, lua: files.map(file => readFileSync(join(project, "build/addons", file), "utf8")) };
}

function checkIncrementalBuild(checkTexture) {
    const cold = devBuild(true);
    assert.match(cold.lua[0], /nativeRegistry\.helpers = \{/);
    assert.match(cold.lua[0], /local function arraySlice\(/);
    for (const entry of cold.lua.slice(1)) {
        assert.match(entry, /local nativeHelpers = nativeRegistry\.helpers/);
        assert.doesNotMatch(entry, /local function arraySlice\(/);
    }
    assert.match(cold.lua.join("\n"), /"density compact"/, "Combine two generated classes");
    const path = join(project, "src/modules/playtime/playtime.module.ts");
    const source = readFileSync(path, "utf8");
    assert.match(source, /title: "Playtime"/);
    writeFileSync(path, source.replace('title: "Playtime"', 'title: "Session time"'));
    const changed = devBuild(true);
    checkTexture();
    assert.match(changed.log, /Kumi modules .*restored [1-9]/);
    assert.equal(changed.log.match(/Kumi Rust emission \d+ ms \(cached\)/g)?.length, 1, "Reuse only the host");
    assert.match(changed.lua[2], /"Session time"/);
    const fresh = devBuild(false);
    assert.doesNotMatch(fresh.log, /ms \(cached\)/);
    for (const [i, lua] of fresh.lua.entries()) assert.ok(lua === changed.lua[i], "Incremental output differs in file " + i);
}

function checkStarter() {
    console.log("Starter workspace", area);
    const packed = spawnSync(process.execPath, [npm, "pack", "--json", "--pack-destination", area], {
        cwd: root, encoding: "utf8", windowsHide: true,
    });
    if (packed.status !== 0) throw new Error("npm pack failed:\n" + packed.stderr);
    const archive = join(area, JSON.parse(packed.stdout)[0].filename);
    // Run the packed CLI outside this checkout so SDK devDependencies cannot mask missing imports.
    runNpm(["exec", "--yes", ...(values.offline ? ["--offline"] : []), "--package", archive, "--", "kumi", "init", "KumiCheck"], area);
    const starter = JSON.parse(readFileSync(join(project, "package.json"), "utf8"));
    const sdk = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    assert.equal(starter.devDependencies[sdk.name], sdk.version, "Starter must pin the packaged SDK");
    runNpm(["pkg", "set", "devDependencies.@overmvp/kumi=file:" + archive], project);
    runNpm(install, project);
    // Use this project's own Cargo target. Another active build may hold the checkout binary open.
    runNpm(["run", "check"], project);
    run(process.execPath, ["scripts/check-hot-path-work.mjs"], project);
    if (values.course !== undefined) {
        const every = values.course === "all";
        if (!every && !/^[1-9]$/.test(values.course)) throw new Error("Specify --course 1 through 9 or all");
        if (!python) console.log("Skipping Lua interactions. Install Python lupa or set KUMI_PYLIBS.");
        let chapter = 0;
        for (const title of buildCourse(root, project)) {
            chapter++;
            if (!every && chapter !== Number(values.course)) continue;
            console.log("Chapter", chapter, title);
            runNpm(["run", "check"], project);
            runNpm(["run", "build", "--", "--target", values.target], project);
            if (python) run(python, ["-I", "-X", "utf8", join(root, "tests/wow-mock/smoke.py"),
                join(project, "build/addons"), "--course", String(chapter)], project);
            if (!every) break;
        }
        if (every && !values.keep) rmSync(area, { recursive: true, force: true });
        else console.log("Course project", project);
        console.log("Course check passed.");
        return;
    }
    if (values.readme) checkReadme();
    installPerformanceGuides();
    installHudGuides();
    const checkTexture = installTextureProbe();
    writeFileSync(join(project, "src/app/FastProbe.module.css"), ".density { width: 40px; -kumi-anchor: top-right -8px 6px; }\n.compact { width: 20px; }\n");
    writeFileSync(join(project, "src/app/FastProbe.tsx"), [
        'import styles from "@kumi/styles/app/FastProbe";',
        'import alpha from "./texture-alpha.png";',
        'if (alpha.width !== 256) throw new Error("Missing texture");',
        'const sample = <div className={[styles.density, styles.compact]} />;',
        'if (sample.kind !== "frame" || sample.props.style?.width !== 20) throw new Error("Class precedence");',
        'if (sample.kind !== "frame" || sample.props.anchor === undefined) throw new Error("Missing CSS anchor");',
        'const pin = sample.props.anchor;',
        'if (!("point" in pin) || pin.point !== "TOPRIGHT" || pin.x !== -8 || pin.y !== -6) throw new Error("CSS anchor axes");',
    ].join("\n"));
    appendFileSync(join(project, "src/app/main.dev.ts"), '\nimport "./FastProbe";\n');
    appendFileSync(join(project, "src/app/main.ts"), '\nimport "./FastProbe";\n');
    for (const mode of ["dev", "release"]) {
        if (mode === "dev") checkIncrementalBuild(checkTexture);
        else runNpm(["run", "build", "--", "--target", values.target, "--mode", mode], project);
        checkTexture();
        const plugin = readFileSync(join(project, "build", "addons", "KumiCheck_playtime", "KumiCheck_playtime.lua"), "utf8");
        if (!/^modules\[\d+\] = core\[\d+\]$/m.test(plugin)) {
            throw new Error(mode + " starter plugin did not reuse any host module slots");
        }
        const host = readFileSync(join(project, "build/addons/KumiCheck/KumiCheck.lua"), "utf8");
        assert.equal(host.includes("Starter registration"), mode === "dev", "Keep diagnostics in dev only");
        if (python) run(python, [
            "-I", "-X", "utf8", join(root, "tests/wow-mock/smoke.py"), join(project, "build/addons"),
            // installHudGuides always adds the aura container, even without the README target.
            "--starter-hud", ...(values.readme ? ["--starter-guides"] : []),
        ]);
        else console.log("Skipped the Lua smoke run: install Python lupa or set KUMI_PYLIBS.");
    }
    console.log("Starter check passed.");
    if (!values.keep) rmSync(area, { recursive: true, force: true });
}

try {
    checkStarter();
} catch (error) {
    console.error("Starter check failed: " + error.message);
    process.exitCode = 1;
}
