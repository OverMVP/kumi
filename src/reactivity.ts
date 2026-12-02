import type { Cancel, Job, ReactiveTask, Scheduler } from "./scheduler";
import { fail, ok, type Failure, type Protect, type Result } from "./result";
import { createSignalFactory } from "./signal-kernel";
import { ownedArray, ownedSet, ownedWeakMap } from "./owned-collections";

export interface ReadonlyRef<T> {
    readonly value: T;
}

export interface Ref<T> extends ReadonlyRef<T> {
    value: T;
}

declare const signalSource: unique symbol;
declare const computedSource: unique symbol;

export interface SignalRef<T> extends Ref<T> {
    readonly [signalSource]: true;
}

export interface ComputedRef<T> extends ReadonlyRef<Result<T>> {
    readonly [computedSource]: true;
}

/** A pure comparison, or false to invalidate on every write or tracked read. */
export type Equality<T> = false | ((this: void, previous: T, next: T) => boolean);

export interface RefOptions<T> {
    equals?: Equality<T>;
}

export interface WatchOptions<T> {
    immediate?: boolean;
    equals?: Equality<T>;
}

/*
 * The reactive graph uses alien-signals style links: every dependency edge is one link object that sits in two lists,
 * the subscriber's dependencies (singly linked, in read order) and the dependency's subscribers (doubly linked).
 * A rerun reuses links in read order, so a steady effect or computed allocates nothing when it updates, and the
 * version a subscriber last saw lives on its link. Hot paths avoid `??`, `?.` and value ternaries, which the Lua
 * backend lowers to closures.
 */
interface Link {
    readonly dep: Dependency;
    readonly sub: Subscriber;
    version: number;
    nextDep: Link | undefined;
    prevSub: Link | undefined;
    nextSub: Link | undefined;
}

/** A signal cell's subscribers, or a computed value's. */
interface Dependency {
    subs: Link | undefined;
    subsTail: Link | undefined;
    version: number;
    /** Computed values carry their kind: reading one as a dependency refreshes it first. */
    readonly reactiveKind?: number;
}

const computedKind = 1;
const effectKind = 2;

interface Subscriber {
    readonly reactiveKind: number;
    deps: Link | undefined;
    depsTail: Link | undefined;
}

interface EffectNode extends Subscriber, ReactiveTask {
    readonly scheduler: Scheduler;
    readonly effect: Job;
    readonly protect: Protect;
    readonly every: boolean;
    stopped: boolean;
    forced: boolean;
}

type Cleanup = (this: void) => unknown;

let activeSub: Subscriber | undefined;
const computations = ownedArray<{ readonly name?: string }>();
const closed = fail("The reactive scope has been disposed");
// A dependency read out of order is looked up among the links already read this run, up to this many.
const duplicateScan = 32;

function createDependency(): Dependency {
    return { subs: undefined, subsTail: undefined, version: 0 };
}

function circularDependency(target: { readonly name?: string }): Failure {
    let path = "Circular computed dependency: ";
    let inCycle = false;
    for (const computation of computations) {
        if (computation === target) inCycle = true;
        if (inCycle) path = path + (computation.name ?? "<computed>") + " -> ";
    }
    return fail(path + (target.name ?? "<computed>"));
}

/** Link the running subscriber to a dependency, reusing the link at the same read position when it matches. */
function track(dep: Dependency): Link | undefined {
    const sub = activeSub;
    if (sub === undefined) return undefined;
    const tail = sub.depsTail;
    let candidate: Link | undefined;
    if (tail === undefined) candidate = sub.deps;
    else {
        if (tail.dep === dep) return tail;
        candidate = tail.nextDep;
    }
    if (candidate !== undefined && candidate.dep === dep) {
        candidate.version = dep.version;
        sub.depsTail = candidate;
        return candidate;
    }
    if (tail !== undefined) {
        let seen = sub.deps;
        let scanned = 0;
        while (seen !== undefined && scanned < duplicateScan) {
            if (seen.dep === dep) return seen;
            if (seen === tail) break;
            seen = seen.nextDep;
            scanned++;
        }
    }
    const last = dep.subsTail;
    const link: Link = { dep, sub, version: dep.version, nextDep: candidate, prevSub: last, nextSub: undefined };
    if (last === undefined) dep.subs = link;
    else last.nextSub = link;
    dep.subsTail = link;
    if (tail === undefined) sub.deps = link;
    else tail.nextDep = link;
    sub.depsTail = link;
    return link;
}

function unlinkSub(link: Link) {
    const dep = link.dep;
    const previous = link.prevSub;
    const next = link.nextSub;
    if (previous === undefined) dep.subs = next;
    else previous.nextSub = next;
    if (next === undefined) dep.subsTail = previous;
    else next.prevSub = previous;
}

/** Drop the links a run stopped reading: everything after the last link it tracked. */
function finishTracking(sub: Subscriber) {
    const tail = sub.depsTail;
    let stale: Link | undefined;
    if (tail === undefined) {
        stale = sub.deps;
        sub.deps = undefined;
    } else {
        stale = tail.nextDep;
        tail.nextDep = undefined;
    }
    while (stale !== undefined) {
        const next = stale.nextDep;
        unlinkSub(stale);
        stale = next;
    }
}

function unlinkAll(sub: Subscriber) {
    let link = sub.deps;
    sub.deps = undefined;
    sub.depsTail = undefined;
    while (link !== undefined) {
        const next = link.nextDep;
        unlinkSub(link);
        link = next;
    }
}

function collect<T>(sub: Subscriber, read: (this: void) => T, protect: Protect): Result<T> {
    const previous = activeSub;
    activeSub = sub;
    sub.depsTail = undefined;
    const result = protect(read);
    activeSub = previous;
    finishTracking(sub);
    return result;
}

function hasChanges(sub: Subscriber): boolean {
    let link = sub.deps;
    while (link !== undefined) {
        const dep = link.dep;
        if (dep.reactiveKind === computedKind) refreshComputed(dep as unknown as Computed<unknown>);
        if (link.version !== dep.version) return true;
        link = link.nextDep;
    }
    return false;
}

function propagate(dep: Dependency, force: boolean) {
    // Invalidation marks computed values dirty and queues effects. Reads collect dependencies later.
    let link = dep.subs;
    while (link !== undefined) {
        const next = link.nextSub;
        const sub = link.sub;
        if (sub.reactiveKind === computedKind) invalidateComputed(sub as unknown as Computed<unknown>, force);
        else invalidateEffect(sub as EffectNode, force);
        link = next;
    }
}

function publish(dep: Dependency, force = false) {
    dep.version++;
    propagate(dep, force);
}

/** @internal Pause tracking around side effects inside a tracked run. Restore with the returned value. */
export function pauseTracking(this: void): Subscriber | undefined {
    const previous = activeSub;
    activeSub = undefined;
    return previous;
}

/** @internal */
export function resumeTracking(this: void, previous: Subscriber | undefined): void {
    activeSub = previous;
}

/** @internal Keep side effects from subscribing the caller to incidental reads. */
export function runUntracked<T>(this: void, read: (this: void) => T, protect: Protect): Result<T> {
    const previous = activeSub;
    activeSub = undefined;
    const result = protect(read);
    activeSub = previous;
    return result;
}

const signalFactory = createSignalFactory(track, publish, createDependency);
const newSignal = signalFactory.create;
/** @internal Used only by setup-store persistence. Ordinary signals keep their original setter. */
export const guardSetupSignal = signalFactory.guard;

export function ref<T>(value: T, options?: RefOptions<T>): SignalRef<T> {
    if (options === undefined) return newSignal(value) as SignalRef<T>;
    return newSignal(value, options.equals) as SignalRef<T>;
}

export type ComputedEquality = (this: void, previous: unknown, next: unknown) => boolean;
const equalValue: ComputedEquality = (previous, next) => previous === next;

class Computed<T> implements ReadonlyRef<Result<T>> {
    readonly reactiveKind = computedKind;
    subs: Link | undefined = undefined;
    subsTail: Link | undefined = undefined;
    version = 0;
    deps: Link | undefined = undefined;
    depsTail: Link | undefined = undefined;
    dirty = true;
    forced = false;
    evaluating = false;
    stopped = false;
    cached: Result<T> = closed;
    /** Reads and keeps the cached result when the host rule finds the value equal. Runs inside the protected read. */
    readonly readCompared: (this: void) => Result<T>;

    constructor(readonly read: (this: void) => Result<T>, readonly protect: Protect,
        readonly equals: ComputedEquality, readonly name?: string) {
        this.readCompared = () => compareRead(this);
    }

    get value(): Result<T> {
        return readComputed(this);
    }
}

function readComputed<T>(computed: Computed<T>): Result<T> {
    // Keep even the closing edge so either side of a failed cycle can invalidate it.
    if (computed.stopped) return closed;
    const link = track(computed);
    if (computed.evaluating) return circularDependency(computed);
    if (computed.dirty) evaluate(computed);
    if (link !== undefined) link.version = computed.version;
    return computed.cached;
}

function compareRead<T>(computed: Computed<T>): Result<T> {
    const next = computed.read();
    const previous = computed.cached;
    if (previous.ok && next.ok && computed.equals(previous.value, next.value)) return previous;
    return next;
}

function refreshComputed<T>(computed: Computed<T>) {
    if (computed.dirty && !computed.evaluating && !computed.stopped) evaluate(computed);
}

function evaluate<T>(computed: Computed<T>) {
    computed.dirty = false;
    const forced = computed.forced;
    computed.forced = false;
    computed.evaluating = true;
    computations.push(computed);
    const previous = computed.cached;
    if (forced || !previous.ok || hasChanges(computed)) {
        let read = computed.readCompared;
        if (forced) read = computed.read;
        const result = collect(computed, read, computed.protect);
        let next: Result<T> = closed;
        if (!computed.stopped) {
            if (result.ok) next = result.value;
            else next = result;
        }
        if (forced || !next.ok || previous !== next) {
            computed.cached = next;
            computed.version++;
        }
    }
    computations.pop();
    computed.evaluating = false;
    if (computed.stopped) unlinkAll(computed);
}

function invalidateComputed<T>(computed: Computed<T>, force: boolean) {
    if (computed.stopped) return;
    if (computed.dirty && (!force || computed.forced)) return;
    computed.dirty = true;
    if (force) computed.forced = true;
    propagate(computed, force);
}

function stopComputed<T>(computed: Computed<T>) {
    if (computed.stopped) return;
    computed.stopped = true;
    computed.cached = closed;
    unlinkAll(computed);
    publish(computed, true);
}

function invalidateEffect(node: EffectNode, force: boolean) {
    if (node.stopped) return;
    if (force) node.forced = true;
    node.scheduler.enqueue(node);
}

function runEffect(node: EffectNode): Failure | undefined {
    if (node.stopped) return undefined;
    const result = collect(node, node.effect, node.protect);
    if (node.stopped) unlinkAll(node);
    if (!result.ok) return result;
    const value = result.value;
    if (value === undefined) return undefined;
    return value;
}

function refreshEffect(node: EffectNode): Failure | undefined {
    if (node.stopped) return undefined;
    const force = node.forced;
    node.forced = false;
    if (force || node.every || hasChanges(node)) return runEffect(node);
    return undefined;
}

/**
 * A read-only ref over a getter, without a cache: every read runs the getter and tracks what it reads. It suits a
 * value with one reader, such as a JSX binding, where a computed's node, versions and Result would only add memory.
 */
class Derived<T> implements ReadonlyRef<T> {
    constructor(readonly read: (this: void) => T) {}

    get value(): T {
        return this.read();
    }
}

/** Bind a getter where a ref is expected. Use `computed` for a value several readers share. */
export function derived<T>(this: void, read: (this: void) => T): ReadonlyRef<T> {
    return new Derived(read);
}

export function setupRefKind(value: unknown): "signal" | "computed" | undefined {
    if (value == null || typeof value !== "object") return undefined;
    if (signalFactory.owns(value)) return "signal";
    if (value instanceof Computed) return "computed";
    return undefined;
}

const refViews = ownedWeakMap<object, true>();

/** @internal Keep ref views recognizable when their getter returns nil in Lua. */
export function registerRefView<View extends ReadonlyRef<unknown>>(view: View): View {
    refViews.set(view, true);
    return view;
}

/** @internal Recognize Kumi refs and their views without reading the current value. */
export function isReactiveRef(value: unknown): value is ReadonlyRef<unknown> {
    return value !== null && typeof value === "object"
        && (value instanceof Derived || refViews.has(value) || setupRefKind(value) !== undefined);
}

function cleanupFailure(value: unknown): Failure | undefined {
    if (value == null || typeof value !== "object") return;
    const candidate = value as Partial<Failure>;
    if (candidate.ok !== false || typeof candidate.reason !== "string") return;
    return candidate as Failure;
}

export function createScope(scheduler: Scheduler, equals: ComputedEquality = equalValue) {
    const { protect } = scheduler;
    const cleanup = ownedSet<Cleanup>();
    let disposed = false;

    function onDispose(stop: Cleanup) {
        if (disposed) return closed;
        cleanup.add(stop);
        return ok(() => cleanup.delete(stop));
    }

    function computedResult<T>(read: (this: void) => Result<T>, name?: string): ComputedRef<T> {
        if (disposed) return ref<Result<T>>(closed) as unknown as ComputedRef<T>;
        const value = new Computed(read, protect, equals, name);
        cleanup.add(() => stopComputed(value));
        return value as unknown as ComputedRef<T>;
    }

    function computed<T>(read: (this: void) => T, name?: string): ComputedRef<T> {
        return computedResult(() => ok(read()), name);
    }

    function watchEffect(effect: Job): Result<Cancel> {
        return observe(effect, false);
    }

    function observe(effect: Job, everyInvalidation: boolean): Result<Cancel> {
        if (disposed) return closed;
        const node = {
            reactiveKind: effectKind, deps: undefined, depsTail: undefined, scheduler, effect, protect, every: everyInvalidation,
            stopped: false, forced: false, queued: false, cause: undefined, batch: undefined,
        } as unknown as EffectNode & { run: Job };
        node.run = () => refreshEffect(node);

        function stop() {
            node.stopped = true;
            scheduler.dequeue(node);
            unlinkAll(node);
            cleanup.delete(stop);
        }
        cleanup.add(stop);
        const failure = runEffect(node);
        if (failure !== undefined) {
            stop();
            return failure;
        }
        return ok(stop);
    }

    function dispose(): Result<void> {
        if (disposed) return ok(undefined);
        disposed = true;
        let failure: Failure | undefined;
        for (const stop of [...cleanup]) {
            const result = protect(stop);
            failure ??= result.ok ? cleanupFailure(result.value) : result;
        }
        cleanup.clear();
        return failure ?? ok(undefined);
    }

    function watch<T>(read: (this: void) => T, change: (this: void, value: T, previous: T | undefined) => void | Failure,
        options: boolean | WatchOptions<T> = false): Result<Cancel> {
        const immediate = typeof options === "boolean" ? options : options.immediate;
        const equals = typeof options === "boolean" ? undefined : options.equals;
        let initialized = false;
        let previous: T | undefined;
        return observe(() => {
            const value = read();
            if (initialized) {
                if (equals === undefined) {
                    if (value === previous) return;
                } else if (equals !== false && equals(previous as T, value)) return;
            }
            const notifyChange = initialized || immediate;
            const before = previous;
            previous = value;
            initialized = true;
            if (!notifyChange) return;
            // The run is already protected; a throw restores tracking when collect returns.
            const previousSub = activeSub;
            activeSub = undefined;
            const outcome = change(value, before);
            activeSub = previousSub;
            return outcome;
        }, equals === false);
    }

    return { computed, computedResult, watchEffect, watch, onDispose, dispose, protect, isActive: () => !disposed };
}
