import { createModuleContainer } from "../../src/module";
import { createRuntime } from "../../src/runtime";
import { Injectable, Module, ModuleType, fail, ok, type Result, type Lifetime } from "@kumi/core";
import { OnEvent, moduleEvents, type WoWEventMap } from "@kumi/wow";
import { createScopedEvents } from "../../wow/events";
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

const owner = createRuntime(() => () => {}, undefined, protect).scope();
const modules = createModuleContainer(protect, { forkScope: owner.fork });
const scopes: Lifetime[] = [];
const trace: string[] = [];
let handler: ((this: void) => void) | undefined;
let outcome: "enable failure" | "subscription failure" | "ok" = "enable failure";
let constructions = 0;

const events = createScopedEvents((_, event, receive) => {
    if (event === "ARENA_PREP_OPPONENT_SPECIALIZATIONS") {
        return outcome === "subscription failure" ? fail(outcome) : ok(() => {});
    }
    check(event === "ARENA_OPPONENT_UPDATE", "registered the expected WoW event");
    trace.push("subscribe");
    handler = () => receive(event, ...(["arena1", "seen"] as WoWEventMap[typeof event]));
    handler();
    return ok(() => { handler = undefined; trace.push("unsubscribe"); });
});
modules.bind(moduleEvents, events);

@Injectable()
class ToggleService {
    calls = 0;

    constructor() { constructions++; }

    onModuleInit() { trace.push("init"); }
    onModuleDestroy() { trace.push("destroy"); }

    onEnable(scope: Lifetime) {
        trace.push("enable");
        scopes.push(scope);
        value(scope.onDispose(() => { trace.push("release resources"); }));
        return outcome === "enable failure" ? fail(outcome) : ok(undefined);
    }

    onDisable() {
        check(handler === undefined, "native event subscription ended before onDisable");
        trace.push("disable");
    }

    @OnEvent("ARENA_OPPONENT_UPDATE")
    onOpponent() { this.calls++; }

    @OnEvent("ARENA_PREP_OPPONENT_SPECIALIZATIONS")
    onPrepare() {}
}

const metadata = {
    id: "tests/toggle",
    feature: true,
    providers: [ToggleService],
    exports: { feature: ToggleService },
} as const;

@Module(metadata)
class ToggleModule extends ModuleType<typeof metadata> {}

value(modules.setFeatureEnabled(ToggleModule, false));
check(constructions === 0, "disabling a module before resolution is a no-op");
const settings = value(modules.resolve(ToggleModule));
check(trace.join(",") === "init" && handler === undefined, "settings resolve and init once while the feature is off");

const first = modules.setFeatureEnabled(ToggleModule, true);
check(!first.ok && first.reason === "enable failure" && !scopes[0].isActive(), "failed enable releases its scope");
check(trace.join(",") === "init,enable,release resources,disable", "enable failure never starts event subscription");

outcome = "subscription failure";
const second = modules.setFeatureEnabled(ToggleModule, true);
check(!second.ok && second.reason === "subscription failure" && !scopes[1].isActive() && handler === undefined,
    "failed subscription cancels registration and releases the scope");
check(settings.feature.calls === 0, "synchronous events cannot reach a partially activated service");

outcome = "ok";
value(modules.setFeatureEnabled(ToggleModule, true));
value(modules.setFeatureEnabled(ToggleModule, true));
check(scopes.length === 3 && scopes[2].isActive(), "retry uses a new child and repeated enable is idempotent");
handler?.();
check(settings.feature.calls === 1, "enabled service receives events through the same instance");
value(modules.setFeatureEnabled(ToggleModule, false));
value(modules.setFeatureEnabled(ToggleModule, false));
check(!scopes[2].isActive() && handler === undefined && trace.slice(-4).join(",") === "subscribe,release resources,unsubscribe,disable",
    "disabling releases feature-owned work and runs cleanup once");
check(value(modules.resolve(ToggleModule)) === settings && constructions === 1, "turning off retains the module instance and settings");

value(modules.setFeatureEnabled(ToggleModule, true));
check(scopes.length === 4 && scopes[3].isActive(), "re-enable forks a fresh child");
value(owner.dispose());
check(!scopes[3].isActive() && handler === undefined && trace.slice(-5).join(",") === "subscribe,release resources,unsubscribe,disable,destroy",
    "parent disposal releases the feature before destroying its module services");

const afterDestroy = modules.setFeatureEnabled(ToggleModule, true);
check(!afterDestroy.ok && afterDestroy.reason.includes("scope is closed") && scopes.length === 4 && handler === undefined,
    "enable after module destruction fails without creating a scope or registration");

print("feature scope lifecycle checks passed");
