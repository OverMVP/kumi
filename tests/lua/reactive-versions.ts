import { computedSnapshot, bindingComputed } from "../../src/reactivity";
import { bindValue } from "../../src/bindings";
import { createElement, type Element } from "../../src/elements";
import { derived, ref, runUntracked, type ComputedRef, type ResultRef } from "../../src/reactivity";
import { withReactiveScope } from "../../src/reactive-scope";
import { fail, ok, type Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import { onActivated, RouterView, withRouterHost } from "../../router/router-view";
import { protect } from "../../wow/protect";
import { secretSafeEquals } from "../../wow/secret-ref";

declare function error(this: void, message: string): never;
declare function collectgarbage(this: void, action: "collect"): number;
declare function setmetatable<T extends object>(this: void, table: T, meta: object): T;

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

function testPlainValues() {
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const scope = runtime.scope();
    const health = ref(40);
    let reads = 0;
    const percent = scope.computed(() => { reads++; return health.value * 2; });
    const low = scope.computed(() => percent.value < 25);
    check(!low.value && percent.value === 80 && reads === 1, "Nested computations share a plain cached value");
    const previous = computedSnapshot(percent);
    check(previous === computedSnapshot(percent) && value(previous) === 80 && reads === 1, "Checked reads reuse the cache");
    health.value = 4;
    check(low.value && percent.value === 8 && value(previous) === 80 && reads === 2, "Previous results are snapshots");
    const empty = scope.computed(() => undefined);
    check(empty.value === undefined && computedSnapshot(empty).ok, "Undefined is a successful value");
    const toggle = scope.computed(() => false);
    check(toggle.value === false && value(computedSnapshot(toggle)) === false, "False is a successful value");
    const broken = ref(true);
    const dependent = scope.computed(() => {
        if (broken.value) error("bad reading");
        return 3;
    });
    const outer = scope.computed(() => dependent.value + 1);
    check(!computedSnapshot(outer).ok && !protect(() => outer.value).ok, "Propagate a nested failure without stale data");
    broken.value = false;
    check(outer.value === 4 && value(computedSnapshot(outer)) === 4, "A failed computed reconnects after invalidation");
    const raw = bindingComputed(scope, () => broken.value ? fail("bad reading") : ok(8));
    check(value(raw.value) === 8, "computedResult still exposes Result as its value");
    scope.dispose();
    check(!computedSnapshot(percent).ok && !protect(() => percent.value).ok, "Disposed reads cannot return stale data");
    check(!computedSnapshot(scope.computed(() => 1)).ok, "A closed scope rejects new computations");
}

testPlainValues();

function testDirectWatch() {
    const runtime = createRuntime(() => () => {});
    const scope = runtime.scope();
    const bad = scope.computed<number>(() => error("missing data"));
    // A failed initial watch unsubscribes, so the next independent read may recompute.
    const expected = computedSnapshot(bad);
    const failed = scope.watch(bad, () => error("A failure is not a value"), true);
    check(!failed.ok && failed === expected, "A direct watch preserves the original failure");
    const flag = ref(false);
    const enabled = scope.computed(() => flag.value);
    let count = 0;
    value(scope.watch(enabled, (next) => { if (!next) count++; }, true));
    check(count === 1, "The next subscription receives false normally");
    scope.dispose();
}

testDirectWatch();

function testNestedWatches() {
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const scope = runtime.scope();
    const outer = ref<number | undefined>(undefined);
    const inner = ref(1);
    const incidental = ref(0);
    let reads = 0, deliveries = 0, nested = 0;
    const stop = value(scope.watch(() => {
        reads++;
        if (reads === 1) value(scope.watch(inner, n => { nested += n; }, true));
        return outer.value;
    }, (next, previous) => {
        deliveries++;
        const ignored = incidental.value;
        check(ignored === 1 && previous === undefined && next === 2, "Watch keeps a nil first sample");
    }, { label: "Outer watch" }));
    check(deliveries === 0 && nested === 1, "The nested immediate callback runs alone");
    incidental.value = 1;
    outer.value = 2;
    runtime.frameJobs.step(true);
    incidental.value = 2;
    inner.value = 3;
    runtime.frameJobs.step(true);
    check(reads === 2 && deliveries === 1 && nested === 4, "Nested watches restore the owner and isolate callbacks");
    stop();
    outer.value = 5;
    inner.value = 4;
    runtime.frameJobs.step(true);
    check(reads === 2 && nested === 8, "Cancelling one subscription leaves the other alive");
    scope.dispose();
}

testNestedWatches();

function testVersions() {
    const runtime = createRuntime(() => () => {}, undefined, protect, { computedEquals: secretSafeEquals });
    const scope = runtime.scope();
    const left = ref(1);
    const right = ref(10);
    const branch = ref(true);
    const selected = scope.computed(() => branch.value ? left.value : right.value);
    const hot = scope.computed(() => value(computedSnapshot(selected)) > 0);
    const other = scope.computed(() => value(computedSnapshot(selected)) >= 0);
    const diamond = scope.computed(() => value(computedSnapshot(hot)) && value(computedSnapshot(other)));
    let runs = 0;
    for (let index = 0; index < 100; index++) {
        value(scope.watchEffect(() => { value(computedSnapshot(diamond)); runs++; }));
    }
    const first = computedSnapshot(diamond);
    left.value = 2;
    runtime.frameJobs.step(true);
    check(runs === 100 && computedSnapshot(diamond) === first, "unchanged derived values should keep identity and skip effects");
    branch.value = false;
    runtime.frameJobs.step(true);
    left.value = -3;
    runtime.frameJobs.step(true);
    check(runs === 100, "a branch swap should have removed the previous source");
    right.value = -1;
    runtime.frameJobs.step(true);
    check(runs === 200, "a changed diamond should run each effect once");

    const pulse = ref(0, { equals: false });
    const forced = scope.computed(() => pulse.value >= 0);
    let deliveries = 0;
    value(scope.watchEffect(() => { value(computedSnapshot(forced)); deliveries++; }));
    pulse.value = 0;
    runtime.frameJobs.step(true);
    check(deliveries === 2, "equals false must force a read through a derived value");

    const available = ref(true);
    const field = bindingComputed(scope, () => available.value ? ok(5) : fail("absent"));
    let seen: number | undefined;
    value(scope.watchEffect(() => { const read = field.result; seen = read.ok ? read.value : undefined; }));
    available.value = false;
    runtime.frameJobs.step(true);
    check(seen === undefined, "failure should reach dependents");
    available.value = true;
    runtime.frameJobs.step(true);
    check(seen === 5, "recovery should reach dependents");
    value(scope.dispose());
}

function testDetachedComputed() {
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const scope = runtime.scope();
    const pulse = ref(0, { equals: false });
    const unrelated = ref(0);
    let runs = 0;
    const inner = scope.computed(() => pulse.value >= 0);
    const outer = scope.computed(() => { runs++; return value(computedSnapshot(inner)); });
    const initial = computedSnapshot(outer);
    unrelated.value++;
    check(computedSnapshot(outer) === initial && runs === 1, "A detached cache skips an unrelated write");
    pulse.value = 0;
    check(computedSnapshot(outer) !== initial && value(computedSnapshot(outer)) === true && runs === 2,
        "A forced version survives two detached computed reads");

    pulse.value = -1;
    const observed: boolean[] = [];
    value(scope.watchEffect(() => { observed.push(value(computedSnapshot(outer))); }));
    pulse.value = -1;
    runtime.frameJobs.step(true);
    check(observed.length === 2 && observed[0] === false && observed[1] === false,
        "Observation catches up stale dependencies and continues delivering forced versions");

    const changed = ref(3);
    const cached = scope.computed(() => changed.value);
    const cachedBeforeWrites = computedSnapshot(cached);
    for (let index = 0; index < 3; index++) {
        unrelated.value++;
        check(computedSnapshot(cached) === cachedBeforeWrites, "Repeated validation preserves the cached result");
    }
    changed.value = 4;
    check(value(computedSnapshot(cached)) === 4, "An imperative computed still receives dependency changes after repeated validation");

    const source = ref(0);
    const duringRead = scope.computed(() => {
        const current = source.value;
        if (current === 0) source.value = 1;
        return current;
    });
    check(value(computedSnapshot(duringRead)) === 0 && value(computedSnapshot(duringRead)) === 1,
        "A write during detached evaluation invalidates the sampled epoch");

    const recurse = ref(true);
    let right: ResultRef<number> | undefined;
    const left = bindingComputed(scope, () => recurse.value && right !== undefined ? right.result : ok(8));
    right = bindingComputed(scope, () => left.result);
    const cycle = left.result;
    check(!cycle.ok && cycle.reason.includes("Circular computed dependency"), "Read-on-demand computeds detect a cycle");
    recurse.value = false;
    check(value(right.result) === 8, "A failed cycle can reconnect and recover after an invalidation");

    let fallbackRight: ResultRef<number> | undefined;
    let firstFallback = true;
    const fallbackLeft = bindingComputed(scope, () => {
        const other = fallbackRight?.result;
        return ok(other?.ok ? other.value + 1 : 0);
    });
    fallbackRight = bindingComputed(scope, () => {
        if (firstFallback) {
            firstFallback = false;
            unrelated.value = 11;
        }
        const other = fallbackLeft.result;
        return ok(other.ok ? other.value + 1 : 0);
    });
    check(value(fallbackLeft.result) === 1 && value(fallbackRight.result) === 0,
        "A write to an unrelated ref during a circular read does not invalidate its fallback");
    unrelated.value++;
    check(value(fallbackRight.result) === 0, "An unrelated epoch does not resample a cycle fallback");

    const failing = bindingComputed(scope, () => {
        unrelated.value = 13;
        return fail("expected failure");
    });
    const firstFailure = failing.result;
    check(!firstFailure.ok && failing.result === firstFailure, "An unrelated write in a failed read leaves the cached failure intact");

    let untrackedRight: ResultRef<number> | undefined;
    const untrackedLeft = bindingComputed(scope, () => {
        const other = runUntracked(() => untrackedRight?.result, scope.protect);
        return ok(other.ok && other.value?.ok ? other.value.value + 1 : 0);
    });
    untrackedRight = bindingComputed(scope, () => {
        const other = untrackedLeft.result;
        return ok(other.ok ? other.value + 1 : 0);
    });
    check(value(untrackedLeft.result) === 1 && value(untrackedRight.result) === 0, "A circular fallback can cross an untracked read");
    unrelated.value++;
    check(value(untrackedRight.result) === 0, "Untracked callers keep their cycle fallback after unrelated writes");

    const joinCycle = ref(false);
    let derivedRight: ResultRef<number> | undefined;
    const derivedLeft = bindingComputed(scope, () => {
        if (!joinCycle.value || derivedRight === undefined) return ok(0);
        return ok(value(derivedRight.result) + 1);
    });
    derivedRight = bindingComputed(scope, () => ok(value(derivedLeft.result) + 1));
    check(value(derivedRight.result) === 1, "A branch can leave a cached dependency before forming a cycle");
    joinCycle.value = true;
    check(value(derivedLeft.result) === 2, "A closing version check can reuse the previous cached value");
    unrelated.value++;
    check(value(derivedRight.result) === 1, "An unrelated write cannot turn the new cycle's cached result into an input change");

    const otherScope = runtime.scope();
    const disposable = otherScope.computed(() => true);
    const consumer = bindingComputed(scope, () => computedSnapshot(disposable));
    check(value(consumer.result), "A detached dependency can cross scope boundaries");
    value(otherScope.dispose());
    check(!consumer.result.ok, "Disposal invalidates a detached consumer");

    const branch = ref(true);
    let childReads = 0;
    const child = scope.computed(() => { childReads++; return source.value; });
    const select = bindingComputed(scope, () => branch.value ? computedSnapshot(child) : ok(-1));
    check(value(select.result) === 1 && childReads === 1, "A detached branch caches its first read");
    pulse.value = -1;
    branch.value = false;
    source.value = 2;
    check(value(select.result) === -1 && childReads === 1, "A forced write elsewhere does not evaluate a discarded branch");

    let memo: ComputedRef<number> | undefined;
    let first = true;
    let delivered = -1;
    memo = scope.computed(() => {
        const sampled = source.value;
        if (first) {
            first = false;
            unrelated.value = 9;
            value(scope.watchEffect(() => {
                const current = memo === undefined ? undefined : computedSnapshot(memo);
                if (current?.ok) delivered = current.value;
            }));
        }
        return sampled;
    });
    check(value(computedSnapshot(memo)) === 2, "A computed can become observed during its first read");
    source.value = 3;
    runtime.frameJobs.step(true);
    check(delivered === 3, "A stale promotion does not swallow the first observed invalidation");
    value(scope.dispose());
}

function testUnobservedAfterLastSubscriber() {
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const scope = runtime.scope();
    const source = ref(1);
    let reads = 0;
    const doubled = scope.computed(() => { reads++; return source.value * 2; });
    const seen: number[] = [];
    const stop = value(scope.watchEffect(() => { seen.push(value(computedSnapshot(doubled))); }));
    source.value = 2;
    runtime.frameJobs.step(true);
    check(seen.length === 2 && seen[1] === 4 && reads === 2, "An observed computed updates its effect");
    stop();
    source.value = 3;
    check(value(computedSnapshot(doubled)) === 6 && reads === 3, "A computed left by its last subscriber refreshes on read");
    check(value(computedSnapshot(doubled)) === 6 && reads === 3, "A detached computed caches between writes");
    value(scope.watchEffect(() => { seen.push(value(computedSnapshot(doubled))); }));
    source.value = 4;
    runtime.frameJobs.step(true);
    check(seen[seen.length - 1] === 8, "A computed observed again receives invalidations");

    const retained = setmetatable({} as { computed?: unknown }, { __mode: "v" });
    const attach = () => {
        const owner = runtime.scope();
        const cell = owner.computed(() => source.value);
        value(owner.watchEffect(() => { computedSnapshot(cell); }))();
        retained.computed = cell;
    };
    attach();
    collectgarbage("collect");
    check(retained.computed === undefined, "A source does not keep a computed alive after its last subscriber stops");
    value(scope.dispose());
}

function testBindingTarget() {
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const scope = runtime.scope();
    const writes: string[] = [];
    const sink = { label: "sink" };
    const apply = (value: number, target: { label: string }) => { writes.push(target.label + "=" + String(value)); };
    check(bindValue(scope, 1, apply, undefined, undefined, sink) === undefined && writes[0] === "sink=1",
        "A static binding passes its target to apply");
    const source = ref(2);
    check(bindValue(scope, source, apply, undefined, undefined, sink) === undefined && writes[1] === "sink=2",
        "A reactive binding passes its target on the first run");
    source.value = 3;
    runtime.frameJobs.step(true);
    check(writes[2] === "sink=3", "A reactive binding passes its target on later runs");
    const doubled = derived(() => source.value * 2);
    check(bindValue(scope, doubled, apply, undefined, undefined, sink) === undefined && writes[3] === "sink=6",
        "A getter binding passes its target");
    value(scope.dispose());
}

function testBinding() {
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const scope = runtime.scope();
    const primary = ref(1);
    const incidental = ref(2);
    let validations = 0;
    let applies = 0;
    const failed = bindValue(scope, primary, () => {
        incidental.value;
        applies++;
    }, undefined, () => {
        incidental.value;
        validations++;
    });
    check(failed === undefined, "binding should mount");
    incidental.value = 3;
    runtime.frameJobs.step(true);
    check(applies === 1 && validations === 1, "binding callbacks must not track incidental reads");
    primary.value = 4;
    runtime.frameJobs.step(true);
    check(applies === 2 && validations === 2, "real source should still trigger validation and apply");
    value(scope.dispose());
}

function testFailedComparison() {
    const runtime = createRuntime(() => () => {}, undefined, protect, {
        computedEquals: (previous, next) => {
            if (next === 2) error("comparison failed");
            return previous === next;
        },
    });
    const scope = runtime.scope();
    const source = ref(1);
    const memo = scope.computed(() => source.value);
    check(value(computedSnapshot(memo)) === 1, "initial read does not compare");
    source.value = 2;
    const failed = computedSnapshot(memo);
    check(!failed.ok && failed.reason.includes("comparison failed"), "comparison fails inside the result boundary");
    source.value = 3;
    check(value(computedSnapshot(memo)) === 3, "the memo recovers after a failed comparison");
    value(scope.dispose());
}

function testRoutePaint() {
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const scope = runtime.scope();
    const path = ref("/a");
    const tree = value(value(withReactiveScope(scope, () => withRouterHost({
        navigation: { path, navigate: next => { path.value = next; } },
        modulePages: ref([]),
        render: () => createElement("div", {}),
    }, () => RouterView({}), protect))));
    const list = tree as Element<"keyedList">;
    const painted: (() => boolean)[] = [];
    function visible() {
        let count = 0;
        for (const shown of painted) if (shown()) count++;
        return count;
    }
    const failure = list.props.mount(scope, {
        mount: (node, row) => {
            let showing = false;
            const read = () => showing;
            const binding = (node as Element<"frame">).props.shown;
            check(!bindValue(row, binding, next => { showing = next === true; }), "Attach page visibility");
            // The keyed row is not yet attached. Hiding the old route here
            // leaves the user with an empty viewport for a frame.
            if (painted.length > 0) check(visible() === 1 && !read(), "Previous page stays through a cold mount");
            list.props.stageRow?.(node, row);
            painted.push(read);
            return ok(true);
        },
        order: () => {},
    });
    check(!failure && visible() === 1, "The initial visit appears synchronously");
    function step() {
        runtime.frameJobs.step(true);
        check(runtime.errors.value === undefined && visible() === 1, "Exactly one route remains painted");
    }
    path.value = "/b";
    for (let i = 0; i < 6; i++) step();
    check(painted.length === 2 && painted[1](), "Newly attached page replaces the first");
    path.value = "/c";
    step();
    path.value = "/a";
    for (let i = 0; i < 6; i++) step();
    check(painted[0]() && !painted[1](), "Late readiness never covers a newer visit");
    value(scope.dispose());
}

function testRouteActivity() {
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const scope = runtime.scope();
    const path = ref("/a");
    const visible = ref(false);
    let builds = 0;
    let starts = 0;
    let stops = 0;
    const router = withReactiveScope(scope, () => withRouterHost({
        navigation: { path, navigate: next => { path.value = next; } },
        visible, modulePages: ref([]),
        render: () => {
            builds++;
            onActivated(active => { starts++; active.onDispose(() => { stops++; }); });
            return createElement("div", {});
        },
    }, () => RouterView({}), protect));
    check(router.ok && router.value.ok, "cold mount should prepare the first page");
    visible.value = true;
    runtime.frameJobs.step(true);
    visible.value = false;
    runtime.frameJobs.step(true);
    check(builds === 1 && starts === 1 && stops === 1, "closing a page releases activity and retains its view");
    visible.value = true;
    runtime.frameJobs.step(true);
    check(builds === 1 && starts === 2, "the same cached page reactivates");
    path.value = "/b";
    runtime.frameJobs.step(true);
    path.value = "/a";
    runtime.frameJobs.step(true);
    check(builds === 2 && starts === 4 && stops === 3, "returning to a cached route should not rebuild it");
    value(scope.dispose());
}
testVersions();
testDetachedComputed();
testUnobservedAfterLastSubscriber();
testBindingTarget();
testBinding();
testFailedComparison();
testRouteActivity();
testRoutePaint();
