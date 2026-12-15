import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { getterProps, nativeLeaves } from "./native-jsx.mjs";

test("the compiler recognizes exactly the runtime getter keys", () => {
    const source = readFileSync(new URL("../src/elements.ts", import.meta.url), "utf8");
    const list = /const getterProps = (\[[^\]]+\])/.exec(source);
    assert.deepEqual([...getterProps], JSON.parse(list[1]));
});

test("native JSX requires the original component owner and the Kumi factory", () => {
    const files = new Map([
        ["src/elements.ts", "export function createElement() {}"],
        ["ui/aura.ts", "export const Aura = { Icon: (p: any) => p, List: (p: any) => p };"],
        ["ui/unit-parts.ts", "export function UnitName(p: any) {}"],
        ["index.ts", 'export { Aura } from "./ui/aura";'],
        ["view.tsx", `
            import { UnitName as Name } from "./ui/unit-parts";
            import { Aura as A } from "./index";
            import { createElement as make } from "./src/elements";
            const local: typeof A = { ...A, Icon: props => props };
            const input = { aura: {} };
            const a = <A.Icon aura={{}} width={18} />;
            const b = <A.Icon aura={{}} width={() => 19} />;
            const c = <local.Icon aura={{}} />;
            const d = <A.Icon {...input} />;
            const e = <A.Icon aura={{}} key="first" />;
            const f = <A.List source={{}} />;
            const g = <Name unit={{}} />;
            const h = <A.List aura={{}} />;
            const i = <Name {...input} />;
            const j = <Name unit={{}}>child</Name>;
            const k = <span value="abc" onClick={() => 1} opacity={() => 0.5} />;
            const l = <texture src={123} width={16} />;
            function ActionButton() { return null; }
            const m = <ActionButton />;
            function wrap(A: typeof local) { return <A.Icon aura={{}} />; }
            function custom() {}
        `],
    ]);
    const options = { jsx: ts.JsxEmit.React, noLib: true, types: [], moduleResolution: ts.ModuleResolutionKind.Bundler };
    const host = ts.createCompilerHost(options);
    host.getCurrentDirectory = () => "/";
    host.directoryExists = () => true;
    host.fileExists = name => files.has(name.replace(/^\//, ""));
    host.getSourceFile = name => {
        const path = name.replace(/^\//, "");
        if (files.has(path)) return ts.createSourceFile(path, files.get(path), ts.ScriptTarget.Latest, true);
    };
    const program = ts.createProgram(["view.tsx"], options, host);
    const file = program.getSourceFile("view.tsx");
    const sites = new Map();
    const find = (factory, report) => nativeLeaves(ts, program.getTypeChecker(), file, factory,
        declaration => declaration.getSourceFile().fileName.replace(/^\//, ""), report);
    assert.deepEqual([...find("make")].map(([node, plan]) => [node.getText(), plan.spec.helper, plan.plain]), [
        ["<A.Icon aura={{}} width={18} />", "jsxAuraPart", true],
        ["<A.Icon aura={{}} width={() => 19} />", "jsxAuraPart", false],
        ["<A.List source={{}} />", "jsxAuraPart", true],
        ["<Name unit={{}} />", "jsxUnitPart", true],
        ['<span value="abc" onClick={() => 1} opacity={() => 0.5} />', "jsxNativeLeaf", false],
        ["<texture src={123} width={16} />", "jsxNativeLeaf", true],
    ]);
    const report = { record(node, plan, reason) { sites.set(node.getText(), reason ?? plan.checks); } };
    assert.deepEqual(find("make", report), find("make"));
    assert.equal(sites.get("<A.Icon {...input} />"), "spread");
    assert.equal(sites.get('<A.Icon aura={{}} key="first" />'), "key");
    assert.equal(sites.get("<Name unit={{}}>"), "children");
    assert.equal(sites.get("<ActionButton />"), "local");
    assert.deepEqual(sites.get('<span value="abc" onClick={() => 1} opacity={() => 0.5} />'), ["opacity"]);
    assert.equal(find("custom", report).size, 0);
    assert.equal(sites.get("<Name unit={{}} />"), "factory");
});
