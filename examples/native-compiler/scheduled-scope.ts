import { createScope, ref } from "../../src/reactivity";
import { createRoutine, createScheduler, wait, type Clock, type SchedulerOptions } from "../../src/scheduler";
import { ok, type Failure } from "../../src/result";
import { createRuntime, type RuntimeScope } from "../../src/runtime";
import { computed, createStateStore, createStore, withReactiveScope, type StoreStorage } from "@kumi/state";
import { protect } from "../../wow/protect";

export function scheduledScope(clock: Clock, onError?: (this: void, failure: Failure) => void, options?: SchedulerOptions) {
    const scheduler = createScheduler(clock, onError, protect, options);
    return { scheduler, scope: createScope(scheduler), ref, createRoutine, wait };
}

export function scopedRuntime(clock: Clock, options: SchedulerOptions) {
    return createRuntime(clock, undefined, protect, options);
}

export function scopedComputed(scope: RuntimeScope | undefined, read: (this: void) => number) {
    if (scope === undefined) return ok(computed(read, "Counter"));
    return withReactiveScope(scope, () => computed(read, "Counter"));
}

interface Settings {
    enabled: boolean;
    count: number;
    unobserved: number;
}

export function persistedSettings(defaults: Settings, storage?: StoreStorage<Settings>) {
    return createStateStore(defaults, storage);
}

interface SettingsCell {
    SetText(this: object, text: string): void;
}

interface SettingsFrame {
    CreateCell(this: object, key: "enabled" | "count"): SettingsCell;
}

interface SettingsView {
    CreateFrame(this: void): SettingsFrame;
}

export function mountSettings(view: SettingsView, scope: RuntimeScope,
    read: <Key extends keyof Settings>(this: void, key: Key) => Settings[Key]) {
    const store = createStore<Settings>(read);
    const enabled = store.field("enabled");
    const count = store.field("count");
    const frame = view.CreateFrame();
    const status = frame.CreateCell("enabled");
    const counter = frame.CreateCell("count");
    const observeStatus = scope.watchEffect(() => { status.SetText(enabled.value ? "On" : "Off"); });
    if (!observeStatus.ok) return observeStatus;
    const observeCount = scope.watchEffect(() => { counter.SetText(String(count.value)); });
    if (!observeCount.ok) {
        observeStatus.value();
        return observeCount;
    }
    return ok(store);
}
