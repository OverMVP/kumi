import { bindValue } from "../../src/bindings";
import { createElement } from "../../src/elements";
import { derived, ref, runUntracked, type ComputedRef } from "../../src/reactivity";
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

function testVersions() {
    const runtime = createRuntime(() => () => {}, undefined, protect, { computedEquals: secretSafeEquals });
    const scope = runtime.scope();
    const left = ref(1);
    const right = ref(10);
    const branch = ref(true);
    const selected = scope.computed(() => branch.value ? left.value : right.value);
    const hot = scope.computed(() => value(selected.value) > 0);
    const other = scope.computed(() => value(selected.value) >= 0);
    const diamond = scope.computed(() => value(hot.value) && value(other.value));
    let runs = 0;
    for (let index = 0; index < 100; index++) {
        value(scope.watchEffect(() => { value(diamond.value); runs++; }));
    }
    const first = diamond.value;
    left.value = 2;
    runtime.frameJobs.step(true);
    check(runs === 100 && diamond.value === first, "unchanged derived values should keep identity and skip effects");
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
    value(scope.watchEffect(() => { value(forced.value); deliveries++; }));
    pulse.value = 0;
    runtime.frameJobs.step(true);
    check(deliveries === 2, "equals false must force a read through a derived value");

    const available = ref(true);
    const field = scope.computedResult(() => available.value ? ok(5) : fail("absent"));
    let seen: number | undefined;
    value(scope.watchEffect(() => { const read = field.value; seen = read.ok ? read.value : undefined; }));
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
    const outer = scope.computed(() => { runs++; return value(inner.value); });
    const initial = outer.value;
    unrelated.value++;
    check(outer.value === initial && runs === 1, "A detached cache skips an unrelated write");
    pulse.value = 0;
    check(outer.value !== initial && value(outer.value) === true && runs === 2,
        "A forced version survives two detached computed reads");

    pulse.value = -1;
    const observed: boolean[] = [];
    value(scope.watchEffect(() => { observed.push(value(outer.value)); }));
    pulse.value = -1;
    runtime.frameJobs.step(true);
    check(observed.length === 2 && observed[0] === false && observed[1] === false,
        "Observation catches up stale dependencies and continues delivering forced versions");

    const changed = ref(3);
    const cached = scope.computed(() => changed.value);
    const cachedBeforeWrites = cached.value;
    for (let index = 0; index < 3; index++) {
        unrelated.value++;
        check(cached.value === cachedBeforeWrites, "Repeated validation preserves the cached result");
    }
    changed.value = 4;
    check(value(cached.value) === 4, "An imperative computed still receives dependency changes after repeated validation");

    const source = ref(0);
    const duringRead = scope.computed(() => {
        const current = source.value;
        if (current === 0) source.value = 1;
        return current;
    });
    check(value(duringRead.value) === 0 && value(duringRead.value) === 1,
        "A write during detached evaluation invalidates the sampled epoch");

    const recurse = ref(true);
    let right: ComputedRef<number> | undefined;
    const left = scope.computedResult(() => recurse.value && right !== undefined ? right.value : ok(8));
    right = scope.computedResult(() => left.value);
    const cycle = left.value;
    check(!cycle.ok && cycle.reason.includes("Circular computed dependency"), "Read-on-demand computeds detect a cycle");
    recurse.value = false;
    check(value(right.value) === 8, "A failed cycle can reconnect and recover after an invalidation");

    let fallbackRight: ComputedRef<number> | undefined;
    let firstFallback = true;
    const fallbackLeft = scope.computedResult(() => {
        const other = fallbackRight?.value;
        return ok(other?.ok ? other.value + 1 : 0);
    });
    fallbackRight = scope.computedResult(() => {
        if (firstFallback) {
            firstFallback = false;
            unrelated.value = 11;
        }
        const other = fallbackLeft.value;
        return ok(other.ok ? other.value + 1 : 0);
    });
    check(value(fallbackLeft.value) === 1 && value(fallbackRight.value) === 0,
        "A write to an unrelated ref during a circular read does not invalidate its fallback");
    unrelated.value++;
    check(value(fallbackRight.value) === 0, "An unrelated epoch does not resample a cycle fallback");

    const failing = scope.computedResult(() => {
        unrelated.value = 13;
        return fail("expected failure");
    });
    const firstFailure = failing.value;
    check(!firstFailure.ok && failing.value === firstFailure, "An unrelated write in a failed read leaves the cached failure intact");

    let untrackedRight: ComputedRef<number> | undefined;
    const untrackedLeft = scope.computedResult(() => {
        const other = runUntracked(() => untrackedRight?.value, scope.protect);
        return ok(other.ok && other.value?.ok ? other.value.value + 1 : 0);
    });
    untrackedRight = scope.computedResult(() => {
        const other = untrackedLeft.value;
        return ok(other.ok ? other.value + 1 : 0);
    });
    check(value(untrackedLeft.value) === 1 && value(untrackedRight.value) === 0, "A circular fallback can cross an untracked read");
    unrelated.value++;
    check(value(untrackedRight.value) === 0, "Untracked callers keep their cycle fallback after unrelated writes");

    const joinCycle = ref(false);
    let derivedRight: ComputedRef<number> | undefined;
    const derivedLeft = scope.computedResult(() => {
        if (!joinCycle.value || derivedRight === undefined) return ok(0);
        return ok(value(derivedRight.value) + 1);
    });
    derivedRight = scope.computedResult(() => ok(value(derivedLeft.value) + 1));
    check(value(derivedRight.value) === 1, "A branch can leave a cached dependency before forming a cycle");
    joinCycle.value = true;
    check(value(derivedLeft.value) === 2, "A closing version check can reuse the previous cached value");
    unrelated.value++;
    check(value(derivedRight.value) === 1, "An unrelated write cannot turn the new cycle's cached result into an input change");

    const otherScope = runtime.scope();
    const disposable = otherScope.computed(() => true);
    const consumer = scope.computedResult(() => disposable.value);
    check(value(consumer.value), "A detached dependency can cross scope boundaries");
    value(otherScope.dispose());
    check(!consumer.value.ok, "Disposal invalidates a detached consumer");

    const branch = ref(true);
    let childReads = 0;
    const child = scope.computed(() => { childReads++; return source.value; });
    const select = scope.computedResult(() => branch.value ? child.value : ok(-1));
    check(value(select.value) === 1 && childReads === 1, "A detached branch caches its first read");
    pulse.value = -1;
    branch.value = false;
    source.value = 2;
    check(value(select.value) === -1 && childReads === 1, "A forced write elsewhere does not evaluate a discarded branch");

    let memo: ComputedRef<number> | undefined;
    let first = true;
    let delivered = -1;
    memo = scope.computed(() => {
        const sampled = source.value;
        if (first) {
            first = false;
            unrelated.value = 9;
            value(scope.watchEffect(() => {
                const current = memo?.value;
                if (current?.ok) delivered = current.value;
            }));
        }
        return sampled;
    });
    check(value(memo.value) === 2, "A computed can become observed during its first read");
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
    const stop = value(scope.watchEffect(() => { seen.push(value(doubled.value)); }));
    source.value = 2;
    runtime.frameJobs.step(true);
    check(seen.length === 2 && seen[1] === 4 && reads === 2, "An observed computed updates its effect");
    stop();
    source.value = 3;
    check(value(doubled.value) === 6 && reads === 3, "A computed left by its last subscriber refreshes on read");
    check(value(doubled.value) === 6 && reads === 3, "A detached computed caches between writes");
    value(scope.watchEffect(() => { seen.push(value(doubled.value)); }));
    source.value = 4;
    runtime.frameJobs.step(true);
    check(seen[seen.length - 1] === 8, "A computed observed again receives invalidations");

    const retained = setmetatable({} as { computed?: unknown }, { __mode: "v" });
    const attach = () => {
        const owner = runtime.scope();
        const cell = owner.computed(() => source.value);
        value(owner.watchEffect(() => { cell.value; }))();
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
    check(value(memo.value) === 1, "initial read does not compare");
    source.value = 2;
    const failed = memo.value;
    check(!failed.ok && failed.reason.includes("comparison failed"), "comparison fails inside the result boundary");
    source.value = 3;
    check(value(memo.value) === 3, "the memo recovers after a failed comparison");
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
