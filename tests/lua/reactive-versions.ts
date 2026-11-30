import { bindValue } from "../../src/bindings";
import { createElement } from "../../src/elements";
import { ref } from "../../src/reactivity";
import { withReactiveScope } from "../../src/reactive-scope";
import { fail, ok, type Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import { onActivated, RouterView, withRouterHost } from "../../router/router-view";
import { protect } from "../../wow/protect";
import { secretSafeEquals } from "../../wow/secret-ref";

declare function error(this: void, message: string): never;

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
testBinding();
testFailedComparison();
testRouteActivity();
