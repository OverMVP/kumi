import { bindValue } from "../../src/bindings";
import { createElement, type ElementKey } from "../../src/elements";
import { jsxList, jsxMap } from "../../src/keyed-list";
import { computed, watchEffect } from "../../src/reactive-scope";
import { ref } from "../../src/reactivity";
import { fail, ok } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import type { Job } from "../../src/scheduler";
import { extendStyleEnvironment, resolveStyleValue } from "../../src/style-variables";

function check(condition: unknown, message: string) {
    if (!condition) throw new Error(message);
}

function localStyleVariables() {
    const restricted = (value: unknown) => value === "restricted";
    const inherited = extendStyleEnvironment(undefined, { "--tint": "#0000ff", "--base": "#000000" }, restricted);
    const tint = ref("#ff0000");
    const vars = { "--tint": tint, "--alias": "var(--tint)", "--cycle": "var(--cycle, var(--alias))" };
    const lookup = extendStyleEnvironment(inherited, vars, restricted);
    const before = lookup?.("--cycle");
    check(before?.ok && before.value === "#ff0000", "CSS alias resolves a local ref through a cycle's fallback");
    vars["--tint"] = ref("#00ff00");
    const after = lookup?.("--cycle");
    const base = lookup?.("--base");
    check(after?.ok && after.value === "#00ff00" && base?.ok && base.value === "#000000",
        "CSS variables read the current local binding and inherit absent values");
    vars["--tint"].value = "restricted";
    const hidden = resolveStyleValue("var(--tint, #ffffff)", lookup);
    check(hidden.ok && hidden.value === "#ffffff", "A restricted local value shadows inheritance and uses the authored fallback");
}

localStyleVariables();
const queued = new Set<Job>();
const failures: string[] = [];
const runtime = createRuntime((_, job) => {
    queued.add(job);
    return () => queued.delete(job);
}, failure => failures.push(failure.reason));
const scope = runtime.scope();

function flush() {
    while (queued.size > 0) {
        const job = [...queued][0];
        queued.delete(job);
        job();
    }
}

function verifyRollback(mapped: boolean) {
    const owner = runtime.scope();
    const keys = ["first", "second"];
    const list = mapped
        ? jsxMap(() => keys, key => key, () => createElement("frame", {}))
        : jsxList(() => keys.map(key => ({ ...createElement("frame", {}), key })));
    let cleanups = 0;
    let orders = 0;
    const failure = list.props.mount(owner, {
        mount: (node, row) => {
            const key = String(node.key);
            row.onDispose(() => { cleanups++; return fail("release " + key); });
            return key === "second" ? fail("mount second") : ok(key);
        },
        order: () => { orders++; },
    });
    check(orders === 0 && cleanups === 2, "Uncommitted rows must all be released without reordering");
    check(failure?.reason.includes("mount second") && failure.reason.includes("release second")
        && failure.reason.includes("release first"), "Mount failure retains both rollback diagnostics");
    check(owner.dispose().ok && cleanups === 2, "Rolled back rows must detach from their owner");
}

verifyRollback(false);
verifyRollback(true);

function entry(id: string) {
    return { id, label: id, selected: ref(false), wide: ref(false), renders: 0, effects: 0 };
}

const first = entry("first");
const middle = entry("middle");
const second = entry("second");
const items = ref([first, middle, second]);
const pulse = ref(0);
const accent = ref("#4488ff");
const firstKeySuffix = ref("");
const freshLabel = ref<string | undefined>(undefined);
let selections = 0;
let keyReads = 0;

const list = jsxMap(() => {
    selections++;
    const label = freshLabel.value;
    return label === undefined ? items.value
        : items.value.map(item => item === second ? { ...item, label } : item);
}, item => {
    keyReads++;
    return item === first ? item.id + firstKeySuffix.value : item.id;
}, (item, index, key) => {
    item.renders++;
    const selected = item.selected.value;
    const text = computed(() => `${key} at ${index}: ${item.label}${selected ? " selected" : ""}`);
    watchEffect(() => {
        pulse.value;
        item.effects++;
    });
    return createElement("frame", {
        className: item.wide.value ? "wide" : "compact",
        cssVars: { "--accent": selected ? accent : "#000000" },
    }, createElement("text", { value: text }));
}, true);

interface View {
    key?: ElementKey;
    text: string;
    color?: string;
    disposed: boolean;
}

let order: readonly View[] = [];
let orders = 0;
const mounts: View[] = [];
const failure = list.props.mount(scope, {
    mount: (node, rowScope) => {
        const view: View = { key: node.key, text: "", disposed: false };
        mounts.push(view);
        rowScope.onDispose(() => { view.disposed = true; });
        if (node.key === "blocked") return fail("Mount rejected");
        const child = node.children[0];
        if (node.kind !== "frame" || child?.kind !== "text") return fail("Unexpected row shape");
        const textFailure = bindValue(rowScope, child.props.value, value => { view.text = value; });
        if (textFailure) return textFailure;
        const lookup = extendStyleEnvironment(undefined, node.props.cssVars, () => false);
        const color = rowScope.watchEffect(() => {
            const next = lookup?.("--accent");
            if (next && !next.ok) return next;
            view.color = next?.value;
        });
        return color.ok ? ok(view) : color;
    },
    order: rows => { order = rows; orders++; },
});
check(!failure && mounts.length === 3, "The list mounts initial rows without an ambient reactive scope");
const [firstView, middleView, secondView] = order;
check(firstView.text === "first at 0: first" && secondView.text === "second at 2: second", "Keys and indexes reach row renderers");

first.selected.value = true;
flush();
check(order[0] === firstView && firstView.text === "first at 0: first selected" && firstView.color === "#4488ff",
    "A row rerenders in a reactive scope and updates its existing mounted bindings");
check(selections === 1 && first.renders === 2 && middle.renders === 1 && second.renders === 1, "Only the affected row renders");
accent.value = "#224488";
pulse.value++;
flush();
check(firstView.color === "#224488" && first.renders === 2, "The current CSS variable binding stays live");
check(first.effects === 3 && second.effects === 2, "Superseded render effects are stopped");

const changedMiddle = { ...entry("middle"), label: "updated" };
items.value = [first, middle, second];
flush();
check(orders === 1 && keyReads === 6 && middle.renders === 1, "Identical rows only re-evaluate their keys");
items.value = [first, changedMiddle, second];
flush();
check(orders === 1, "A compatible row change does not reorder the host");
check(order[0] === firstView && order[1] === middleView && order[2] === secondView && mounts.length === 3,
    "Replacing a middle item under its existing key preserves all three mounted views");
check(first.renders === 2 && second.renders === 1 && changedMiddle.renders === 1 && middleView.text === "middle at 1: updated",
    "Replacing the middle item only renders its row");

const beforeFreshSelection = selections;
const beforeFreshKeys = keyReads;
freshLabel.value = "fresh label";
flush();
check(selections === beforeFreshSelection + 1 && keyReads === beforeFreshKeys + 3 && failures.length === 0,
    "A source that recreates a row object must reconcile only once per selector invalidation");
check(order[2] === secondView && secondView.text === "second at 2: fresh label" && mounts.length === 3,
    "A fresh item with the same key updates the existing row");
freshLabel.value = undefined;
flush();

items.value = [second, changedMiddle, first];
flush();
check(order[0] === secondView && order[1] === middleView && order[2] === firstView && secondView.text === "second at 0: second",
    "Indexed rows rerender on reorder while retaining their mounts");

first.wide.value = true;
flush();
const wideView = order[2];
check(wideView !== firstView && firstView.disposed && order[0] === secondView, "An incompatible replacement is ordered and the sibling survives");

const staged = entry("staged");
const blocked = entry("blocked");
const replacement = { ...entry("second"), label: "replacement" };
items.value = [replacement, changedMiddle, changedMiddle];
flush();
check(failures.pop() === "Duplicate reactive map key 'middle'" && secondView.text === "second at 0: second" && replacement.renders === 0,
    "A duplicate after a matching prefix cannot commit earlier replacements");
items.value = [first, staged, staged];
flush();
check(failures[0] === "Duplicate reactive map key 'staged'" && staged.renders === 0 && order[2] === wideView,
    "The selector validates every key before mounting or changing rows");
items.value = [first, staged, blocked];
flush();
check(failures[1] === "Mount rejected" && mounts.slice(-2).every(view => view.disposed) && order[0] === secondView
    && wideView.text === "first at 2: first selected",
    "A failed mount disposes all staged rows and retains the existing order");
pulse.value++;
flush();
check(staged.effects === 1 && blocked.effects === 1, "Staged render effects are stopped after a failed mount");

items.value = [replacement, first, changedMiddle];
flush();
check(order[0] === secondView && order[1] === wideView && secondView.text === "second at 0: replacement",
    "Reordering the tail commits a staged replacement in the matching prefix");
items.value = [first];
flush();
check(secondView.disposed && middleView.disposed && order[0] === wideView && order.length === 1
    && wideView.text === "first at 0: first selected", "Removing a key updates the retained row and disposes the retired ones");
firstKeySuffix.value = "-new";
flush();
const remounted = order[0];
check(wideView.disposed && remounted.key === "first-new" && remounted !== wideView,
    "Changes to a captured ref in keyBy update the key even when the input array is unchanged");
scope.dispose();
check(remounted.disposed && failures.length === 2, "Disposing the list releases its remaining rows");
