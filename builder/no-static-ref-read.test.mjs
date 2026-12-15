import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { addonTypeDiagnostics } from "./addon-type-diagnostics.mjs";
import { transformJsx } from "./jsx-lists.mjs";
import { lintReactiveJsx } from "./no-static-ref-read.mjs";

const ts = createRequire(import.meta.url)("typescript");
const fixturePath = fileURLToPath(new URL("./no-static-ref-fixture.tsx", import.meta.url)).replaceAll("\\", "/");
const packagePath = path => fileURLToPath(new URL(path, import.meta.url)).replaceAll("\\", "/");

function diagnostics(text, jsxFactory = "UI.createElement") {
    const options = {
        strict: true,
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        jsx: ts.JsxEmit.React,
        jsxFactory,
        jsxFragmentFactory: "UI.Fragment",
        types: [],
        paths: {
            "@kumi/core": [packagePath("../src/index.ts")],
            "@kumi/form": [packagePath("../form/index.ts")],
            "@kumi/state": [packagePath("../state/index.ts")],
        },
    };
    const host = ts.createCompilerHost(options);
    const readFile = host.readFile;
    host.readFile = file => file === fixturePath ? text : readFile(file);
    const program = ts.createProgram([fixturePath], options, host);
    assert.equal(ts.getPreEmitDiagnostics(program).map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")).join("\n"), "");

    const source = program.getSourceFile(fixturePath);
    const result = [];
    lintReactiveJsx(ts, [source], program.getTypeChecker(), (node, message) => {
        assert.match(message, /JSX snapshots this Kumi ref|makes the keyed row reactive|used to construct JSX identity/);
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
        result.push({ line: line + 1, column: character + 1, text: node.getText(source) });
    }, options);
    return result;
}

test("only automatic scalar bindings suppress a snapshot warning", () => {
    const text = `
import { createElement, ref, type Binding } from "@kumi/core";
const active = ref(true);
let count = ref(3);
function Wrap(p: { opacity: Binding<number> }) { return <div opacity={p.opacity} />; }
function Plain(p: { opacity: number }) { return <div opacity={p.opacity} />; }
function read(x: boolean) { return x ? 1 : 0; }
const a = <div shown={active.value} opacity={active.value ? 1 : 0.5} />;
const b = <Wrap opacity={active.value ? 1 : 0.5} />;
const c = <Plain opacity={active.value ? 1 : 0.5} />; // error active.value
const d = <div opacity={read(active.value)} />; // error active.value
const e = <div width={count.value} />; // error count.value
const f = <div {...{ width: 10 }} shown={active.value} />; // error active.value
const g = <div shown={() => active.value} />;
function Reassigned(current: typeof active) {
    const h = <div opacity={current.value ? 1 : 0} />; // error current.value
    current = ref(false);
    return h;
}
`;
    assert.deepEqual(diagnostics(text, "createElement"), expected(text));
});

function expected(text) {
    return text.split("\n").flatMap((line, index) => {
        const parts = line.split(" // error ");
        if (parts.length !== 2) return [];
        return parts[1].split(" ").map(expression => ({
            line: index + 1,
            column: parts[0].indexOf(expression) + 1,
            text: expression,
        }));
    });
}

test("reports eager JSX reads only for values declared by a Kumi ref", () => {
    const fixture = `
import * as UI from "@kumi/core";
import { ref as makeRef, type ReadonlyRef as Signal, type Ref } from "@kumi/state";

const count = makeRef(1);
interface Inherited extends Signal<number> { readonly unit: string }
declare const inherited: Inherited;
declare const signal: Signal<number>;
declare const union: Ref<number> | Inherited;
declare const optional: Signal<number> | null | undefined;
declare const plain: { kind: "plain"; value: number };
declare const mixed: typeof plain | Inherited;
class OwnGetter { get value() { return 3; } }
function HiddenRead() { return count.value; }
function Probe(_props: { data: object }) { return <span />; }

<span>{count.value}</span>; // error count.value
<span>{signal["value"]}</span>; // error signal["value"]
<div width={signal.value + 1} />; // error signal.value
<div>{count.value > 0 ? <span>yes</span> : <span>no</span>}</div>; // error count.value
<div style={{ width: inherited.value }} />; // error inherited.value
<div {...{ width: union.value }} />; // error union.value
<div width={optional?.value} />; // error optional?.value
<div width={optional?.["value"]} />; // error optional?.["value"]
function Counter<T extends Signal<number>>(generic: T) {
    return <span>{generic.value}</span>; // error generic.value
}
<Probe data={{ get [count.value]() { return signal.value; } }} />; // error count.value
<Probe data={{ get nested() { return <span>{count.value}</span>; } }} />; // error count.value

<span>{count} {signal}</span>;
<span>{plain.value} {mixed.value} {new OwnGetter().value}</span>;
<span>{HiddenRead()}</span>;
<span>{(count.value = 2)}</span>;
<Probe data={{ get width() { return count.value; } }} />;
const snapshot = count.value;
`;
    assert.deepEqual(diagnostics(fixture), expected(fixture));
});

test("keeps eager IIFEs and nested JSX separate from deferred and tracked callbacks", () => {
    const fixture = `
import * as UI from "@kumi/core";
import { computed as derive, computedResult, ref, watch } from "@kumi/state";

const count = ref(1);
const change = ref(2);
declare const scope: UI.RuntimeScope;
declare function debounce(read: () => void): () => void;
const unknown = { computed<T>(read: () => T) { return read(); } };

<button onClick={() => { count.value++; }} />;
<button onClick={debounce(() => { count.value; })} />;
<button onClick={debounce(() => { <span>{count.value}</span>; })} />; // error count.value
<div width={(() => count.value)()} />; // error count.value
<div width={(function () { return count.value; })()} />; // error count.value
<span>{derive(() => count.value)}</span>;
derive(() => <span>{count.value}</span>);
computedResult(() => UI.ok(<span>{count.value}</span>));
scope.computed(() => <span>{count.value}</span>);
scope.computedResult(() => UI.ok(<span>{count.value}</span>));
scope.watchEffect(() => { <span>{count.value}</span>; });
watch(() => <span>{count.value}</span>, () => { <span>{change.value}</span>; }, true); // error change.value
derive(() => scope.watch(() => <span>{count.value}</span>, () => { <span>{change.value}</span>; })); // error change.value
derive(() => <button onClick={() => { <span>{count.value}</span>; }} />); // error count.value
unknown.computed(() => <span>{count.value}</span>); // error count.value
UI.jsxList(() => [<span>{count.value}</span>]);
UI.jsxMap(() => [count.value], item => item,
    (item, index, key) => <span key={key}>{item + count.value}</span>); // error count.value
`;
    assert.deepEqual(diagnostics(fixture), expected(fixture));
});

test("shares the direct-map boundary with the JSX transform", () => {
    const fixture = `
import * as UI from "@kumi/core";
import { ref, type ReadonlyRef } from "@kumi/state";

const rows = ref([1, 2]);
const caption = ref("entry");
const plain = [1, 2];
declare const optional: ReadonlyRef<number[]> | undefined;
declare const owner: { rows: ReadonlyRef<number[]> } | undefined;
declare const groupedOwner: NonNullable<typeof owner>;

<div>{rows.value.map(item => <span key={item}>{caption}</span>)}</div>;
<>{rows.value.filter(item => item > 1).map(item => <span key={item}>{caption.value}</span>)}</>; // error caption.value
<div>{rows.value.map(item => <span key={item}>{caption.value}</span>).filter(Boolean)}</div>; // error rows.value caption.value
<div>{optional?.value.map(item => <span key={item}>{caption.value}</span>)}</div>; // error optional?.value caption.value
<div>{rows.value.map?.(item => <span key={item}>{caption.value}</span>)}</div>; // error rows.value caption.value
<div>{owner?.rows.value.map(item => <span key={item}>{caption.value}</span>)}</div>; // error owner?.rows.value caption.value
<div>{(groupedOwner?.rows.value).map(item => <span key={item}>{caption.value}</span>)}</div>; // error groupedOwner?.rows.value caption.value
<div>{plain.map(item => <span key={item}>{caption.value}</span>)}</div>; // error caption.value
`;
    const transformed = transformJsx(ts, fixturePath, fixture);
    assert.match(transformed, /__kumiJsxMap\(\(\) => \(rows\.value\)/);
    assert.deepEqual(diagnostics(fixture), expected(fixture));
    assert.deepEqual(diagnostics(transformed).map(diagnostic => diagnostic.text), expected(fixture).map(diagnostic => diagnostic.text));
});

test("keeps list membership reactive and catches eager reads in keyed component setup", () => {
    const fixture = `
import * as UI from "@kumi/core";
import { computed, defineStore, readonly, ref } from "@kumi/state";
const rows = ref([{ id: "one" }, { id: "two" }]);
const width = ref(10);
const useSettings = defineStore("fixture", () => {
    const configured = ref(120);
    function readWidth() { return configured.value; }
    return { configured: readonly(configured), readWidth, padding: 2 };
});

function Sample() {
    const settings = useSettings();
    const config = settings.readWidth;
    const snapshot = config(); // error config()
    const startWidth = width.value; // error width.value
    const range = settings.configured; // error settings.configured
    const { configured } = settings; // error configured
    const { value: saved } = width; // error value
    const padding = settings.padding;
    const live = computed(() => width.value + settings.configured);
    return <button width={live} onClick={() => { width.value = settings.configured; }}>
        {snapshot + startWidth + range + configured + saved + padding}
    </button>;
}
function Wrapper() { return <Sample />; }
<>{rows.value.map(row => <Wrapper key={row.id} />)}</>;
`;
    assert.deepEqual(diagnostics(fixture), expected(fixture));
});

test("catches bound values used as keys or in snapshot singleton maps", () => {
    const fixture = `
import * as UI from "@kumi/core";
import { computed, ref } from "@kumi/state";
const rows = ref([{ id: "one" }, { id: "two" }]);
const width = ref(10);
const limit = () => width.value + 5;
<div>{[limit()].map(value => <span key={value}>{value}</span>)}</div>; // error limit()
<div>{rows.value.map(row => <span key={row.id + String(limit())} />)}</div>; // error limit()
const selected = () => rows.value.filter(row => row.id === "two");
<div>{selected().map(row => <input key={row.id} type="range" label="Height" min={computed(limit)} max={100} value={width} />)}</div>;
`;
    assert.deepEqual(diagnostics(fixture), expected(fixture));
});

test("reports a snapshot when a JSX map returns scalar text instead of elements", () => {
    const fixture = `
import * as UI from "@kumi/core";
import { ref } from "@kumi/state";
const rows = ref([1, 2]);
<span>{rows.value.map(row => String(row))}</span>; // error rows.value
`;
    assert.deepEqual(diagnostics(fixture), expected(fixture));
});

test("the addon check finds keyed setup reads across files and reports the original location", t => {
    const workspace = mkdtempSync(join(tmpdir(), "kumi-jsx-check-"));
    t.after(() => rmSync(workspace, { recursive: true, force: true }));
    mkdirSync(join(workspace, "src"));
    writeFileSync(join(workspace, "tsconfig.json"), JSON.stringify({
        compilerOptions: { strict: true, target: "ES2020", module: "ESNext", moduleResolution: "Bundler", jsx: "react-jsx",
            jsxImportSource: "@kumi/core", types: [], paths: {
                "@kumi/core": [packagePath("../src/index.ts")],
                "@kumi/core/jsx-runtime": [packagePath("../src/jsx-runtime.ts")],
                "@kumi/state": [packagePath("../state/index.ts")],
            } },
        include: ["src"],
    }));
    writeFileSync(join(workspace, "src", "main.tsx"), `import { ref } from "@kumi/state";
import { Sample as Row } from "./Sample";
const rows = ref(["one"]);
export const render = () => <>{rows.value.map(id => <Row key={id} />)}</>;
`);
    const file = join(workspace, "src", "Sample.tsx");
    writeFileSync(file, `import { ref } from "@kumi/state";
const width = ref(10);
export function Sample() {
    const snapshot = width.value;
    return <span>{snapshot}</span>;
}
`);
    const failed = addonTypeDiagnostics(ts, workspace, true);
    assert.deepEqual(failed.diagnostics, []);
    assert.equal(failed.reactive.length, 1);
    assert.match(failed.reactive[0], /^src[\\/]Sample\.tsx:4:22: error KUMI001: This read makes the keyed row reactive as a whole/);
    assert.deepEqual(addonTypeDiagnostics(ts, workspace, false), { diagnostics: [], reactive: [] });
    writeFileSync(file, `import { ref } from "@kumi/state";
const width = ref(10);
export function Sample() { return <span>{width}</span>; }
`);
    assert.deepEqual(addonTypeDiagnostics(ts, workspace, true), { diagnostics: [], reactive: [] });
});

test("requires an arrow callback that returns a keyed JSX row directly", () => {
    const functionRow = "<div>{rows.value.map(function (row) { return <span key={row.id} />; })}</div>";
    const indirectRow = "<div>{rows.value.map(row => { const item = <span key={row.id} />; return item; })}</div>";

    assert.throws(() => transformJsx(ts, fixturePath, functionRow), /Use an arrow callback.*returns the keyed JSX row directly/);
    assert.throws(() => transformJsx(ts, fixturePath, indirectRow), /Return one JSX element with an explicit key directly/);
});

test("reports the original source coordinates before Form rewrites children", () => {
    const fixture = `
import * as UI from "@kumi/core";
import { Form as Fields, type FormController } from "@kumi/form";
import { ref } from "@kumi/state";
declare const form: FormController<{ health: number }>;
const health = ref(40);
<Fields form={form}>{health.value}</Fields>; // error health.value
`;
    const transformed = transformJsx(ts, fixturePath, fixture);
    assert.match(transformed, /\{\(\) => <>\{health\.value\}/);
    const original = diagnostics(fixture);
    assert.deepEqual(original, expected(fixture));
    const after = diagnostics(transformed);
    assert.equal(after[0].line, original[0].line);
    assert.ok(after[0].column > original[0].column);
    assert.equal(after[0].text, original[0].text);
});
