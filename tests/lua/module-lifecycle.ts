import { createModuleContainer, defineModule, moduleInput, moduleScope } from "../../src/module";
import { provide, serviceToken, type ResolveProviderInput } from "../../src/providers";
import { fail, ok, type Result } from "../../src/result";
import { createRuntime, type RuntimeScope } from "../../src/runtime";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

function failure<T>(result: Result<T>): string {
    if (result.ok) error("Expected resolution to fail");
    return result.reason;
}

const owner = createRuntime(() => () => {}, undefined, protect).scope();
let forks = 0;
const modules = createModuleContainer(protect, {
    forkScope: () => {
        forks++;
        return owner.fork();
    },
});
const cleanup: string[] = [];
let imported = 0;
let borrowedDisposals = 0;
let shouldThrow = false;
let closedAttempt: RuntimeScope | undefined;
const Import = serviceToken<{ count: number }>("imported singleton");
const Borrowed = serviceToken<{ dispose: (this: void) => void }>("borrowed value");
const First = serviceToken<{ scope: RuntimeScope; shared: { count: number } }>("first local service");
const Second = serviceToken<{ ready: boolean }>("second local service");
const Required = serviceToken<{ bound: boolean }>("required service");
const Host = moduleInput<{ bound: boolean }>("tests/host");
const shared = defineModule({
    id: "tests/shared",
    providers: [{
        provide: Import,
        inject: [moduleScope],
        useFactory: (scope: RuntimeScope) => {
            value(scope.onDispose(() => { cleanup.push("import"); }));
            imported++;
            return { count: imported };
        },
    }],
    exports: { value: Import },
});

const local = defineModule({
    id: "tests/local",
    imports: [shared],
    providers: [
        { provide: Borrowed, useValue: { dispose: () => { borrowedDisposals++; } } },
        {
            provide: First,
            inject: [moduleScope, Import, Borrowed],
            useFactory: (scope: RuntimeScope, shared: { count: number }) => {
                value(scope.onDispose(() => { cleanup.push("first"); }));
                closedAttempt = scope;
                return { scope, shared };
            },
        },
        {
            provide: Second,
            inject: [moduleScope, First],
            useFactory: (scope: RuntimeScope, first: { scope: RuntimeScope }) => {
                check(scope === first.scope, "providers share one scope per attempt");
                value(scope.onDispose(() => {
                    cleanup.push("second");
                    if (shouldThrow) error("cleanup fault");
                }));
                value(scope.onDispose(() => { cleanup.push("after second"); }));
                if (shouldThrow) error("provider fault after acquisition");
                return { ready: true };
            },
        },
        { provide: Required, inject: [Host], useFactory: (bound: { bound: boolean }) => bound },
    ],
    exports: { first: First, second: Second, host: Required },
});

const Pure = defineModule({
    id: "tests/pure",
    providers: [{ provide: Borrowed, useValue: { dispose: () => { borrowedDisposals++; } } }],
    exports: { value: Borrowed },
});
value(modules.resolve(Pure));
check(forks === 0, "modules without scope dependencies have no owner");
check(failure(modules.resolve(local)).includes("Missing module input: tests/local -> tests/host"), "late host binding failure");
check(forks === 2 && imported === 1 && cleanup.join(",") === "first,second,after second", "rollback a failed result only");
const failedScope = closedAttempt;
check(failedScope?.isActive() === false, "failed scope is inactive");
if (failedScope) value(failedScope.dispose());
check(cleanup.length === 3, "repeated disposal does not run cleanup again");

modules.bind(Host, { bound: true });
shouldThrow = true;
const guarded = failure(modules.resolve(local));
check(guarded.includes("provider fault after acquisition") && guarded.includes("cleanup fault"), "both failures remain visible");
check(forks === 3 && imported === 1 && cleanup.join(",") === "first,second,after second,first,second,after second",
    "protected throw cleans acquired resources in order even if a cleanup fails");

shouldThrow = false;
const success = value(modules.resolve(local));
check(success === value(modules.resolve(local)) && success.first.shared === value(modules.resolve(shared)).value,
    "success retains cached export and import identities");
check(forks === 4 && imported === 1 && success.first.scope.isActive(), "retry creates only a fresh local scope");
value(owner.dispose());
value(owner.dispose());
check(!success.first.scope.isActive() && cleanup.slice(6).join(",") === "import,first,second,after second",
    "host disposal cleans retained import and consumer exactly once");
check(borrowedDisposals === 0, "borrowed useValue is never disposed by the container");

const ScopeUsing = defineModule({
    id: "tests/scope-using",
    imports: () => ({}),
    providers: () => [provide(First, {
        inject: [moduleScope],
        useFactory: scope => ({ scope, shared: { count: 0 } }),
    })],
    exports: { value: First },
});
check(failure(createModuleContainer().resolve(ScopeUsing)).includes("no active module scope"), "scope requires opt-in");
const unavailable = createModuleContainer(protect, { forkScope: () => undefined });
check(failure(unavailable.resolve(ScopeUsing)).includes("no active module scope"), "host may be starting");
const inactive = createModuleContainer(protect, { forkScope: owner.fork });
check(failure(inactive.resolve(ScopeUsing)).includes("no active module scope"), "inactive fork rejected");

const reentrant = createModuleContainer(protect);
let entries = 0;
const Cycle = serviceToken<{ reason: string }>("cycle result");
function resolveSelf() {
    entries++;
    return { reason: failure(reentrant.resolve(Self)) };
}
const Self = defineModule({
    id: "tests/self",
    providers: [{ provide: Cycle, inject: [], useFactory: resolveSelf }],
    exports: { cycle: Cycle },
});
check(value(reentrant.resolve(Self)).cycle.reason === "Circular module dependency: tests/self -> tests/self" && entries === 1,
    "guarded public re-entry keeps the exact cycle diagnostic");

const unguarded = createModuleContainer();
const Throwing = defineModule({
    id: "tests/throwing",
    providers: [{ provide: Second, inject: [], useFactory: () => error("unguarded factory fault") }],
    exports: { value: Second },
});
check(failure(protect(() => unguarded.resolve(Throwing))).includes("unguarded factory fault"), "direct propagates raw exceptions");
const stale = failure(unguarded.resolve(Throwing));
check(stale.includes("Circular module dependency: tests/throwing -> tests/throwing")
    && stale.includes("If a factory threw earlier, pass a protect function for rollback"),
    "conditional guidance on the stale direct-mode path");

const activationOwner = createRuntime(() => () => {}, undefined, protect).scope();
const activationModules = createModuleContainer(protect, { forkScope: activationOwner.fork });
const trace: string[] = [];
const HostEvents = moduleInput<{ arm(this: void, handler: (this: void) => void): void }>("tests/events");
let afterSubscribe: (this: void) => void = () => {};
activationModules.bind(HostEvents, { arm: handler => { afterSubscribe = handler; handler(); } });
let failInitialization = true;
let failSubscription = false;

class Store {
    readonly value = 21;
    constructor() { trace.push("construct store"); }
    start() { trace.push("init store"); }
    stop() { trace.push("dispose store"); }
}

class Listener {
    count = 0;
    constructor(readonly store: Store) { trace.push("construct listener"); }
    start() {
        trace.push("init listener");
        return failInitialization ? fail("listener init fault") : ok(undefined);
    }
    stop() { trace.push("dispose listener"); }
    onEvent() { this.count += this.store.value; }
}

const ActivationModule = defineModule({
    id: "tests/activation",
    providers: [
        {
            provide: Listener, inject: [Store], useClass: Listener,
            lifecycle: {
                initialize: (instance: Listener) => instance.start(),
                destroy: (instance: Listener) => instance.stop(),
                subscribe: (instance: Listener, scope: RuntimeScope, ready: (this: void) => boolean, input: ResolveProviderInput) => {
                    trace.push("subscribe listener");
                    const events = input(HostEvents);
                    if (!events.ok) return events;
                    events.value.arm(() => { if (ready()) instance.onEvent(); });
                    value(scope.onDispose(() => { trace.push("unsubscribe listener"); }));
                    return failSubscription ? fail("listener subscription fault") : ok(undefined);
                },
            },
        },
        {
            provide: Store, inject: [], useClass: Store,
            lifecycle: { initialize: (instance: Store) => instance.start(), destroy: (instance: Store) => instance.stop() },
        },
    ],
    exports: { listener: Listener },
});

check(failure(activationModules.resolve(ActivationModule)).includes("listener init fault"), "Result failure rolls back initialization");
check(trace.join(",") === "construct store,construct listener,init store,init listener,dispose store,dispose listener",
    "dependency-first initialization, no subscription, explicit destruction once for every constructed service");

failInitialization = false;
failSubscription = true;
check(failure(activationModules.resolve(ActivationModule)).includes("listener subscription fault"), "subscription failure rolls back");
check(trace.slice(6).join(",")
    === "construct store,construct listener,init store,init listener,subscribe listener,dispose store,dispose listener,unsubscribe listener",
    "failed subscription disposes the same attempt");
afterSubscribe();

failSubscription = false;
const listener = value(activationModules.resolve(ActivationModule)).listener;
check(listener.count === 0, "handler cannot run synchronously before activation commits");
afterSubscribe();
check(listener.count === 21, "handler can run after activation and keeps its receiver and dependency");
value(activationOwner.dispose());
afterSubscribe();
check(listener.count === 21 && trace.slice(-3).join(",") === "dispose store,dispose listener,unsubscribe listener",
    "module disposal disables callbacks and registers cleanup once");

print("module lifecycle checks passed");
