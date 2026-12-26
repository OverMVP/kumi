import { createModuleContainer, type ModuleDeclaration } from "../../src/module";
import { ref } from "../../src/reactivity";
import { computed, onErrorCaptured, withReactiveScope, watch } from "../../src/reactive-scope";
import { fail, left, ok, type Either, type Result } from "../../src/result";
import { createRuntime, scopeWith } from "../../src/runtime";
import { protect, protectResult } from "../../wow/protect";

declare function error(this: void, message: string): never;
function check(condition: boolean, message: string) { if (!condition) error(message); }
const log: string[] = [];
const runtime = createRuntime(() => () => {}, () => { log.push("app"); }, protect);
const root = runtime.scope();
const modules = createModuleContainer(protect, { forkScope: root.fork });
const health = ref(2);
let seen = 0;
let sibling = 0;
let stop = false;
const feature: ModuleDeclaration<object> = {
    kind: "module", id: "meter",
    onError: problem => { log.push("module"); if (problem.reason === "handled") return false; },
    initialize: (_, getScope) => {
        if (getScope === undefined) return fail("no owner");
        const owner = getScope();
        if (!owner.ok) return owner;
        const view = owner.value.fork();
        const mounted = withReactiveScope(scopeWith(view, {}), () => {
            onErrorCaptured(() => { log.push("view"); if (stop) return false; });
            const doubled = computed(() => {
                if (health.value < 0) error("bad reading");
                return health.value * 2;
            });
            watch(doubled, value => { seen = value; });
        });
        if (!mounted.ok) return mounted;
        owner.value.fork().watch(health, value => { sibling = value; });
        return ok({ view });
    },
};
check(!onErrorCaptured(() => {}).ok, "Capture needs an owner");
const mounted = modules.resolve(feature);
if (!mounted.ok) error(mounted.reason);
health.value = -1;
runtime.frameJobs.step(true);
check(log.join(",") === "view,module,app" && sibling === -1, "Order and sibling isolation");
health.value = 6;
runtime.frameJobs.step(true);
check(seen === 12, "Recover after a failed read");
stop = true;
health.value = -1;
runtime.frameJobs.step(true);
check(log.join(",") === "view,module,app,view", "Local capture stops propagation");
const child = root.fork();
withReactiveScope(child, () => { onErrorCaptured(() => { log.push("tick"); return false; }); });
child.nextTick(() => fail("scheduled"));
runtime.frameJobs.step(true);
check(log[log.length - 1] === "tick", "Scheduled failure is scoped");
const count = log.length;
child.report(fail("late"));
child.dispose();
runtime.frameJobs.step(true);
check(log.length === count, "Disposed callbacks cannot capture");
function read(value: number): Result<number> {
    if (value === -1) error("native");
    return value === 0 ? fail("empty") : ok(value);
}
const failed = protectResult(read, 0);
const success = protectResult(read, 3);
check(!failed.ok && failed.reason === "empty" && success.ok && success.value === 3 && !protectResult(read, -1).ok, "Flat protected results");
const denied: Either<"combat", number> = left("combat");
check(!denied.ok && denied.reason === "combat", "Typed failure");
const isolated = root.fork();
const recover = ref(false);
let initial = 0;
withReactiveScope(isolated, () => {
    onErrorCaptured(() => { initial++; return false; });
    const data = computed(() => {
        if (!recover.value) error("first");
        return 12;
    });
    watch(data, value => { initial = value; }, true);
});
check(initial === 1, "Initial failure captured");
recover.value = true;
runtime.frameJobs.step(true);
check(initial === 12, "Recover after failed initial watch");
const forwarded = root.fork();
withReactiveScope(forwarded, () => {
    onErrorCaptured(() => { log.push("outer"); return false; });
    onErrorCaptured(() => { error("handler failure"); });
});
forwarded.report(fail("nested"));
runtime.frameJobs.step(true);
check(log[log.length - 1] === "outer", "Failed handler forwards to next boundary");
root.dispose();

const standalone = createRuntime(() => () => {});
const localScope = standalone.scope();
const input = ref(1);
let displayed = 0;
let caught = 0;
withReactiveScope(localScope, () => {
    onErrorCaptured(() => { caught++; return false; });
    watch(input, value => {
        if (value === 0) error("standalone watch");
        displayed = value;
    });
});
input.value = 0;
standalone.frameJobs.step(true);
input.value = 2;
standalone.frameJobs.step(true);
check(caught === 1 && displayed === 2, "Standalone callbacks recover without a host protector");
localScope.dispose();
const unhandled = standalone.scope();
unhandled.nextTick(() => { error("standalone tick"); });
standalone.frameJobs.step(true);
check(standalone.errors.value !== undefined, "Uncaptured standalone job reaches the runtime");
unhandled.dispose();
