import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import { prepareStyles } from "./addon-project.mjs";
import { linkAddons } from "./link-addons.mjs";

function workspace(t) {
    mkdirSync("build", { recursive: true });
    const dir = mkdtempSync(resolve("build/test-output-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

test("style compilation removes only obsolete generated files after a successful pass", t => {
    const dir = workspace(t);
    const src = join(dir, "src");
    const styles = join(dir, "build/styles");
    const resolveModule = name => ts.resolveModuleName("@kumi/styles/" + name, join(src, "index.ts"), {
        moduleResolution: ts.ModuleResolutionKind.Bundler, paths: { "@kumi/styles/*": [join(styles, "*")] },
    }, ts.sys).resolvedModule?.resolvedFileName;
    mkdirSync(join(src, "ui"), { recursive: true });
    const original = join(src, "Old.module.css");
    const moved = join(src, "ui/New.module.scss");
    const compile = () => prepareStyles(dir, "Stub");
    writeFileSync(original, ".a { width: 10px; }");
    compile();
    const legacy = resolveModule("Old");
    assert.ok(legacy);
    writeFileSync(legacy, readFileSync(legacy, "utf8").replace(/^\/\/ Generated.*\n/, ""));
    writeFileSync(join(styles, "manual.ts"), "export default 42;");
    renameSync(original, moved);
    writeFileSync(moved, ".a { cursor: help; }");
    assert.throws(compile);
    assert.ok(resolveModule("Old"));
    writeFileSync(moved, ".a { width: 10px; }");
    compile();
    assert.equal(resolveModule("Old"), undefined);
    const generated = resolveModule("ui/New");
    const clean = workspace(t);
    mkdirSync(join(clean, "src/ui"), { recursive: true });
    writeFileSync(join(clean, "src/ui/New.module.scss"), readFileSync(moved));
    prepareStyles(clean, "Stub");
    assert.deepEqual(readFileSync(generated), readFileSync(join(clean, "build/styles/ui/New.ts")));
    renameSync(moved, moved.replace(".scss", ".css"));
    compile();
    assert.ok(resolveModule("ui/New"));
    rmSync(moved.replace(".scss", ".css"));
    compile();
    assert.equal(resolveModule("ui/New"), undefined);
    assert.ok(resolveModule("manual"));
});

test("link preflight and dry run leave installed folders and dangling links untouched", t => {
    const dir = workspace(t);
    const build = join(dir, "build");
    const addons = join(dir, "addons");
    const stale = join(addons, "Old");
    const linked = () => lstatSync(stale, { throwIfNoEntry: false })?.isSymbolicLink() === true;
    mkdirSync(build);
    mkdirSync(addons);
    mkdirSync(join(build, "Old"));
    symlinkSync(join(build, "Old"), stale, process.platform === "win32" ? "junction" : "dir");
    rmSync(join(build, "Old"), { recursive: true });
    assert.throws(() => linkAddons(build, addons, false), /matching TOC/);
    assert.ok(linked());
    for (const name of ["First", "Second"]) {
        mkdirSync(join(build, name));
        writeFileSync(join(build, name, name + ".toc"), "");
    }
    mkdirSync(join(addons, "Second"));
    assert.throws(() => linkAddons(build, addons, false), /Existing addon Second/);
    assert.ok(linked() && !existsSync(join(addons, "First")));
    rmSync(join(addons, "Second"), { recursive: true });
    const log = t.mock.method(console, "log", () => {});
    linkAddons(build, addons, true);
    assert.ok(linked() && !existsSync(join(addons, "First")));
    assert.match(log.mock.calls.map(call => call.arguments[0]).join("\n"), /Would remove stale link/);
    linkAddons(build, addons, false);
    assert.ok(!linked() && existsSync(join(addons, "First/First.toc")) && existsSync(join(addons, "Second/Second.toc")));
});
