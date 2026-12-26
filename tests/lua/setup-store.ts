import { derived } from "../../src/reactivity";
import { createModuleContainer } from "../../src/module";
import { createRuntime } from "../../src/runtime";
import { Injectable, Module, ModuleType, fail, ok, serviceToken, type Result } from "@kumi/core";
import { batch, batchResult, computed, defineStore, inject, readonly, ref, storeToRefs, type StoreStorage } from "@kumi/state";
import { protect } from "@kumi/wow";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

let checks = 0;
function check(condition: boolean, message: string) {
    checks++;
    if (!condition) error(message);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

function throws(run: (this: void) => unknown, part: string, message: string) {
    const result = protect(run);
    check(!result.ok && result.reason.includes(part), message + (result.ok ? " (no error)" : ": " + result.reason));
}

// Pending reactive work runs when the test pumps the frame driver.
let pending: (() => void) | undefined;
const runtime = createRuntime(() => () => {}, undefined, protect, {
    driver: { nowMs: () => 0, start: step => { pending = () => { step(); }; return () => { pending = undefined; }; } },
});
function flush() {
    for (let round = 0; round < 8 && pending !== undefined; round++) {
        const run = pending;
        pending = undefined;
        run();
    }
}

// 1. Without a running addon, a store needs an explicit owner.
const lonely = defineStore("lonely", () => ({ count: ref(0) }));
throws(() => lonely(), "needs a running addon", "A store without an addon or owner reports how to open it");
const ownerA = runtime.scope();
const ownerB = runtime.scope();
check(lonely(ownerA) === lonely(ownerA) && lonely(ownerA) !== lonely(ownerB), "An explicit owner keeps its own instance");
throws(() => inject(serviceToken("tests/missing")), "only inside the setup", "inject() outside a store setup explains where it works");

// 2. One container is one addon: every caller shares the same store, and setup injects the module's services.
interface Saved { total: number; label: string; history: number[] }
const saved: { record?: Saved } = {};
let writes = 0;
let reject = false;
let brokenStorage = false;
function memoryStorage(): StoreStorage<Saved> {
    return {
        read: () => ok(saved.record),
        write: snapshot => {
            if (reject) return fail("disk full");
            if (brokenStorage) error("storage broke");
            writes++;
            saved.record = { total: snapshot.total, label: snapshot.label, history: [...snapshot.history] };
            return ok(undefined);
        },
        claim: owner => owner === "counter" ? ok(() => {}) : fail("claimed by counter"),
    };
}
saved.record = { total: 4, label: "restored", history: [1, 2] };

@Injectable()
class Clock {
    now = 100;
    tick() { this.now += 1; return this.now; }
}

let originalTotal: ReturnType<typeof ref<number>> | undefined;
const useCounter = defineStore("counter", () => {
    const clock = inject(Clock);
    const total = ref(0);
    originalTotal = total;
    const label = ref("new");
    const history = ref<number[]>([]);
    const double = computed(() => total.value * 2);
    function add(amount: number) {
        total.value += amount;
        history.value = [...history.value, clock.tick()];
    }
    const caption = derived(() => label.value + " " + total.value);
    return { total: readonly(total), label, history: readonly(history), caption: readonly(caption), double, add };
}, { persist: { pick: ["total", "label", "history"], storage: memoryStorage() } });

const useBadge = defineStore("badge", () => {
    const counter = useCounter();
    return { text: computed(() => counter.label + ":" + String(counter.total)) };
});

const counterMetadata = {
    id: "tests/counter",
    providers: [Clock],
    stores: [useCounter],
    exports: { clock: Clock },
} as const;

@Module(counterMetadata)
class CounterModule extends ModuleType<typeof counterMetadata> {}

const BadgeToken = serviceToken<{ read(this: void): string }>("tests/badge");
function provideBadge(this: void) {
    return { read: () => useBadge().text };
}
const badgeMetadata = {
    id: "tests/badge",
    imports: [CounterModule],
    providers: [{ provide: BadgeToken, inject: [], useFactory: provideBadge }],
    exports: { badge: BadgeToken },
} as const;

@Module(badgeMetadata)
class BadgeModule extends ModuleType<typeof badgeMetadata> {}

const root = runtime.scope();
const modules = createModuleContainer(protect, { forkScope: root.fork });
const badge = value(modules.resolve(BadgeModule)).badge;
const counter = useCounter();
check(counter === useCounter(), "useCounter() returns one instance for the whole addon");
check(counter.total === 4 && counter.label === "restored" && counter.history.length === 2 && counter.double === 8,
    "A module store opens on activation and restores its saved fields before anyone reads it");
check(writes === 0, "Hydration does not write back");
check(counter.$id === "counter" && badge.read() === "restored:4", "Stores read each other through their use functions");

// 3. Readonly is a public type. An action and its readers share the same cell.
const refs = storeToRefs(counter);
check(refs.total === originalTotal, "readonly keeps the original ref");
check(counter.caption === "restored 4", "A derived getter can be exposed for reading");
counter.add(3);
check(refs.total.value === 7 && refs.double.value === 14 && refs.caption.value === "restored 7", "Extracted refs observe action writes");
check(counter.total === 7 && counter.history[2] === 101 && writes === 2, "Each persisted write from an action saves once per field");
check(saved.record?.total === 7 && saved.record.history.length === 3, "The storage receives the action's values");

// 4. $patch and batch save several fields once and roll back together.
const before = writes;
value(counter.$patch({ label: "patched" }));
check(writes === before + 1 && counter.label === "patched", "$patch saves its fields in one write");
check(!counter.$patch({ double: 1 } as never).ok, "$patch cannot assign computed fields");
reject = true;
const failed = batch(() => { counter.label = "lost"; counter.add(10); });
reject = false;
check(!failed.ok && failed.reason.includes("disk full"), "A rejected batch save reports the storage failure");
check(counter.label === "patched" && counter.total === 7 && counter.history.length === 3,
    "A rejected batch restores every field it changed");
const thrown = batch(() => { counter.label = "half"; error("stop"); });
check(!thrown.ok && counter.label === "patched", "A batch whose callback throws restores its writes");
const rejected = batchResult(() => {
    counter.label = "partial";
    return fail("explicit failure");
});
check(!rejected.ok && rejected.reason === "explicit failure" && counter.label === "patched",
    "A returned failure rolls back persisted writes without a nested result");
const nested = batch(() => {
    counter.label = "outer write";
    batchResult(() => { counter.add(5); return fail("inner failed"); });
});
check(!nested.ok && nested.reason === "inner failed" && counter.label === "patched" && counter.total === 7,
    "A nested failure stops the outer transaction even when its result was ignored");
brokenStorage = true;
const broken = batchResult(() => { counter.label = "lost"; return ok(undefined); });
brokenStorage = false;
check(!broken.ok && broken.reason.includes("storage broke") && counter.label === "patched",
    "A storage adapter error follows the same rollback path as a returned failure");

// 5. A reactive watch sees store changes made elsewhere.
const seen: number[] = [];
value(root.watch(() => counter.total, next => { seen.push(next); }));
counter.add(1);
flush();
check(seen.length === 1 && seen[0] === 8, "A watch observes the store field after the frame runs: " + seen.join(","));

// 6. Ownership errors.
const second = runtime.scope();
throws(() => useCounter(second), "only inside the setup of a store listed", "An injecting store cannot open outside its module");
const useMirror = defineStore("mirror", () => ({ total: ref(0), label: ref(""), history: ref<number[]>([]) }),
    { persist: { pick: ["total", "label", "history"], storage: memoryStorage() } });
throws(() => useMirror(second), "claimed by counter", "A second store cannot claim storage another store holds");
const twinMetadata = { id: "tests/twin", providers: [Clock], stores: [useCounter], exports: {} } as const;
@Module(twinMetadata)
class TwinModule extends ModuleType<typeof twinMetadata> {}
const twin = modules.resolve(TwinModule);
check(!twin.ok && twin.reason.includes("already provided"), "Two modules cannot provide the same store");
const clashMetadata = { id: "tests/counter", providers: [], exports: {} } as const;
@Module(clashMetadata)
class ClashModule extends ModuleType<typeof clashMetadata> {}
const clash = modules.resolve(ClashModule);
check(!clash.ok && clash.reason.includes("Duplicate module ID"), "A different module with a used ID is rejected");

// 7. A store nobody lists opens lazily under the addon and cannot inject.
const useLazy = defineStore("lazy", () => ({ when: ref(useCounter().total) }));
check(useLazy().when === 8 && useLazy() === useLazy(), "An unlisted store opens once under the running addon");
const useNeedy = defineStore("needy", () => ({ clock: inject(Clock) }));
throws(() => useNeedy(), "only inside the setup of a store listed", "An unlisted store cannot inject services");

// A failed module activation must release its store registration before the retry.
let attempts = 0;
const useRetry = defineStore("retry", () => {
    attempts++;
    if (attempts === 1) throw new Error("storage not ready");
    return { ready: ref(true) };
});
const retryMetadata = { id: "tests/retry", providers: [], stores: [useRetry], exports: {} } as const;
@Module(retryMetadata)
class RetryModule extends ModuleType<typeof retryMetadata> {}
const failedOpen = modules.resolve(RetryModule);
check(!failedOpen.ok && failedOpen.reason.includes("storage not ready"), "Store startup reports the setup failure");
value(modules.resolve(RetryModule));
check(useRetry().ready && attempts === 2, "Retry opens once with a fresh registration");

// 8. Disposing the addon closes its stores.
value(root.dispose());
throws(() => useCounter(), "", "A disposed addon has no stores");
print("setup stores: " + checks + " checks passed");
