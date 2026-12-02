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
/**
 * One edge, in two lists. A tuple uses the Lua array part, 16 bytes a slot instead of 40 for a named field:
 * 0 dep, 1 sub, 2 version the subscriber saw, 3 nextDep, 4 prevSub, 5 nextSub.
 */
type Link = [Dependency, Subscriber, number, Link | undefined, Link | undefined, Link | undefined];

/** A signal cell's subscribers, or a computed value's. */
interface Dependency {
    subs: Link | undefined;
    subsTail: Link | undefined;
    version: number;
    /** Computed values carry their kind: reading one as a dependency refreshes it first. */
    readonly reactiveKind?: number;
}

const stoppedKind = 0;
const computedKind = 1;
const effectKind = 2;
/** An effect that runs on every invalidation, without comparing versions. */
const everyKind = 3;
/** Added to an effect's kind while a forced invalidation is pending, so the flag takes no field of its own. */
const forcedKind = 10;

interface Subscriber {
    reactiveKind: number;
    deps: Link | undefined;
    depsTail: Link | undefined;
}

/** What every effect of a scope shares, so an effect node keeps one reference instead of several. */
interface EffectContext {
    readonly scheduler: Scheduler;
    readonly protect: Protect;
}

// Eight fields fill one Lua hash part of eight nodes. Stopped, every-invalidation and forced runs are kinds.
interface EffectNode extends Subscriber, ReactiveTask {
    readonly context: EffectContext;
    /** The effect function, or a binding's state for the shared binding run. */
    readonly effect: Job | BindingState;
}

/** A binding's state: 0 source ref, 1 apply, 2 equality, 3 validation, 4 previous value, 5 applied once. */
export type BindingState = [ReadonlyRef<unknown>, (this: void, value: never) => void,
    (this: void, previous: never, current: never) => boolean, ((this: void, value: never) => Failure | undefined) | undefined,
    unknown, boolean];

type OwnedNode = EffectNode | Computed<unknown>;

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
        if (tail[0] === dep) return tail;
        candidate = tail[3];
    }
    if (candidate !== undefined && candidate[0] === dep) {
        candidate[2] = dep.version;
        sub.depsTail = candidate;
        return candidate;
    }
    if (tail !== undefined) {
        let seen = sub.deps;
        let scanned = 0;
        while (seen !== undefined && scanned < duplicateScan) {
            if (seen[0] === dep) return seen;
            if (seen === tail) break;
            seen = seen[3];
            scanned++;
        }
    }
    const last = dep.subsTail;
    const link: Link = [dep, sub, dep.version, candidate, last, undefined];
    if (last === undefined) dep.subs = link;
    else last[5] = link;
    dep.subsTail = link;
    if (tail === undefined) sub.deps = link;
    else tail[3] = link;
    sub.depsTail = link;
    return link;
}

function unlinkSub(link: Link) {
    const dep = link[0];
    const previous = link[4];
    const next = link[5];
    if (previous === undefined) dep.subs = next;
    else previous[5] = next;
    if (next === undefined) dep.subsTail = previous;
    else next[4] = previous;
}

/** Drop the links a run stopped reading: everything after the last link it tracked. */
function finishTracking(sub: Subscriber) {
    const tail = sub.depsTail;
    let stale: Link | undefined;
    if (tail === undefined) {
        stale = sub.deps;
        sub.deps = undefined;
    } else {
        stale = tail[3];
        tail[3] = undefined;
    }
    while (stale !== undefined) {
        const next = stale[3];
        unlinkSub(stale);
        stale = next;
    }
}

function unlinkAll(sub: Subscriber) {
    let link = sub.deps;
    sub.deps = undefined;
    sub.depsTail = undefined;
    while (link !== undefined) {
        const next = link[3];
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
        const dep = link[0];
        if (dep.reactiveKind === computedKind) refreshComputed(dep as unknown as Computed<unknown>);
        if (link[2] !== dep.version) return true;
        link = link[3];
    }
    return false;
}

function propagate(dep: Dependency, force: boolean) {
    // Invalidation marks computed values dirty and queues effects. Reads collect dependencies later.
    let link = dep.subs;
    while (link !== undefined) {
        const next = link[5];
        const sub = link[1];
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
    if (link !== undefined) link[2] = computed.version;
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
    const kind = node.reactiveKind;
    if (kind === stoppedKind) return;
    if (force && kind < forcedKind) node.reactiveKind = kind + forcedKind;
    node.context.scheduler.enqueue(node);
}

let bindingNode: EffectNode | undefined;

/** The run of every binding: read the source, compare, and apply untracked. Its state is on the running node. */
function runBinding(this: void): void | Failure {
    const state = (bindingNode as EffectNode).effect as BindingState;
    const next = state[0].value as unknown;
    let current: unknown;
    if (typeof next === "object" && next !== null && "ok" in next) {
        const result = next as Result<unknown>;
        if (!result.ok) return result;
        current = result.value;
    } else current = next;
    const outer = activeSub;
    activeSub = undefined;
    const validate = state[3];
    if (validate !== undefined) {
        const failure = validate(current as never);
        if (failure !== undefined) {
            activeSub = outer;
            return failure;
        }
    }
    if (!state[5] || !state[2](state[4] as never, current as never)) {
        state[1](current as never);
        state[4] = current;
        state[5] = true;
    }
    activeSub = outer;
}

/** @internal A function that runs a binding's state, for hosts that capture effects as functions. */
export function bindingJob(this: void, state: BindingState): Job {
    const node = { effect: state } as unknown as EffectNode;
    return () => {
        const outer = bindingNode;
        bindingNode = node;
        const result = runBinding();
        bindingNode = outer;
        return result;
    };
}

/** @internal Paint only the initial binding value, without leaving an observer or a current binding behind. */
export function snapshotBinding(this: void, state: BindingState, protect: Protect): Result<void | Failure> {
    const outer = bindingNode;
    bindingNode = { effect: state } as unknown as EffectNode;
    const applied = runUntracked(runBinding, protect);
    bindingNode = outer;
    return applied;
}

function runEffect(node: EffectNode): Failure | undefined {
    if (node.reactiveKind === stoppedKind) return undefined;
    const effect = node.effect;
    let result: Result<void | Failure>;
    if (typeof effect === "function") result = collect(node, effect, node.context.protect);
    else {
        const outer = bindingNode;
        bindingNode = node;
        result = collect(node, runBinding, node.context.protect);
        bindingNode = outer;
    }
    if (node.reactiveKind === stoppedKind) unlinkAll(node);
    if (!result.ok) return result;
    const value = result.value;
    if (value === undefined) return undefined;
    return value;
}

function executeEffect(this: void, task: ReactiveTask): Failure | undefined {
    const node = task as EffectNode;
    let kind = node.reactiveKind;
    if (kind === stoppedKind) return undefined;
    const force = kind >= forcedKind;
    if (force) {
        kind = kind - forcedKind;
        node.reactiveKind = kind;
    }
    if (force || kind === everyKind || hasChanges(node)) return runEffect(node);
    return undefined;
}

function stopEffect(node: EffectNode) {
    node.reactiveKind = stoppedKind;
    node.context.scheduler.dequeue(node);
    unlinkAll(node);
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

/** The reactive part of a scope: what it owns and how it creates values and effects. */
export interface ReactiveScope {
    computed<T>(this: void, read: (this: void) => T, name?: string): ComputedRef<T>;
    computedResult<T>(this: void, read: (this: void) => Result<T>, name?: string): ComputedRef<T>;
    watchEffect(this: void, effect: Job): Result<Cancel>;
    /** @internal An effect owned by the scope alone: no cancel function and no Result on success. A binding passes
     * its state instead of a function, which keeps the binding free of closures. */
    bindEffect(this: void, effect: Job | BindingState): Failure | undefined;
    watch<T>(this: void, read: (this: void) => T, change: (this: void, value: T, previous: T | undefined) => void | Failure,
        options?: boolean | WatchOptions<T>): Result<Cancel>;
    onDispose(this: void, stop: Cleanup): Result<(this: void) => boolean>;
    dispose(this: void): Result<void>;
    /** The scope's boundary for user code. A host may replace it; values the scope creates keep the original. */
    protect: Protect;
    isActive(this: void): boolean;
}

function scopeComputedResult<T>(scope: Scope, read: (this: void) => Result<T>, name?: string): ComputedRef<T> {
    if (scope.disposed) return ref<Result<T>>(closed) as unknown as ComputedRef<T>;
    const value = new Computed(read, scope.context.protect, scope.equals, name);
    scope.nodes.push(value as Computed<unknown>);
    return value as unknown as ComputedRef<T>;
}

function createEffect(scope: Scope, effect: Job | BindingState, everyInvalidation: boolean): EffectNode {
    let kind = effectKind;
    if (everyInvalidation) kind = everyKind;
    const node = {
        reactiveKind: kind, deps: undefined, depsTail: undefined, context: scope.context, effect,
        cause: undefined, batch: undefined, execute: executeEffect,
    } as unknown as EffectNode;
    scope.nodes.push(node);
    return node;
}

function observe(scope: Scope, effect: Job, everyInvalidation: boolean): Result<Cancel> {
    if (scope.disposed) return closed;
    const node = createEffect(scope, effect, everyInvalidation);
    function stop() {
        if (node.reactiveKind === stoppedKind) return;
        stopEffect(node);
        releaseNode(scope, node);
    }
    const failure = runEffect(node);
    if (failure !== undefined) {
        stop();
        return failure;
    }
    // An effect that read nothing reactive never runs again: release it and what its closures hold.
    if (node.deps === undefined) stop();
    return ok(stop);
}

function bindScopeEffect(scope: Scope, effect: Job | BindingState): Failure | undefined {
    if (scope.disposed) return closed;
    const node = createEffect(scope, effect, false);
    const failure = runEffect(node);
    if (failure !== undefined || node.deps === undefined) {
        stopEffect(node);
        releaseNode(scope, node);
    }
    return failure;
}

/** A node stopped before its scope: drop it at once when it is the newest, otherwise count it for compaction. */
function releaseNode(scope: Scope, node: OwnedNode) {
    const nodes = scope.nodes;
    if (nodes.length > 0 && nodes[nodes.length - 1] === node) {
        nodes.pop();
        return;
    }
    scope.stale++;
    if (scope.stale < 32 || scope.stale * 2 < nodes.length) return;
    let kept = 0;
    for (let index = 0; index < nodes.length; index++) {
        const owned = nodes[index];
        if (owned.reactiveKind !== stoppedKind) {
            nodes[kept] = owned;
            kept++;
        }
    }
    nodes.length = kept;
    scope.stale = 0;
}

function disposeScope(scope: Scope): Result<void> {
    if (scope.disposed) return ok(undefined);
    scope.disposed = true;
    let failure: Failure | undefined;
    // Values and effects stop first, so cleanup callbacks run without waking them.
    const nodes = scope.nodes;
    for (let index = 0; index < nodes.length; index++) {
        const owned = nodes[index];
        if (owned.reactiveKind === computedKind) stopComputed(owned as Computed<unknown>);
        else if (owned.reactiveKind !== stoppedKind) stopEffect(owned as EffectNode);
    }
    nodes.length = 0;
    const cleanup = scope.cleanup;
    for (const owned of [...cleanup]) {
        const result = scope.context.protect(owned);
        if (failure === undefined) {
            if (result.ok) failure = cleanupFailure(result.value);
            else failure = result;
        }
    }
    cleanup.clear();
    if (failure === undefined) return ok(undefined);
    return failure;
}

function scopeWatch<T>(scope: Scope, read: (this: void) => T, change: (this: void, value: T, previous: T | undefined) => void | Failure,
    options: boolean | WatchOptions<T> = false): Result<Cancel> {
    const immediate = typeof options === "boolean" ? options : options.immediate;
    const equals = typeof options === "boolean" ? undefined : options.equals;
    let initialized = false;
    let previous: T | undefined;
    return observe(scope, () => {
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

/**
 * A scope keeps its state in fields and creates each method on first use: most scopes, such as a keyed row's, call
 * only a few of them. The methods are bound to the scope, so they can be passed around detached.
 * @internal
 */
export class Scope {
    readonly cleanup = ownedSet<Cleanup>();
    readonly nodes = ownedArray<OwnedNode>();
    stale = 0;
    readonly context: EffectContext;
    protect: Protect;
    disposed = false;
    boundComputed?: ReactiveScope["computed"];
    boundComputedResult?: ReactiveScope["computedResult"];
    boundWatchEffect?: ReactiveScope["watchEffect"];
    boundBindEffect?: ReactiveScope["bindEffect"];
    boundWatch?: ReactiveScope["watch"];
    boundOnDispose?: ReactiveScope["onDispose"];
    boundDispose?: ReactiveScope["dispose"];
    boundIsActive?: ReactiveScope["isActive"];

    constructor(readonly scheduler: Scheduler, readonly equals: ComputedEquality) {
        this.protect = scheduler.protect;
        this.context = { scheduler, protect: scheduler.protect };
    }

    get computed(): ReactiveScope["computed"] {
        let bound = this.boundComputed;
        if (bound === undefined) {
            bound = <T>(read: (this: void) => T, name?: string) => scopeComputedResult(this, () => ok(read()), name);
            this.boundComputed = bound;
        }
        return bound;
    }

    get computedResult(): ReactiveScope["computedResult"] {
        let bound = this.boundComputedResult;
        if (bound === undefined) {
            bound = <T>(read: (this: void) => Result<T>, name?: string) => scopeComputedResult(this, read, name);
            this.boundComputedResult = bound;
        }
        return bound;
    }

    /** A host may replace watch and watchEffect for a while, as store hydration does to defer watchers. */
    set watchEffect(value: ReactiveScope["watchEffect"]) {
        this.boundWatchEffect = value;
    }

    get watchEffect(): ReactiveScope["watchEffect"] {
        let bound = this.boundWatchEffect;
        if (bound === undefined) {
            bound = (effect: Job) => observe(this, effect, false);
            this.boundWatchEffect = bound;
        }
        return bound;
    }

    get bindEffect(): ReactiveScope["bindEffect"] {
        let bound = this.boundBindEffect;
        if (bound === undefined) {
            bound = (effect: Job | BindingState) => bindScopeEffect(this, effect);
            this.boundBindEffect = bound;
        }
        return bound;
    }

    set watch(value: ReactiveScope["watch"]) {
        this.boundWatch = value;
    }

    get watch(): ReactiveScope["watch"] {
        let bound = this.boundWatch;
        if (bound === undefined) {
            bound = <T>(read: (this: void) => T, change: (this: void, value: T, previous: T | undefined) => void | Failure,
                options?: boolean | WatchOptions<T>) => scopeWatch(this, read, change, options);
            this.boundWatch = bound;
        }
        return bound;
    }

    get onDispose(): ReactiveScope["onDispose"] {
        let bound = this.boundOnDispose;
        if (bound === undefined) {
            bound = (stop: Cleanup) => {
                if (this.disposed) return closed;
                const cleanup = this.cleanup;
                cleanup.add(stop);
                return ok(() => cleanup.delete(stop));
            };
            this.boundOnDispose = bound;
        }
        return bound;
    }

    get dispose(): ReactiveScope["dispose"] {
        let bound = this.boundDispose;
        if (bound === undefined) {
            bound = () => disposeScope(this);
            this.boundDispose = bound;
        }
        return bound;
    }

    get isActive(): ReactiveScope["isActive"] {
        let bound = this.boundIsActive;
        if (bound === undefined) {
            bound = () => !this.disposed;
            this.boundIsActive = bound;
        }
        return bound;
    }
}

export function createScope(scheduler: Scheduler, equals: ComputedEquality = equalValue): ReactiveScope {
    return new Scope(scheduler, equals);
}
