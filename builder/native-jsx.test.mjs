import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";
import { nativeLeaves } from "./native-jsx.mjs";

test("native JSX requires the original component owner and the Kumi factory", () => {
    const files = new Map([
        ["src/elements.ts", "export function createElement() {}"],
        ["ui/aura.ts", "export const Aura = { Icon: (p: any) => p, List: (p: any) => p };"],
        ["index.ts", 'export { Aura } from "./ui/aura";'],
        ["view.tsx", `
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
    const find = factory => nativeLeaves(ts, program.getTypeChecker(), file, factory,
        declaration => declaration.getSourceFile().fileName.replace(/^\//, ""));
    assert.deepEqual([...find("make")].map(([node, plan]) => [node.getText(), plan.spec.helper, plan.plain]), [
        ["<A.Icon aura={{}} width={18} />", "jsxAuraPart", true],
        ["<A.Icon aura={{}} width={() => 19} />", "jsxAuraPart", false],
    ]);
    assert.equal(find("custom").size, 0);
});
