import { createMediaObserver, type BreakpointTable, type MediaObserver } from "../src/media-query";
import { ownedMap, type OwnedMap } from "../src/owned-collections";
import type { ReadonlyRef } from "../src/reactivity";
import { ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { EventApi } from "./contract";
import type { Frame } from "./frames";
import { api, reveal } from "./native";
import { hookScript } from "./native-hooks";

export interface NativeMediaOptions {
    readonly breakpoints: BreakpointTable;
    readonly reducedMotion: ReadonlyRef<boolean>;
    readonly events: EventApi;
}

interface Entry {
    readonly observer: MediaObserver<string>;
    readonly owner: RuntimeScope;
    users: number;
}

const environments = new Map<NativeMediaOptions, OwnedMap<Frame, Entry>>();

export function observeContainer(this: void, options: NativeMediaOptions, nearest: Frame | undefined, consumer: RuntimeScope,
    newScope: (this: void) => RuntimeScope): Result<MediaObserver<string>> {
    const container = nearest ?? api.UIParent as Frame;
    const containers = environments.get(options) ?? ownedMap<Frame, Entry>();
    let entry = containers.get(container);
    if (entry === undefined) {
        const owner = newScope();
        const observer = createMediaObserver(options.breakpoints, options.reducedMotion);
        // GetWidth and OnSizeChanged report the same layout units used by the native layout solver.
        const measure = () => {
            const width = reveal(container.GetWidth());
            if (width !== undefined) observer.resize(width);
        };
        const hooked = hookScript(container, "OnSizeChanged", (_, width) => {
            const next = reveal(width);
            if (next !== undefined) observer.resize(next);
        }, owner);
        const scaled = hooked.ok ? options.events.on(owner, "UI_SCALE_CHANGED", measure) : hooked;
        if (!scaled.ok) {
            owner.dispose();
            return scaled;
        }
        measure();
        entry = { observer, owner, users: 0 };
        containers.set(container, entry);
        environments.set(options, containers);
    }

    const active = entry;
    active.users += 1;
    const release = () => {
        active.users -= 1;
        if (active.users !== 0) return;
        containers.delete(container);
        if (containers.size === 0) environments.delete(options);
        active.owner.dispose();
    };
    const binding = consumer.onDispose(release);
    if (!binding.ok) { release(); return binding; }
    return ok(active.observer);
}
