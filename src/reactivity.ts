import type { Cancel, Job, Scheduler } from "./scheduler";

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

function collect<T>(observer: Observer, read: (this: void) => T): T {
    unlink(observer);
    const previous = active;
    active = observer;
    try {
        return read();
    } finally {
        active = previous;
    }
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

class Computed<T> implements ReadonlyRef<T> {
    private readonly observers: Dependency = new Set();
    private readonly observer: Observer = { dependencies: new Set(), invalidate: () => {
        if (this.dirty) return;
        this.dirty = true;
        notify(this.observers);
    } };
    private dirty = true;
    private evaluating = false;
    private stopped = false;
    private cached!: T;
    private failure?: { error: unknown };

    constructor(private readonly read: (this: void) => T, readonly name?: string) {}

    get value(): T {
        // Keep even the closing edge so either side of a failed cycle can invalidate it.
        if (!this.stopped) track(this.observers);
        if (this.evaluating) {
            const cycle = computations.slice(computations.indexOf(this));
            cycle.push(this);
            throw new Error("Circular computed dependency: " + cycle.map(node => node.name ?? "<computed>").join(" -> "));
        }
        if (this.stopped || this.dirty) return this.evaluate();
        if (this.failure) throw this.failure.error;
        return this.cached;
    }

    private evaluate(): T {
        const tracked = !this.stopped;
        this.dirty = false;
        this.evaluating = true;
        computations.push(this);
        try {
            const value = tracked ? collect(this.observer, this.read) : this.read();
            if (tracked) {
                this.cached = value;
                this.failure = undefined;
            }
            return value;
        } catch (error) {
            if (tracked) this.failure = { error };
            throw error;
        } finally {
            computations.pop();
            this.evaluating = false;
            if (this.stopped) unlink(this.observer);
        }
    }

    stop() {
        this.stopped = true;
        unlink(this.observer);
        this.observers.clear();
    }
}

export function createScope(scheduler: Scheduler) {
    const cleanup = new Set<Cancel>();
    let disposed = false;

    function onDispose(stop: Cancel) {
        if (disposed) throw new Error("The reactive scope has been disposed");
        cleanup.add(stop);
        return () => cleanup.delete(stop);
    }

    function computed<T>(read: (this: void) => T, name?: string): ReadonlyRef<T> {
        if (disposed) throw new Error("The reactive scope has been disposed");
        const value = new Computed(read, name);
        cleanup.add(() => value.stop());
        return value;
    }

    function watchEffect(effect: Job): Cancel {
        if (disposed) throw new Error("The reactive scope has been disposed");
        let stopped = false;
        const observer: Observer = { dependencies: new Set(), invalidate: () => scheduler.queue(run) };

        function run() {
            if (!stopped) collect(observer, effect);
        }

        function stop() {
            stopped = true;
            unlink(observer);
            cleanup.delete(stop);
        }

        cleanup.add(stop);
        try {
            run();
        } catch (error) {
            stop();
            throw error;
        }
        return stop;
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        for (const stop of [...cleanup]) stop();
        cleanup.clear();
    }

    function watch<T>(read: (this: void) => T, change: (this: void, value: T, previous: T | undefined) => void,
        immediate = false): Cancel {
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
            try {
                change(value, before);
            } finally {
                active = observer;
            }
        });
    }

    return { computed, watchEffect, watch, onDispose, dispose, isActive: () => !disposed };
}
