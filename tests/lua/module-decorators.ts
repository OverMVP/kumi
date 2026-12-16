import { createModuleContainer } from "../../src/module";
import { createRuntime } from "../../src/runtime";
import { Inject, Injectable, Module, ModuleType, fail, moduleScope, ok, type Result, type Lifetime } from "@kumi/core";
import { OnEvent, createEvents, moduleEvents, protect, type WoWEventMap } from "@kumi/wow";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

const host = createRuntime(() => () => {}, undefined, protect).scope();
const modules = createModuleContainer(protect, { forkScope: host.fork });
const trace: string[] = [];
let fire: ((this: void) => void) | undefined;
const events = createEvents((_, event, handler, options) => {
    check(event === "ARENA_OPPONENT_UPDATE" && options?.units?.join(",") === "arena1,arena2",
        "build preserves the event and its native filter");
    trace.push("subscribe");
    fire = () => handler(event, ...(["arena1", "seen"] as WoWEventMap[typeof event]));
    fire();
    return () => { fire = undefined; trace.push("unsubscribe"); };
});
modules.bind(moduleEvents, events);
let ready = false;

class Roster {
    announced = "";
}

@Injectable()
class Opponents {
    constructor(readonly roster: Roster, @Inject(moduleScope) readonly owner: Lifetime) {}

    onModuleInit() {
        trace.push("initialize");
        return ready ? ok(undefined) : fail("roster unavailable");
    }

    onModuleDestroy() { trace.push("destroy"); }

    @OnEvent("ARENA_OPPONENT_UPDATE", { units: ["arena1", "arena2"] })
    update(unit: string, reason: string) {
        this.roster.announced = unit + ":" + reason;
    }
}

const metadata = {
    id: "tests/decorated-events",
    providers: [Opponents, Roster],
    exports: { opponents: Opponents },
} as const;

@Module(metadata)
class OpponentsModule extends ModuleType<typeof metadata> {}

const failed = modules.resolve(OpponentsModule);
check(!failed.ok && failed.reason.includes("roster unavailable"), "compiled initialization reports a Result failure");
check(trace.join(",") === "initialize,destroy" && fire === undefined, "failed attempt disarms and cleans the instance");

ready = true;
const result = value(modules.resolve(OpponentsModule));
check(result.opponents.owner.isActive() && result.opponents.roster.announced === "",
    "compiler supplies the class and explicit scope tokens and ignores synchronous dispatch during activation");
const dispatch = fire;
fire?.();
check(result.opponents.roster.announced === "arena1:seen", "compiled handler preserves the native tuple and Lua method receiver");
value(host.dispose());
dispatch?.();
check(fire === undefined && !result.opponents.owner.isActive(), "compiled subscription ends with its module scope");
check(trace.join(",") === "initialize,destroy,initialize,subscribe,destroy,unsubscribe",
    "provider instance and subscription are released once");

print("compiled event lifecycle checks passed");
