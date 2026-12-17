import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transformModuleDeclarations } from "../builder/module-declarations.mjs";
import { transformSecureSnippets } from "../builder/secure-snippet.mjs";
import { transformJsx } from "../builder/jsx-lists.mjs";
import { linkAddonPackage } from "../builder/link-addon-package.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const pack = process.argv[2] && resolve(process.argv[2]);
if (!pack) throw new Error("Usage: node scripts/bench-native-project.mjs <kumi-pack executable> [--native-only]");
const output = join(root, ".kumi/native-project-bench");
await mkdir(output, { recursive: true });

const load = createRequire(import.meta.url);

function run(executable, args, cwd, input) {
    const result = spawnSync(executable, args, { cwd, input, encoding: "utf8", windowsHide: true });
    if (result.error) throw result.error;
    return result;
}

function check(result) {
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
}

const entry = join(root, "tests/native-compiler/status-panel.ts");
const scopeEntry = join(root, "tests/native-compiler/scope.ts");
const collectionEntry = join(root, "tests/native-compiler/collections.ts");
const reactivityEntry = join(root, "src/reactivity.ts");
const scheduledEntry = join(root, "tests/native-compiler/scheduled-scope.ts");
const layoutEntry = join(root, "tests/native-compiler/static-layout.tsx");
const kumiLayoutEntry = join(root, "tests/native-compiler/kumi-layout.tsx");
const gridEntry = join(root, "src/grid-tracks.ts");
const tokensEntry = join(root, "src/css-tokens.ts");
const classesEntry = join(root, "src/style-classes.ts");
const decoratedEntry = join(root, "tests/native-compiler/decorated-module.ts");
const cvarsEntry = join(root, "wow/cvars.ts");
const eventsEntry = join(root, "wow/event-dispatcher.ts");
const startupEntry = join(root, "tests/native-compiler/addon-start.ts");
const fontEntry = join(root, "wow/font-cache.ts");
const roundingEntry = join(root, "wow/rounded-texture.ts");
const reparentEntry = join(root, "wow/reparent-frame.ts");
const nativeFlowEntry = join(root, "wow/layout-view.ts");
const placementEntry = join(root, "tests/native-compiler/placement.ts");
const secureStateEntry = join(root, "wow/secure-state.ts");
const surfacesEntry = join(root, "wow/css-surfaces.ts");
const secureControlsEntry = join(root, "tests/native-compiler/secure-controls.ts");
const specialWindowEntry = join(root, "wow/special-window.ts");
const classColorsEntry = join(root, "wow/class-colors.ts");
const playerMapEntry = join(root, "wow/map-position.ts");
const auraContainerEntry = join(root, "wow/aura-container.ts");
const auraCountdownEntry = join(root, "wow/aura-countdown.ts");
const animationSpecEntry = join(root, "animation/spec.ts");
const animationCycleEntry = join(root, "animation/cycle.ts");
const viewNodesEntry = join(root, "wow/view-nodes.ts");
const nativeViewEntry = join(root, "tests/native-compiler/native-view.tsx");
const wowEntry = join(root, "wow/index.ts");
const revealEntry = join(root, "wow/native.ts");
const config = join(root, "tsconfig.json");
const args = [
    "compile", entry, "--workspace", root, "--sdk-root", root, "--tsconfig", config, "--dev",
];
const nativePath = join(output, "native.lua");

const fixtures = join(output, "invalid");
await mkdir(fixtures, { recursive: true });
const cycle = join(fixtures, "cycle.ts");
const dependent = join(fixtures, "dependent.ts");
const unsupported = join(fixtures, "unsupported.ts");
const typeOnly = join(fixtures, "type-only.ts");
const receiver = join(fixtures, "implicit-self.ts");
const diamond = join(fixtures, "diamond.ts");
const structural = join(fixtures, "structural-map.ts");
const foreignArray = join(fixtures, "foreign-array.ts");
const detachedMethod = join(fixtures, "detached-method.ts");
const foreignRecord = join(fixtures, "foreign-record.ts");
const escapingRest = join(fixtures, "escaping-rest.ts");
const stylesheet = join(fixtures, "stylesheet.ts");
const foreignModule = join(fixtures, "foreign-module.ts");
const foreignModuleConfig = join(fixtures, "foreign-module.json");
const ambient = join(fixtures, "unknown-host.ts");
const replacedRecord = join(fixtures, "replaced-record.ts");
await writeFile(cycle, 'import { call } from "./dependent";\nexport function entry() { return call(); }\n');
await writeFile(dependent, 'import { entry } from "./cycle";\nexport function call(): number { return entry(); }\n');
await writeFile(typeOnly, 'import type { UserClass } from "./unsupported";\nexport function accepts(value: UserClass) { return value; }\n');
await writeFile(receiver, "export function run(host: { write(): void }) { host.write(); }\n");
await writeFile(join(fixtures, "shared.ts"), "let value = 0;\nexport function tick() { value = value + 1; return value; }\n");
await writeFile(join(fixtures, "branch.ts"), 'import { tick } from "./shared";\nexport function advance() { return tick(); }\n');
await writeFile(join(fixtures, "relay.ts"), 'export { tick as invoke } from "./shared";\n');
await writeFile(diamond, 'import { invoke } from "./relay";\nimport { advance } from "./branch";\n'
    + "export function run() { return { first: invoke(), second: advance() }; }\nexport { invoke as third };\n");
await writeFile(structural, 'export function read(value: Map<string, boolean>) { return value.get("key"); }\n');
await writeFile(foreignArray, 'export function append(values: string[]) { return values.push("entry"); }\n');
await writeFile(detachedMethod, 'class View { read() { return 1; } }\nexport function read(view: View) { return view.read; }\n');
await writeFile(foreignRecord, 'export function copy(source: { value: boolean }) { return { ...source }; }\n');
await writeFile(escapingRest, 'export function relay(close: (this: void, ...v: string[]) => void, ...args: string[]) { args[0] = "mutated"; close(...args); }\n');
await writeFile(join(fixtures, "style.module.scss.ts"), 'export default { opacity: false, inset: -2 };\nexport const mode = "source";\nexport const visible = false;\n');
await writeFile(join(fixtures, "style-index.ts"), 'export * from "./style.module.scss";\nexport { default as style } from "./style.module.scss";\nexport const mode = "wrapper";\n');
await writeFile(stylesheet, 'import style from "./style.module.scss";\nimport * as library from "./style-index";\n'
    + 'export function read() { return { mode: library.mode, included: library.visible, style, matches: style === library.style }; }\n');
await writeFile(join(fixtures, "package-lookalike.ts"), 'export function Module(): ClassDecorator { return () => {}; }\n');
await writeFile(foreignModule, 'import { Module } from "@kumi/core";\n@Module()\nexport class Panel {}\n');
await writeFile(ambient, 'declare function unbound(this: void): number;\nexport function read() { return unbound(); }\n');
await writeFile(replacedRecord, 'function copy(source: { value: boolean }, replacement: { value: boolean }) {\n'
    + '  source = replacement; return { ...source };\n}\nexport function read(replacement: { value: boolean }) { return copy({ value: true }, replacement); }\n');
await writeFile(foreignModuleConfig, JSON.stringify({ compilerOptions: { experimentalDecorators: true,
    paths: { "@kumi/core": ["./package-lookalike.ts"] } }, files: ["./foreign-module.ts"] }));
const clean = await mkdtemp(join(tmpdir(), "kumi-typescript-only-"));
try {
    const nodeModules = join(clean, "node_modules");
    const compilerPackage = load.resolve("typescript/package.json");
    await mkdir(nodeModules);
    await cp(dirname(compilerPackage), join(nodeModules, "typescript"), { recursive: true });
    await writeFile(join(clean, "package.json"), '{"private":true,"dependencies":{"typescript":"6.0.2"}}\n');
    const cleanRequire = createRequire(join(clean, "package.json"));
    assert.throws(() => cleanRequire.resolve("typescript-to-lua"), { code: "MODULE_NOT_FOUND" });
    const addonWorkspace = join(output, "addon-workspace");
    const addonConfig = join(addonWorkspace, "addon.json");
    const addonEntry = join(addonWorkspace, "fixture-addon.ts");
    const addonAsset = join(addonWorkspace, "Assets", "quad.tga");
    await mkdir(dirname(addonAsset), { recursive: true });
    const platform = join(addonWorkspace, "dev/uikit/src/platform");
    await mkdir(platform, { recursive: true });
    await writeFile(join(platform, "ui-globals.d.ts"), `
declare const UI: typeof import("@kumi/core");
declare const t: (this: void, value: string) => string;
`);
    await writeFile(addonConfig, JSON.stringify({ extends: config, include: ["dev/uikit/src/platform/*.d.ts"],
        files: [join(root, "builder/native-lua.d.ts")] }));
    const nativeRoute = join(addonWorkspace, "dev/uikit/src/app/routes/example/page.tsx");
    await mkdir(dirname(nativeRoute), { recursive: true });
    await writeFile(nativeRoute, `
import { browser } from "./browser-only";
export default function () { return "native route"; }
export const preview = { component: browser };
`);
    const texture = Buffer.alloc(18 + 2 * 4 * 3);
    texture[2] = 2;
    texture.writeUInt16LE(2, 12);
    texture.writeUInt16LE(4, 14);
    texture[16] = 24;
    await writeFile(addonAsset, texture);
    await writeFile(join(addonWorkspace, "texture-exports.ts"), 'import image from "./Assets/quad.tga";\nexport { image as sharedTexture };\n');
    await writeFile(addonEntry, `
import quad from "./Assets/quad.tga";
import again from "./Assets/quad.tga";
import { sharedTexture } from "./texture-exports";
import { ok } from "@kumi/core";
import route from "./dev/uikit/src/app/routes/example/page";
import { luaString } from "../../../wow/lua-string";
declare const KumiUI: { active: boolean; events: (this: void, value: string) => void };
declare const addonName: string;
function announce(value: string) { KumiUI.events(value); }
const [loadedName, loadedTable]: unknown[] = [...$vararg];
if (loadedName === addonName) announce(addonName);
const { active } = KumiUI;
if (active === false) KumiUI.events(t("start"));
export const metadata = quad;
export const sameAsset = quad === again && quad === sharedTexture;
export const sameCore = UI.ok === ok;
export const started = active;
export const nativeRoute = route();
export const gameShortCircuit = (value: number, label: string) => ({ number: value || 100, text: label || "default" });
export function sequenceExtensions(word: string, receiver: { rows: readonly [string, string] } | undefined,
    read: (this: void) => string) {
    const values: number[] = [2, 3];
    const changed = values.unshift(0, 1);
    return { changed, values: values.concat([4, 5]), generated: Array.from({ length: 3 }, (_, index) => index),
        present: receiver?.rows.includes(read()), tail: receiver?.rows.slice(0).pop()?.split(".").pop(),
        substring: word.substring(6, 2), literal: word.replace("%d", "$&"),
        repeated: "a".repeat(2.5), trimmed: "  a\\n b  ".trimEnd() };
}
class FreeMethods {
    read(this: void, value: boolean) { return value; }
    static read(this: void, value: string) { return value; }
}
export function freeMethodCall(receiver: FreeMethods | undefined, read: (this: void) => boolean) {
    const direct = new FreeMethods();
    return { direct: direct.read(false), optional: receiver?.read(read()), staticValue: FreeMethods.read("") };
}
export function tableKeys(source: Record<string, boolean>) {
    const seen: string[] = [];
    for (const key in source) {
        if (source[key] === true) continue;
        seen.push(key);
    }
    return seen;
}
export function clearAndShift(values: boolean[]) {
    values.reverse();
    const first = values.shift();
    values.length = 0;
    return { first, same: values, empty: values.shift() };
}
export function optionalPush(target: boolean[] | undefined, read: (this: void) => boolean) {
    return target?.push(read());
}
export function optionalReceiver(read: ((this: { offset: number }, value: number) => number) | undefined,
    receiver: { offset: number }, value: (this: void) => number) {
    return read?.call(receiver, value());
}
export const gameModulo = (value: number, divisor: number) => value % divisor;
export function mapSet() {
    const source = new Set([1, 2]);
    return Array.from(source, (value, index) => {
        if (index === 0) source.add(3);
        return value + index;
    });
}
export function stringCaptures(text: string) {
    const values: string[] = [];
    const { gmatch } = luaString;
    for (const [key, value] of gmatch<[string, string]>(text, "(%a+)=(%d+)")) values.push(key + value);
    return values;
}
export function compareWithReceiver(values: number[]) {
    function compare(this: unknown, left: number, right: number) {
        return this === undefined ? left - right : 80;
    }
    const direct = compare.call(undefined, 2, 4);
    values.sort(compare);
    return { direct, values };
}
export function existingLoop() {
    let index = 0;
    const kept: number[] = [];
    for (; index < 8; index++) {
        if (index % 2 === 0) continue;
        if (index === 5) break;
        kept.push(index);
    }
    return { index, kept };
}
type Handle = { Read(this: object, value: number): number };
export function computedMethod(target: (this: void) => Handle, key: (this: void) => "Read", arg: (this: void) => number) {
    return target()[key()](arg());
}
export class LexicalReceiver {
    private offset = 12;
    readFrom(target: Handle) {
        target.Read = value => this.offset + value;
        return target.Read(9);
    }
}
export function gameValues(raw: (number | undefined)[], id: number | undefined) {
    const requested = raw.push(id);
    const set = new Set([1, undefined, 3]);
    return { requested, concat: "id=" + id, first: set.has(1), following: set.has(3) };
}
export function extraCollections() {
    const source = new Set([1, 2]);
    const copy = new Set(source);
    source.delete(1);
    const map = new Map<number, string>([[1, "a"], [2, "b"]]);
    const keys = [0, ...map.keys(), 3];
    const entries = [...map];
    const records = new LuaMap<string, readonly [boolean, number]>();
    records.set("first", [false, 7]);
    let active = true;
    let size = 0;
    for (const [, [shown, count]] of records) { active = shown; size = count; }
    return { keys, entries, active, size, copied: [...copy], remaining: [...source] };
}
export function selectResults(choose: boolean,
    first: (this: void) => LuaMultiReturn<[boolean, number | undefined, number]>,
    second: (this: void) => LuaMultiReturn<[boolean, number | undefined, number]>) {
    const [active, gap = 17, last] = choose ? first() : second();
    return { active, gap, last };
}
export function scalarStores(choose: boolean, read: (this: void) => boolean | undefined, otherwise: (this: void) => boolean,
    receiver: (this: void) => { active?: boolean }, late: (this: void) => boolean | undefined) {
    const initial = choose ? read() : otherwise();
    let value = initial;
    value = value ?? otherwise();
    receiver().active = choose ? late() ?? value : undefined;
    return { initial, value };
}

export const sameArguments = loadedName === addonName && loadedTable === KumiUI;
export const structural = (source: { hidden: boolean; kept?: boolean }) => {
    const { hidden, ...rest } = source;
    return { selected: hidden, copy: { ...source }, rest };
};
export const array = (values: (number | undefined)[]) => {
    const second = values[1];
    delete values[1];
    return { second, length: values.length, items: values.map(value => value ?? 3) };
};
`);
    const addonArgs = ["compile", addonEntry, "--workspace", addonWorkspace, "--sdk-root", root, "--tsconfig", addonConfig, "--addon-entry", "--dev"];
    check(run(pack, addonArgs, clean));
    check(run(pack, [...addonArgs, "--check"], clean));
    const addonLua = join(addonWorkspace, ".kumi/compiler/fixture-addon.lua");
    const addonSource = await readFile(addonLua, "utf8");
    assert(!/lualib_bundle|__TS__|\brequire\s*\(/u.test(addonSource), "addon bootstrap depends on TSTL or require");
    assert.equal(addonSource.match(/addonTexturePath\("Assets/g)?.length, 1, "texture is linked once");
    texture.writeUInt16LE(3, 12);
    await writeFile(addonAsset, texture);
    const badAsset = run(pack, addonArgs, clean);
    assert.equal(badAsset.status, 1, badAsset.stderr);
    assert.match(badAsset.stderr, /expected a direct power-of-two WoW TGA/u);
    assert.equal(await readFile(addonLua, "utf8"), addonSource, "a failed asset compile replaced the last output");
    await copyFile(addonLua, join(output, "fixture-addon.lua"));
    const paddedEntry = join(addonWorkspace, "padded-addon.ts");
    const paddedImage = Buffer.alloc(18 + 3 * 2 * 3);
    texture.copy(paddedImage, 0, 0, 18);
    paddedImage.writeUInt16LE(2, 14);
    await writeFile(join(addonWorkspace, "padded-image.tga"), paddedImage);
    await writeFile(paddedEntry, 'import image from "./padded-image.tga";\nexport const metadata = image;\n');
    const staged = join(addonWorkspace, "native-stage");
    const textureArgs = ["compile", paddedEntry, ...addonArgs.slice(2), "--addon-assets-dir", staged];
    check(run(pack, textureArgs, clean));
    check(run(pack, [...textureArgs, "--check"], clean));
    const textureName = createHash("sha256").update(paddedImage).digest("hex") + ".tga";
    const stagedImage = await readFile(join(staged, "KumiGenerated/Assets", textureName));
    assert.equal(stagedImage.readUInt16LE(12), 4);
    assert.equal(stagedImage.readUInt16LE(14), 2);
    await copyFile(join(addonWorkspace, ".kumi/compiler/padded-addon.lua"), join(output, "padded-addon.lua"));
    const pluginEntry = join(addonWorkspace, "fixture-plugin.ts");
    await writeFile(pluginEntry, `
declare const addonTable: { marker: string };
declare const KumiUI: { ID: string };
const [name, raw]: unknown[] = [...$vararg];
export const values = { name, app: KumiUI.ID, marker: addonTable.marker, same: raw === addonTable, text: t("label") };
`);
    for (const mode of ["external", "embeddable"]) {
        const plugin = ["compile", pluginEntry, ...addonArgs.slice(2), "--addon-plugin", mode, "--addon-link", "plugin-fixture",
            "--compile-output", join(output, mode + "-plugin.lua")];
        check(run(pack, plugin, clean));
        check(run(pack, [...plugin, "--check"], clean));
    }
    const rawEntry = join(addonWorkspace, "raw-lua.ts");
    const rawConfig = join(addonWorkspace, "raw-lua.json");
    await writeFile(rawConfig, JSON.stringify({ extends: config, include: [], files: [join(root, "builder/native-lua.d.ts")] }));
    await writeFile(rawEntry, `
export function exercise() {
    const key = { slot: 1 };
    const table = new LuaMap<typeof key, boolean>();
    const empty = table.isEmpty();
    table.set(key, false);
    const seen = table.has(key);
    const value = table.get(key);
    let pairs = 0;
    for (const [entry, current] of table) {
        if (entry === key && current === false) pairs++;
    }
    const deleted = table.delete(key);
    const deletedMissing = table.delete(key);
    const keys = new LuaSet<string>();
    keys.add("x");
    let keyText = "";
    for (const item of keys) keyText = keyText + item;
    const numeric = new LuaTable<number, boolean>();
    numeric.set(1, false);
    let ratio = 12;
    ratio /= 3;
    ratio *= 2;
    ratio **= 2;
    return { empty, seen, value, pairs, deleted, deletedMissing, cleared: table.isEmpty(), keyText,
        keyList: Object.keys(keys), length: numeric.length(), first: numeric.get(1), magnitude: ratio + Math.cos(0) + Math.sin(0) };
}
export function slots(value: number): LuaMultiReturn<[undefined, false, number, undefined]> {
    return $multi(undefined, false, value, undefined);
}
export function assign(read: (this: void) => LuaMultiReturn<[boolean | undefined, undefined, number]>) {
    let active: boolean | undefined = true;
    let count = 0;
    [active, , count] = read();
    return { active, count };
}
export function rotate(left: number, right: number) {
    [left, right] = [left - right, left + right];
    return { left, right };
}
export function assignRecords(inspect: (this: void, active: boolean) => boolean) {
    const target = { active: true, count: 2 };
    const result = Object.assign(target, { active: false }, { checked: inspect(target.active), count: 0 });
    return { same: result === target, active: result.active, checked: result.checked, count: result.count };
}
class AssignmentTarget {
    writes = 0;
    private enabled = true;
    get active() { return this.enabled; }
    set active(value: boolean) { this.enabled = value; this.writes++; }
}
export function assignAccessor() {
    const target = new AssignmentTarget();
    Object.assign(target, { active: false });
    return { writes: target.writes, active: target.active };
}
export function tint(alpha?: number): readonly [number, false, number?] {
    return [1, false, alpha];
}
export function classify(input: string, label: (this: void) => string) {
    switch (input) {
        case "a":
        case label(): return 1;
        default: return 0;
    }
}
export function path(root: string, id: string | number) {
    if (typeof id === "string" && id.includes("/", 1)) return id;
    return root + id;
}
export function fixed(value: number, precision?: number) {
    return value.toFixed(precision);
}
export function receiverCallback() {
    return function (this: { amount: number }, newAmount: number) {
        const amount = () => this.amount;
        this.amount = newAmount;
        return amount();
    };
}
export function namedFunction(marks: number) {
    const visit = function visit(depth: number): number {
        return depth <= 1 ? depth : visit(depth - 1) + visit(depth - 2);
    };
    return visit(marks);
}
class ParameterProperty {
    readonly captured: boolean;
    readonly field = () => this.enabled;
    constructor(readonly enabled: boolean, enabledByDefault = enabled) {
        this.captured = enabled === enabledByDefault;
    }
}
export function parameterProperty(enabled: boolean, override?: boolean) {
    const value = new ParameterProperty(enabled, override);
    return { field: value.field(), captured: value.captured };
}
class BaseView {
    private count = 0;
    constructor(readonly start: number) {}
    get current() { return this.start + this.count; }
    set current(value: number) { this.count = value - this.start; }
    label() { return "base"; }
}
class ExplicitView extends BaseView {
    readonly before = this.current;
    constructor(offset: number) { super(offset + 1); this.current = offset + 2; }
    label() { return "derived"; }
}
class ImplicitView extends ExplicitView {}
export function inheritance() {
    const view = new ImplicitView(4);
    return { start: view.start, before: view.before, current: view.current, label: view.label(),
        base: view instanceof BaseView, direct: view instanceof ExplicitView, own: view instanceof ImplicitView,
        foreign: new BaseView(0) instanceof ImplicitView };
}
export function extract(read: (this: void) => { first: number; profile: { shown?: boolean }; last: number },
    fallback: (this: void) => boolean) {
    const { first, profile: { shown = fallback() }, last } = read();
    return { first, shown, last };
}
export function fail(message: string): never {
    throw new Error(message);
}
export function optionalPrefix(value: string | undefined, read: (this: void) => string) {
    return value?.startsWith(read());
}
export function fixedStrings(value: string, read: (this: void) => string) {
    return {
        first: read().startsWith("é"), last: value.endsWith("é"), empty: value.endsWith(""),
        interior: value.slice(1, -1), lastByte: value.slice(-1), penultimate: value.slice(-2, -1),
        beyond: value.slice(30), whole: value.slice(), fractional: value.slice(0, 1.5),
        offset: value.startsWith("b", 1),
    };
}
export function primitiveType(read: (this: void) => unknown, flag: unknown, amount: unknown) {
    return {
        empty: "undefined" === typeof read(), flag: typeof flag === "boolean",
        string: typeof flag !== "string", number: typeof amount === "number",
        finite: Number.isFinite(amount),
    };
}
export function fromEntries() {
    const rows = [["first", true], ["first", false], [12, "number"]] as const;
    const record = Object.fromEntries(rows);
    const slots = { 12: true, [13]: false };
    return { record, slots };
}
export function palette(value: readonly [number, number, number] & { alpha?: number }) {
    return { green: value[1], alpha: value.alpha };
}
export function update(this: { active: boolean }, active: boolean) {
    function replace(this: { active: boolean }, value: boolean) { this.active = value; }
    replace.call(this, active);
    return this.active;
}
export function forward(read: (this: void) => LuaMultiReturn<[false, undefined, number, undefined]>,
    receive: (this: void, ...values: unknown[]) => number) {
    return receive(...read());
}
export function forwardInOrder(read: (this: void) => LuaMultiReturn<[false, undefined, number, undefined]>,
    finish: (this: void) => string, receive: (this: void, ...values: unknown[]) => number) {
    return receive("first", ...read(), finish(), ...["last"] as const);
}
export function readMulti(read: (this: void) => LuaMultiReturn<[false, undefined, number, undefined]>, index: number) {
    return { first: read()[0], middle: read()[2], dynamic: read()[index], whole: [...read()] };
}
export function iterateMulti(read: (this: void) => LuaMultiReturn<number[]>) {
    let sum = 0;
    for (const value of read()) sum += value;
    return sum;
}
export function optionalTable(table: LuaMap<string, boolean> | undefined, read: (this: void) => string) {
    return { value: table?.get(read()), present: table?.has(read()) };
}
export function optionalRest(callback: ((this: void, ...values: unknown[]) => void) | undefined, ...values: unknown[]) {
    callback?.(...values);
}
export function optionalScalars(
    saved: readonly [boolean, boolean] | undefined,
    read: (this: void) => { value: boolean } | undefined,
    table: LuaMap<string, boolean> | undefined,
    text: string | undefined,
    callback: ((this: void) => unknown) | undefined,
    host: { read?(this: object): unknown; child?: { value: boolean }; free(this: void): unknown } | undefined,
    consume: (this: void, value: unknown) => unknown,
    key: (this: void) => string,
) {
    return {
        index: consume(saved?.[0]), property: consume(read()?.value), length: consume(saved?.length),
        raw: consume(table?.get(key())), present: consume(table?.has(key())),
        intrinsic: consume(text?.startsWith(key())), call: consume(callback?.()),
        receiver: consume(host?.free()), member: consume(host?.read?.()),
        chain: consume(host?.child?.value), text: String(saved?.[0]),
    };
}
export function optionalMember(host: { read?(this: object): unknown }, consume: (this: void, value: unknown) => unknown) {
    return consume(host.read?.());
}
export function logical(read: (this: void) => { active?: boolean }, fallback: (this: void) => boolean) {
    const enabled = read().active ||= fallback();
    const current = read().active &&= fallback();
    return { enabled, current };
}
export function pushMany(read: (this: void, value: number) => number) {
    const values: number[] = [0];
    return { empty: values.push(), length: values.push(read(1), read(2)), values };
}
export function selectionReads(source: { value: boolean; removed?: boolean }) {
    void source.value;
    source.value;
    delete source.removed;
}
export function contains(key: (this: void) => string, read: (this: void) => Record<string, boolean>) {
    return key() in read();
}
export function constructMap() {
    const map = new Map<string | undefined, boolean | undefined>([[undefined, false], ["later", undefined], ["later", true]] as const);
    return { nilPresent: map.has(undefined), nilValue: map.get(undefined), later: map.get("later"), size: map.size };
}
export function nestedTuple(read: (this: void) => LuaMultiReturn<[undefined, { group: [boolean | undefined, number, number] }]>) {
    const [, { group: [enabled = true, ...values] }] = read();
    return { enabled, values };
}
export function assignField(read: (this: void) => { active: boolean }, target: (this: void) => { enabled: boolean }) {
    ({ active: target().enabled } = read());
}
export function assignSequence(target: { enabled: boolean; count: number }, values: readonly [boolean, number]) {
    [target.enabled, target.count] = values;
}
export function protectedStep(run: (this: void) => void, cleanup: (this: void) => void) {
    try { run(); } finally { cleanup(); }
}
export function handleStep(run: (this: void) => void, cleanup: (this: void) => void): unknown {
    let caught: unknown;
    try { run(); } catch (reason) { caught = reason; } finally { cleanup(); }
    return caught;
}
export function leaveEarly(leave: boolean, cleanup: (this: void, phase: string) => void) {
    try {
        try { if (leave) return; } finally { cleanup("inner"); }
        cleanup("body");
    } finally { cleanup("outer"); }
    cleanup("end");
}
export function protectedResult(run: (this: void) => boolean, cleanup: (this: void) => void) {
    try {
        try { return run(); } finally { cleanup(); }
    } catch (reason) {
        if (reason === false) return undefined;
        throw reason;
    } finally { cleanup(); }
}
export function chooseMulti(pick: boolean, read: (this: void) => LuaMultiReturn<[boolean, undefined, number?]>):
    LuaMultiReturn<[boolean, undefined, number?]> {
    return pick ? read() : $multi(false, undefined);
}
export function loop(keep: boolean) {
    let runs = 0;
    let sum = 0;
    do {
        runs++;
        if (runs === 2) continue;
        if (runs === 4) break;
        sum += runs;
    } while (keep);
    return { runs, sum };
}
export function stopArm(choice: string, stop: boolean) {
    let active = false;
    switch (choice) {
        case "scope": {
            const enabled = !stop;
            if (!enabled) break;
            active = enabled;
            break;
        }
        default: active = true;
    }
    return active;
}
export function optionalRows(source: { rows: readonly [boolean, boolean] } | undefined,
    check: (this: void, value: boolean) => boolean) {
    return source?.rows.some(check);
}
export function assignFields(target: { active?: boolean; count?: number },
    get: (this: void) => LuaMultiReturn<[boolean, number]>) {
    [target.active, target.count] = get();
}
export function entriesAndDefaults() {
    let total = 0;
    for (const [index, item] of [1, 2].entries()) total += index * 10 + item;
    const rows: readonly (readonly [boolean, number?])[] = [[false], [true, 2]];
    for (const [visible, weight = 3] of rows) if (!visible) total += weight;
    return total;
}
export function branch(value: string, seen: (this: void, value: string) => void) {
    switch (value) {
        case "a":
        case "b":
            seen("case");
            break;
        case "return": return false;
        default: seen("default");
    }
    seen("after");
    return true;
}
export function iterate(source: (this: void) => LuaIterable<LuaMultiReturn<[string, boolean]>>) {
    let count = 0;
    for (const [, value] of source()) if (value === false) count++;
    return count;
}
`);
    check(run(pack, ["compile", rawEntry, "--workspace", addonWorkspace, "--sdk-root", root, "--tsconfig", rawConfig, "--dev"], clean));
    await copyFile(join(addonWorkspace, ".kumi/compiler/raw-lua.lua"), join(output, "raw-lua.lua"));
    const routerEntry = join(addonWorkspace, "native-router.ts");
    const routerPath = relative(addonWorkspace, join(root, "router/index")).replaceAll("\\", "/");
    await writeFile(routerEntry, `
import { createRouter } from "${routerPath}";
import type { UIElement } from "@kumi/core";
function display(this: void): UIElement { return {} as UIElement; }
export function routes() {
    const result = createRouter({ pages: { "./one/page.tsx": { default: display }, "./two/page.tsx": { default: display } },
        layouts: {}, paths: ["/one", "/two"] });
    if (!result.ok) return result;
    const entries = result.value.entries();
    const first = entries.next();
    let remaining = "";
    for (const [path, { page }] of entries) if (page.default === display) remaining += path;
    const automatic = createRouter({ pages: { "./fallback/page.tsx": { default: display } }, layouts: {} });
    return { first, remaining, done: entries.next().done, exists: result.value.has("/two"),
        fallback: automatic.ok && automatic.value.has("/fallback") };
}
`);
    check(run(pack, ["compile", routerEntry, ...addonArgs.slice(2)], clean));
    await copyFile(join(addonWorkspace, ".kumi/compiler/native-router.lua"), join(output, "native-router.lua"));
    const registry = join(addonWorkspace, "linked-state.ts");
    const owner = join(addonWorkspace, "linked-owner.ts");
    const reader = join(addonWorkspace, "linked-reader.ts");
    const retry = join(addonWorkspace, "linked-retry.ts");
    const collections = relative(addonWorkspace, join(root, "src/owned-collections")).replaceAll("\\", "/");
    const stateSource = `
import { ref } from "@kumi/core";
import { ownedMap } from "${collections}";
export const signal = ref(false);
export const map = ownedMap<string, boolean>();
export class Widget { value = 12; }
export const startup: string[] = [];
function record(step: string) { startup.push(step); return step; }
export const first = record("binding");
startup.push("statement");
for (const step of ["loop"]) record(step);
export const last = record("after");
`;
    await writeFile(registry, stateSource);
    await writeFile(owner, 'export { signal, map, Widget, startup, first, last } from "./linked-state";\n');
    await writeFile(reader, `
import { signal, map, Widget } from "./linked-state";
export class DetailedWidget extends Widget { caption = "linked"; }
export function inspect(value: unknown) {
    const copy = new Map(map);
    return { checked: signal.value, widget: value instanceof Widget, entry: copy.get("enabled"), kind: typeof Widget };
}
`);
    await writeFile(retry, `
declare const KumiUI: { initialize: (this: void) => void };
KumiUI.initialize();
export const ready = true;
`);
    async function linkFixture(file, artifact, stamp) {
        check(run(pack, ["compile", file, "--workspace", addonWorkspace, "--sdk-root", root, "--tsconfig", rawConfig,
            "--addon-entry", "--addon-link", stamp, "--dev"], clean));
        const bundle = file.slice(addonWorkspace.length + 1).replace(/\.ts$/u, ".lua");
        await copyFile(join(addonWorkspace, ".kumi/compiler", bundle), join(output, artifact));
    }
    await linkFixture(owner, "link-owner.lua", "fixture-build");
    await linkFixture(reader, "link-reader.lua", "fixture-build");
    await linkFixture(retry, "link-retry.lua", "fixture-build");
    await linkFixture(reader, "link-stale.lua", "older-build");
    const retryAlias = join(addonWorkspace, "retry-alias.ts");
    await writeFile(retryAlias, 'export { ready } from "./linked-retry";\n');
    const fragmentEntries = [];
    for (const [file, name, mode] of [
        [owner, "owner"], [reader, "reader"], [retry, "retry"], [retryAlias, "retry-alias"],
        [pluginEntry, "external", "external"], [pluginEntry, "embedded", "embeddable"],
    ]) {
        const fragment = join(output, `package-${name}.kumi`);
        check(run(pack, ["compile", file, "--workspace", addonWorkspace, "--sdk-root", root, "--tsconfig", addonConfig,
            "--addon-entry", "--addon-link", "fixture-build", "--addon-fragments", "--compile-output", fragment,
            ...(mode ? ["--addon-plugin", mode] : [])], clean));
        fragmentEntries.push({ fragment, lua: join(output, `package-${name}.lua`) });
    }
    const prelude = join(output, "package-prelude.lua");
    const packaged = await linkAddonPackage(fragmentEntries, prelude);
    assert.ok(packaged.shared > 3 && packaged.duplicateBytes > 0);
    assert.deepEqual(await linkAddonPackage(fragmentEntries, prelude, true), packaged);
    await writeFile(registry, stateSource.replace("value = 12", "value = 13"));
    await linkFixture(reader, "link-changed.lua", "fixture-build");
    check(run(pack, args, clean));
    check(run(pack, [...args, "--check"], clean));
    check(run(pack, ["compile", scopeEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", collectionEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", reactivityEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", scheduledEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", layoutEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", kumiLayoutEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", gridEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", tokensEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", classesEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", decoratedEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", cvarsEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", eventsEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", startupEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", fontEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", roundingEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", reparentEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", nativeFlowEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", placementEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", secureStateEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", surfacesEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", secureControlsEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", specialWindowEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", classColorsEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", playerMapEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", auraContainerEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", auraCountdownEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", animationSpecEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", animationCycleEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", viewNodesEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", nativeViewEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", wowEntry, ...args.slice(2)], clean));
    check(run(pack, ["compile", revealEntry, ...args.slice(2)], clean));
    await copyFile(join(root, ".kumi/compiler/status-panel.lua"), nativePath);
    await copyFile(join(root, ".kumi/compiler/scope.lua"), join(output, "scope-native.lua"));
    await copyFile(join(root, ".kumi/compiler/collections.lua"), join(output, "collections-native.lua"));
    await copyFile(join(root, ".kumi/compiler/reactivity.lua"), join(output, "reactivity-native.lua"));
    await copyFile(join(root, ".kumi/compiler/scheduled-scope.lua"), join(output, "scheduled-native.lua"));
    await copyFile(join(root, ".kumi/compiler/static-layout.lua"), join(output, "layout-native.lua"));
    await copyFile(join(root, ".kumi/compiler/kumi-layout.lua"), join(output, "kumi-layout-native.lua"));
    await copyFile(join(root, ".kumi/compiler/grid-tracks.lua"), join(output, "grid-native.lua"));
    await copyFile(join(root, ".kumi/compiler/css-tokens.lua"), join(output, "tokens-native.lua"));
    await copyFile(join(root, ".kumi/compiler/style-classes.lua"), join(output, "classes-native.lua"));
    await copyFile(join(root, ".kumi/compiler/decorated-module.lua"), join(output, "decorated-native.lua"));
    await copyFile(join(root, ".kumi/compiler/cvars.lua"), join(output, "cvars-native.lua"));
    await copyFile(join(root, ".kumi/compiler/event-dispatcher.lua"), join(output, "events-native.lua"));
    await copyFile(join(root, ".kumi/compiler/addon-start.lua"), join(output, "startup-native.lua"));
    await copyFile(join(root, ".kumi/compiler/font-cache.lua"), join(output, "font-native.lua"));
    await copyFile(join(root, ".kumi/compiler/rounded-texture.lua"), join(output, "rounding-native.lua"));
    await copyFile(join(root, ".kumi/compiler/reparent-frame.lua"), join(output, "reparent-native.lua"));
    await copyFile(join(root, ".kumi/compiler/layout-view.lua"), join(output, "native-flow.lua"));
    await copyFile(join(root, ".kumi/compiler/placement.lua"), join(output, "placement-native.lua"));
    await copyFile(join(root, ".kumi/compiler/secure-state.lua"), join(output, "secure-state-native.lua"));
    await copyFile(join(root, ".kumi/compiler/css-surfaces.lua"), join(output, "surfaces-native.lua"));
    await copyFile(join(root, ".kumi/compiler/secure-controls.lua"), join(output, "secure-controls-native.lua"));
    await copyFile(join(root, ".kumi/compiler/special-window.lua"), join(output, "special-window-native.lua"));
    await copyFile(join(root, ".kumi/compiler/class-colors.lua"), join(output, "class-colors-native.lua"));
    await copyFile(join(root, ".kumi/compiler/map-position.lua"), join(output, "player-map-native.lua"));
    await copyFile(join(root, ".kumi/compiler/aura-container.lua"), join(output, "aura-container-native.lua"));
    await copyFile(join(root, ".kumi/compiler/aura-countdown.lua"), join(output, "aura-countdown-native.lua"));
    await copyFile(join(root, ".kumi/compiler/spec.lua"), join(output, "animation-spec-native.lua"));
    await copyFile(join(root, ".kumi/compiler/cycle.lua"), join(output, "animation-cycle-native.lua"));
    await copyFile(join(root, ".kumi/compiler/view-nodes.lua"), join(output, "view-nodes-native.lua"));
    await copyFile(join(root, ".kumi/compiler/native-view.lua"), join(output, "native-view-native.lua"));
    await copyFile(join(root, ".kumi/compiler/index.lua"), join(output, "wow-native.lua"));
    await copyFile(join(root, ".kumi/compiler/native.lua"), join(output, "reveal-native.lua"));
    const native = await readFile(nativePath, "utf8");
    assert(!/lualib_bundle|__TS__|\brequire\s*\(/u.test(native), "native bundle depends on TSTL or require");
    const wow = await readFile(join(output, "wow-native.lua"), "utf8");
    assert(!/lualib_bundle|__TS__|\brequire\s*\(/u.test(wow), "WoW adapter depends on TSTL or require");

    function compileFixture(file) {
        return run(pack, ["compile", relative(root, file), "--workspace", root, "--dev"], clean);
    }
    const circular = compileFixture(cycle);
    assert.equal(circular.status, 1, circular.stderr);
    assert.match(circular.stderr, /Circular runtime import:.*cycle\.ts.*dependent\.ts.*cycle\.ts/u);
    await writeFile(unsupported, "export function old(): boolean { return false; }\n");
    check(compileFixture(unsupported));
    const original = join(root, ".kumi/compiler/unsupported.lua");
    const firstOutput = await readFile(original, "utf8");
    await writeFile(unsupported, "export function old(): boolean { return true; }\n");
    check(compileFixture(unsupported));
    const validOutput = await readFile(original, "utf8");
    assert.notEqual(validOutput, firstOutput, "successful compilation did not publish its new output");
    await writeFile(unsupported, "class Base {}\nconst alias = Base;\nexport class UserClass extends alias {}\n");
    const invalid = compileFixture(unsupported);
    assert.equal(invalid.status, 1, invalid.stderr);
    assert.match(invalid.stderr, /unsupported\.ts:3:1: Class inheritance/u);
    assert.equal(await readFile(original, "utf8"), validOutput, "failed compilation replaced its last output");
    const lookalike = join(fixtures, "lookalike.ts");
    // The standalone frontend only trusts the resolved SDK factories, never a lookalike.
    for (const [factory, args] of [["ok", "() => {}"], ["setmetatable", "{}, {}"], ["createOnUpdateDriver", ""], ["gameButton", '"shop"'], ["railButton", '"bags", "bag"']]) {
        await writeFile(lookalike, "function " + factory + "(...args: unknown[]) { return args; }\nexport const view = " + factory + "(" + args + ");\n");
        const rejected = compileFixture(lookalike);
        assert.equal(rejected.status, 1, factory + " must resolve to the SDK declaration");
        assert.match(rejected.stderr, /Module initialization requires static data/);
    }
    const implicit = compileFixture(receiver);
    assert.equal(implicit.status, 1, implicit.stderr);
    assert.match(implicit.stderr, /implicit-self\.ts:1:\d+: Method signatures require an explicit this type/u);
    const foreign = compileFixture(structural);
    assert.equal(foreign.status, 1, foreign.stderr);
    assert.match(foreign.stderr, /Collection receiver has no proven native representation/u);
    const array = compileFixture(foreignArray);
    assert.equal(array.status, 1, array.stderr);
    assert.match(array.stderr, /Array operation requires a proven dense representation/u);
    const detached = compileFixture(detachedMethod);
    assert.equal(detached.status, 1, detached.stderr);
    assert.match(detached.stderr, /A class method requires its receiver at the call site/u);
    const record = compileFixture(foreignRecord);
    assert.equal(record.status, 1, record.stderr);
    assert.match(record.stderr, /Object spread requires a proven native record/u);
    const restEscape = compileFixture(escapingRest);
    assert.equal(restEscape.status, 1, restEscape.stderr);
    const unknownHost = compileFixture(ambient);
    assert.equal(unknownHost.status, 1, unknownHost.stderr);
    assert.match(unknownHost.stderr, /Ambient value has no native host binding/u);
    const changedRecord = compileFixture(replacedRecord);
    assert.equal(changedRecord.status, 1, changedRecord.stderr);
    assert.match(changedRecord.stderr, /Object spread requires a proven native record/u);
    assert.match(restEscape.stderr, /A forwarded rest sequence may only be read or spread/u);
    const impostor = run(pack, ["compile", foreignModule, "--workspace", root, "--tsconfig", foreignModuleConfig], clean);
    assert.equal(impostor.status, 1, impostor.stderr);
    assert.match(impostor.stderr, /foreign-module\.ts:2:\d+: Unsupported WoW decorator/u);
    check(compileFixture(typeOnly));
    check(compileFixture(diamond));
    check(compileFixture(stylesheet));
    await copyFile(join(root, ".kumi/compiler/diamond.lua"), join(output, "diamond.lua"));
    await copyFile(join(root, ".kumi/compiler/stylesheet.lua"), join(output, "stylesheet.lua"));
    await writeFile(join(output, "diagnostics.txt"), circular.stderr + invalid.stderr + implicit.stderr);
} finally {
    await rm(clean, { recursive: true, force: true });
}

// The historical comparison requires a separate typescript-to-lua installation.
const nativeOnly = process.argv.includes("--native-only");
if (!nativeOnly) await compileBaseline();
async function compileBaseline() {
    const ts = load("typescript");
    const { Transpiler } = load("typescript-to-lua");
    const display = { getCurrentDirectory: () => root, getCanonicalFileName: value => value, getNewLine: () => "\n" };
    const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, { ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: error => { throw new Error(ts.formatDiagnostics([error], display)); },
    });
    for (const [file, name] of [
        [entry, "legacy.lua"], [scopeEntry, "scope-legacy.lua"], [collectionEntry, "collections-legacy.lua"],
        [reactivityEntry, "reactivity-legacy.lua"],
        [scheduledEntry, "scheduled-legacy.lua"], [layoutEntry, "layout-legacy.lua"],
        [kumiLayoutEntry, "kumi-layout-legacy.lua"],
        [gridEntry, "grid-legacy.lua"], [tokensEntry, "tokens-legacy.lua"],
        [classesEntry, "classes-legacy.lua"],
        [decoratedEntry, "decorated-legacy.lua"],
        [cvarsEntry, "cvars-legacy.lua"],
        [eventsEntry, "events-legacy.lua"],
        [startupEntry, "startup-legacy.lua"],
        [fontEntry, "font-legacy.lua"], [roundingEntry, "rounding-legacy.lua"],
        [reparentEntry, "reparent-legacy.lua"],
        [nativeFlowEntry, "legacy-flow.lua"],
        [placementEntry, "placement-legacy.lua"],
        [secureStateEntry, "secure-state-legacy.lua"],
        [surfacesEntry, "surfaces-legacy.lua"],
        [secureControlsEntry, "secure-controls-legacy.lua"],
        [specialWindowEntry, "special-window-legacy.lua"],
        [classColorsEntry, "class-colors-legacy.lua"], [playerMapEntry, "player-map-legacy.lua"],
        [auraContainerEntry, "aura-container-legacy.lua"], [auraCountdownEntry, "aura-countdown-legacy.lua"],
        [animationSpecEntry, "animation-spec-legacy.lua"], [animationCycleEntry, "animation-cycle-legacy.lua"], [viewNodesEntry, "view-nodes-legacy.lua"],
        [nativeViewEntry, "native-view-legacy.lua"], [revealEntry, "reveal-legacy.lua"],
    ]) {
        const luaOptions = { ...parsed.options, noEmit: false, noImplicitSelf: true,
            rootDir: root, luaTarget: "5.1", luaBundle: join(output, name), luaBundleEntry: file,
        };
        const host = ts.createCompilerHost(luaOptions);
        if ([decoratedEntry, secureControlsEntry, kumiLayoutEntry].includes(file)) {
            const original = ts.createProgram([file], luaOptions, host);
            const readSource = host.readFile;
            host.readFile = path => {
                const source = readSource(path);
                if (source === undefined) return;
                if (file === decoratedEntry) return transformModuleDeclarations(ts, path, source, { program: original, rejectUnknown: true }) ?? source;
                if (file === kumiLayoutEntry) return transformJsx(ts, path, source) ?? source;
                return transformSecureSnippets(ts, path, source, { program: original, isMarkerSymbol: symbol =>
                    symbol?.name === "secureSnippet" && resolve(symbol.valueDeclaration.getSourceFile().fileName) === join(root, "wow/secure-snippet.ts"),
                }) ?? source;
            };
        }
        const program = ts.createProgram([file], luaOptions, host);
        const errors = ts.getPreEmitDiagnostics(program);
        if (errors.length) throw new Error(ts.formatDiagnostics(errors, display));
        const legacy = new Transpiler().emit({ program });
        if (legacy.diagnostics.length) throw new Error(ts.formatDiagnostics(legacy.diagnostics, display));
    }
}

const python = String.raw`
import json, pathlib, sys
if sys.argv[1]: sys.path.insert(0, sys.argv[1])
import lupa
from lupa.lua51 import LuaRuntime
directory = pathlib.Path(sys.argv[2])
native_view = pathlib.Path(sys.argv[3]).read_text(encoding="utf-8")
quantum = 100
vm = """
function(addon)
    local frames, regions, writes, reads, notifications, hides = 0, 0, 0, 0, 0, 0
    local dep, previous, caption, frame = nil, nil, {}, {}
    local shown, text = true, nil
    local host = { CreateFrame = function(kind)
        assert(kind == "Frame")
        frames = frames + 1
        return frame
    end }
    frame.CreateFontString = function(self, name, layer)
        assert(self == frame and name == nil and layer == "OVERLAY")
        regions = regions + 1
        return caption
    end
    caption.SetText = function(self, value)
        assert(self == caption and shown)
        writes = writes + 1
        text = value
    end
    frame.Hide = function(self)
        assert(self == frame)
        shown = false
        hides = hides + 1
    end
    local function track(value)
        -- The native signal cell owns its graph links. The historical implementation uses dependency().
        if dep == nil then
            assert(type(value) == "table" and value ~= previous)
            dep = value
        end
        assert(value == dep)
        reads = reads + 1
    end
    local function notify(value)
        assert(value == dep)
        notifications = notifications + 1
    end
    local function dependency() return {} end
    local function measure(action)
        local instructions = 0
        debug.sethook(function() instructions = instructions + 100 end, "", 100)
        action()
        debug.sethook()
        return instructions
    end
    local panel
    local mounted = measure(function()
        for i = 1, 1000 do
            previous, dep = dep, nil
            panel = addon.mountStatus(host, "Ready", track, notify, dependency)
        end
    end)
    assert(frames == 1000 and regions == 1000 and writes == 1000 and text == "Kumi: Ready")
    local updated = measure(function()
        for i = 1, 5000 do
            assert(panel.set("On").ok)
            assert(panel.set("Off").ok)
        end
    end)
    assert(writes == 11000 and notifications == 10000 and text == "Kumi: Off")
    assert(panel.set("Off").ok and writes == 11000)
    panel.dispose()
    panel.dispose()
    local rejected = panel.set("After dispose")
    assert(hides == 1 and not rejected.ok and rejected.reason == "Status panel disposed")
    assert(writes == 11000 and notifications == 10000)
    return mounted, updated, frames, regions, writes, reads, notifications, hides
end
"""
report = {"lua": "5.1", "lupa": lupa.__version__, "quantum": quantum, "runs": {}, "nativeView": {}, "reveal": {}}
abi = """
function(addon, native)
    local missing, kept = addon.nilAndFalse(false), addon.nilAndFalse(true)
    assert(missing.empty == nil and missing.flag == nil and missing.chosen == true)
    assert(kept.empty == nil and kept.flag == false and kept.chosen == false)
    assert(addon.mutuallyRecursive(6) == true and addon.mutuallyRecursive(7) == false)
    local order, owner = {}, { label = "format" }
    assert(addon.withReceiver(function()
        order[#order + 1] = "lookup"
        return function(self, amount) assert(self == owner); return self.label .. amount end
    end, function() order[#order + 1] = "owner"; return owner end,
        function() order[#order + 1] = "value"; return 42 end) == "format42")
    assert(table.concat(order, "|") == "lookup|owner|value")
    assert(addon.customCall({ label = "custom", call = function(self, suffix) return self.label .. suffix end }) == "custom!")
    local options = addon.staticOptions()
    assert(#options == 1 and options[1][1] == "alignment" and table.concat(options[1][2], "|") == "start|center|stretch")
    local flags = addon.seededFlags()
    assert(flags.count == 2 and flags.disabled == true)
    local optionOrder = {}
    local assembled = addon.assembleOptions(
        function() optionOrder[#optionOrder + 1] = "first"; return "start" end,
        function() optionOrder[#optionOrder + 1] = "spread"; return { "center", false } end,
        function() optionOrder[#optionOrder + 1] = "last"; return "end" end)
    assert(table.concat(optionOrder, "|") == "first|spread|last" and #assembled == 4
        and assembled[1] == "start" and assembled[2] == "center" and assembled[3] == false and assembled[4] == "end")
    local defaults = addon.destructuredDefaults({ ready = true })
    -- The previous compiler reads the later default before initializing the destructured binding.
    assert(defaults.ready and defaults.secondary and defaults.same == (native and true or nil))
    local explicit = addon.destructuredDefaults({ ready = true, secondary = false }, false)
    assert(explicit.ready and explicit.secondary == false and explicit.same == false)
    local rgb = addon.hexToRGB("#4080FF")
    assert(addon.isRGB(rgb) and not addon.isRGB(nil) and not addon.isRGB({ 1, 0 }))
    assert(addon.rgbaToHex(0.25, 0.5, 1, 0.5) == "#4080ff80")
    assert(math.abs(addon.colorContrast({0, 0, 0}, {1, 1, 1}) - 21) < 0.00001)
    local rest = addon.readRest("Hello", false, nil, true, nil)
    assert(rest.first == "Hello" and rest.before == false and rest.missing == nil
        and rest.after == true and rest.present == 2)
    local function countArgs(prefix, ...)
        local first, missing, third = ...
        if prefix == "dense" then
            assert(first == false and missing == true)
        elseif prefix == "captured" and not native then
            assert(first == false and missing == nil and third == nil)
        else
            assert(first == false and missing == nil and third == true)
        end
        return select("#", ...)
    end
    assert(addon.directArgs(countArgs, false, nil, true, nil) == 4)
    local captured = addon.capturedArgs(countArgs, false, nil, true, nil)
    -- The previous compiler uses unpack(args) for a captured rest table and loses slots after its first hole.
    assert(captured() == (native and 4 or 1))
    assert(addon.denseArgs(countArgs) == 2)
    local tupleReads = 0
    local tuple = addon.readTuple(function() tupleReads = tupleReads + 1; return { false, 9 } end)
    assert(tuple.before == false and tuple.after == false and tupleReads == 1)
    local pattern = addon.readPattern("run-X-Yx")
    assert(pattern.last == 4 and pattern.tokens == "runXYx" and pattern.replacements == 1)
    local frames = 0
    local shared = { __eq = function() return true end }
    CreateFrame = function(...)
        frames = frames + 1
        local kind, name, parent, template, id = ...
        assert(select("#", ...) == 5 and kind == "Frame" and parent == nil)
        if frames == 1 then
            assert(name == "Wizard" and id == 7 and template == "BackdropTemplate, SecureHandlerStateTemplate")
        else assert(name == nil and template == nil and id == nil) end
        return setmetatable({}, shared)
    end
    local registry = addon.frameRegistry()
    assert(registry.secured and not registry.plain and frames == 2)
    CreateFrame = nil
    local status, writes = {}, 0
    status.SetValue = function(self, ...)
        local value, interpolation = ...
        assert(self == status and select("#", ...) == 2 and value == 12 and interpolation == 4)
        writes = writes + 1
    end
    addon.statusValue(status, 12)
    assert(writes == 1)
    local initial = addon.initialLayout()
    assert(initial[1] == 420 and initial[2] == 120)
    assert(addon.enterModule().value == 1 and addon.enterModule().value == 2)
    local scope = addon.createScope()
    assert(scope.current() == nil)
    local outer = scope.run("outer", function()
        assert(scope.current() == "outer")
        local inner = scope.run("inner", function()
            assert(scope.current() == "inner")
            return false, "discarded by scalar ABI"
        end)
        assert(inner.ok and inner.value == false and scope.current() == "outer")
        local failure = scope.run("rejected", function() error("boundary", 0) end)
        assert(not failure.ok and failure.reason == "boundary" and scope.current() == "outer")
        return nil
    end)
    assert(outer.ok and outer.value == nil and scope.current() == nil)

    local frame = {}
    frame.GetSize = function(self)
        assert(self == frame)
        return 420, 120
    end
    local size = addon.size(frame)
    assert(size.width == 420 and size.height == 120)
    local result = addon.readProtected(function() return false, nil, 84, nil end)
    assert(result.success == true and result.visible == false and result.title == nil
        and result.size == 84 and result.trailing == nil)
    assert(addon.readLabel(nil) == "Missing")
    assert(addon.readLabel({ label = false }) == false and addon.readLabel({ label = "" }) == "")
    local left, right = 0, 0
    local function default() right = right + 1; return true end
    assert(addon.readOnce(function() left = left + 1; return false end, default) == false)
    assert(left == 1 and right == 0)
    assert(addon.readOnce(function() left = left + 1; return nil end, default) == true)
    assert(left == 2 and right == 1)
    assert(addon.shouldShow(nil, default) == true and right == 1)
    assert(addon.shouldShow(true, default) == true and right == 2)
    assert(addon.readFields(nil) == nil)
    local reads = {}
    local record = setmetatable({}, { __index = function(_, key)
        reads[#reads + 1] = key
        if key == "visible" then return false end
    end })
    local fields = addon.readFields(record)
    assert(fields.caption == nil and fields.visible == false)
    assert(table.concat(reads, "|") == "label|visible")
    local revision, receivers = 2, 0
    local target = setmetatable({}, {
        __index = function(_, key)
            assert(key == "revision")
            return revision
        end,
        __newindex = function(_, key, value)
            assert(key == "revision")
            revision = value
        end,
    })
    local updates = addon.updateNumber(function() receivers = receivers + 1; return target end)
    assert(updates.old == 2 and updates.current == 2 and updates["local"] == 3 and receivers == 2 and revision == 2)
    local instance = addon.accessorClass()
    assert(instance.initial == true and instance.other == false and instance.toggled == false and instance.changed == true)
    assert(instance.firstReads == 3 and instance.secondReads == 2)
    local value = true
    local external = setmetatable({}, {
        __index = function(_, key) assert(key == "value"); return value end,
        __newindex = function(_, key, next) assert(key == "value"); value = next end,
    })
    assert(addon.writeValue(external, false) == false and value == false)
    local budget = addon.windowBudget(6.5, { work = 2 })
    assert(budget.remaining == 4 and budget.completed == 2 and budget.unlimited == false)
    -- The previous backend emitted Lua's floor modulo for negative inputs.
    assert(budget.remainder == (native and -3 or 1))
    assert(addon.customMath({ max = function(a, b) return a + b + 100 end }) == 103)
    local evaluations = 0
    local function next() evaluations = evaluations + 1; return 42 end
    local trigger = addon.trigger(function(value) assert(value == 42); return false end)
    assert(addon.fireIfPresent(nil, next) == true and evaluations == 0)
    assert(addon.fireIfPresent(trigger.fire, next) == false and evaluations == 1)
    assert(addon.visibleIfPresent(function() evaluations = evaluations + 1 end) == true and evaluations == 2)
    assert(addon.visibleIfPresent(function() evaluations = evaluations + 1; return { visible = false } end) == false and evaluations == 3)
    assert(addon.fireOnTrigger(nil, next) == true and evaluations == 3)
    assert(addon.fireOnTrigger(trigger, next) == false and evaluations == 4)
    assert(addon.postIfPresent(nil, next) == true and addon.postIfPresent({}, next) == true and evaluations == 4)
    local receiver = {}
    receiver.post = function(self, posted) assert(self == receiver and posted == 42); return false end
    assert(addon.postIfPresent(receiver, next) == false and evaluations == 5)
    local order, lane = {}, { normal = true }
    local written = addon.writeLane(
        function() order[#order + 1] = "target"; return lane end,
        function() order[#order + 1] = "key"; return "normal" end,
        function() order[#order + 1] = "value"; return false end)
    assert(written == false and table.concat(order, "|") == "target|key|value|target")
    local control = { a = 0, b = 10 }
    assert(addon.updateLane(function() return control end, function() return -5 end) == 5)
    assert(control.a == 5 and control.b == 5)
    assert(addon.scanLanes() == 5)
    local subject, expected, reads, tests = false, {}, 0, 0
    local function read() reads = reads + 1; return subject end
    local function candidate() tests = tests + 1; return expected end
    assert(addon.selectCase(read, candidate) == "false" and tests == 0)
    subject = expected
    assert(addon.selectCase(read, candidate) == "identity" and tests == 1)
    subject = nil
    assert(addon.selectCase(read, candidate) == "nil" and tests == 2)
    subject = {}
    assert(addon.selectCase(read, candidate) == "other" and tests == 3 and reads == 4)
    local captures = 0
    local captured = addon.capturedRecord(function() captures = captures + 1; return { enabled = false } end)
    assert(captured.enabled == false and captured.copied == false and captures == 1)
    assert(addon.hasFrame({ shown = false, mounted = false }) and not addon.hasFrame(nil))
    if native then
        local same = { __eq = function() return true end }
        setmetatable(subject, same)
        setmetatable(expected, same)
        assert(addon.selectCase(read, candidate) == "other")
    end
    local node, parent, trace = {}, nil, {}
    local function get() trace[#trace + 1] = "base"; return parent end
    local function slot() trace[#trace + 1] = "key"; return "a" end
    local function active() trace[#trace + 1] = "argument"; return false end
    assert(addon.readNested(get, slot, active) == nil and table.concat(trace, "|") == "base")
    parent, trace = { nodes = { a = node } }, {}
    assert(addon.readNested(get, slot, active) == nil and table.concat(trace, "|") == "base|key")
    function node:read(value)
        assert(self == node and value == false)
        trace[#trace + 1] = "call"
        return { done = value }
    end
    trace = {}
    assert(addon.readNested(get, slot, active) == false and table.concat(trace, "|") == "base|key|argument|call")
    local copied, calls = nil, 0
    local function readFlags() calls = calls + 1; return copied end
    assert(addon.optionalFlags(readFlags).visible == true and calls == 1)
    copied = { visible = false, width = 300 }
    local flags = addon.optionalFlags(readFlags)
    assert(flags.visible == false and flags.width == 420 and calls == 2)
    local authored = addon.authoredFlags()
    assert(authored.simple.visible == false and authored.simple.width == nil and authored.width.width == 420)
    assert(math.abs(authored.simple.angle - math.pi / 2) < 0.00001)
    assert(addon.initialVisibility == false and addon.initialWidth == 420)
    local records = addon.copyFlags()
    assert(records.defaults.count == 1 and records.first.count == 1 and records.second.count == 2)
    assert(records.second.value == false and records.second.visible == false and records.defaults.visible == nil)
    GetTime = function(...) assert(select("#", ...) == 0); return 42 end
    local opaque = setmetatable({}, { __index = function() error("opaque value was indexed") end })
    issecretvalue = function(value) return rawequal(value, opaque) end
    local secret = addon.readHostValue(opaque)
    assert(secret.secret and secret.readable == nil and secret.time == 42)
    issecretvalue = nil
    local readable = addon.readHostValue(false)
    assert(not readable.secret and readable.readable == false and addon.registryValue(opaque, false) == false)
    local cache, targets, defaults = {}, 0, 0
    local function target() targets = targets + 1; return cache end
    local function default() defaults = defaults + 1; return false end
    assert(addon.cachedFlag(target, default) == false and cache.flag == false)
    -- The previous compiler reads its receiver again when returning ??=.
    assert(addon.cachedFlag(target, default) == false and targets == (native and 2 or 4) and defaults == 1)
    local edges = addon.numericExtremes(-math.huge)
    assert(edges.min == -math.huge and edges.max == 1 and not edges.finite)
    if native then
        local invalid = addon.numericExtremes(0 / 0)
        assert(invalid.min ~= invalid.min and invalid.max ~= invalid.max and not invalid.finite)
    end
end
"""
collection_abi = """
function(addon, native)
    local entries = {}
    local map = addon.readMap(function(key, value)
        entries[#entries + 1] = key .. ":" .. tostring(value)
    end)
    assert(map.first == false and map.second == true and map.size == 2)
    assert(table.concat(entries, "|") == "first:false|second:nil")
    local owned = addon.readOwned()
    assert(owned.value == 13 and owned.contains == true)
    local slots = {}
    local layout = addon.denseLayout(function(value) slots[#slots + 1] = value end)
    assert(table.concat(slots, "|") == "changed|second")
    assert(layout.length == 1 and layout.removed == "second" and layout.first == "changed" and layout.final == 0)
    local range = addon.denseSlice(-2)
    assert(#range.selected == 1 and range.selected[1] == true and range.last == 2)
    assert(#range.full == 3 and range.full[1] == false and range.full[3] == false)
    local bindings = {}
    addon.bindingLoops(function(name, shown) bindings[#bindings + 1] = name .. ":" .. tostring(shown) end)
    assert(table.concat(bindings, "|") == "first:false|second:true|first:false|second:false")
    local shortened = addon.spliceSlots(-3, 2)
    assert(shortened.values[1] == true and shortened.values[2] == true and shortened.values[3] == false
        and shortened.values[5] == true)
    -- The historical splice drops a shifted false. The native dense sequence keeps it.
    if native then assert(#shortened.values == 5 and shortened.values[4] == false) else assert(shortened.values[4] == nil) end
    assert(#shortened.removed == 2 and shortened.removed[1] == false and shortened.removed[2] == true)
    if native then
        assert(#addon.denseSlice(math.huge).selected == 0)
        assert(#addon.denseSlice(-math.huge).selected == 2)
        assert(#addon.denseSlice(0 / 0).selected == 2)
    end
    local lookup, identity = addon.weakLookup(), {}
    lookup.set(identity, false)
    assert(lookup.has(identity) and lookup.get(identity) == false and not lookup.has({}))
    assert(lookup.delete(identity) and not lookup.delete(identity) and not lookup.has(identity))
    if native then
        lookup.set(identity, nil)
        assert(lookup.has(identity) and lookup.get(identity) == nil)
        local visited = {}
        assert(addon.observeMutations(function(key) visited[#visited + 1] = key end) == 1)
        assert(table.concat(visited, "|") == "first|old tail|new head")
        local unusual = addon.mapSpecialKeys(0 / 0)
        assert(unusual.nilPresent and unusual.nilValue == false and unusual.nanValue)
    end
end
"""
reactive_abi = """
function(core)
    local queued = {}
    local scheduler = {
        frames = {},
        enqueue = function(task) queued[task] = true end,
        dequeue = function(task) queued[task] = nil end,
        protect = function(job)
            local success, value = pcall(job)
            if success then return { ok = true, value = value } end
            return { ok = false, reason = tostring(value) }
        end,
    }
    local function flush()
        local job = next(queued)
        while job do
            queued[job] = nil
            assert(job[4](job) == nil)
            job = next(queued)
        end
    end

    local scope = core.createScope(scheduler)
    local enabled, left, right = core.ref(true), core.ref(1), core.ref(10)
    local reads, changes = 0, {}
    local selected = scope.computed(function()
        reads = reads + 1
        if enabled.value then return left.value end
        return right.value
    end, "Selected")
    local watching = scope.watch(function()
        local result = selected.value
        assert(result.ok)
        return result.value
    end, function(value, previous)
        changes[#changes + 1] = tostring(previous) .. ":" .. tostring(value)
    end, true)
    assert(watching.ok and reads == 1 and changes[1] == "nil:1")
    right.value = 11
    assert(next(queued) == nil)
    left.value = 2
    left.value = 3
    assert(reads == 1)
    flush()
    assert(reads == 2 and changes[2] == "1:3")
    enabled.value = false
    flush()
    assert(reads == 3 and changes[3] == "3:11")
    left.value = 4
    assert(next(queued) == nil)
    right.value = 12
    assert(next(queued) ~= nil)
    watching.value()
    assert(next(queued) == nil and reads == 3 and #changes == 3)

    local source = core.ref(0)
    local rejected = scope.watchEffect(function()
        local value = source.value
        error("failed setup " .. tostring(value), 0)
    end)
    assert(not rejected.ok and rejected.reason == "failed setup 0")
    source.value = 1
    assert(next(queued) == nil)

    local allow = core.ref(false)
    local a, b
    a = scope.computedResult(function() return b.value end, "A")
    b = scope.computedResult(function()
        if allow.value then return { ok = true, value = false } end
        return a.value
    end, "B")
    local cycle = a.value
    assert(not cycle.ok and cycle.reason == "Circular computed dependency: A -> B -> A")
    allow.value = true
    local recovered = a.value
    assert(recovered.ok and recovered.value == false)
    assert(scope.dispose().ok and not scope.isActive())
    assert(not selected.value.ok and not a.value.ok and next(queued) == nil)

    local cleanup = core.createScope(scheduler)
    local unregister
    local visited = {}
    cleanup.onDispose(function() visited[#visited + 1] = "first"; unregister() end)
    unregister = cleanup.onDispose(function()
        visited[#visited + 1] = "second"
        return { ok = false, reason = "reported failure" }
    end).value
    cleanup.onDispose(function() visited[#visited + 1] = "third"; error("thrown failure", 0) end)
    cleanup.onDispose(function() visited[#visited + 1] = "fourth" end)
    local result = cleanup.dispose()
    assert(not result.ok and result.reason == "reported failure")
    assert(table.concat(visited, "|") == "first|second|third|fourth" and cleanup.dispose().ok)
end
"""
scheduled_abi = """
function(fixture)
    local pending, frames = nil, 0
    local trace, errors, timers = {}, {}, {}
    local function clock(seconds, callback)
        local timer = { seconds = seconds, callback = callback }
        timers[#timers + 1] = timer
        return function() timer.callback = nil end
    end
    local driver = {
        start = function(step)
            pending = step
            return function() if pending == step then pending = nil end end
        end,
    }
    local function drain()
        for frame = 1, 150 do
            local step = pending
            if not step then return end
            frames = frames + 1
            if step() == nil and pending == step then pending = nil end
        end
        error("frame scheduler did not settle")
    end
    local engine = fixture.scheduledScope(clock, function(failure)
        errors[#errors + 1] = failure.reason
    end, { maxJobs = 2, driver = driver })
    local scheduler, scope = engine.scheduler, engine.scope
    local source = engine.ref(false)
    assert(scope.watch(function() return source.value end, function(value, previous)
        assert(value == true and previous == false)
        trace[#trace + 1] = "effect"
    end).ok)
    scheduler.queue(function() source.value = true end)
    scheduler.nextTick(function() trace[#trace + 1] = "tick" end)
    local canceled = function() error("Canceled job was dispatched") end
    scheduler.queue(canceled)
    scheduler.cancel(canceled)
    drain()
    -- A single flush drains the source and its effect before the deferred tick.
    assert(frames == 2 and table.concat(trace, "|") == "effect|tick" and #errors == 0)
    local runs = 0
    local function repeats()
        runs = runs + 1
        scheduler.queue(repeats)
    end
    scheduler.queue(repeats)
    drain()
    assert(runs == 100 and errors[1] == "Reactive updates did not settle" and #errors == 1)

    local routine = engine.createRoutine(scheduler, {
        function() trace[#trace + 1] = "routine start" end,
        engine.wait(2),
        function() trace[#trace + 1] = "routine finish" end,
    })
    assert(routine.start().ok and #timers == 1 and timers[1].seconds == 2)
    assert(table.concat(trace, "|") == "effect|tick|routine start")
    timers[1].callback()
    drain()
    assert(table.concat(trace, "|") == "effect|tick|routine start|routine finish" and #errors == 1)
    assert(routine.start().ok and #timers == 2)
    routine.cancel()
    assert(timers[2].callback == nil and scope.dispose().ok and pending == nil)
    local runtime = fixture.scopedRuntime(clock, { driver = driver })
    local parent = runtime.scope()
    local child = parent.fork()
    local missing = fixture.scopedComputed(nil, function() error("unscoped read") end)
    assert(missing.ok and not missing.value.value.ok
        and missing.value.value.reason == "computed Counter: Reactive subscriptions require an active scope")
    local owned = fixture.scopedComputed(child, function() return 7 end)
    assert(owned.ok and owned.value.value.ok and owned.value.value.value == 7)
    local observed, updates = engine.ref(false), 0
    assert(child.watchEffect(function()
        local on = observed.value
        if on then updates = updates + 1 end
    end).ok)
    observed.value = true
    assert(pending ~= nil and updates == 0)
    assert(parent.dispose().ok and not child.isActive() and pending == nil)
    assert(not owned.value.value.ok)
    observed.value = false
    drain()
    assert(updates == 0 and runtime.errors.value == nil)
    return frames
end
"""
store_abi = """
function(fixture, quantum)
    local frames, cells, writes, pending, last = 0, 0, 0, nil, {}
    local reads, values = { enabled = 0, count = 0, unobserved = 0 }, { enabled = false, count = 0, unobserved = 7 }
    local function read(key)
        reads[key] = reads[key] + 1
        return values[key]
    end
    local driver = {
        start = function(step)
            assert(pending == nil)
            pending = step
            return function() if pending == step then pending = nil end end
        end,
    }
    local runtime = fixture.scopedRuntime(function() error("unexpected timer") end, { driver = driver })
    local view = {
        CreateFrame = function()
            frames = frames + 1
            local frame = {}
            frame.CreateCell = function(self, key)
                assert(self == frame)
                cells = cells + 1
                local cell = {}
                cell.SetText = function(owner, text)
                    assert(owner == cell)
                    writes = writes + 1
                    last[key] = text
                end
                return cell
            end
            return frame
        end,
    }
    local function measure(work)
        local instructions = 0
        debug.sethook(function() instructions = instructions + quantum end, "", quantum)
        work()
        debug.sethook()
        return instructions
    end
    local scope, store
    local mounted = measure(function()
        for i = 1, 200 do
            scope = runtime.scope()
            local result = fixture.mountSettings(view, scope, read)
            assert(result.ok)
            store = result.value
        end
    end)
    assert(frames == 200 and cells == 400 and writes == 400 and not pending)
    assert(reads.enabled == 200 and reads.count == 200 and reads.unobserved == 0)
    assert(last.enabled == "Off" and last.count == "0")
    local function frame()
        local step = assert(pending)
        assert(step() == nil and pending == step)
        pending = nil
    end
    local updated = measure(function()
        for i = 1, 1000 do
            values.enabled = not values.enabled
            store.sync("enabled")
            frame()
        end
    end)
    assert(frames == 200 and cells == 400 and writes == 1400 and not pending)
    local measuredWrites = writes
    assert(reads.enabled == 1200 and reads.count == 200 and reads.unobserved == 0)
    assert(last.enabled == "Off" and last.count == "0")
    store.sync("unobserved")
    store.sync("enabled")
    assert(reads.unobserved == 0 and not pending)
    values.count = 12
    store.sync()
    frame()
    assert(last.count == "12" and writes == 1401 and reads.count == 201 and reads.unobserved == 0)
    assert(scope.dispose().ok and runtime.errors.value == nil)
    values.enabled = true
    store.sync("enabled")
    assert(not pending and writes == 1401)
    return mounted, updated, frames, cells, measuredWrites
end
"""
persisted_abi = """
function(fixture)
    local ledger, pending, rejecting = {}, nil, false
    local storage = {
        read = function() return { ok = true, value = { enabled = false, count = 0, unknown = 8 } } end,
        write = function(candidate)
            ledger[#ledger + 1] = candidate
            if rejecting then return { ok = false, reason = "storage unavailable" } end
            return { ok = true }
        end,
    }
    local driver = { start = function(step)
        pending = step
        return function() if pending == step then pending = nil end end
    end }
    local runtime = fixture.scopedRuntime(function() error("unexpected timer") end, { driver = driver })
    local scope = runtime.scope()
    local function frame()
        local step = assert(pending)
        assert(step() == nil and pending == step)
        pending = nil
    end
    local store = fixture.persistedSettings(scope, storage)
    assert(store.enabled == false and store.count == 0 and store.unobserved == 7)
    assert(store.unknown == nil and #ledger == 0)
    local changes = {}
    assert(scope.watch(function() return store.count end,
        function(value) changes[#changes + 1] = value end).ok)

    rejecting = true
    local patch = store["$patch"]
    local rejected = patch({ count = 5, enabled = true })
    assert(not rejected.ok and string.find(rejected.reason, "storage unavailable", 1, true))
    assert(ledger[1].count == 5 and ledger[1].enabled == true)
    assert(store.count == 0 and store.enabled == false)
    assert(not patch({ missing = true }).ok and #ledger == 1)
    if pending then frame() end
    assert(#changes == 0)

    rejecting = false
    assert(patch({ count = 5, enabled = true }).ok and store.count == 5 and store.enabled)
    assert(#ledger == 2 and ledger[2].count == 5 and ledger[2].enabled and ledger[2].unobserved == 7)
    assert(patch({ count = 5 }).ok and #ledger == 2)
    frame()
    assert(changes[1] == 5 and #changes == 1)
    assert(scope.dispose().ok and pending == nil)
end
"""
grid_abi = """
function(module)
    local tracks = module.parseGridTracks("repeat(2, 20PX minmax(0, 1fr)) auto")
    assert(#tracks == 5 and tracks[1].size == 20 and tracks[2].factor == 1 and tracks[2].minimum == 0)
    assert(tracks[3].size == 20 and tracks[4].factor == 1 and tracks[5].kind == "auto")
    assert(module.parseGridTracks("1e2px")[1].size == 100)
    for _, invalid in ipairs({ "repeat(0, 1fr)", "repeat(1025, 1fr)", "repeat(2, repeat(2, 1fr))", "-1.5px", "1éfr" }) do
        assert(module.parseGridTracks(invalid) == nil)
    end
    assert(module.parseGridSpan("  SPAN +2 ") == 2 and module.parseGridSpan("span 0") == nil)
end
"""
tokens_abi = """
function(module)
    local top = { width = 1 }
    local border = { top = top, bottom = { width = 2 } }
    local padding = { 1, 2 }
    local base = { border = border, padding = padding, opacity = 0.5, styleTokens = {
        { path = { "border", "top", "width" }, kind = "length", token = "--edge", fallback = 1 },
        { path = { "padding", 0 }, kind = "length", token = "--edge", fallback = 1 },
        { path = { "opacity" }, kind = "opacity", token = "--opacity", fallback = 0.5 },
        { path = { "display" }, kind = "enum", token = "--display", values = { "flex", "grid" } },
        { path = { "backgroundImage" }, kind = "backgroundImage", token = "--image" },
    } }
    local missing = module.resolveCssTokens(base, function() return { ok = true } end)
    assert(missing.ok and missing.value == base)
    local changed, reads = {}, {}
    changed["--edge"], changed["--opacity"], changed["--display"] = "4px", "0.5", "grid"
    changed["--image"] = 'url("./art/preview.tga")'
    local function resolve(token)
        reads[token] = (reads[token] or 0) + 1
        return { ok = true, value = changed[token] }
    end
    local applied = module.resolveCssTokens(base, resolve)
    local result = applied.value
    assert(applied.ok and result ~= base and result.border ~= border and result.border.top.width == 4)
    assert(result.border.bottom == border.bottom and top.width == 1)
    assert(result.padding ~= padding and result.padding[1] == 4 and result.padding[2] == 2 and padding[1] == 1)
    assert(result.opacity == 0.5 and result.display == "grid" and result.backgroundImage.path == "./art/preview.tga")
    assert(reads["--edge"] == 1 and reads["--opacity"] == 1)
    changed["--edge"] = "invalid"
    local rejected = module.resolveCssTokens(base, resolve)
    assert(not rejected.ok and rejected.reason == "Invalid CSS token --edge for border.top.width: invalid")
    local new = { path = { "color" }, token = "--color", kind = "color" }
    local merged = module.mergeCssTokens(base.styleTokens, { opacity = 1, styleTokens = { new } })
    assert(#merged == 5 and merged[1] == base.styleTokens[1] and merged[3] == base.styleTokens[4] and merged[5] == new)
end
"""
classes_abi = """
function(module)
    local first = { when = { "hover" }, paint = { opacity = 0.8 } }
    local second = { when = { "focus" }, paint = { opacity = 0.9 } }
    local wide, narrow = {}, {}
    local token = { kind = "opacity", path = { "opacity" }, token = "--fade" }
    local base = { className = "card", opacity = 0.4, styleTokens = { token }, stateStyles = { first }, mediaStyles = { wide } }
    local variant = { className = "wide", color = "#ffffff" }
    local inline = { opacity = 1, stateStyles = { second }, mediaStyles = { narrow } }
    local resolved = module.resolveStyleClasses({ "", "layout", base, variant }, inline)
    assert(resolved.className == "layout card wide" and resolved.style.className == nil)
    local style = resolved.style
    assert(style.opacity == 1 and style.color == "#ffffff" and style.styleTokens == nil)
    assert(style.stateStyles[1] == first and style.stateStyles[2] == second and #style.stateStyles == 2)
    assert(style.mediaStyles[1] == wide and style.mediaStyles[2] == narrow and #style.mediaStyles == 2)
    assert(base.opacity == 0.4 and #base.styleTokens == 1 and #base.stateStyles == 1 and #base.mediaStyles == 1)
end
"""
media_abi = """
function(fixture)
    local pending
    local driver = { start = function(step)
        pending = step
        return function() if pending == step then pending = nil end end
    end }
    local runtime = fixture.scopedRuntime(function() error("unexpected timer") end, { driver = driver })
    local scope = runtime.scope()
    local result = fixture.scopedMedia(scope)
    assert(result.ok)
    local media = result.value
    local observer = media.observer
    local min = observer.matches({ minWidth = "compact" })
    local max = observer.matches({ maxWidth = "compact" })
    assert(min == observer.matches({ minWidth = "compact" }) and min.value == false and max.value == true)
    assert(media.query.value == false and #media.element.mediaReads == 1)
    media.element.mediaReads[1](observer, scope)
    observer.resize(480)
    local step = assert(pending)
    assert(step() == nil and observer.breakpoint.value == "compact")
    pending = nil
    assert(media.query.value == true and min.value == true and max.value == true)
    observer.resize(900)
    assert(observer.breakpoint.value == "wide" and max.value == false and pending == nil)
    assert(scope.dispose().ok)
    observer.resize(0)
    assert(pending == nil and media.query.value == true and runtime.errors.value == nil)
end
"""
text_abi = """
function(fixture)
    local reads = 0
    local current = { ok = true, value = 42 }
    local source = setmetatable({}, { __index = function(_, name)
        if name == "constructor" then return nil end
        assert(name == "value")
        reads = reads + 1
        return current
    end })
    local text = fixture.textBinding(source)
    assert(text.isBinding and not text.isSourceBinding and text.nested == text.single and reads == 0)
    assert(text.binding.constructor == text.nested.constructor)
    local value = text.binding.value
    assert(value.ok and value.value == "Preset: 42!" and reads == 1)
    current = { ok = false, message = "missing text" }
    assert(text.binding.value == current and reads == 2)
end
"""
host_settings_abi = """
function(fixture)
    local secret = {}
    local restricted = setmetatable({ owner = true }, { __index = function(_, key)
        assert(key == "value")
        return secret
    end })
    local style = fixture.styleEnvironment(function(name)
        return { ok = true, value = name == "--inherited" and "#123456" or nil }
    end, {
        ["--alias"] = "var(--inherited)", ["--first"] = "var(--second)",
        ["--second"] = "var(--first, #ff0000)", ["--restricted"] = restricted,
    }, function(value) return value == secret end)
    assert(style("var(--alias)").value == "#123456")
    assert(style("var(--first)").value == "#ff0000" and style("var(--first)").value == "#ff0000")
    assert(style("var(--restricted, var(--missing, #abcdef))").value == "#abcdef")
    assert(style("var(not-custom, #fff)").value == nil)
    local data = { compact = "0", count = "0", size = "wide" }
    local writes = 0
    local cvars = fixture.settingsCVars({
        read = function(name) return data[name] end,
        readDefault = function(name) return data[name] end,
        write = function(name, value) writes = writes + 1; data[name] = value; return { ok = true } end,
    })
    assert(cvars.read("compact") == false and cvars.read("count") == 0 and cvars.readDefault("size") == "wide")
    assert(cvars.write("compact", true).ok and data.compact == "1" and writes == 1)
    assert(not cvars.write("count", 9).ok and not cvars.register("size", "small").ok and writes == 1)
end
"""
color_abi = """
function(fixture)
    local pending
    local driver = { start = function(step)
        pending = step
        return function() if pending == step then pending = nil end end
    end }
    local runtime = fixture.scopedRuntime(function() error("unexpected timer") end, { driver = driver })
    local scope = runtime.scope()
    local low, high = {0, 0, 0, 0}, {1, 1, 1, 1}
    local first, second, later = {}, {}, {}
    local time, writes = 0, 0
    local colors
    colors = fixture.createColorTransitions(scope, {
        now = function() return time end,
        maxStep = 1,
        paint = function(key, value)
            key.alpha = value[4]
            writes = writes + 1
            if key == first and value[4] == 1 then
                assert(colors.start(later, low, high, 1, "linear") == nil)
            end
        end,
    })
    assert(colors.start(first, low, high, 1, "linear") == nil)
    assert(colors.start(second, low, high, 1, "linear") == nil and colors.count() == 2)
    time = 0.25
    assert(colors.advance(time) == nil and first.alpha == 0.25 and second.alpha == 0.25 and writes == 2)
    assert(colors.flush() == nil and first.alpha == 1 and second.alpha == 1 and writes == 4)
    assert(colors.running(later) and colors.count() == 1 and later.alpha == nil)
    assert(scope.dispose().ok and colors.count() == 0 and pending == nil)
end
"""
hooks_abi = """
function(fixture)
    local protected, lockdown = true, true
    InCombatLockdown = function() return lockdown end
    local didReport = 0
    geterrorhandler = function() return function(reason)
        assert(reason == "hook error")
        didReport = didReport + 1
    end end
    local runtime = fixture.scopedRuntime(function() error("unexpected timer") end, {})
    local scope = runtime.scope()
    local installs, delivery = 0, nil
    local frame = {
        IsForbidden = function() return false end,
        IsProtected = function() return protected, false end,
        HasScript = function(_, script) return script == "OnEnter" end,
        HookScript = function(_, script, callback)
            assert(script == "OnEnter")
            installs = installs + 1
            delivery = callback
        end,
    }
    assert(not fixture.hookScript(frame, "OnEnter", function() end, scope).ok and installs == 0)
    lockdown = false
    local actions, follower = 0, nil
    local first = fixture.hookScript(frame, "OnEnter", function(self, ...)
        local flag, gap, later, trailing = ...
        assert(self == frame and flag == false and gap == nil and later == 43 and trailing == nil)
        assert(select("#", ...) == 4)
        actions = actions + 1
        if not follower then
            follower = fixture.hookScript(frame, "OnEnter", function() actions = actions + 10 end, scope)
            assert(follower.ok)
        else error("hook error", 0) end
    end, scope)
    assert(first.ok and installs == 1)
    delivery(frame, false, nil, 43, nil)
    assert(actions == 1 and didReport == 0)
    delivery(frame, false, nil, 43, nil)
    assert(actions == 12 and didReport == 1 and installs == 1)
    assert(scope.dispose().ok)
    delivery(frame, false, nil, 43, nil)
    assert(actions == 12 and didReport == 1)
    InCombatLockdown = nil
    geterrorhandler = nil
end
"""
protected_layout_abi = """
function(fixture)
    local lockdown, pending, event, registered = true, nil, nil, false
    local frames = 0
    InCombatLockdown = function() return lockdown end
    CreateFrame = function(kind)
        assert(kind == "Frame")
        frames = frames + 1
        return {
            SetScript = function(_, script, callback) assert(script == "OnEvent"); event = callback end,
            RegisterEvent = function(_, name) assert(name == "PLAYER_REGEN_ENABLED" and not registered); registered = true end,
            UnregisterEvent = function(_, name) assert(name == "PLAYER_REGEN_ENABLED" and registered); registered = false end,
        }
    end
    local runtime = fixture.scopedRuntime(function() error("unexpected timer") end, { driver = { start = function(step)
        pending = step
        return function() if pending == step then pending = nil end end
    end } })
    local scope = runtime.scope()
    local target, writes, position = 12, 0, nil
    assert(not fixture.createProtectedLayoutUpdate(function() error("unscoped write") end).ok and frames == 0)
    local update = fixture.createProtectedLayoutUpdate(function()
        assert(not lockdown)
        writes, position = writes + 1, target
    end, { scope = scope, prewarm = true })
    assert(update.ok and frames == 1 and not registered)
    local request = update.value.request
    assert(request().ok and request().ok and registered and pending == nil and writes == 0)
    target, lockdown = 36, false
    event()
    assert(not registered and pending ~= nil and writes == 0)
    local step = pending
    assert(step() == nil and position == 36 and writes == 1)
    assert(scope.dispose().ok and not request().ok)
    InCombatLockdown, CreateFrame = nil, nil
end
"""
providers_abi = """
function(fixture)
    local runtime = fixture.scopedRuntime(function() error("unexpected timer") end, {})
    local scope = runtime.scope()
    local source, phases = { enabled = false }, {}
    local result = fixture.scopedProviders(scope, source, function(phase) phases[#phases + 1] = phase end)
    assert(result.ok and table.concat(phases, "|") == "initialize")
    local data = result.value
    assert(data.source == source and data.panel.source == source and data.panel.enabled == false)
    assert(data.copied ~= source and data.copied.enabled == false and data.plain.isReady == true)
    source.enabled = true
    assert(data.panel.enabled == true and data.copied.enabled == false)
    assert(scope.dispose().ok and table.concat(phases, "|") == "initialize|destroy")
    local cycle = fixture.providerCycle()
    assert(not cycle.ok and cycle.reason == "Module settings: circular provider dependency First -> Second -> First")
    local owner = runtime.scope()
    source.enabled = false
    local modules = fixture.scopedModules(owner, source, function(phase) phases[#phases + 1] = phase end)
    assert(not modules.missing.ok and modules.missing.reason:find("panel -> source -> host", 1, true))
    assert(modules.ready.ok and modules.cached.ok and modules.ready.value == modules.cached.value)
    assert(modules.ready.value.source == source and modules.ready.value.copied.enabled == false)
    assert(not modules.cycle.ok and modules.cycle.reason == "Circular module dependency: a -> b -> a")
    assert(not modules.rejected.ok and modules.rejected.reason == "reject module")
    assert(modules.retry.ok and modules.retry.value == source)
    assert(table.concat(phases, "|") == "initialize|destroy|initialize module|rollback module")
    assert(owner.dispose().ok and phases[5] == "dispose module")
end
"""
keyed_abi = """
function(fixture)
    local step
    local driver = { start = function(nextStep)
        assert(step == nil)
        step = nextStep
        return function() if step == nextStep then step = nil end end
    end }
    local runtime = fixture.scopedRuntime(function() error("unexpected timer") end, { driver = driver })
    local owner = runtime.scope()
    local first, second = { id = "a", title = "First" }, { id = "b", title = "Second" }
    local inputs = fixture.scheduledScope(function() error("unexpected timer") end).ref({ first, second })
    local mounted, ordered = {}, {}
    local tree = fixture.keyedRows(inputs)
    local function flush()
        for _ = 1, 10 do
            if not step then return end
            local current = step
            if current() == nil and step == current then step = nil end
        end
        error("keyed rows did not settle")
    end
    assert(tree.props.mount(owner, {
        mount = function(node, scope)
            assert(node.kind == "text")
            local view = { key = node.key }
            mounted[#mounted + 1] = view
            scope.onDispose(function() view.closed = true end)
            local subscription = scope.watch(function() return node.props.value.value end, function(result)
                assert(result.ok)
                view.text = result.value
            end, true)
            if not subscription.ok then return subscription end
            return { ok = true, value = view }
        end,
        order = function(rows) ordered = rows end,
    }) == nil)
    assert(#mounted == 2 and ordered[1] == mounted[1] and ordered[2] == mounted[2])
    assert(mounted[1].text == "First" and mounted[2].text == "Second")
    inputs.value = { second, { id = "a", title = "Updated" } }
    flush()
    assert(#mounted == 2 and ordered[1] == mounted[2] and ordered[2] == mounted[1] and mounted[1].text == "Updated")
    inputs.value = { second }
    flush()
    assert(#ordered == 1 and ordered[1] == mounted[2] and mounted[1].closed and not mounted[2].closed)
    assert(owner.dispose().ok and mounted[2].closed)
    inputs.value = { first }
    flush()
    assert(#mounted == 2 and step == nil)
end
"""
decorated_abi = """
function(fixture)
    local result = fixture.read()
    assert(result.ok and result.value.panel.active == false)
    result.value.panel.flags.active = true
    assert(result.value.panel.active == true)
    local result = fixture.theme()
    assert(result.ok)
    local theme = result.value
    assert(theme.name.value == "Default" and theme.tokens.value.enabled and theme.tokens.value.gap == 5)
    assert(theme.select("Compact").ok)
    assert(theme.name.value == "Compact" and theme.tokens.value.enabled == false and theme.tokens.value.gap == 0)
    assert(not theme.select("Missing").ok and theme.name.value == "Compact")
    assert(theme.select("Default").ok and theme.tokens.value.enabled)
end
"""
cvars_abi = """
function(fixture)
    local settings = { graphicsProjectedTextures = "0", SpellQueueWindow = "0" }
    local writes = 0
    _G.C_CVar = {
        GetCVar = function(name) return settings[name] end,
        GetCVarDefault = function(name) return name == "graphicsProjectedTextures" and "1" or "400" end,
        SetCVar = function(name, value) settings[name] = value; writes = writes + 1; return true end,
        GetCVarInfo = function(name) return settings[name], "1", true, false, nil, false, true end,
    }
    _G.C_Console = { GetAllCommands = function()
        return { { command = "graphicsProjectedTextures", help = "Draw effects", commandType = 3 },
                 { command = "help", commandType = 1 }, { command = "SpellQueueWindow", commandType = 3 } }
    end }
    _G.Enum = { ConsoleCommandType = { Cvar = 3 } }
    local controls = fixture.cvars
    assert(controls.read("graphicsProjectedTextures") == false and controls.read("SpellQueueWindow") == 0)
    assert(controls.readDefault("graphicsProjectedTextures") == true and controls.readDefault("SpellQueueWindow") == 400)
    assert(not controls.write("SpellQueueWindow", 401).ok and writes == 0)
    assert(controls.write("graphicsProjectedTextures", true).ok and settings.graphicsProjectedTextures == "1" and writes == 1)
    local info = fixture.rawCVars.readInfo("graphicsProjectedTextures")
    assert(info.value == "1" and info.account and info.character == false and info.locked == nil and info.secure == false and info.readOnly)
    local entries = fixture.rawCVars.list()
    assert(#entries == 2 and entries[1].name == "graphicsProjectedTextures" and entries[1].help == "Draw effects")
    assert(entries[2].name == "SpellQueueWindow" and entries[2].help == "")
    _G.C_CVar, _G.C_Console, _G.Enum = nil, nil, nil
end
"""
events_abi = """
function(fixture, runtimeFixture, native)
    local frames, reports, changes = {}, {}, {}
    local secret = setmetatable({}, { __tostring = function() error("secret payload was read") end })
    _G.issecretvalue = function(value) return value == secret end
    _G.geterrorhandler = function() return function(reason) reports[#reports + 1] = reason end end
    local partial
    local function frame()
        local holder = { registrations = {} }
        function holder:SetScript(name, callback) assert(name == "OnEvent" and not self.fire); self.fire = callback end
        function holder:RegisterUnitEvent(event, ...)
            assert(select("#", ...) <= 2 and not self.registrations[event])
            local key = table.concat({...}, ",")
            self.registrations[event] = key
            changes[#changes + 1] = "+" .. key
            if partial == key then partial = nil; error(secret) end
            return true
        end
        holder.RegisterEvent = holder.RegisterUnitEvent
        function holder:IsEventRegistered(event) return self.registrations[event] ~= nil end
        function holder:UnregisterEvent(event)
            changes[#changes + 1] = "-" .. assert(self.registrations[event])
            self.registrations[event] = nil
            return true
        end
        frames[#frames + 1] = holder
        return holder
    end
    local events = fixture.createEventDispatcher(frame)
    local runtime = runtimeFixture.scopedRuntime(function() error("unexpected timer") end, {})
    local owner, removed = runtime.scope(), runtime.scope()
    local order = {}
    local event = "UNIT_SPELLCAST_START"
    local filters = { units = { "TARGET", "player", "target", "focus" } }
    local first = events.on(owner, event, function(...)
        local unit, guid, optional, tail = ...
        assert(unit == "player" and guid == secret and optional == nil)
        if native then assert(select("#", ...) == 4 and tail == false) end
        order[#order + 1] = "first"
        assert(removed.dispose().ok)
        if #order == 1 then
            assert(events.on(owner, event, function() order[#order + 1] = "added" end, filters).ok)
        end
    end, filters)
    assert(first.ok and #frames == 2 and table.concat(changes, "|") == "+focus,player|+target")
    assert(events.on(removed, event, function() error("removed listener ran") end, filters).ok)
    assert(events.on(owner, event, function() error(secret) end, filters).ok)
    frames[1]:fire(event, "player", secret, nil, false)
    assert(table.concat(order, "|") == "first" and #reports == 1 and reports[1] == secret)
    frames[1]:fire(event, "player", secret, nil, false)
    assert(table.concat(order, "|") == "first|first|added" and #reports == 2)
    assert(owner.dispose().ok and table.concat(changes, "|") == "+focus,player|+target|-focus,player|-target")
    local retry = runtime.scope()
    partial = "target"
    assert(not events.on(retry, event, function() end, filters).ok)
    assert(not frames[1]:IsEventRegistered(event) and not frames[2]:IsEventRegistered(event))
    assert(events.on(retry, event, function() end, filters).ok and retry.dispose().ok and #frames == 2)
    _G.issecretvalue, _G.geterrorhandler = nil, nil
end
"""
startup_abi = """
function(fixture)
    local frames, reported = {}, {}
    local logged, entered, cleaned = false, 0, 0
    _G.IsLoggedIn = function() return logged end
    _G.GetTime = function() return 0 end
    _G.CreateFrame = function(kind)
        assert(kind == "Frame")
        local frame = { events = {} }
        function frame:RegisterEvent(event) self.events[event] = true; return true end
        function frame:IsEventRegistered(event) return self.events[event] == true end
        function frame:UnregisterEvent(event) self.events[event] = nil; return true end
        function frame:SetScript(name, callback) self[name] = callback end
        frames[#frames + 1] = frame
        return frame
    end
    local function expect(result) assert(result.ok, result.reason); return result.value end
    local function active(event)
        local count = 0
        for _, frame in ipairs(frames) do if frame.events[event] then count = count + 1 end end
        return count
    end
    local function fire(event)
        for _, frame in ipairs(frames) do if frame.events[event] then frame:OnEvent(event) end end
    end
    local function make() entered = entered + 1; return { serial = entered } end
    local function cleanup() cleaned = cleaned + 1 end
    local pending = expect(fixture.launch(make, cleanup))
    local retired = expect(fixture.launch(make, cleanup))
    assert(pending.activation.value == nil and entered == 0 and active("PLAYER_LOGIN") == 2)
    assert(retired.dispose().ok and active("PLAYER_LOGIN") == 1)
    fire("PLAYER_LOGIN")
    fire("PLAYER_LOGIN")
    assert(expect(pending.activation.value).startup.serial == 1 and retired.activation.value == nil)
    assert(entered == 1 and active("PLAYER_LOGIN") == 0 and active("PLAYER_REGEN_ENABLED") == 1)
    assert(pending.dispose().ok and cleaned == 1 and active("PLAYER_REGEN_ENABLED") == 0)
    local failed = expect(fixture.launch(function() error("activation rejected", 0) end, cleanup,
        { onError = function(problem) reported[#reported + 1] = problem end }))
    fire("PLAYER_LOGIN")
    local result = failed.activation.value
    assert(not result.ok and result.reason:find("activation rejected", 1, true) and reported[1] == result)
    assert(#reported == 1 and cleaned == 2 and not failed.scope.isActive() and active("PLAYER_REGEN_ENABLED") == 0)
    logged = true
    local late = expect(fixture.launch(make, cleanup))
    assert(expect(late.activation.value).startup.serial == 2 and active("PLAYER_LOGIN") == 0)
    assert(not fixture.launch(make, cleanup, { modules = late.modules }).ok)
    assert(late.dispose().ok and cleaned == 3 and active("PLAYER_REGEN_ENABLED") == 0)
    _G.IsLoggedIn, _G.GetTime, _G.CreateFrame = nil, nil, nil
end
"""
fonts_abi = """
function(fixture)
    local created, calls = {}, {}
    _G.CreateFont = function(name)
        local font = { name = name }
        function font:SetFont(path, height, flags)
            calls[#calls + 1] = { self, path, height, flags }
        end
        function font:SetShadowColor(r, g, b, a) assert(r == 1 and g == 0 and b == 0 and a == 0.5) end
        function font:SetShadowOffset(dx, dy) assert(dx == 1 and dy == -1) end
        created[#created + 1] = font
        return font
    end
    local faces, scale = { main = "one", title = "two" }, 1
    local cache = fixture.createFontCache({ namePrefix = "Kumi", defaultFace = "main", shadow = { color = {1, 0, 0, 0.5}, offset = {1, -1} },
        readFaces = function() return faces end, readScale = function() return scale end })
    local first, second = cache.get(10), cache.get(12, "title", "thin")
    assert(first == cache.get(10) and #created == 2 and created[2].name == "Kumi_2")
    cache.refresh()
    assert(#calls == 2 and cache.revision() == 0)
    faces.title, scale = "three", 1.5
    cache.refresh()
    assert(#created == 2 and #calls == 4 and cache.revision() == 1)
    assert(calls[3][1] == first and calls[3][2] == "one" and calls[3][3] == 15)
    assert(calls[4][1] == second and calls[4][2] == "three" and calls[4][3] == 18 and calls[4][4] == "OUTLINE")
    _G.CreateFont = nil
end
"""
rounding_abi = """
function(fixture)
    local rejected = "Art/Round1Border"
    local texture = { writes = {} }
    function texture:SetTexture(asset, x, y)
        self.writes[#self.writes + 1] = asset
        if asset == rejected then return false end
        self.art, self.wrapX, self.wrapY = asset, x, y
    end
    function texture:SetTextureSliceMargins(l, r, t, b) assert(l == r and r == t and t == b); self.margin = l end
    function texture:SetTextureSliceMode(mode) assert(mode == 1) end
    function texture:SetAlpha(alpha) self.alpha = alpha end
    local rounds = fixture.createRoundedTextures({ directory = function() return "Art/" end, fallback = function() return "white" end,
        radii = { 1, 0, 4, 2 }, stretched = 1 })
    rounds.apply(texture, 1, true)
    assert(table.concat(texture.writes, "|") == "Art/Round1Border|Art/Round2Border" and texture.margin == 2 and texture.alpha == 1)
    assert(rounds.applyMask(texture, 4) and texture.art == "Art/Round4" and texture.margin == 4)
    assert(texture.wrapX == "CLAMPTOBLACKADDITIVE" and texture.wrapY == texture.wrapX)
    local writes = #texture.writes
    assert(not rounds.applyMask(texture, 3) and #texture.writes == writes)
    local resolved = fixture.createRoundedTextures({ resolveArt = function(radius, outline, side) if side == "left" and radius == 4 then return 42 end end,
        fallback = function() return "white" end, radii = { 1, 4 } })
    resolved.apply(texture, 4, false, "left")
    assert(texture.art == 42)
    resolved.apply(texture, 1, true)
    assert(texture.art == "white" and texture.alpha == 0)
end
"""
reparent_abi = """
function(fixture)
    local combat, writes = false, 0
    _G.InCombatLockdown = function() return combat end
    local function frame(strata, level, parent, protected)
        local object = { strata = strata, level = level, parent = parent, protected = protected, children = {} }
        if parent then parent.children[#parent.children + 1] = object end
        function object:IsForbidden() return false end
        function object:IsProtected() return self.protected == true, self.protected == true end
        function object:GetChildren() return unpack(self.children) end
        function object:GetFrameLevel() return self.level end
        function object:GetFrameStrata() return self.strata end
        function object:GetParent() return self.parent end
        function object:SetFrameLevel(value) self.level = value; writes = writes + 1 end
        function object:SetFrameStrata(value) self.strata = value; writes = writes + 1 end
        function object:SetParent(value) self.parent = value; writes = writes + 1 end
        return object
    end
    local old, next = frame("LOW", 1), frame("DIALOG", 10)
    local root = frame("LOW", 2, old)
    local one, two = frame("LOW", 3, root), frame("LOW", 4, root)
    local protected = frame("LOW", 4, root, true)
    local nested = frame("LOW", 5, one)
    assert(fixture.reparentFrame(root, next).ok)
    assert(root.parent == next and root.strata == "DIALOG" and root.level == 11)
    assert(one.level == 12 and two.level == 13 and nested.level == 14 and protected.level == 4 and writes == 6)
    assert(fixture.reparentFrame(root, next).ok and writes == 6)
    combat = true
    assert(not fixture.reparentFrame(protected, next).ok and protected.parent == root and writes == 6)
    _G.InCombatLockdown = nil
end
"""
flow_abi = """
function(fixture, runtimeFixture)
    local step, writes = nil, 0
    local driver = { start = function(nextStep)
        assert(step == nil)
        step = nextStep
        return function() if step == nextStep then step = nil end end
    end }
    local function settle()
        for _ = 1, 10 do
            if not step then return end
            local current = step
            if current() == nil and step == current then step = nil end
        end
        error("layout did not settle")
    end
    _G.GetPhysicalScreenSize = function() return 1024, 768 end
    _G.InCombatLockdown = function() return false end
    local function frame(parent)
        local object = { parent = parent, shown = true, width = 120, height = 0, scripts = {} }
        function object:IsForbidden() return false end
        function object:IsProtected() return false, false end
        function object:GetObjectType() return "Frame" end
        function object:GetParent() return self.parent end
        function object:GetEffectiveScale() return 1 end
        function object:GetSize() return self.width, self.height end
        function object:SetSize(w, h) self.width, self.height = w, h; writes = writes + 1 end
        function object:IsShown() return self.shown end
        function object:SetShown(value) self.shown = value; writes = writes + 1 end
        function object:ClearAllPoints() self.x, self.y = nil, nil; writes = writes + 1 end
        function object:SetPoint(anchor, target, from, x, y)
            assert(anchor == "TOPLEFT" and target == self.parent and from == "TOPLEFT")
            self.x, self.y = x, y; writes = writes + 1
        end
        function object:HookScript(name, callback) self.scripts[name] = callback end
        function object:HasScript(name) return name == "OnSizeChanged" end
        function object:GetScript(name) return self.scripts[name] end
        return object
    end
    local function displayFrame()
        local receiver = {}
        function receiver:SetScript(name, callback) self[name] = callback end
        function receiver:RegisterEvent(name) self[name] = true; return true end
        function receiver:UnregisterEvent(name) self[name] = nil end
        function receiver:IsEventRegistered(name) return self[name] == true end
        return receiver
    end
    _G.CreateFrame = displayFrame
    local parent = frame(nil)
    local root = frame(parent)
    local left, right = frame(root), frame(root)
    local runtime = runtimeFixture.scopedRuntime(function() error("unexpected timer") end, { driver = driver })
    local scope = runtime.scope()
    local function expect(result) assert(result.ok, result.reason); return result.value end
    local layout = expect(fixture.mountLayoutRoot(root, parent, {
        fullWidth = true, style = { display = "flex", flexDirection = "column", gap = 2, padding = { 2, 1 } },
    }, scope))
    local hidden = runtimeFixture.scheduledScope(function() error("unexpected timer") end).ref(true)
    local leftScope, rightScope = scope.fork(), scope.fork()
    expect(fixture.attachLayoutItem(layout.group, left, root, { width = 40, height = 10, shown = hidden }, leftScope))
    expect(fixture.attachLayoutItem(layout.group, right, root, { width = 40, height = 20 }, rightScope))
    settle()
    assert(root.width == 120 and root.height == 36 and right.y == -14 and left.shown and right.shown)
    local before = writes
    hidden.value = false
    settle()
    assert(root.height == 24 and right.y == -2 and not left.shown and right.shown and writes > before)
    hidden.value = true
    settle()
    assert(root.height == 36 and right.y == -14 and left.shown)
    assert(leftScope.dispose().ok)
    settle()
    assert(root.height == 24 and right.y == -2 and not left.shown)
    assert(scope.dispose().ok)
    before = writes
    hidden.value = true
    settle()
    assert(writes == before)
    _G.CreateFrame = nil
    _G.GetPhysicalScreenSize, _G.InCombatLockdown = nil, nil
end
"""
placement_abi = """
function(fixture, runtimeFixture)
    local host
    local function frame(parent)
        local object = { parent = parent, points = {} }
        function object:IsForbidden() return false end
        function object:IsProtected() return false, false end
        function object:GetObjectType() return "Frame" end
        function object:GetParent() return self.parent end
        function object:SetParent(value) self.parent = value end
        function object:GetWidth() return 20 end
        function object:GetHeight() return 10 end
        function object:SetSize(w, h) self.width, self.height = w, h end
        function object:ClearAllPoints() self.points = {} end
        function object:SetPoint(...) self.points[#self.points + 1] = { n = select("#", ...), ... } end
        function object:GetNumPoints() return #self.points end
        function object:GetPoint(index) local point = self.points[index]; return unpack(point, 1, point.n) end
        function object:HasScript() return false end
        function object:Hide() self.hidden = true end
        return object
    end
    _G.CreateFrame = function(_, _, parent) host = frame(parent); return host end
    _G.InCombatLockdown = function() return false end
    local owner = frame()
    local region = frame(owner)
    local runtime = runtimeFixture.scopedRuntime(function() error("unexpected timer") end, {})
    local scope = runtime.scope()
    assert(fixture.bindAbsolutePosition(region, owner, scope, { right = 3 }, 30, 20) == nil)
    local anchor = region.points[1]
    assert(anchor[1] == "TOPRIGHT" and anchor[2] == owner and anchor[3] == anchor[1] and anchor[4] == -3 and anchor[5] == 0)
    local rejected = fixture.bindAbsolutePosition(region, owner, scope, { top = math.huge }, 30, 20)
    assert(not rejected.ok and rejected.reason == "Invalid CSS absolute inset" and #region.points == 1)
    region:ClearAllPoints()
    region:SetPoint("TOP", nil, "TOP", 3, 5)
    local original = fixture.captureNativeAnchors(region)
    assert(#original == 1 and original[1].target == nil and original[1].x == 3 and original[1].y == 5)
    fixture.restoreNativeAnchors(region, original)
    assert(region.points[1].n == 5 and region.points[1][2] == nil and region.points[1][5] == 5)
    local selected = region
    local install = fixture.mountNativeWidthReserve(owner, region, 4, {
        current = function() return selected end,
        assign = function(value) selected = value end,
    }, scope)
    assert(not install.ok and install.reason == "Frame does not support the script")
    assert(host.width == 24 and host.height == 10 and host.hidden)
    assert(selected == region and region:GetParent() == owner and #region.points == 1)
    assert(region.points[1].n == 5 and region.points[1][3] == "TOP" and region.points[1][5] == 5)
    local base = frame(owner)
    base.GetScale = function() return 2 end
    local methods = { ClearAllPoints = base.ClearAllPoints, SetPoint = base.SetPoint }
    local function overridden() error("the native base methods must be selected") end
    base.ClearAllPoints, base.SetPoint = overridden, overridden
    setmetatable(base, { __index = methods })
    assert(fixture.centerNativeFrameWithBaseMethods(base, owner, 8, 10))
    assert(base.points[1][1] == "CENTER" and base.points[1][4] == 4 and base.points[1][5] == 5)
    assert(scope.dispose().ok)
    _G.CreateFrame, _G.InCombatLockdown = nil, nil
end
"""
secure_state_abi = """
function(fixture, runtimeFixture)
    local combat, step = false, nil
    local attributes, changes, events = { ["statehidden"] = false }, {}, {}
    local frame = { shown = true }
    function frame:IsProtected() return true, true end
    function frame:IsShown() return self.shown end
    function frame:Show() self.shown = true end
    function frame:Hide() self.shown = false end
    function frame:HasAccessConstraints() return false end
    function frame:HasAnyForbiddenAspects() return false end
    function frame:GetAttribute(name) return attributes[name] end
    function frame:SetAttribute(name, value) assert(not combat); attributes[name] = value end
    _G.InCombatLockdown = function() return combat end
    _G.RegisterStateDriver = function(owner, state, request)
        assert(not combat and owner == frame and state == "visibility")
        changes[#changes + 1] = "add " .. request
        attributes.statehidden = request == "hide"
        frame.shown = request ~= "hide"
    end
    _G.UnregisterStateDriver = function(owner, state)
        assert(not combat and owner == frame and state == "visibility")
        changes[#changes + 1] = "remove"
    end
    _G.CreateFrame = function()
        local eventFrame = {}
        function eventFrame:RegisterEvent(event) events[event] = self; return true end
        function eventFrame:UnregisterEvent(event) events[event] = nil; return true end
        function eventFrame:SetScript(name, callback) assert(name == "OnEvent"); self.fire = callback end
        function eventFrame:IsEventRegistered(event) return events[event] == self end
        return eventFrame
    end
    local driver = { start = function(nextStep)
        assert(step == nil)
        step = nextStep
        return function() if step == nextStep then step = nil end end
    end }
    local runtime = runtimeFixture.scopedRuntime(function() error("unexpected timer") end, { driver = driver })
    local scope = runtime.scope()
    local menu = fixture.stateDriver(frame, "visibility", "hide", { scope = scope })
    assert(menu.ok and not frame.shown and attributes.statehidden == true)
    local duplicate = fixture.stateDriver(frame, "visibility", "hide", { scope = scope })
    assert(duplicate.ok and duplicate.value == menu.value and #changes == 1)
    combat = true
    assert(not menu.value.update("show").ok and #changes == 1)
    combat = false
    assert(menu.value.update("show").ok and frame.shown)
    combat = true
    assert(scope.dispose().ok and #changes == 2)
    local wake = assert(events.PLAYER_REGEN_ENABLED)
    combat = false
    wake:fire("PLAYER_REGEN_ENABLED")
    assert(#changes == 2 and step ~= nil)
    assert(step() == nil)
    assert(table.concat(changes, "|") == "add hide|add show|remove")
    assert(frame.shown and attributes.statehidden == false and events.PLAYER_REGEN_ENABLED == nil)
    _G.InCombatLockdown, _G.CreateFrame, _G.RegisterStateDriver, _G.UnregisterStateDriver = nil, nil, nil, nil
end
"""
surfaces_abi = """
function(fixture, runtimeFixture)
    local geometry, paint, textures, mask = 0, 0, {}, nil
    local function texture()
        local region = { shown = true, points = {} }
        function region:SetAllPoints(owner) self.anchor = owner; geometry = geometry + 1 end
        function region:ClearAllPoints() self.points = {}; geometry = geometry + 1 end
        function region:SetPoint(point, owner, relative, x, y)
            self.points[#self.points + 1] = {point, owner, relative, x, y}; geometry = geometry + 1
        end
        function region:SetHeight(value) self.height = value; geometry = geometry + 1 end
        function region:SetWidth(value) self.width = value; geometry = geometry + 1 end
        function region:SetShown(value) self.shown = value; paint = paint + 1 end
        function region:SetVertexColor(...) self.color = {...}; paint = paint + 1 end
        region.SetColorTexture = region.SetVertexColor
        function region:SetTexture(_, wrap) self.wrap = wrap; paint = paint + 1; return true end
        function region:SetTextureSliceMargins(left, right, top, bottom)
            assert(left == 0 and right == 0 and top == 0 and bottom == 0)
        end
        function region:AddMaskTexture(value) assert(not self.mask); self.mask = value; paint = paint + 1 end
        function region:RemoveMaskTexture(value) assert(self.mask == value); self.mask = nil; paint = paint + 1 end
        function region:Hide() self:SetShown(false) end
        return region
    end
    local frame = {
        CreateTexture = function(_, _, layer)
            local region = texture()
            region.layer = layer
            textures[#textures + 1] = region
            return region
        end,
        CreateMaskTexture = function() assert(mask == nil); mask = texture(); return mask end,
    }
    local runtime = runtimeFixture.scopedRuntime(function() error("unexpected timer") end, {})
    local scope = runtime.scope()
    local token = "#00ff00"
    local mounted = fixture.createCssSurface(scope, frame, { color = true, borderState = true,
        environment = function(key) assert(key == "--border"); return { ok = true, value = token } end })
    assert(mounted.ok, mounted.reason)
    local surface = mounted.value
    local border = { top = { width = 1, color = "var(--border)" }, left = { width = 2, color = "#ff0000" } }
    local result = surface.setBorder(border)
    assert(result.ok, result.reason)
    assert(#textures == 3 and mask.anchor == frame and textures[2].mask == mask and textures[3].mask == mask)
    assert(textures[2].height == 1 and textures[2].color[2] == 1 and textures[3].width == 2 and textures[3].color[1] == 1)
    local beforeGeometry, beforePaint = geometry, paint
    assert(surface.setBorder(border).ok and geometry == beforeGeometry and paint == beforePaint)
    token = "#0000ff"
    assert(surface.setBorder(border).ok and geometry == beforeGeometry and paint == beforePaint + 1)
    assert(surface.borderPaint.read("top") == token and textures[2].color[3] == 1)
    surface.borderPaint.write("top", 0, 0.5, 1, 0.25)
    assert(geometry == beforeGeometry and textures[2].color[2] == 0.5 and textures[2].color[4] == 0.25)
    assert(surface.setBorder(nil).ok and textures[2].mask == nil and not textures[2].shown and not textures[3].shown)
    assert(scope.dispose().ok and not textures[1].shown and not mask.shown)
end
"""
secure_controls_abi = """
function(fixture, runtimeFixture)
    local originalScript = function() end
    local function frame(name)
        local native = { attributes = { ["kumi-secure-OnClick"] = false }, script = originalScript }
        function native:IsProtected() return true, true end
        function native:GetName() return name end
        function native:HasAccessConstraints() return false end
        function native:HasAnyForbiddenAspects() return false end
        function native:HasScript(event) return event == "OnClick" end
        function native:GetScript(event) assert(event == "OnClick"); return self.script end
        function native:GetAttribute(key) return self.attributes[key] end
        function native:SetAttribute(key, value) self.attributes[key] = value end
        return native
    end
    local button, target = frame("KumiButton"), frame("KumiTarget")
    local bindings, clears = {}, 0
    _G.InCombatLockdown = function() return false end
    _G.CreateFrame = function() return {} end
    _G.SecureHandlerWrapScript = function(owner, event, header, source)
        assert(owner == button and event == "OnClick" and header == button)
        owner.script, owner.source = function() end, source
    end
    _G.SecureHandlerUnwrapScript = function(owner, event)
        assert(event == "OnClick")
        owner.script, owner.source = originalScript, nil
    end
    _G.SecureHandlerSetFrameRef = function(owner, label, reference) owner.attributes["frameref-" .. label] = reference end
    _G.ClearOverrideBindings = function(owner)
        assert(owner == button)
        bindings, clears = {}, clears + 1
    end
    _G.SetOverrideBindingClick = function(...)
        local owner, priority, key, name, click = ...
        assert(select("#", ...) == 5 and owner == button)
        bindings[#bindings + 1] = { priority, key, name, click }
    end
    local runtime = runtimeFixture.scopedRuntime(function() error("unexpected timer") end, {})
    local scope = runtime.scope()
    local options = { scope = scope }
    local passthrough = fixture.secureClickPassthrough(button, options)
    assert(passthrough.ok and button.script ~= originalScript and button.source:find("return nil, true", 1, true))
    assert(passthrough.value.dispose().ok and button.script == originalScript and button.attributes["kumi-secure-OnClick"] == false)
    local token = fixture.hideOnClick(target)
    local wrapped = fixture.wrapSecureSnippet(button, button, token, options)
    assert(wrapped.ok and button.attributes["frameref-child"] == target and button.source:find("return false", 1, true))
    assert(button.source:find(':GetFrameRef("child")', 1, true) and button.source:find(":Hide()", 1, true))
    local override = fixture.secureOverrideBindings(button, {{ key = "ALT-A", button = target, priority = false }}, options)
    assert(override.ok and clears == 1 and #bindings == 1 and bindings[1][1] == false and bindings[1][3] == "KumiTarget")
    assert(override.value.update({{ key = "ALT-B", button = target, priority = true, mouseButton = "RightButton" }}).ok)
    assert(clears == 2 and bindings[1][1] == true and bindings[1][4] == "RightButton")
    assert(scope.dispose().ok and clears == 3 and #bindings == 0)
    assert(button.script == originalScript and button.attributes["frameref-child"] == nil
        and button.attributes["kumi-secure-OnClick"] == false)
    local popup, catcher, first, second = frame("Popup"), frame("Catcher"), frame("First"), frame("Second")
    for _, native in ipairs({ button, popup, catcher, first, second }) do
        native.scripts, native.shown = {}, false
        function native:HasScript() return true end
        function native:GetScript(event) return self.scripts[event] end
        function native:IsShown() return self.shown end
        function native:Show() self.shown = true end
        function native:Hide() self.shown = false end
        function native:RegisterForClicks(...) self.registered = {...} end
    end
    _G.SecureHandlerWrapScript = function(owner, event) owner.scripts[event] = function() end end
    _G.SecureHandlerUnwrapScript = function(owner, event) owner.scripts[event] = nil end
    _G.ClearOverrideBindings = function(owner) assert(owner == popup) end
    local flyoutScope = runtime.scope()
    local flyout = fixture.secureFlyout(button, { scope = flyoutScope, popup = popup, catcher = catcher, slots = { first, second },
        actions = { { kind = "spell", id = 17 }, { kind = "action", id = 29 } }, side = "left" })
    assert(flyout.ok, flyout.reason)
    assert(button.attributes["metflyout-count"] == 2 and button.attributes["metflyout-side"] == "left"
        and button.attributes["metflyout-spell1"] == 17 and button.attributes["metflyout-action2"] == 29)
    assert(flyout.value.update({ { kind = "action", id = 4 } }, "up").ok)
    assert(button.attributes["metflyout-count"] == 1 and button.attributes["metflyout-action1"] == 4
        and button.attributes["metflyout-spell1"] == nil and button.attributes["metflyout-action2"] == nil)
    assert(flyoutScope.dispose().ok and button.attributes["metflyout-count"] == nil and button.scripts.OnClick == nil)
    _G.InCombatLockdown, _G.CreateFrame, _G.SecureHandlerWrapScript, _G.SecureHandlerUnwrapScript = nil, nil, nil, nil
    _G.SecureHandlerSetFrameRef, _G.ClearOverrideBindings, _G.SetOverrideBindingClick = nil, nil, nil
end
"""
special_window_abi = """
function(fixture, runtimeFixture)
    local frames, timers, closed = {}, {}, 0
    local list = { "ForeignWindow", [5] = "SparseWindow", owner = "another addon" }
    _G.UISpecialFrames = list
    _G.geterrorhandler = function() return function(reason) error(reason, 0) end end
    _G.C_Timer = { NewTimer = function(_, callback)
        local timer = { callback = callback }
        function timer:Cancel() self.callback = nil end
        timers[#timers + 1] = timer
        return timer
    end }
    _G.CreateFrame = function(kind, name, parent)
        assert(kind == "Frame" and parent == nil and _G[name] == nil)
        local frame = { name = name, shown = true }
        function frame:IsForbidden() return false end
        function frame:IsProtected() return false, false end
        function frame:GetName() return self.name end
        function frame:IsShown() return self.shown end
        function frame:Show() self.shown = true end
        function frame:Hide()
            if not self.shown then return end
            self.shown = false
            if self.onHide then self.onHide(self) end
        end
        function frame:SetScript(script, handler) assert(script == "OnHide"); self.onHide = handler end
        _G[name] = frame
        frames[#frames + 1] = frame
        return frame
    end
    local function settle()
        local ready = timers
        timers = {}
        for _, timer in ipairs(ready) do if timer.callback then timer.callback() end end
    end
    local function registered(name)
        for _, value in pairs(list) do if value == name then return true end end
        return false
    end
    local runtime = runtimeFixture.scopedRuntime(function() error("unexpected timer") end, {})
    local owner = runtime.scope()
    local result = fixture.createSpecialWindowProxy(nil, "KumiFixture", owner)
    assert(result.ok, result.reason)
    local proxy, frame = result.value, frames[1]
    assert(not frame.shown and not registered(frame.name))
    assert(proxy.setCloseHandler(function() closed = closed + 1 end).ok)
    settle()
    assert(frame.shown and registered(frame.name))
    frame:Hide()
    frame:Show()
    frame:Hide()
    assert(closed == 1)
    assert(owner.dispose().ok and frame.onHide == nil and registered(frame.name))
    settle()
    assert(not registered(frame.name) and list[1] == "ForeignWindow" and list[5] == "SparseWindow" and list.owner == "another addon")
    _G.UISpecialFrames, _G.C_Timer, _G.CreateFrame, _G.geterrorhandler, _G[frame.name] = nil, nil, nil, nil, nil
end
"""
multi_abi = """
function(classes, maps)
    local secret, lookups = {}, 0
    _G.issecretvalue = function(value) return value == secret end
    _G.C_ClassColor = { GetClassColor = function(name)
        lookups = lookups + 1
        if name == "MAGE" then return { r = 0.1, g = 0.2, b = 0.3 } end
        if name == "LOCK" then return { r = secret, g = 0, b = 1 } end
    end }
    _G.RAID_CLASS_COLORS = { LOCK = { r = 0.4, g = 0.5, b = 0.6 } }
    local lookup = classes.createClassColorLookup()
    local a = lookup.read("MAGE")
    assert(a[1] == 0.1 and a[2] == 0.2 and a[3] == 0.3 and lookups == 1)
    local found, r, g, b = lookup.native("MAGE")
    assert(found and r == a[1] and g == a[2] and b == a[3] and lookups == 1)
    local ordinary = lookup.read("LOCK")
    assert(ordinary[1] == 0.4 and ordinary[2] == 0.5 and ordinary[3] == 0.6)
    found, r, g, b = lookup.native("LOCK")
    assert(found and r == secret and g == 0 and b == 1)
    assert(select("#", lookup.native("UNKNOWN")) == 1 and lookup.native(nil) == false)
    assert(select("#", maps.readPlayerMapPosition()) == 2)
    _G.C_Map = {
        GetBestMapForUnit = function(unit) assert(unit == "player"); return 17 end,
        GetPlayerMapPosition = function(id, unit)
            assert(id == 17 and unit == "player")
            return { GetXY = function(self) assert(self.GetXY ~= nil); return secret, 0.25 end }
        end,
    }
    local x, y = maps.readPlayerMapPosition()
    assert(x == nil and y == 0.25 and select("#", maps.readPlayerMapPosition()) == 2)
    assert(maps.formatMapCoordinates(0.125, y) == "12.5, 25.0")
    _G.issecretvalue, _G.C_ClassColor, _G.RAID_CLASS_COLORS, _G.C_Map = nil, nil, nil, nil
end
"""
kumi_layout_abi = """
function(fixture)
    local reads = 0
    local title = setmetatable({ owner = true }, { __index = function(_, key)
        if key == "value" then
            reads = reads + 1
            return { ok = true, value = " preset" }
        end
    end })
    local view = fixture.authoredLayout(title)
    assert(view.kind == "frame" and #view.children == 2)
    assert(view.props.width == 420 and view.props.height == 120)
    assert(view.props.className == "wizard-card" and view.props.style.opacity == 0.9)
    local header, select = unpack(view.children)
    assert(header.kind == "text" and header.key == "title" and #header.children == 0 and reads == 0)
    assert(header.props.value.value.value == "Kumi & WoW preset" and reads == 1)
    assert(select.kind == "listbox" and select.props.label == "Plan" and #select.children == 0)
    local first, second = unpack(select.props.items)
    assert(first.key == "first" and first.label == "Preset")
    assert(second.key == "second" and second.label == "second")
    local otherReads = 0
    local rows = setmetatable({}, { __index = function() otherReads = otherReads + 1; return {{ id = "a", caption = "Ready" }} end })
    local list = fixture.authoredList(rows).children[1]
    assert(list.kind == "keyedList" and type(list.props.mount) == "function" and otherReads == 0)
    local geometry = fixture.solveLayout({
        style = { display = "grid", width = 120, height = 60, padding = {4, 6, 8}, columnGap = 4,
            gridTemplateColumns = {{ kind = "fixed", size = 40 }, { kind = "fraction", factor = 1 }},
            gridTemplateRows = {{ kind = "fixed", size = 20 }} },
        children = {
            { style = { height = 8 } },
            { style = { height = 8 } },
            { style = { position = "absolute", right = 8, top = 7, width = 12, height = 9 } },
        },
    })
    assert(geometry.rect.width == 120 and geometry.rect.height == 60 and #geometry.children == 3)
    local left, right, absolute = unpack(geometry.children)
    assert(left.rect.x == 6 and left.rect.y == 4 and left.rect.width == 40 and left.rect.height == 8)
    assert(right.rect.x == 50 and right.rect.y == 4 and right.rect.width == 64 and right.rect.height == 8)
    assert(absolute.rect.x == 100 and absolute.rect.y == 7 and absolute.rect.width == 12 and absolute.rect.height == 9)
    local base = { opacity = 0.85, color = "#ffffff" }
    local paint = fixture.prepareStyleStates(base, {
        { when = {"checked"}, paint = {opacity = 1} },
        { when = {"hover"}, paint = {color = "#00ff00"} },
        { when = {"hover", "checked"}, paint = {color = "#0000ff"} },
        { when = {"hover", "disabled"}, paint = {color = "#ff0000", opacity = 0} },
    })
    assert(paint.current() == base and paint.needs("checked") and not paint.needs("focus"))
    assert(paint.set("checked", true).opacity == 1 and paint.isActive("checked"))
    assert(paint.set("checked", true) == nil and paint.set("hover", true).color == "#0000ff")
    local disabled = paint.set("disabled", true)
    assert(disabled.color == "#ff0000" and disabled.opacity == 0)
    assert(paint.set("disabled", false).color == "#0000ff" and not paint.isActive("disabled"))
    paint.set("hover", false)
    assert(paint.set("checked", false) == base)
end
"""
aura_abi = """
function(containerModule, countdown)
    local parent, container, timers = {}, {}, {}
    local nativeCalls, initialized, reused, refreshed = 0, 0, 0, 0
    local groupEnabled, slotEnabled, groupLimit, filter, bound, shown = false, false, 0, nil, nil, false
    local button = {}
    AnchorUtil = { FlowDirection = { Right = 1, Down = 2 }, FlowLayoutAxis = { Horizontal = 3 } }
    C_Timer = { After = function(delay, step) assert(delay == 0); timers[#timers + 1] = step end }
    CreateFrame = function(kind, name, holder, template)
        assert(kind == "AuraContainer" and name == nil and holder == parent and template == "CustomAuraContainerTemplate")
        nativeCalls = nativeCalls + 1
        return container
    end
    function container:ClearAllPoints() assert(self == container) end
    function container:SetSize(width, height) assert(width == 1 and height == 1) end
    function container:SetPoint(point, holder, second) assert(self == container and point == "TOPLEFT" and holder == parent and second == point) end
    function container:SetFlowLayoutAnchorPoint(point) assert(self == container and point == "TOPLEFT") end
    function container:SetFlowLayoutGrowthDirection(x, y) assert(self == container and x == 1 and y == 2) end
    function container:SetFlowLayoutAxis(axis) assert(self == container and axis == 3) end
    function container:SetUnit(unit) assert(self == container); bound = unit end
    function container:SetEnabled(value) assert(self == container and type(value) == "boolean") end
    function container:Show() shown = true end
    function container:Hide() shown = false end
    function container:IsShown() return shown end
    function container:UpdateAllAuras() refreshed = refreshed + 1 end
    function container:AddAuraGroup(key, value, options)
        assert(self == container and key == "buffs" and value == "HELPFUL" and options.maxFrameCount == 3)
        assert(options.layout.elementWidth == 20 and options.layout.elementSpacing == 2 and options.layout.lineSpacing == 2 and options.layout.layoutIndex == 1)
        groupEnabled, groupLimit = true, options.maxFrameCount
        options.initializeFrame(button)
        options.initializeFrame(button)
    end
    function container:AddAuraSlot(key, value, options)
        assert(self == container and key == "private" and value == "HARMFUL")
        slotEnabled = true
        options.initializeFrame({})
    end
    function container:SetAuraGroupFilterString(key, value) assert(key == "buffs"); filter = value end
    function container:SetAuraGroupEnabled(key, value) assert(key == "buffs"); groupEnabled = value end
    function container:SetAuraGroupMaxFrameCount(key, value) assert(key == "buffs"); groupLimit = value end
    function container:SetAuraSlotEnabled(key, value) assert(key == "private"); slotEnabled = value end
    local function init() initialized = initialized + 1 end
    local group = { key = "buffs", filter = "HELPFUL", maxFrameCount = 3, initializeFrame = init }
    local slot = { key = "private", filter = "HARMFUL", initializeFrame = init }
    assert(not containerModule.createAuraContainer(parent, { anchor = "TOPLEFT", size = 20, gap = 2,
        groups = { group, group } }).ok and nativeCalls == 0)
    local built = containerModule.createAuraContainer(parent, { anchor = "TOPLEFT", size = 20, gap = 2,
        groups = { group }, slots = { slot }, onReusedFrame = function() reused = reused + 1 end })
    assert(built.ok, built.reason)
    local handle = built.value
    assert(nativeCalls == 1 and handle.frame == container and initialized == 2 and reused == 1 and not shown)
    assert(handle.activate("player").ok and bound == "player" and shown and refreshed == 1)
    assert(handle.activate("player").ok and refreshed == 1)
    assert(handle.rebind("target", { { key = "buffs", filter = "HELPFUL|PLAYER" } }).ok)
    assert(bound == "target" and filter == "HELPFUL|PLAYER" and #timers == 1)
    assert(handle.retire().ok and bound == "none" and not groupEnabled and not slotEnabled and groupLimit == 0 and not shown)
    timers[1]()
    assert(not handle.activate("player").ok and not shown)

    local allocated, formatter = 0, nil
    local cool, text = {}, {}
    Enum = { NumericRuleFormatRounding = { Down = 0, Up = 1, Nearest = 2 } }
    function cool:SetCountdownFormatter(value) assert(self == cool); formatter = value end
    C_StringUtil = { CreateNumericRuleFormatter = function()
        allocated = allocated + 1
        return { SetBreakpoints = function(self, rules) self.rules = rules end }
    end }
    assert(countdown.setAuraCountdownFormat(cool, 0 / 0, "compact").ok)
    local compact = assert(formatter)
    assert(#compact.rules == 4 and compact.rules[1].format == "%.0f" and compact.rules[2].threshold == 60)
    assert(compact.rules[4].threshold == 86400 and compact.rules[4].components[1].div == 86400)
    assert(countdown.setAuraCountdownFormat(cool, 0, "compact").ok and allocated == 1 and formatter == compact)
    assert(countdown.setAuraCountdownFormat(cool).ok and formatter == nil)
    function button:SetApplicationCount(region, options)
        assert(self == button and region == text)
        formatter = options and options.formatter
    end
    assert(countdown.bindAuraStackText(button, text, { showSingle = false }).ok and formatter == nil)
    assert(countdown.bindAuraStackText(button, text, { showSingle = false, warningThreshold = 4 }).ok)
    assert(formatter.rules[2].threshold == 2 and formatter.rules[3].format == "|cffff4040%d|r")
end
"""
animation_abi = """
function(module, cycle)
    local function near(actual, expected) return math.abs(actual - expected) < 0.00001 end
    local planned = module.planAnimation({ steps = {
        { id = "enter", alpha = {0, 1}, duration = 0.2 },
        { at = "<", scale = {1, 2}, duration = 0.4 },
        { move = {2, -3}, duration = 0.5 },
        { rotate = 45, duration = 0.1 },
        { flipbook = { rows = 2, columns = 2, frames = 3 }, duration = 0.4 },
        { alpha = {1, 0}, duration = 0.3 },
    } })
    assert(planned.ok, planned.reason)
    assert(near(planned.value.steps[2].start, 0) and near(planned.value.steps[3].start, 0.4))
    assert(near(planned.value.length, 1.7) and module.finalAlpha(planned.value) == 0)
    assert(not module.planAnimation({ steps = {{ alpha = { 0, 1.1 }, duration = 1 }} }).ok)
    assert(not module.planAnimation({ steps = {{ flipbook = { rows = 2, columns = 2, frames = 5 }, duration = 1 }} }).ok)
    local input = { { t = 0, v = 0, ease = "inOut" }, { t = 1, v = 10 } }
    local baked = cycle.cycleAnimation({ period = 2, phase = 0.5, x = input })
    assert(baked.ok, baked.reason)
    local steps = baked.value.steps
    assert(#input == 2 and input[1].ease == "inOut" and #steps == 3 and baked.value.loop == "repeat")
    assert(near(steps[1].duration, 0.5) and steps[1].move[1] == 5 and steps[1].ease == "out")
    assert(near(steps[2].duration, 1) and steps[2].move[1] == -10)
    assert(near(steps[3].duration, 0.5) and steps[3].move[1] == 5 and steps[3].ease == "in")
end
"""
view_nodes_abi = """
function(module, runtimeFixture)
    local runtime = runtimeFixture.scopedRuntime(function() error("unexpected timer") end, {})
    local owner = runtime.scope()
    local shell = { scope = owner }
    local rootNative = {}
    local chipNative = { rects = 0 }
    function chipNative:GetRect()
        assert(self == chipNative)
        self.rects = self.rects + 1
        return 12, 34, 80, 40
    end
    function chipNative:IsForbidden() return false end
    function chipNative:IsAnchoringSecret() return false end
    function chipNative:IsVisible() return true end
    local root = module.mountViewNode(owner, shell, "frame", rootNative, { id = "root" })
    local child = owner.fork()
    local group = module.mountLogicalGroup(child, root)
    local chip = module.mountViewNode(child, group, "button", chipNative, { id = "chip", className = "action", ["data-mode"] = "fast" })
    local outer, inner
    assert(module.finishViewNode(owner, root, function(view) outer = view end) == nil)
    assert(module.finishViewNode(child, chip, function(view) inner = view end) == nil)
    assert(outer.firstChild == inner and outer.lastChild == inner and inner.parent == outer)
    assert(outer:querySelector("#chip").value == inner and inner:closest("#root").value == outer)
    assert(inner.native == chipNative and inner.data.mode == "fast" and inner:isShown())
    local rect = inner:rect()
    assert(rect.left == 12 and rect.bottom == 34 and rect.width == 80 and rect.height == 40 and chipNative.rects == 1)
    function chipNative:IsAnchoringSecret() return true end
    assert(inner:rect() == nil and chipNative.rects == 1)
    local retired = inner
    child.dispose()
    assert(inner == nil and retired.native == nil and outer.firstChild == nil)
    assert(outer:querySelector("#chip").value == nil)
    owner.dispose()
    assert(outer == nil)
end
"""
linked = LuaRuntime(unpack_returned_tuples=True)
linked.execute("require = nil")
linked_probe = linked.eval('''function(owner, reader, retrySource, stale, changed, prelude)
    local app = {}
    local expose = assert(loadstring(owner))
    local inspect = assert(loadstring(reader))
    if prelude then
        local ok, err = pcall(expose, 'Addon', app)
        assert(not ok and err:find('Missing native Kumi package definitions', 1, true))
        assert(next(app.KumiNativeLua.modules) == nil)
        local install = assert(loadstring(prelude))
        install('Addon', app)
        assert(next(app.KumiNativeLua.modules) == nil)
        local duplicate, duplicateError = pcall(install, 'Addon', app)
        assert(not duplicate and duplicateError:find('Duplicate native Kumi package definitions', 1, true))
        local staleApp = { KumiNativeLua = { abi = 2, build = 'wrong' } }
        local staleOK, staleError = pcall(install, 'Addon', staleApp)
        assert(not staleOK and staleError:find('Native Kumi runtime mismatch', 1, true))
    end
    local controls = expose("Addon", app)
    controls.signal.value = true
    controls.map:set("enabled", false)
    local second = inspect("Addon", app)
    local result = second.inspect(controls.Widget())
    assert(result.checked and result.widget and result.entry == false and result.kind == "function")
    local detail = second.DetailedWidget()
    assert(detail.value == 12 and detail.caption == "linked" and second.inspect(detail).widget)
    assert(controls.first == "binding" and controls.last == "after")
    assert(table.concat(controls.startup, ':') == "binding:statement:loop:after")
    assert(rawequal(expose("Addon", app), controls) and rawequal(inspect("Addon", app), second))
    local other = {}
    if prelude then assert(loadstring(prelude))('Other', other) end
    assert(expose("Other", other).signal.value == false)
    local matchBuild, buildFailure = pcall(assert(loadstring(stale)), "Addon", app)
    assert(not matchBuild and buildFailure:find("Native Kumi runtime mismatch", 1, true))
    local matchModule, moduleFailure = pcall(assert(loadstring(changed)), "Addon", app)
    assert(not matchModule and moduleFailure:find("Native Kumi module mismatch for addon/linked-state.ts", 1, true))
    assert(second.inspect(controls.Widget()).checked)
    local retry = assert(loadstring(retrySource))
    local fault = {}
    app.initialize = function() error(fault, 0) end
    local succeeded, failure = pcall(retry, "Addon", app)
    assert(not succeeded and failure == fault)
    app.initialize = function() retry("Addon", app) end
    local acyclic, cycle = pcall(retry, "Addon", app)
    assert(not acyclic and cycle:find("Circular native Kumi initialization", 1, true))
    local calls = 0
    app.initialize = function() calls = calls + 1 end
    assert(retry("Addon", app).ready and retry("Addon", app).ready and calls == 1)
end''')
linked_probe(*[(directory / name).read_text(encoding="utf-8") for name in
    ["link-owner.lua", "link-reader.lua", "link-retry.lua", "link-stale.lua", "link-changed.lua"]])
linked_probe(*[(directory / name).read_text(encoding="utf-8") for name in
    ["package-owner.lua", "package-reader.lua", "package-retry.lua", "link-stale.lua", "link-changed.lua", "package-prelude.lua"]])
linked.eval('''function(prelude, external, embedded)
    local loadPrelude = assert(loadstring(prelude))
    local function core(name)
        local app = { ID = name, RegisterPlugin = function() end, L = function(label) return name .. ':' .. label end }
        loadPrelude(name, app)
        return app
    end
    local outer = core('CoreFixture')
    _G.CoreFixture = outer
    C_AddOns = { GetAddOnDependencies = function(name) assert(name == 'PluginFixture'); return 'CoreFixture' end }
    local actual = assert(loadstring(external))('PluginFixture', {})
    assert(actual.values.name == 'PluginFixture' and actual.values.app == 'CoreFixture')
    assert(actual.values.same and actual.values.text == 'CoreFixture:label')
    local inner = core('EmbeddedFixture')
    actual = assert(loadstring(embedded))('EmbeddedFixture', inner)
    assert(actual.values.name == 'EmbeddedFixture' and actual.values.app == 'EmbeddedFixture')
    assert(actual.values.same and actual.values.text == 'EmbeddedFixture:label')
end''')(*[(directory / name).read_text(encoding="utf-8") for name in
    ["package-prelude.lua", "package-external.lua", "package-embedded.lua"]])
linked.eval(r'''function(source)
    local seen = {}
    local app = { ID = "Core", active = false, L = function(key) return "locale:" .. key end,
        events = function(event) seen[#seen + 1] = event end }
    local chunk = assert(loadstring(source))
    local addon = chunk("Plugin", app)
    assert(#seen == 2 and seen[1] == "Plugin" and seen[2] == "locale:start")
    assert(addon.started == false and addon.sameAsset and addon.sameCore and addon.sameArguments)
    assert(addon.nativeRoute == "native route")
    local truth = addon.gameShortCircuit(0, "")
    assert(truth.number == 0 and truth.text == "")
    local probes = 0
    local function read() probes = probes + 1; return 'a' end
    local skipped = addon.sequenceExtensions('abc%dxyz', nil, read)
    assert(skipped.present == nil and skipped.tail == nil and probes == 0)
    local sequence = addon.sequenceExtensions('abc%dxyz', { rows = { 'a', 'prefix.tail' } }, read)
    assert(sequence.present and sequence.tail == 'tail' and probes == 1)
    assert(sequence.changed == 4 and table.concat(sequence.values, ':') == '0:1:2:3:4:5')
    assert(table.concat(sequence.generated, ':') == '0:1:2' and sequence.substring == 'c%dx')
    assert(sequence.literal == 'abc$&xyz')
    assert(sequence.repeated == 'aa' and sequence.trimmed == '  a\n b')
    local free = addon.freeMethodCall(nil, function() error('optional argument ran') end)
    assert(free.direct == false and free.optional == nil and free.staticValue == '')
    free = addon.freeMethodCall({ read = function(arg) assert(arg == false); return true end }, function() return false end)
    assert(free.optional == true)
    local keys = addon.tableKeys(setmetatable({ skipped = true, included = false }, { __index = { inherited = false } }))
    assert(#keys == 1 and keys[1] == 'included')
    local items = { true, false, kept = false }
    local cleared = addon.clearAndShift(items)
    assert(cleared.first == false and cleared.empty == nil and cleared.same == items and #items == 0 and items.kept == false)
    assert(addon.optionalPush(nil, function() error('optional argument ran') end) == nil)
    local appended = {}
    assert(addon.optionalPush(appended, function() return false end) == 1 and appended[1] == false)
    assert(addon.optionalReceiver(nil, { offset = 1 }, function() error('optional argument ran') end) == nil)
    assert(addon.optionalReceiver(function(self, value) return self.offset + value end,
        { offset = 8 }, function() return 3 end) == 11)
    assert(addon.gameModulo(-1, 6) == 5)
    assert(table.concat(addon.mapSet(), ':') == '1:3:5')
    assert(table.concat(addon.stringCaptures('alpha=4 beta=6'), ':') == 'alpha4:beta6')
    local sorted = addon.compareWithReceiver({ 8, 1, 4 })
    assert(sorted.direct == -2 and table.concat(sorted.values, ':') == '1:4:8')
    local loop = addon.existingLoop()
    assert(loop.index == 5 and table.concat(loop.kept, ':') == '1:3')
    local trace, handle = {}, nil
    local function step(value) trace[#trace + 1] = value end
    handle = setmetatable({}, { __index = function(self, key)
        assert(self == handle and key == 'Read'); step('lookup')
        return function(receiver, value) assert(receiver == self); step('method'); return value end
    end })
    local returned = addon.computedMethod(function() step('target'); return handle end,
        function() step('key'); return 'Read' end, function() step('arg'); return 19 end)
    assert(returned == 19 and table.concat(trace, ':') == 'target:key:lookup:arg:method')
    local lexical = addon.LexicalReceiver()
    assert(lexical:readFrom({}) == 21)
    local game = addon.gameValues({ 1 }, nil)
    assert(game.requested == 2 and game.concat == 'id=nil' and game.first and not game.following)
    local extra = addon.extraCollections()
    assert(table.concat(extra.keys, ':') == '0:1:2:3' and extra.entries[2][1] == 2 and extra.entries[2][2] == 'b')
    assert(extra.active == false and extra.size == 7 and table.concat(extra.copied, ':') == '1:2' and #extra.remaining == 1)
    local result = addon.selectResults(false, function() error('wrong multi-return branch ran') end, function() return false, nil, 23 end)
    assert(result.active == false and result.gap == 17 and result.last == 23)
    local stores = {}
    local receiver = setmetatable({}, { __newindex = function(_, name, value)
        assert(name == "active"); stores[#stores + 1] = tostring(value)
    end })
    local readCount, alternate = 0, 0
    local function read() readCount = readCount + 1; return false, 'extra' end
    local function fallback() alternate = alternate + 1; return true end
    local function target() stores[#stores + 1] = 'target'; return receiver end
    local function late() assert(stores[#stores] == "target") end
    local scalar = addon.scalarStores(true, read, fallback, target, late)
    assert(scalar.initial == false and scalar.value == false and readCount == 1 and alternate == 0)
    assert(table.concat(stores, ':') == 'target:false')
    scalar = addon.scalarStores(true, function() end, fallback, target, late)
    assert(scalar.initial == nil and scalar.value == true and alternate == 1)
    assert(table.concat(stores, ':') == 'target:false:target:true')
    scalar = addon.scalarStores(false, read, fallback, target, function() error("unselected branch") end)
    assert(scalar.initial == true and scalar.value == true and readCount == 1 and alternate == 2)
    assert(table.concat(stores, ':') == 'target:false:target:true:target:nil')

    local reads = 0
    local structural = addon.structural(setmetatable({ kept = false }, { __index = function(_, key)
        assert(key == "hidden"); reads = reads + 1; return false
    end }))
    assert(reads == 1 and structural.selected == false and structural.copy.kept == false and structural.rest.kept == false)
    assert(structural.copy.hidden == nil and structural.rest.hidden == nil)
    local original = { 2, 4 }
    local array = addon.array(original)
    assert(array.second == 4 and array.length == 1 and array.items[1] == 2 and original[2] == nil)
    local image = addon.metadata
    assert(image.path == [[Interface\AddOns\Core\Assets\quad.tga]])
    assert(image.width == 2 and image.height == 4 and image.uMax == 1 and image.vMax == 1)
    app.ID = nil
    assert(chunk("Plugin", app).metadata.path == [[Interface\AddOns\Plugin\Assets\quad.tga]])
end''')((directory / "fixture-addon.lua").read_text(encoding="utf-8"))
linked.eval(r'''function(source)
    local image = assert(loadstring(source))("Folder", { ID = "Core" }).metadata
    assert(image.path:match([[^Interface\AddOns\Core\KumiGenerated\Assets\%x+%.tga$]]))
    assert(image.width == 3 and image.height == 2 and image.uMax == 0.75 and image.vMax == 1)
end''')((directory / "padded-addon.lua").read_text(encoding="utf-8"))
linked.eval('''function(externalSource, embeddedSource)
    local external, embedded = assert(loadstring(externalSource)), assert(loadstring(embeddedSource))
    local lookups = 0
    C_AddOns = { GetAddOnDependencies = function(name)
        assert(name == "TestPlugin"); lookups = lookups + 1; return "TestCore", "Other"
    end }
    local raw = { marker = "standalone" }
    local ok, err = pcall(external, "TestPlugin", raw)
    assert(not ok and err:find("Load the core addon before TestPlugin", 1, true))
    TestCore = { ID = "TestCore", L = function(value) return "core:" .. value end }
    local result = external("TestPlugin", raw).values
    assert(result.name == "TestPlugin" and result.app == "TestCore" and result.marker == "standalone")
    assert(result.same and result.text == "core:label" and lookups == 2)
    assert(TestCore.KumiNativeLua ~= nil and raw.KumiNativeLua == nil)
    local inside = { ID = "EmbeddedCore", marker = "inside", L = TestCore.L, RegisterPlugin = function() end }
    local linked = embedded("EmbeddedCore", inside).values
    assert(linked.name == "EmbeddedCore" and linked.app == inside.ID and linked.marker == "inside" and linked.same)
    assert(inside.KumiNativeLua ~= nil and lookups == 2)
end''')(*[(directory / (name + "-plugin.lua")).read_text(encoding="utf-8") for name in ("external", "embeddable")])
linked.eval('''function(source)
    local result = assert(loadstring(source))("Router", {}).routes()
    assert(result.first.done == false and result.first.value[1] == "/one")
    assert(result.remaining == "/two" and result.done and result.exists and result.fallback)
end''')((directory / "native-router.lua").read_text(encoding="utf-8"))
raw = linked.execute((directory / "raw-lua.lua").read_text(encoding="utf-8"))
linked.eval('''function(raw)
    local result = raw.exercise()
    assert(result.empty and result.seen and result.value == false and result.pairs == 1)
    assert(result.deleted and result.deletedMissing and result.cleared and result.keyText == 'x')
    assert(result.keyList[1] == 'x' and result.length == 1 and result.first == false and result.magnitude == 65)
    local function expect(...)
        local a, b, c, d = ...
        assert(select('#', ...) == 4 and a == nil and b == false and c == 42 and d == nil)
    end
    expect(raw.slots(42))
    local assigned = raw.assign(function() return false, nil, 7 end)
    assert(assigned.active == false and assigned.count == 7)
    assert(raw.assign(function() return nil, nil, 4 end).active == nil)
    local rotated = raw.rotate(7, 4)
    assert(rotated.left == 3 and rotated.right == 11)
    local record = raw.assignRecords(function(active) assert(active == true); return false end)
    assert(record.same and record.active == false and record.checked == false and record.count == 0)
    local accessor = raw.assignAccessor()
    assert(accessor.writes == 1 and accessor.active == false)
    local absent, visible = raw.tint(), raw.tint(0.25)
    assert(absent[1] == 1 and absent[2] == false and absent[3] == nil and visible[3] == 0.25)
    local labels = 0
    local function label() labels = labels + 1; return 'b' end
    assert(raw.classify('a', label) == 1 and labels == 0)
    assert(raw.classify('b', label) == 1 and raw.classify('c', label) == 0 and labels == 2)
    assert(raw.path('Assets/', 42) == 'Assets/42' and raw.path('Assets/', 'file') == 'Assets/file')
    assert(raw.path('Assets/', 'Other/file') == 'Other/file' and raw.path('Assets/', '/file') == 'Assets//file')
    assert(raw.fixed(-1.25, 2) == '-1.25' and raw.fixed(2) == '2')
    local host = { amount = 2 }
    assert(raw.receiverCallback()(host, 9) == 9 and host.amount == 9)
    local order = {}
    local function extracted()
        return setmetatable({}, { __index = function(_, key)
            order[#order + 1] = key
            if key == 'profile' then return setmetatable({}, { __index = function(_, inner)
                order[#order + 1] = inner; return false
            end }) end
            return key == 'first' and 1 or 3
        end })
    end
    local bindings = raw.extract(extracted, function() error('Unexpected field default') end)
    assert(bindings.first == 1 and bindings.shown == false and bindings.last == 3)
    assert(table.concat(order, ':') == 'first:profile:shown:last')
    local passed, raised = pcall(raw.fail, 'detached')
    assert(not passed and raised.name == 'Error' and raised.message == 'detached' and tostring(raised) == 'Error: detached')
    local optionalReads = 0
    local function prefix() optionalReads = optionalReads + 1; return 'b' end
    assert(raw.optionalPrefix(nil, prefix) == nil and optionalReads == 0)
    assert(raw.optionalPrefix('hello', prefix) == false and optionalReads == 1)
    local stringReads = 0
    local fixed = raw.fixedStrings('abc', function() stringReads = stringReads + 1; return 'é' end)
    assert(stringReads == 1 and fixed.first and not fixed.last and fixed.empty)
    assert(fixed.interior == 'b' and fixed.lastByte == 'c' and fixed.penultimate == 'b')
    assert(fixed.beyond == '' and fixed.whole == 'abc' and fixed.fractional == 'a' and fixed.offset)
    assert(raw.fixedStrings('aé', function() return '' end).last)
    local typeReads = 0
    local kinds = raw.primitiveType(function() typeReads = typeReads + 1 end, false, 0)
    assert(typeReads == 1 and kinds.empty and kinds.flag and kinds.string and kinds.number and kinds.finite)
    kinds = raw.primitiveType(function() return false, nil end, '', 0 / 0)
    assert(not kinds.empty and not kinds.flag and not kinds.string and kinds.number and not kinds.finite)
    assert(not raw.primitiveType(function() end, nil, math.huge).finite)
    assert(not raw.primitiveType(function() end, nil, -math.huge).finite)
    assert(not raw.primitiveType(function() end, nil, '7').finite)
    local entries = raw.fromEntries()
    assert(entries.record.first == false and entries.record[12] == 'number' and entries.slots[12] and entries.slots[13] == false)
    local palette = raw.palette({ 0.1, 0.2, 0.3, alpha = 0 })
    assert(palette.green == 0.2 and palette.alpha == 0)
    local receiver = { active = true }
    assert(raw.update(receiver, false) == false and receiver.active == false)
    assert(raw.namedFunction(7) == 13)
    local original = raw.parameterProperty(false)
    assert(original.field == false and original.captured == true)
    local overridden = raw.parameterProperty(true, false)
    assert(overridden.field == true and overridden.captured == false)
    local child = raw.inheritance()
    assert(child.start == 5 and child.before == 5 and child.current == 6 and child.label == 'derived')
    assert(child.base and child.direct and child.own and not child.foreign)
    local function expectForward(...)
        local a, b, c, d = ...
        assert(select('#', ...) == 4 and a == false and b == nil and c == 7 and d == nil)
        return c
    end
    assert(raw.forward(function() return false, nil, 7, nil end, expectForward) == 7)
    local order = {}
    local function rawSlots() order[#order + 1] = 'slots'; return false, nil, 7, nil end
    local function close() order[#order + 1] = 'finish'; return 'middle' end
    local function receive(...)
        local a, b, c, d, e, f, g = ...
        assert(select('#', ...) == 7 and a == 'first' and b == false and c == nil and d == 7 and e == nil)
        assert(f == 'middle' and g == 'last')
        return d
    end
    assert(raw.forwardInOrder(rawSlots, close, receive) == 7 and table.concat(order, ':') == 'slots:finish')
    local function values() return false, nil, 7, nil end
    local results = raw.readMulti(values, 2)
    assert(results.first == false and results.middle == 7 and results.dynamic == 7)
    assert(results.whole[1] == false and results.whole[2] == nil and results.whole[3] == 7 and results.whole[4] == nil)
    assert(raw.iterateMulti(function() return 2, 0, 7 end) == 9)
    local probes = 0
    local function lookup() probes = probes + 1; return 'hidden' end
    assert(raw.optionalTable(nil, lookup).value == nil and probes == 0)
    local queried = raw.optionalTable({ hidden = false }, lookup)
    assert(queried.value == false and queried.present == true and probes == 2)
    raw.optionalRest(expectForward, false, nil, 7, nil)
    raw.optionalRest(nil, false, nil, 7, nil)
    local optionalCount, keyReads = 0, 0
    local function scalar(...)
        assert(select('#', ...) == 1, 'optional expression must supply exactly one argument')
        optionalCount = optionalCount + 1
        return ...
    end
    local function key() keyReads = keyReads + 1; return 'hidden' end
    local absent = raw.optionalScalars(nil, function() end, nil, nil, nil, nil, scalar, key)
    assert(optionalCount == 10 and keyReads == 0 and absent.text == 'nil')
    local host = { child = { value = false }, free = function() end }
    host.read = function(self) assert(self == host); return false, 'discarded' end
    local present = raw.optionalScalars({ false, true }, function() return { value = false } end,
        { hidden = false }, 'other', function() end, host, scalar, key)
    assert(optionalCount == 20 and keyReads == 3 and present.text == 'false')
    assert(present.index == false and present.property == false and present.raw == false and present.present == true)
    assert(present.length == 2 and present.intrinsic == false and present.call == nil and present.receiver == nil)
    assert(present.member == false and present.chain == false)
    assert(raw.optionalMember({}, scalar) == nil and optionalCount == 21)
    assert(raw.optionalMember(host, scalar) == false and optionalCount == 22)
    local reads, writes = 0, 0
    local function read() reads = reads + 1; return receiver end
    local first = raw.logical(read, function() writes = writes + 1; return false end)
    assert(first.enabled == false and first.current == false and reads == 2 and writes == 1)
    local order = {}
    local pushed = raw.pushMany(function(value) order[#order + 1] = value; return value * 2 end)
    assert(pushed.empty == 1 and pushed.length == 3 and table.concat(pushed.values, ':') == '0:2:4')
    assert(table.concat(order, ':') == '1:2')
    local observations = 0
    local selection = setmetatable({ removed = false }, { __index = function(_, key)
        assert(key == 'value'); observations = observations + 1; return false
    end })
    raw.selectionReads(selection)
    assert(observations == 2 and rawget(selection, 'removed') == nil)
    local order = {}
    local function key() order[#order + 1] = 'key'; return 'enabled' end
    local function object() order[#order + 1] = 'object'; return { enabled = false } end
    assert(raw.contains(key, object) and table.concat(order, ':') == 'key:object')
    local map = raw.constructMap()
    assert(map.nilPresent and map.nilValue == false and map.later and map.size == 2)
    local tuple = raw.nestedTuple(function() return nil, { group = { false, 8, 9 } } end)
    assert(tuple.enabled == false and table.concat(tuple.values, ':') == '8:9')
    local writes = {}
    local source = setmetatable({}, { __index = function(_, key)
        writes[#writes + 1] = 'get-' .. key; return false
    end })
    local target = setmetatable({}, { __newindex = function(_, key, value)
        writes[#writes + 1] = 'set-' .. key; assert(value == false)
    end })
    raw.assignField(function() writes[#writes + 1] = 'source'; return source end,
        function() writes[#writes + 1] = 'target'; return target end)
    assert(table.concat(writes, ':') == 'source:target:get-active:set-enabled')
    local tupleTarget = { enabled = true, count = 0 }
    raw.assignSequence(tupleTarget, { false, 4 })
    assert(tupleTarget.enabled == false and tupleTarget.count == 4)
    local fault, reset = {}, 0
    local function fail() error(fault, 0) end
    local function cleanup() reset = reset + 1 end
    local ok, err = pcall(raw.protectedStep, fail, cleanup)
    assert(not ok and err == fault and reset == 1)
    assert(raw.handleStep(fail, cleanup) == fault and reset == 2)
    local ok2, override = pcall(raw.protectedStep, fail, function() error(false, 0) end)
    assert(not ok2 and override == false and reset == 2)
    local steps = {}
    local function stage(phase) steps[#steps + 1] = phase end
    assert(select('#', raw.leaveEarly(true, stage)) == 1 and table.concat(steps, ':') == 'inner:outer')
    steps = {}
    raw.leaveEarly(false, stage)
    assert(table.concat(steps, ':') == 'inner:body:outer:end')
    assert(raw.protectedResult(function() return false end, cleanup) == false and reset == 4)
    assert(raw.protectedResult(function() error(false, 0) end, cleanup) == nil and reset == 6)
    local returned, reason = pcall(raw.protectedResult, fail, cleanup)
    assert(not returned and reason == fault and reset == 8)
    local function branch() return false, nil, 9 end
    assert(select('#', raw.chooseMulti(false, branch)) == 2)
    local flag, gap, count = raw.chooseMulti(true, branch)
    assert(flag == false and gap == nil and count == 9)
    assert(raw.loop(false).runs == 1 and raw.loop(true).runs == 4 and raw.loop(true).sum == 4)
    assert(raw.stopArm('scope', true) == false and raw.stopArm('scope', false) == true and raw.stopArm('other', true) == true)
    local iterations = 0
    local function predicate(value) iterations = iterations + 1; return value end
    assert(raw.optionalRows(nil, predicate) == nil and iterations == 0)
    assert(raw.optionalRows({ rows = { false, true } }, predicate) == true and iterations == 2)
    local fields = {}
    local assigned = setmetatable({}, { __newindex = function(_, key, value)
        fields[#fields + 1] = { key, value }
    end })
    raw.assignFields(assigned, function() return false, 4 end)
    assert(fields[1][1] == 'active' and fields[1][2] == false and fields[2][1] == 'count' and fields[2][2] == 4)
    assert(raw.entriesAndDefaults() == 16)
    assert(raw.fixed(math.huge, 100) == tostring(math.huge) and raw.fixed(1e21, 4) == tostring(1e21))
    local valid, failure = pcall(raw.fixed, 1, 100)
    assert(valid == false and failure == 'toFixed() digits argument must be between 0 and 99')
    local branches = {}
    local function seen(value) branches[#branches + 1] = value end
    assert(raw.branch('b', seen) and not raw.branch('return', seen) and raw.branch('other', seen))
    assert(table.concat(branches, ':') == 'case:after:default:after')
    assert(raw.iterate(function() return pairs({ a = false, b = true, c = false }) end) == 2)
end''')(raw)
diamond = linked.execute((directory / "diamond.lua").read_text(encoding="utf-8"))
values = diamond.run()
assert values.first == 1 and values.second == 2, "diamond imports created separate module instances"
assert diamond.third() == 3, "named exports did not preserve the dependency instance"
stylesheet = linked.execute((directory / "stylesheet.lua").read_text(encoding="utf-8")).read()
assert stylesheet.mode == "wrapper" and stylesheet.included == False and stylesheet.matches
assert stylesheet.style.opacity == False and stylesheet.style.inset == -2
wow = linked.execute((directory / "wow-native.lua").read_text(encoding="utf-8"))
assert wow.startAddon and wow.useAttachedView and wow.mountNative is None
reveal_abi = r'''
function(api)
    local reveal = api.reveal
    local wrapped = {}
    issecretvalue = nil
    assert(reveal(false) == false and select('#', reveal(nil)) == 1)
    assert(reveal(wrapped) == wrapped and api.isSecret(wrapped) == false)
    local calls = 0
    issecretvalue = function(value)
        calls = calls + 1
        issecretvalue = function() return false end
        return value == wrapped
    end
    assert(select('#', reveal(wrapped)) == 1 and calls == 1)
    assert(reveal(wrapped) == wrapped and calls == 1)
    issecretvalue = function() return 1 end
    assert(reveal(wrapped) == wrapped)
    local failure = {}
    issecretvalue = function() error(failure, 0) end
    local success, caught = pcall(reveal, wrapped)
    assert(not success and caught == failure)

    issecretvalue = function(value) return value == wrapped end
    assert(reveal(wrapped) == nil and reveal(false) == false)
    local pulses, retained = 0, 0
    debug.sethook(function() pulses = pulses + 1 end, '', 100)
    for i = 1, 20000 do
        if reveal(i) == i and reveal(wrapped) == nil then retained = retained + 1 end
    end
    debug.sethook()
    assert(retained == 20000)
    return pulses * 100
end
'''
variants = sys.argv[4:]
assert "native" in variants
for variant in variants:
    reveals = []
    for _ in range(3):
        state = LuaRuntime(unpack_returned_tuples=True)
        if variant == "native": state.execute("require = nil")
        reveal_code = (directory / ("reveal-" + variant + ".lua")).read_text(encoding="utf-8")
        reveals.append(state.eval(reveal_abi)(state.execute(reveal_code)))
    assert reveals == [reveals[0]] * 3
    report["reveal"][variant] = reveals[0]
    samples = []
    view_samples = []
    for _ in range(3):
        state = LuaRuntime(unpack_returned_tuples=True)
        assert state.eval("_VERSION") == "Lua 5.1"
        fixture = state.eval(vm)
        check_abi = state.eval(abi)
        check_collections = state.eval(collection_abi)
        if variant == "native": state.execute("require = nil")
        bundle = state.execute((directory / (variant + ".lua")).read_text(encoding="utf-8"))
        row = fixture(bundle)
        state.execute("Enum = { StatusBarInterpolation = { ExponentialEaseOut = 4 } }")
        scope = state.execute((directory / ("scope-" + variant + ".lua")).read_text(encoding="utf-8"))
        check_abi(scope, variant == "native")
        collections = state.execute((directory / ("collections-" + variant + ".lua")).read_text(encoding="utf-8"))
        check_collections(collections, variant == "native")
        reactivity = state.execute((directory / ("reactivity-" + variant + ".lua")).read_text(encoding="utf-8"))
        state.eval(reactive_abi)(reactivity)
        scheduled = state.execute((directory / ("scheduled-" + variant + ".lua")).read_text(encoding="utf-8"))
        frames = state.eval(scheduled_abi)(scheduled)
        store = state.eval(store_abi)(scheduled, quantum)
        state.eval(persisted_abi)(scheduled)
        state.eval(media_abi)(scheduled)
        state.eval(text_abi)(scheduled)
        state.eval(host_settings_abi)(scheduled)
        state.eval(color_abi)(scheduled)
        state.eval(hooks_abi)(scheduled)
        state.eval(protected_layout_abi)(scheduled)
        state.eval(providers_abi)(scheduled)
        state.eval(keyed_abi)(scheduled)
        state.eval(decorated_abi)(state.execute((directory / ("decorated-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(cvars_abi)(state.execute((directory / ("cvars-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(events_abi)(state.execute((directory / ("events-" + variant + ".lua")).read_text(encoding="utf-8")), scheduled, variant == "native")
        state.eval(startup_abi)(state.execute((directory / ("startup-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(fonts_abi)(state.execute((directory / ("font-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(rounding_abi)(state.execute((directory / ("rounding-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(reparent_abi)(state.execute((directory / ("reparent-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(flow_abi)(state.execute((directory / (variant + "-flow.lua")).read_text(encoding="utf-8")), scheduled)
        state.eval(placement_abi)(state.execute((directory / ("placement-" + variant + ".lua")).read_text(encoding="utf-8")), scheduled)
        state.eval(secure_state_abi)(state.execute((directory / ("secure-state-" + variant + ".lua")).read_text(encoding="utf-8")), scheduled)
        state.eval(surfaces_abi)(state.execute((directory / ("surfaces-" + variant + ".lua")).read_text(encoding="utf-8")), scheduled)
        state.eval(secure_controls_abi)(state.execute((directory / ("secure-controls-" + variant + ".lua")).read_text(encoding="utf-8")), scheduled)
        state.eval(special_window_abi)(state.execute((directory / ("special-window-" + variant + ".lua")).read_text(encoding="utf-8")), scheduled)
        state.eval(multi_abi)(state.execute((directory / ("class-colors-" + variant + ".lua")).read_text(encoding="utf-8")),
            state.execute((directory / ("player-map-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(aura_abi)(state.execute((directory / ("aura-container-" + variant + ".lua")).read_text(encoding="utf-8")),
            state.execute((directory / ("aura-countdown-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(animation_abi)(state.execute((directory / ("animation-spec-" + variant + ".lua")).read_text(encoding="utf-8")),
            state.execute((directory / ("animation-cycle-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(view_nodes_abi)(state.execute((directory / ("view-nodes-" + variant + ".lua")).read_text(encoding="utf-8")), scheduled)
        layout = state.execute((directory / ("layout-" + variant + ".lua")).read_text(encoding="utf-8")).view()
        assert layout.kind == "frame" and layout.props.width == 420 and layout.props.height == 120 and layout.props.visible
        assert layout.first.kind == "label" and layout.first.props.caption == "Kumi & WoW"
        assert layout.second.kind == "fragment" and layout.second.props is None and layout.second.first == "ready to mount"
        state.eval(kumi_layout_abi)(state.execute((directory / ("kumi-layout-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(grid_abi)(state.execute((directory / ("grid-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(tokens_abi)(state.execute((directory / ("tokens-" + variant + ".lua")).read_text(encoding="utf-8")))
        state.eval(classes_abi)(state.execute((directory / ("classes-" + variant + ".lua")).read_text(encoding="utf-8")))
        mounted_view = state.execute((directory / ("native-view-" + variant + ".lua")).read_text(encoding="utf-8"))
        measurements = state.execute(native_view)(mounted_view, quantum)
        view_samples.append({kind: dict(measurements[kind]) for kind in ("manual", "watched")})
        samples.append(dict(zip(["mountInstructions", "updateInstructions", "frames", "regions", "writes",
                                 "trackedReads", "notifications", "hides", "schedulerFrames", "storeMountInstructions",
                                 "storeUpdateInstructions", "storeFrames", "storeCells", "storeWrites"], (*row, frames, *store))))
    assert samples[0] == samples[1] == samples[2]
    assert view_samples[0] == view_samples[1] == view_samples[2]
    report["runs"][variant] = samples
    report["nativeView"][variant] = view_samples
if "legacy" in variants:
    for event in ["frames", "regions", "writes", "trackedReads", "notifications", "hides", "schedulerFrames",
                  "storeFrames", "storeCells", "storeWrites"]:
        assert report["runs"]["legacy"][0][event] == report["runs"]["native"][0][event]
    for kind in ("manual", "watched"):
        for event in ("frames", "regions", "coldWrites", "updateWrites"):
            assert report["nativeView"]["legacy"][0][kind][event] == report["nativeView"]["native"][0][kind][event]
print(json.dumps(report, indent=2))
`;
const report = check(run("python", ["-I", "-X", "utf8", "-", process.env.KUMI_PYLIBS ?? "", output,
    join(root, "tests/lua/native-view.lua"), ...(nativeOnly ? ["native"] : ["legacy", "native"])], root, python));
await writeFile(join(output, "report.json"), report);
process.stdout.write(report);
