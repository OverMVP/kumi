import assert from "node:assert/strict";
import { ESLint } from "eslint";

// ESLint uses the real project for SDK symbol resolution. lintText keeps the examples in memory.
// CI single-run inference reads the on-disk files instead of the in-memory examples.
process.env.TSESTREE_SINGLE_RUN = "false";
const lint = new ESLint();
const injection = `
import { inject as resolve } from "@kumi/state";
import type { GreetingStyle } from "../services/greeting.service";
import { GreetingService } from "../services/greeting.service";
function inject(value: number) { return value; }
export function usePreview() { inject(1); return resolve(GreetingService); }
`;
for (const [file, expected] of [
    ["widgets/GreetingHud.tsx", ["layer", "injection"]],
    ["ui/GreetingCard.tsx", ["layer", "injection"]],
    ["model/greeting.store.ts", []],
]) {
    const [report] = await lint.lintText(injection, { filePath: "src/modules/greeting/" + file });
    assert.equal(report.fatalErrorCount, 0);
    assert.deepEqual(
        report.messages.filter((m) => m.ruleId === "kumi/module-boundaries").map((m) => m.messageId),
        expected,
    );
}

const code = `
import { useEvent as listen, tryUseEvent as optional, createFrameTicker } from "@kumi/wow";
import { computed, watch as observe, watchEffect, ref } from "@kumi/state";
declare const frame: import("@kumi/wow").Frame;
declare const scope: import("@kumi/core").RuntimeScope;
declare function save(...args: unknown[]): void;
declare function later(fn: () => void): void;
const xs: number[] = [1, 2];
const item = { id: 1 };
const n = ref(0);
const warning = ref("");
const playerId = ref(42);
const custom = { value: "" };
const hint = warning.value || "Enter a search term";
const fallback = n.value || 10;
const safe = warning.value !== "" ? warning.value : "Ready";
const explicit = n.value > 0;
const ordinary = custom.value || "Other";
const known = playerId.value || 42;
const preset = { health: 25, max: 100 } as const;
listen("UNIT_HEALTH", () => { const stats = { ...preset, count: n.value }; save(stats.health + stats.count); });
const onHealth = () => { const a = { ...item, id: n.value }; }; // spread
listen("UNIT_HEALTH", onHealth);
listen("BAG_UPDATE", () => xs.filter(x => x > 0)); // work
listen("BAG_UPDATE_DELAYED", () => Object.entries(item)); // work
optional("ITEM_DATA_LOAD_RESULT", () => xs.map(x => x + 1)); // work
optional("BAG_UPDATE_COOLDOWN", () => { const copy = { ...item }; }); // spread
listen("UNIT_AURA", () => { const a = [...xs]; }); // spread
listen("UNIT_POWER_UPDATE", () => xs.filter(x => x > 0)); // work
listen("UNIT_THREAT_LIST_UPDATE", () => Object.keys(item)); // work
listen("UNIT_HEALTH", () => { const fields = Object.entries(item); }); // work
listen("UNIT_HEALTH", () => Array.from(xs)); // work
listen("UNIT_HEALTH", () => xs.flatMap(x => [x])); // work
listen("UNIT_HEALTH", () => Object.fromEntries([])); // work
listen("UNIT_HEALTH", () => { const Array = { from: () => 1 }; save(Array.from()); });
listen("UNIT_HEALTH", () => { const custom = { flatMap: () => 1 }; save(custom.flatMap()); });
createFrameTicker(frame, scope, tick);
function tick(this: void) { const a = [0, ...xs, ...xs]; } // spread
observe(() => [n.value, 1] as const, () => {}); // tuple
observe(() => ({ value: n.value }), () => {}); // tuple
observe(() => n.value !== 0 ? [n.value, 1] : undefined, () => {}, { equals: false }); // tuple
observe(() => n.value !== 0 ? undefined : { value: n.value }, () => {}); // tuple
listen("UNIT_HEAL_PREDICTION", () => xs.map(x => x + 1)); // work
listen("UNIT_ABSORB_AMOUNT_CHANGED", () => { const copy = { ...item }; }); // spread
observe(() => n.value !== 0 ? [n.value] : undefined, value => save(value));
computed(() => ({ ...item } as const)); // spread
watchEffect(() => { const a = { ...item }; }); // spread
observe(() => n.value, () => { const a = [...xs]; }); // spread
observe(() => [n.value], ([value]) => save(value));
observe(() => [n.value], () => {}, { equals: (a, b) => a[0] === b[0] });
observe(() => [n.value], () => {}, { immediate: true }); // tuple
computed(() => [...xs].sort());
computed(() => ({ ...item, id: n.value }));
listen("UNIT_HEALTH", () => { for (const [i, x] of xs.entries()) save(i, x); });
listen("PLAYER_ENTERING_WORLD", () => xs.map(x => x + 1));
listen("UNIT_HEALTH", () => { save(...xs); later(() => save({ ...item })); });
function useEvent(event: string, handler: () => void) {}
useEvent("UNIT_HEALTH", () => save({ ...item }));
/** @hot */
function keys() { return Object.keys(item); }
/** @noalloc */
function pack(...args: number[]) { return args[0]; }
/** @noalloc */
function forward(...args: number[]) { save(...args); }
`.trim();
const [result] = await lint.lintText(code, { filePath: "src/app/main.ts" });
const findings = result.messages
    .filter((m) => m.ruleId === "kumi/hot-path-work")
    .map((m) => [m.line, m.messageId, m.severity]);
assert.equal(result.fatalErrorCount, 0);
assert.deepEqual(
    result.messages.filter((m) => m.ruleId === "kumi/truthiness").map((m) => code.split("\n")[m.line - 1]),
    ['const hint = warning.value || "Enter a search term";', "const fallback = n.value || 10;"],
);
assert.deepEqual(
    result.messages
        .filter((m) => m.ruleId?.startsWith("kumi-lua/"))
        .map((m) => [m.ruleId, m.severity, m.message.split(" ")[0]]),
    [
        ["kumi-lua/hot", 1, "KUMI-LUA004"],
        ["kumi-lua/noalloc", 2, "KUMI-LUA005"],
    ],
);
assert.deepEqual(
    findings,
    code.split("\n").flatMap((line, i) => (line.includes("// ") ? [[i + 1, line.split("// ")[1], 1]] : [])),
);

const codeBlock = (name, lines) =>
    [
        "function " + name + "() {",
        "  // Comments and blank lines should not consume the limit.",
        "",
        ...Array(lines - 2).fill("  work();"),
        "}",
    ].join("\n");
const [sizeResult] = await new ESLint().lintText(
    [
        "declare function work(): void;",
        codeBlock("withinLimit", 249),
        codeBlock("tooLarge", 250),
        "// eslint-disable-next-line kumi-lua/function-size -- Example of a single generated function.",
        codeBlock("generated", 350),
    ].join("\n"),
    { filePath: "src/app/main.ts" },
);
assert.equal(sizeResult.fatalErrorCount, 0);
assert.deepEqual(
    sizeResult.messages
        .filter((m) => m.ruleId === "kumi-lua/function-size")
        .map((m) => [m.severity, m.message.split(" ")[0]]),
    [[2, "tooLarge"]],
);
