import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import ts from "typescript";
import { checkSdkBoundaries } from "./sdk-boundaries.mjs";

test("SDK check resolves barrel, type and alias imports and excludes type fixtures", t => {
    const root = mkdtempSync(join(tmpdir(), "kumi-layers-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const files = [];
    for (const [layer, code] of Object.entries({
        src: 'export { mount } from "@kumi/wow"; import type { State } from "../state"; export type S = State;',
        state: 'export interface State { title: string }',
        wow: 'import type { State } from "../state"; export function mount() {}',
        tests: 'import { mount } from "../wow"; type Example = number;',
    })) {
        mkdirSync(join(root, layer));
        const file = join(root, layer, "index.ts");
        writeFileSync(file, code);
        files.push(file);
    }
    const program = ts.createProgram(files, {
        module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
        paths: { "@kumi/wow": [join(root, "wow/index.ts")] },
        noUnusedLocals: true, types: [], noLib: true,
    });
    const violations = checkSdkBoundaries(program, root);
    assert.equal(violations.length, 3, violations.join("\n"));
    assert.match(violations.join("\n"), /src -> wow/);
    assert.match(violations.join("\n"), /src -> state/);
    assert.match(violations.join("\n"), /wow.*TS(6133|6196).*State/);
});
