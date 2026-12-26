import { dispatchFailure } from "./error-capture";
import { devWork } from "./dev-work";
import type { Cancel, Job, ReactiveTask, Scheduler } from "./scheduler";
import { devBuild } from "./dev-build";
import { direct, fail, formatFailure, ok, protectLocalSetup, type Failure, type Protect, type Result } from "./result";
import { createSignalFactory } from "./signal-kernel";
import { ownedArray, ownedWeakMap, type OwnedArray } from "./owned-collections";
import { own, cleanupFailure, type BoundMethods, boundMethods } from "./scope-ownership";
export { adoptChild, type BoundMethods, boundMethods } from "./scope-ownership";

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

/** A cached value. Model expected failures explicitly in the getter return type. */
export interface ComputedRef<T> extends ReadonlyRef<T> {
    readonly [computedSource]: "plain";
}

/** A computation whose getter reports success or failure as data. */
export interface ResultRef<T> extends ReadonlyRef<Result<T>> {
    readonly result: Result<T>;
    readonly [computedSource]: "result";
}

/** A pure comparison, or false to invalidate on every write or tracked read. */
export type Equality<T> = false | ((this: void, previous: T, next: T) => boolean);

export interface RefOptions<T> {
    equals?: Equality<T>;
}

export interface ComputedOptions<T> {
    name?: string;
    /** Decide whether a recomputed value counts as the previous one. Without it the scope's comparison applies. */
    equals?: Equality<T>;
}

export interface WatchOptions<T> {
    /** Static subscriber name for nested view timings in development traces. */
    label?: string;
    immediate?: boolean;
    equals?: Equality<T>;
}

/*
 * The reactive graph uses alien-signals style links: every dependency edge is one link object that sits in two lists,
 * the subscriber's dependencies (singly linked, in read order) and the dependency's subscribers (doubly linked). A
 * computed value links to its dependencies when it runs. When its last subscriber leaves, it unlinks from all of
 * them and is marked for a full run on the next read, as alien-signals 3 does. A rerun reuses links in read order,
 * so a steady effect or computed allocates nothing when it updates, and the version a subscriber last saw lives on
 * its link.
 *
 * Nodes are tuples: an array slot costs 16 bytes in Lua 5.1 and a named field 40. Every subscriber starts with
 * kind, deps and depsTail; effects continue with the scheduler's fields. Hot paths avoid `??`, `?.` and value
 * ternaries, and index tuples with literals.
 */
/** One edge, in two lists: 0 dep, 1 sub, 2 version the subscriber saw, 3 nextDep, 4 prevSub, 5 nextSub. */
type Link = [Dependency, Subscriber, number, Link | undefined, Link | undefined, Link | undefined];

/** A signal cell's subscribers, or a computed value's. */
interface Dependency {
    subs: Link | undefined;
    subsTail: Link | undefined;
    version: number;
    /** Only computed values have one: reading a computed as a dependency refreshes it first. */
    readonly subscriber?: ComputedSubscriber;
}

const stoppedKind = 0;
const computedKind = 1;
const effectKind = 2;
/** An effect that runs on every invalidation, without comparing versions. */
const everyKind = 3;
/** A binding over a ref. */
const bindingKind = 5;
/** A binding over a getter, such as an unwrapped `derived`. */
const getterBindingKind = 6;
const computedBindingKind = 7;
/**
 * Added to an effect's kind while it must run without a version check: after a forced write, or a write to a
 * signal it reads directly. Only an invalidation through a computed value needs the check.
 */
const runKind = 10;
// The state of a computed value: current, possibly stale after a write to a dependency, or unlinked and never run.
const cleanState = 0;
const dirtyState = 1;
const purgedState = 2;

type Subscriber = [kind: number, deps: Link | undefined, depsTail: Link | undefined, ...payload: unknown[]];

/** Keep the cache in the existing tuple. A fifth named property doubles the Lua dependency's hash part. */
type ComputedSubscriber = [kind: number, deps: Link | undefined, depsTail: Link | undefined, owner: Computed<unknown>,
    state: number, snapshot: Result<unknown> | undefined, forced: boolean, evaluating: boolean,
    read: (this: void) => unknown, plain: boolean, scheduler: Scheduler, name: string | undefined, cached: unknown, equals?: ComputedEquality];

// First the subscriber links, then the scheduler's fields, then the owning scheduler and the work.
type EffectNode = [kind: number, deps: Link | undefined, depsTail: Link | undefined, execute: ReactiveTask[3],
    batch: ReactiveTask[4], cause: ReactiveTask[5], owner: Scope, effect: Job];

/**
 * A binding: an effect node whose work is a source, an apply function, an equality, an optional validation, the
 * last applied value and an optional target passed to apply. A shared apply function with a target, such as the
 * region it writes, needs no closure per binding. The owner slot is filled when a scope owns it; a host may
 * instead run it as a job.
 */
export type BindingState = [kind: number, deps: Link | undefined, depsTail: Link | undefined, execute: ReactiveTask[3],
    batch: ReactiveTask[4], cause: ReactiveTask[5], owner: Scope | undefined,
    source: ReadonlyRef<unknown> | ((this: void) => unknown), apply: (this: void, value: never, target: never) => void,
    equals: (this: void, previous: never, current: never) => boolean,
    validate: ((this: void, value: never) => Failure | undefined) | undefined, previous: unknown, target?: unknown];

// Watchers use the same tracking and scheduling prefix as effects. The last flag is
// the initial delivery policy until the first read, then undefined (even for nil values).
type WatchNode = [...EffectNode, source: WatchSource<unknown>,
    change: (this: void, value: never, previous: never) => void | Failure,
    equals: Equality<never> | undefined, previous: unknown, initial: boolean | undefined];

type ReactiveNode = EffectNode | WatchNode | BindingState;

type Cleanup = (this: void) => unknown;

/** What a scope owns, in creation order. False marks an entry released before the scope. */
export type Owned = ReactiveNode | ComputedSubscriber | Cleanup | Scope | false;

let activeSub: Subscriber | undefined;
const computations = ownedArray<ComputedSubscriber>();
const closed = fail("The reactive scope has been disposed");
// A dependency read out of order is looked up among the links already read this run, up to this many.
const duplicateScan = 32;
// The previous value of a binding that has not applied yet.
const unapplied = {};

function createDependency(): Dependency {
    return { subs: undefined, subsTail: undefined, version: 0 };
}

function circularDependency(target: ComputedSubscriber): Failure {
    let path = "Circular computed dependency: ";
    let inCycle = false;
    for (const computation of computations) {
        if (computation === target) inCycle = true;
        if (inCycle) path = path + (computation[11] ?? "<computed>") + " -> ";
    }
    return fail(path + (target[11] ?? "<computed>"));
}

/** Link the running subscriber to a dependency, reusing the link at the same read position when it matches. */
function track(dep: Dependency): Link | undefined {
    const sub = activeSub;
    if (sub === undefined) return undefined;
    const tail = sub[2];
    let candidate: Link | undefined;
    if (tail === undefined) candidate = sub[1];
    else {
        if (tail[0] === dep) return tail;
        candidate = tail[3];
    }
    if (candidate !== undefined && candidate[0] === dep) {
        candidate[2] = dep.version;
        sub[2] = candidate;
        return candidate;
    }
    if (tail !== undefined) {
        let seen = sub[1];
        let scanned = 0;
        while (seen !== undefined && scanned < duplicateScan) {
            if (seen[0] === dep) return seen;
            if (seen === tail) break;
            seen = seen[3];
            scanned++;
        }
    }
    const link: Link = [dep, sub, dep.version, candidate, undefined, undefined];
    appendSubscriber(link);
    if (tail === undefined) sub[1] = link;
    else tail[3] = link;
    sub[2] = link;
    return link;
}

function appendSubscriber(link: Link) {
    const dep = link[0];
    const last = dep.subsTail;
    link[4] = last;
    link[5] = undefined;
    if (last === undefined) dep.subs = link;
    else last[5] = link;
    dep.subsTail = link;
}

function unlinkSub(link: Link) {
    const dep = link[0];
    const previous = link[4];
    const next = link[5];
    if (previous === undefined) dep.subs = next;
    else previous[5] = next;
    if (next === undefined) dep.subsTail = previous;
    else next[4] = previous;
    if (previous === undefined && next === undefined) {
        // A computed nobody reads any more lets go of its dependencies.
        const owner = dep.subscriber;
        if (owner !== undefined && owner[0] === computedKind && !owner[7]) unwatched(owner);
    }
}

/** Drop the links a run stopped reading: everything after the last link it tracked. */
function finishTracking(sub: Subscriber) {
    const tail = sub[2];
    let stale: Link | undefined;
    if (tail === undefined) {
        stale = sub[1];
        sub[1] = undefined;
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
    let link = sub[1];
    sub[1] = undefined;
    sub[2] = undefined;
    while (link !== undefined) {
        const next = link[3];
        unlinkSub(link);
        link = next;
    }
}

function collect<T>(sub: Subscriber, read: (this: void) => T, protect: Protect): Result<T> {
    const previous = activeSub;
    activeSub = sub;
    sub[2] = undefined;
    const result = protect(read);
    activeSub = previous;
    finishTracking(sub);
    return result;
}

function hasChanges(sub: Subscriber): boolean {
    let link = sub[1];
    while (link !== undefined) {
        const dep = link[0];
        const computed = dep.subscriber;
        if (computed !== undefined) refreshComputed(computed);
        if (link[2] !== dep.version) return true;
        link = link[3];
    }
    return false;
}

/** Invalidation marks computed values dirty and queues effects. Reads collect dependencies later. */
function propagate(dep: Dependency, force: boolean, direct: boolean) {
    let link = dep.subs;
    while (link !== undefined) {
        const next = link[5];
        const sub = link[1];
        const kind = sub[0];
        if (kind === computedKind) invalidateComputed(sub as ComputedSubscriber, force);
        else invalidateEffect(sub as ReactiveNode, force || direct);
        link = next;
    }
}

function publish(dep: Dependency, force = false) {
    dep.version++;
    propagate(dep, force, true);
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

/** Run a callback without subscribing the caller to incidental reads. Tracking resumes even if the callback fails. */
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

/**
 * A ref that compares a new value with the old one by identity. `ref` compares the same way today. Use this name where
 * identity is the point, such as a ref that holds a native frame, so the choice stays when `ref` gains other options.
 */
export function shallowRef<T>(value: T, options?: RefOptions<T>): SignalRef<T> {
    return ref(value, options);
}

export type ComputedEquality = (this: void, previous: unknown, next: unknown) => boolean;
const equalValue: ComputedEquality = (previous, next) => previous === next;

/** The dependency side of a computed value. Its state lives in the subscriber tuple. */
class Computed<T> {
    subs: Link | undefined = undefined;
    subsTail: Link | undefined = undefined;
    version = 0;
    readonly subscriber: ComputedSubscriber;

    constructor(read: (this: void) => unknown, plain: boolean, scheduler: Scheduler, name: string | undefined, equals?: ComputedEquality) {
        if (equals === undefined) this.subscriber = [computedKind, undefined, undefined, this, purgedState, closed, false, false, read, plain, scheduler, name, undefined];
        else this.subscriber = [computedKind, undefined, undefined, this, purgedState, closed, false, false, read, plain, scheduler, name, undefined, equals];
    }

    get value(): unknown {
        if (!this.subscriber[9]) return this.result;
        const failure = refreshForRead(this);
        if (failure !== undefined) throw new Error(formatFailure(failure));
        return this.subscriber[12];
    }

    get result(): Result<T> {
        const failure = refreshForRead(this);
        if (failure !== undefined) return failure;
        const sub = this.subscriber;
        // Only explicit result readers need an immutable success snapshot.
        if (sub[5] === undefined) sub[5] = { ok: true, value: sub[12] };
        return sub[5] as Result<T>;
    }
}

/** @internal Only for setup fields identified by setupRefKind as Computed instances. */
export function readStoreComputed<T>(this: void, source: ComputedRef<T> | ResultRef<T>, name: string): T {
    const computed = source as unknown as Computed<T>;
    const failure = refreshForRead(computed);
    if (failure !== undefined) throw new Error(name + ": " + formatFailure(failure));
    return computed.subscriber[12] as T;
}

function refreshForRead(computed: Computed<unknown>): Failure | undefined {
    const sub = computed.subscriber;
    // Keep even the closing edge so either side of a failed cycle can invalidate it.
    if (sub[0] === stoppedKind) return closed;
    const link = track(computed);
    if (sub[7]) return circularDependency(sub);
    if (sub[4] !== cleanState) evaluate(sub);
    if (link !== undefined) link[2] = computed.version;
    const snapshot = sub[5];
    if (snapshot !== undefined && !snapshot.ok) return snapshot;
}

/**
 * The last subscriber of a computed value left. Drop its dependencies, which in turn releases any computed value only
 * it read, and run it from scratch on the next read.
 */
function unwatched(sub: ComputedSubscriber) {
    let link = sub[1];
    sub[1] = undefined;
    sub[2] = undefined;
    sub[4] = purgedState;
    sub[6] = false;
    while (link !== undefined) {
        const next = link[3];
        unlinkSub(link);
        link = next;
    }
}

function refreshComputed(sub: ComputedSubscriber) {
    // A version check can meet a closing edge without calling the getter that reports a circular read.
    if (sub[7]) return;
    if (sub[4] !== cleanState && sub[0] !== stoppedKind) evaluate(sub);
}

// Nested reads restore this slot before the parent getter resumes.
let computing: ComputedSubscriber | undefined;

function runComputed(this: void): void {
    if (devBuild) devWork()?.count("computed");
    const sub = computing as ComputedSubscriber;
    const owner = sub[3];
    const previous = sub[5];
    const compare = !sub[6] && (previous === undefined || previous.ok);
    sub[6] = false;
    const raw = sub[8]();
    if (sub[0] === stoppedKind) return;
    let snapshot: Result<unknown> | undefined;
    let value = raw;
    if (!sub[9]) {
        snapshot = raw as Result<unknown>;
        if (snapshot.ok) value = snapshot.value;
        else value = undefined;
    }
    if (compare && (snapshot === undefined || snapshot.ok)) {
        const equals = sub[13] ?? sub[10].computedEquals;
        if (equals(sub[12], value)) return;
    }
    if (sub[0] === stoppedKind) return;
    sub[12] = value;
    sub[5] = snapshot;
    owner.version++;
}

function evaluate(sub: ComputedSubscriber) {
    const computed = sub[3];
    const forced = sub[6];
    sub[7] = true;
    const state = sub[4];
    // A write during the run marks the value dirty again, so the next read sees it.
    sub[4] = cleanState;
    computations.push(sub);
    const previous = sub[5];
    if (forced || state === purgedState || (previous !== undefined && !previous.ok) || hasChanges(sub)) {
        const outerComputing = computing;
        computing = sub;
        const protect = sub[10].protect;
        const outcome = collect(sub, runComputed, protect === direct ? protectLocalSetup : protect);
        computing = outerComputing;
        if (sub[0] !== stoppedKind && !outcome.ok) {
            sub[12] = undefined;
            sub[5] = outcome;
            computed.version++;
        }
    }
    computations.pop();
    sub[7] = false;
    if (sub[0] === stoppedKind) unlinkAll(sub);
}

function invalidateComputed(sub: ComputedSubscriber, force: boolean) {
    // A value already marked has told its subscribers, unless this write forces them.
    if (sub[4] === dirtyState && (!force || sub[6])) return;
    sub[4] = dirtyState;
    if (force) sub[6] = true;
    propagate(sub[3], force, false);
}

function stopComputed(sub: ComputedSubscriber) {
    if (sub[0] === stoppedKind) return;
    // Unlink while the kind still tells whether the links sit in subscriber lists.
    unlinkAll(sub);
    sub[0] = stoppedKind;
    sub[12] = undefined;
    sub[5] = closed;
    sub[6] = false;
    // The closed result is a new value: the version alone makes every consumer read it again.
    publish(sub[3]);
}

function invalidateEffect(node: ReactiveNode, run: boolean) {
    const kind = node[0];
    if (kind === stoppedKind) return;
    if (run && kind < runKind) node[0] = kind + runKind;
    (node[6] as Scope).scheduler.enqueue(node);
}

let currentBinding: BindingState | undefined;

/** The run of every binding: read the source, compare, and apply untracked. Its state is the running node. */
function runBinding(this: void, state = currentBinding as BindingState): void | Failure {
    if (devBuild) devWork()?.count("bindings");
    let current: unknown;
    if (state[0] === computedBindingKind) {
        const source = state[7] as Computed<unknown>;
        const failure = refreshForRead(source);
        if (failure !== undefined) return failure;
        current = source.subscriber[12];
    } else {
        let next: unknown;
        if (state[0] === getterBindingKind) next = (state[7] as (this: void) => unknown)();
        else next = (state[7] as ReadonlyRef<unknown>).value;
        if (typeof next === "object" && next !== null && "ok" in next) {
            const result = next as Result<unknown>;
            if (!result.ok) return result;
            current = result.value;
        } else current = next;
    }
    const outer = activeSub;
    activeSub = undefined;
    const validate = state[10];
    if (validate !== undefined) {
        const failure = validate(current as never);
        if (failure !== undefined) {
            activeSub = outer;
            return failure;
        }
    }
    const previous = state[11];
    if (previous === unapplied || !state[9](previous as never, current as never)) {
        state[8](current as never, state[12] as never);
        if (devBuild) devWork()?.count("applied");
        state[11] = current;
    }
    activeSub = outer;
}

/**
 * @internal A binding for `scope.bindEffect`. A `derived` source binds its getter directly, which skips the ref's
 * accessor on every run and leaves the ref object to the garbage collector.
 */
export function createBinding(this: void, source: ReadonlyRef<unknown>, apply: BindingState[8], equals: BindingState[9],
    validate: BindingState[10], target?: unknown): BindingState {
    let kind = bindingKind;
    let read: BindingState[7] = source;
    if (source instanceof Derived) {
        kind = getterBindingKind;
        read = source.read;
    } else if (source instanceof Computed) kind = computedBindingKind;
    // A binding without a target keeps twelve slots.
    if (target === undefined) return [kind, undefined, undefined, executeEffect, undefined, undefined, undefined, read, apply, equals, validate, unapplied];
    return [kind, undefined, undefined, executeEffect, undefined, undefined, undefined, read, apply, equals, validate, unapplied, target];
}

/** @internal A function that runs a binding's state, for hosts that capture effects as functions. */
export function bindingJob(this: void, state: BindingState): Job {
    return () => runBinding(state);
}

/** @internal Paint only the initial binding value, without leaving an observer or a current binding behind. */
export function snapshotBinding(this: void, state: BindingState, protect: Protect): Result<void | Failure> {
    const outer = currentBinding;
    currentBinding = state;
    const applied = runUntracked(runBinding, protect);
    currentBinding = outer;
    return applied;
}

function runEffect(node: ReactiveNode): Failure | undefined {
    const kind = node[0];
    if (kind === stoppedKind) return undefined;
    const host = (node[6] as Scope).protect;
    const protect = host === direct ? protectLocalSetup : host;
    let result: Result<void | Failure>;
    if (kind === bindingKind || kind === getterBindingKind || kind === computedBindingKind) {
        const outer = currentBinding;
        currentBinding = node as BindingState;
        result = collect(node, runBinding, protect);
        currentBinding = outer;
    } else {
        if (devBuild) devWork()?.count("effects");
        result = collect(node, (node as EffectNode | WatchNode)[7], protect);
    }
    if (node[0] === stoppedKind) unlinkAll(node);
    if (!result.ok) return result;
    const value = result.value;
    if (value === undefined) return undefined;
    return value;
}

function executeEffect(this: void, task: ReactiveTask): Failure | undefined {
    const node = task as ReactiveNode;
    let kind = node[0];
    if (kind === stoppedKind) return undefined;
    const run = kind >= runKind;
    if (run) {
        kind = kind - runKind;
        node[0] = kind;
    }
    if (run || kind === everyKind || hasChanges(node)) {
        const failure = runEffect(node);
        if (failure !== undefined) return dispatchFailure(node[6], failure);
    }
    return undefined;
}

function stopEffect(node: ReactiveNode) {
    node[0] = stoppedKind;
    (node[6] as Scope).scheduler.dequeue(node);
    unlinkAll(node);
}

/**
 * A read-only ref over a getter, without a cache: every read runs the getter and tracks what it reads. It suits a
 * value with one reader, such as a JSX binding, where a computed's node and versions would only add memory.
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

/**
 * Tell a Kumi ref, a computed value or a view of one from any other value, without reading it. A test written as
 * `"value" in x` or `x.value !== undefined` runs the getter, so a component that does it during setup subscribes the
 * reactive source it was built in, such as a keyed `.map`, to that ref.
 */
export function isRef(value: unknown): value is ReadonlyRef<unknown> {
    return isReactiveRef(value);
}

type WatchSource<T> = ReadonlyRef<T> | ((this: void) => T);

/** The reactive part of a scope: what it owns and how it creates values and effects. */
export interface ReactiveScope {
    /** A cached derived value. Pass a name for diagnostics, or options with a name and an `equals` that decides when a recomputed value is unchanged. */
    computed<T>(this: void, read: (this: void) => T, options?: string | ComputedOptions<T>): ComputedRef<T>;
    watchEffect(this: void, effect: Job, label?: string): Result<Cancel>;
    /** @internal An effect owned by the scope alone: no cancel function and no Result on success. A binding passes
     * its state instead of a function, which keeps the binding free of closures. */
    bindEffect(this: void, effect: Job | BindingState): Failure | undefined;
    watch<T>(this: void, source: WatchSource<T>, change: (this: void, value: T, previous: T | undefined) => void | Failure,
        options?: boolean | WatchOptions<T>): Result<Cancel>;
    onDispose(this: void, stop: Cleanup): Result<(this: void) => boolean>;
    dispose(this: void): Result<void>;
    /** The scope's boundary for user code. A host may replace it; values the scope creates keep the original. */
    protect: Protect;
    isActive(this: void): boolean;
}

class FailedComputation {
    constructor(readonly result: Failure, private readonly plain: boolean) {}
    get value(): Failure {
        if (this.plain) throw new Error(formatFailure(this.result));
        return this.result;
    }
}

/** @internal Preserve missing-scope diagnostics on both read paths. */
export function failedComputed(failure: Failure, plain: boolean): ComputedRef<never> | ResultRef<never> {
    return registerRefView(new FailedComputation(failure, plain)) as unknown as ComputedRef<never> | ResultRef<never>;
}

/** @internal Explicit snapshots for binding adapters and lifecycle tests only. */
export function computedSnapshot<T>(source: ComputedRef<T>): Result<T> {
    return (source as unknown as Computed<T>).result;
}

/** @internal A binding forwards a failure to its owner instead of painting a Result as a value. */
export function bindingComputed<T>(scope: ReactiveScope, read: (this: void) => Result<T>, options?: string | ComputedOptions<T>): ResultRef<T> {
    const owner = scope instanceof Scope ? scope : (scope as { errorOwner?: Scope }).errorOwner;
    if (owner === undefined) return failedComputed(fail("Binding requires a Kumi scope"), false) as ResultRef<T>;
    return scopeComputed(owner, read, false, options as string | ComputedOptions<unknown> | undefined) as unknown as ResultRef<T>;
}

const neverEqual: ComputedEquality = () => false;

function scopeComputed(scope: Scope, read: (this: void) => unknown, plain: boolean,
    options?: string | ComputedOptions<unknown>): ComputedRef<unknown> {
    if (scope.stale < 0) return failedComputed(closed, plain) as ComputedRef<unknown>;
    let name: string | undefined;
    let equals: ComputedEquality | undefined;
    if (typeof options === "string") name = options;
    else if (options !== undefined) {
        name = options.name;
        // false is the same promise as for a ref: every recomputation counts as a change.
        if (options.equals === false) equals = neverEqual;
        else equals = options.equals as ComputedEquality | undefined;
    }
    const value = new Computed(read, plain, scope.scheduler, name, equals);
    own(scope, value.subscriber);
    return value as unknown as ComputedRef<unknown>;
}

function scopeWatchEffect(scope: Scope, effect: Job, label?: string): Result<Cancel> {
    return observe(scope, [effectKind, undefined, undefined, executeEffect, undefined, undefined, scope, effect], label);
}

function observe(scope: Scope, node: EffectNode | WatchNode, label?: string): Result<Cancel> {
    if (scope.stale < 0) return closed;
    if (devBuild) {
        // Only nested view timings may overlap their reactive flush.
        const frames = scope.scheduler.frames;
        const measure = frames.measure;
        if (label !== undefined && frames.batchHost !== undefined && measure !== undefined) {
            const run = node[7];
            node[7] = () => measure(label, run);
        }
    }
    own(scope, node);
    function stop() {
        if (node[0] === stoppedKind) return;
        stopEffect(node);
        releaseNode(scope, node);
    }
    const initial = runEffect(node);
    const failure = initial === undefined ? undefined : dispatchFailure(scope, initial);
    if (failure !== undefined) {
        stop();
        return failure;
    }
    // An effect that read nothing reactive never runs again: release it and what its closures hold.
    if (node[1] === undefined) stop();
    return ok(stop);
}

function bindScopeEffect(scope: Scope, effect: Job | BindingState): Failure | undefined {
    if (scope.stale < 0) return closed;
    let node: ReactiveNode;
    if (typeof effect === "function") {
        node = [effectKind, undefined, undefined, executeEffect, undefined, undefined, scope, effect];
    } else {
        node = effect;
        node[6] = scope;
    }
    own(scope, node);
    const failure = runEffect(node);
    if (failure !== undefined || node[1] === undefined) {
        stopEffect(node);
        releaseNode(scope, node);
    }
    return failure;
}

/** @internal Bind through the scope's own owner, skipping its bound method when the scope is a plain Kumi scope. */
export function bindOwnedEffect(this: void, scope: ReactiveScope, effect: Job | BindingState): Failure | undefined {
    if (scope instanceof Scope) return bindScopeEffect(scope, effect);
    return scope.bindEffect(effect);
}

/** A node stopped before its scope: drop it at once when it is the newest, otherwise count it for compaction. */
function releaseNode(scope: Scope, node: ReactiveNode) {
    const owned = scope.owned;
    if (owned === undefined || scope.stale < 0) return;
    if (owned.length > 0 && owned[owned.length - 1] === node) {
        owned.pop();
        return;
    }
    countStale(scope, owned);
}

/** Release the entry at a position, such as a cleanup removed by its owner or a child scope disposed first. */
function releaseAt(scope: Scope, index: number) {
    const owned = scope.owned;
    if (owned === undefined || scope.stale < 0) return;
    if (index === owned.length - 1) {
        owned.pop();
        return;
    }
    owned[index] = false;
    countStale(scope, owned);
}

function countStale(scope: Scope, owned: OwnedArray<Owned>) {
    scope.stale++;
    if (scope.stale < 32 || scope.stale * 2 < owned.length) return;
    let kept = 0;
    for (let index = 0; index < owned.length; index++) {
        const entry = owned[index];
        if (entry === false) continue;
        if (typeof entry !== "function") {
            if (entry instanceof Scope) entry.slot = kept;
            else if (entry[0] === stoppedKind) continue;
        }
        owned[kept] = entry;
        kept++;
    }
    owned.length = kept;
    scope.stale = 0;
}

function removeCleanup(scope: Scope, stop: Cleanup): boolean {
    const owned = scope.owned;
    if (owned === undefined || scope.stale < 0) return false;
    for (let index = owned.length - 1; index >= 0; index--) {
        if (owned[index] === stop) {
            releaseAt(scope, index);
            return true;
        }
    }
    return false;
}

function disposeScope(scope: Scope): Result<void> {
    if (scope.stale < 0) return ok(undefined);
    scope.stale = -1;
    if (scope.bound !== undefined) scope.bound.boundary = undefined;
    const parent = scope.parent;
    if (parent !== undefined) {
        scope.parent = undefined;
        if (parent.owned !== undefined && parent.owned[scope.slot] === scope) releaseAt(parent, scope.slot);
    }
    const owned = scope.owned;
    if (owned === undefined) return ok(undefined);
    // Values and effects stop first, so cleanup callbacks run without waking them.
    for (let index = 0; index < owned.length; index++) {
        const entry = owned[index];
        if (entry === false || typeof entry === "function" || entry instanceof Scope) continue;
        const kind = entry[0];
        if (kind === computedKind) stopComputed(entry as ComputedSubscriber);
        else if (kind !== stoppedKind) stopEffect(entry as ReactiveNode);
    }
    // Then cleanup callbacks and child scopes, in the order they were added.
    let failure: Failure | undefined;
    for (let index = 0; index < owned.length; index++) {
        const entry = owned[index];
        let result: Result<unknown>;
        if (typeof entry === "function") result = scope.scheduler.protect(entry);
        else if (entry instanceof Scope) result = disposeScope(entry);
        else continue;
        if (failure === undefined) {
            if (result.ok) failure = cleanupFailure(result.value);
            else failure = result;
        }
    }
    scope.owned = undefined;
    if (failure === undefined) return ok(undefined);
    return failure;
}

// collect() sets activeSub before invoking the shared job and restores it on exit,
// including nested watches. No separate closure or captured locals per subscription.
function runWatch(this: void): void | Failure {
    const node = activeSub as WatchNode;
    const source = node[8];
    let value: unknown;
    if (typeof source === "function") value = source();
    else if (source instanceof Computed && source.subscriber[9]) {
        const failure = refreshForRead(source);
        if (failure !== undefined) return failure;
        value = source.subscriber[12];
    } else value = source.value;
    const previous = node[11];
    const initial = node[12];
    if (initial === undefined) {
        const equals = node[10];
        if (equals === undefined) {
            if (value === previous) return;
        } else if (equals !== false && equals(previous as never, value as never)) return;
    }
    node[11] = value;
    node[12] = undefined;
    if (initial === false) return;
    activeSub = undefined;
    const outcome = node[9](value as never, previous as never);
    activeSub = node;
    return outcome;
}

function scopeWatch<T>(scope: Scope, source: WatchSource<T>, change: (this: void, value: T, previous: T | undefined) => void | Failure,
    options: boolean | WatchOptions<T> = false): Result<Cancel> {
    const immediate = typeof options === "boolean" ? options : options.immediate === true;
    const equals = typeof options === "boolean" ? undefined : options.equals;
    const kind = equals === false ? everyKind : effectKind;
    const node: WatchNode = [kind, undefined, undefined, executeEffect, undefined, undefined, scope, runWatch,
        source, change, equals, undefined, immediate];
    return observe(scope, node, typeof options === "boolean" ? undefined : options.label);
}

/**
 * A scope keeps its state in seven fields, one Lua hash part of eight nodes, and creates each method on first use:
 * most scopes, such as a keyed row's, call only a few of them. The methods are bound to the scope, so they can be
 * passed around detached.
 * @internal
 */
export class Scope {
    /** Values, effects, cleanups and child scopes in creation order, created with the first of them. */
    owned: OwnedArray<Owned> | undefined = undefined;
    /** Entries released before the scope, waiting for compaction; -1 once the scope is disposed. */
    stale = 0;
    protect: Protect;
    bound: BoundMethods | undefined = undefined;
    /** The scope that disposes this one, and this scope's position among its entries. */
    parent: Scope | undefined = undefined;
    slot = 0;

    constructor(readonly scheduler: Scheduler) {
        this.protect = scheduler.protect;
    }

    get computed(): ReactiveScope["computed"] {
        const bound = boundMethods(this);
        let method = bound.computed;
        if (method === undefined) {
            method = <T>(read: (this: void) => T, options?: string | ComputedOptions<T>) =>
                scopeComputed(this, read, true, options as string | ComputedOptions<unknown> | undefined) as unknown as ComputedRef<T>;
            bound.computed = method;
        }
        return method;
    }

    /** A host may replace watch and watchEffect for a while, as store hydration does to defer watchers. */
    set watchEffect(value: ReactiveScope["watchEffect"]) {
        boundMethods(this).watchEffect = value;
    }

    get watchEffect(): ReactiveScope["watchEffect"] {
        const bound = boundMethods(this);
        let method = bound.watchEffect;
        if (method === undefined) {
            method = (effect: Job, label?: string) => scopeWatchEffect(this, effect, label);
            bound.watchEffect = method;
        }
        return method;
    }

    get bindEffect(): ReactiveScope["bindEffect"] {
        const bound = boundMethods(this);
        let method = bound.bindEffect;
        if (method === undefined) {
            method = (effect: Job | BindingState) => bindScopeEffect(this, effect);
            bound.bindEffect = method;
        }
        return method;
    }

    set watch(value: ReactiveScope["watch"]) {
        boundMethods(this).watch = value;
    }

    get watch(): ReactiveScope["watch"] {
        const bound = boundMethods(this);
        let method = bound.watch;
        if (method === undefined) {
            method = <T>(source: WatchSource<T>, change: (this: void, value: T, previous: T | undefined) => void | Failure,
                options?: boolean | WatchOptions<T>) => scopeWatch(this, source, change, options);
            bound.watch = method;
        }
        return method;
    }

    get onDispose(): ReactiveScope["onDispose"] {
        const bound = boundMethods(this);
        let method = bound.onDispose;
        if (method === undefined) {
            method = (stop: Cleanup) => {
                if (this.stale < 0) return closed;
                own(this, stop);
                return ok(() => removeCleanup(this, stop));
            };
            bound.onDispose = method;
        }
        return method;
    }

    get dispose(): ReactiveScope["dispose"] {
        const bound = boundMethods(this);
        let method = bound.dispose;
        if (method === undefined) {
            method = () => disposeScope(this);
            bound.dispose = method;
        }
        return method;
    }

    get isActive(): ReactiveScope["isActive"] {
        const bound = boundMethods(this);
        let method = bound.isActive;
        if (method === undefined) {
            method = () => this.stale >= 0;
            bound.isActive = method;
        }
        return method;
    }
}

export function createScope(scheduler: Scheduler, equals?: ComputedEquality): ReactiveScope {
    // A scope reads the computed equality from its scheduler; a different one gets a view of the same scheduler.
    if (scheduler.computedEquals === undefined || equals !== undefined && equals !== scheduler.computedEquals) {
        const { after, protect, frames, queue, cancel, enqueue, dequeue, nextTick } = scheduler;
        scheduler = { after, protect, frames, queue, cancel, enqueue, dequeue, nextTick, computedEquals: equals ?? equalValue };
    }
    return new Scope(scheduler);
}
