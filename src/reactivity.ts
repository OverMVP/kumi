import type { Cancel, Job, Scheduler } from "./scheduler";
import { fail, ok, type Failure, type Protect, type Result } from "./result";

export interface ReadonlyRef<T> {
    readonly value: T;
}

export interface Ref<T> extends ReadonlyRef<T> {
    value: T;
}

type Dependency = Set<Observer>;
interface Observer {
    dependencies: Set<Dependency>;
    invalidate: Job;
}

let active: Observer | undefined;
const computations: { readonly name?: string }[] = [];
const closed = fail("The reactive scope has been disposed");

function track(dependency: Dependency) {
    if (!active || dependency.has(active)) return;
    dependency.add(active);
    active.dependencies.add(dependency);
}

function notify(dependency: Dependency) {
    for (const observer of [...dependency]) observer.invalidate();
}

function unlink(observer: Observer) {
    for (const dependency of observer.dependencies) dependency.delete(observer);
    observer.dependencies.clear();
}

function collect<T>(observer: Observer, read: (this: void) => T, protect: Protect): Result<T> {
    unlink(observer);
    const previous = active;
    active = observer;
    const result = protect(read);
    active = previous;
    return result;
}

class Signal<T> implements Ref<T> {
    private readonly observers: Dependency = new Set();

    constructor(private current: T) {}

    get value(): T {
        track(this.observers);
        return this.current;
    }

    set value(next: T) {
        if (next === this.current) return;
        this.current = next;
        notify(this.observers);
    }
}

export function ref<T>(value: T): Ref<T> {
    return new Signal(value);
}

class Computed<T> implements ReadonlyRef<Result<T>> {
    private readonly observers: Dependency = new Set();
    private readonly observer: Observer = { dependencies: new Set(), invalidate: () => {
        if (this.dirty) return;
        this.dirty = true;
        notify(this.observers);
    } };
    private dirty = true;
    private evaluating = false;
    private stopped = false;
    private cached: Result<T> = closed;

    constructor(private readonly read: (this: void) => Result<T>, private readonly protect: Protect, readonly name?: string) {}

    get value(): Result<T> {
        // Keep even the closing edge so either side of a failed cycle can invalidate it.
        if (this.stopped) return closed;
        track(this.observers);
        if (this.evaluating) {
            const cycle = computations.slice(computations.indexOf(this));
            cycle.push(this);
            return fail("Circular computed dependency: " + cycle.map(node => node.name ?? "<computed>").join(" -> "));
        }
        if (this.dirty) this.evaluate();
        return this.cached;
    }

    private evaluate() {
        this.dirty = false;
        this.evaluating = true;
        computations.push(this);
        const result = collect(this.observer, this.read, this.protect);
        this.cached = result.ok ? result.value : result;
        computations.pop();
        this.evaluating = false;
        if (this.stopped) unlink(this.observer);
    }

    stop() {
        this.stopped = true;
        unlink(this.observer);
        this.observers.clear();
    }
}

export function createScope(scheduler: Scheduler) {
    const { protect } = scheduler;
    const cleanup = new Set<Cancel>();
    let disposed = false;

    function onDispose(stop: Cancel) {
        if (disposed) return closed;
        cleanup.add(stop);
        return ok(() => cleanup.delete(stop));
    }

    function computedResult<T>(read: (this: void) => Result<T>, name?: string): ReadonlyRef<Result<T>> {
        if (disposed) return ref<Result<T>>(closed);
        const value = new Computed(read, protect, name);
        cleanup.add(() => value.stop());
        return value;
    }

    function computed<T>(read: (this: void) => T, name?: string): ReadonlyRef<Result<T>> {
        return computedResult(() => ok(read()), name);
    }

    function watchEffect(effect: Job): Result<Cancel> {
        if (disposed) return closed;
        let stopped = false;
        const observer: Observer = { dependencies: new Set(), invalidate: () => scheduler.queue(run) };

        function run() {
            if (stopped) return;
            const result = collect(observer, effect, protect);
            return result.ok ? result.value : result;
        }

        function stop() {
            stopped = true;
            unlink(observer);
            cleanup.delete(stop);
        }

        cleanup.add(stop);
        const result = run();
        if (result) {
            stop();
            return result;
        }
        return ok(stop);
    }

    function dispose(): Result<void> {
        if (disposed) return ok(undefined);
        disposed = true;
        let failure: Failure | undefined;
        for (const stop of [...cleanup]) {
            const result = protect(stop);
            if (!result.ok) failure ??= result;
        }
        cleanup.clear();
        return failure ?? ok(undefined);
    }

    function watch<T>(read: (this: void) => T, change: (this: void, value: T, previous: T | undefined) => void | Failure,
        immediate = false): Result<Cancel> {
        let initialized = false;
        let previous: T | undefined;
        return watchEffect(() => {
            const value = read();
            if (initialized && value === previous) return;
            const notifyChange = initialized || immediate;
            const before = previous;
            previous = value;
            initialized = true;
            if (!notifyChange) return;
            const observer = active;
            active = undefined;
            const result = protect(() => change(value, before));
            active = observer;
            return result.ok ? result.value : result;
        });
    }

    return { computed, computedResult, watchEffect, watch, onDispose, dispose, protect, isActive: () => !disposed };
}
