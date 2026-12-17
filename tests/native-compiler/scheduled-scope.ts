import { withReactiveScope } from "../../src/reactive-scope";
import { createElement, type ElementKey } from "../../src/elements";
import { jsxMap } from "../../src/keyed-list";
import { createScope, ref, type ReadonlyRef } from "../../src/reactivity";
import { attachMediaReads, createMediaHooks, createMediaObserver, markMediaReads, type MediaRead } from "../../src/media-query";
import { createModuleContainer, defineModule, moduleInput, moduleScope, type ModuleDeclaration } from "../../src/module";
import { ownedMap } from "../../src/owned-collections";
import { createServiceProvider, provide, resolveProviders, serviceToken, type ServiceToken } from "../../src/providers";
import { TextBinding, type TextRef } from "../../src/text-children";
import { createRoutine, createScheduler, wait, type Clock, type SchedulerOptions } from "../../src/scheduler";
import { fail, ok, type Failure } from "../../src/result";
import { createRuntime, type RuntimeScope } from "../../src/runtime";
import { extendStyleEnvironment, resolveStyleValue, type StyleEnvironment, type StyleVariables } from "../../src/style-variables";
import { computed, createStore, defineStore, type StoreStorage } from "@kumi/state";
import { protect } from "../../wow/protect";

export { createColorTransitions } from "../../animation/color-transition";
export { hookScript, hookSecureMethod } from "../../wow/native-hooks";
export { createProtectedLayoutUpdate } from "../../wow/protected-layout";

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

export function scopedMedia(scope: RuntimeScope) {
    return withReactiveScope(scope, () => {
        const breakpoints = { base: 0, compact: 480, wide: 900 } as const;
        const hooks = createMediaHooks(breakpoints);
        const mark = markMediaReads();
        const query = hooks.useMediaQuery({ minWidth: "compact" });
        const empty: { readonly mediaReads?: readonly MediaRead[] } = {};
        const element = attachMediaReads(empty, mark);
        return { element, query, observer: createMediaObserver(breakpoints, ref(false)) };
    });
}

export function textBinding(source: TextRef) {
    const nested = new TextBinding([source, "!"]);
    const binding = TextBinding.join(["Preset: ", nested]);
    return {
        binding,
        single: TextBinding.join([nested]),
        nested,
        isBinding: binding instanceof TextBinding,
        isSourceBinding: source instanceof TextBinding,
    };
}

export function styleEnvironment(parent: StyleEnvironment, local: StyleVariables, restricted: (this: void, value: unknown) => boolean) {
    const lookup = extendStyleEnvironment(parent, local, restricted);
    return (value: string) => resolveStyleValue(value, lookup);
}

export function settingsCVars(raw: RawCVars) {
    return createCVars({ compact: cvar.boolean, count: cvar.integer(0, 5), size: cvar.oneOf("small", "wide") }, raw);
}

interface SourceSettings { enabled: boolean }
const sourceSettings = serviceToken<SourceSettings>("Source settings");
const settingsPanel = serviceToken<SettingsPanel>("Settings panel");
const copiedSettings = serviceToken<SourceSettings>("Copied settings");

class SettingsPanel {
    constructor(readonly source: SourceSettings) {}
    get enabled() { return this.source.enabled; }
}

class PlainService {
    isReady = true;
}

export function scopedProviders(scope: RuntimeScope, source: SourceSettings, track: (this: void, phase: string) => void) {
    const imported = ownedMap<ServiceToken<object>, object>();
    imported.set(sourceSettings, source);
    const providers = [
        createServiceProvider({ provide: settingsPanel, useClass: SettingsPanel, inject: [sourceSettings], lifecycle: {
            initialize: () => { track("initialize"); },
            destroy: () => { track("destroy"); },
        } }),
        createServiceProvider(PlainService),
        provide(copiedSettings, { inject: [sourceSettings], useFactory: input => ({ enabled: input.enabled }) }),
    ];
    return resolveProviders("settings", providers, { panel: settingsPanel, source: sourceSettings,
        copied: copiedSettings, plain: PlainService }, imported, undefined, () => ok(scope));
}

export function providerCycle() {
    const first = serviceToken<SourceSettings>("First");
    const second = serviceToken<SourceSettings>("Second");
    return resolveProviders("settings", [
        provide(first, { inject: [second], useFactory: value => value }),
        provide(second, { inject: [first], useFactory: value => value }),
    ], { first });
}

export function scopedModules(parent: RuntimeScope, source: SourceSettings, track: (this: void, phase: string) => void) {
    const host = moduleInput<SourceSettings>("host");
    const modules = createModuleContainer(protect, { forkScope: () => parent.fork() });
    const first = defineModule({ id: "source", providers: [{ provide: sourceSettings,
        inject: [host], useFactory: (value: SourceSettings) => value,
    }], exports: { source: sourceSettings } });
    const second = defineModule({ id: "panel", imports: [first, first], providers: [{ provide: copiedSettings,
        inject: [sourceSettings, moduleScope],
        useFactory: (value: SourceSettings, scope: RuntimeScope) => {
            track("initialize module");
            scope.onDispose(() => { track("dispose module"); });
            return { enabled: value.enabled };
        },
    }], exports: { copied: copiedSettings, source: sourceSettings } });
    const missing = modules.resolve(second);
    modules.bind(host, source);
    const ready = modules.resolve(second);
    const cached = modules.resolve(second);

    let b: ModuleDeclaration<object>;
    const a: ModuleDeclaration<object> = { kind: "module", id: "a", initialize: resolve => resolve(b) };
    b = { kind: "module", id: "b", initialize: resolve => resolve(a) };
    const cycle = modules.resolve(a);
    const rollback: ModuleDeclaration<object> = {
        kind: "module", id: "rollback", initialize: (_, scope) => {
            const attempt = scope?.();
            if (attempt?.ok !== true) return fail("missing rollback scope");
            attempt.value.onDispose(() => { track("rollback module"); });
            return fail("reject module");
        },
    };
    const rejected = modules.resolve(rollback);
    const retry: ModuleDeclaration<SourceSettings> = { kind: "module", id: "rollback", initialize: () => ok(source) };
    return { missing, ready, cached, cycle, rejected, retry: modules.resolve(retry) };
}

export function keyedRows(items: ReadonlyRef<readonly { id: ElementKey; title: string }[]>) {
    return jsxMap(() => items.value, item => item.id, item => createElement("text", { value: item.title }));
}

interface Settings {
    enabled: boolean;
    count: number;
    unobserved: number;
}

export function persistedSettings(scope: RuntimeScope, storage: StoreStorage<Settings>) {
    const useSettings = defineStore("settings", () => ({
        enabled: ref(true), count: ref(3), unobserved: ref(7),
    }), { persist: { pick: ["enabled", "count", "unobserved"], storage } });
    return useSettings(scope);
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
import { createCVars, cvar, type RawCVars } from "../../src/cvars";
