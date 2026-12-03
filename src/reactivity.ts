import type { Cancel, Job, ReactiveTask, Scheduler } from "./scheduler";
import { fail, ok, type Failure, type Protect, type Result } from "./result";
import { createSignalFactory } from "./signal-kernel";
import { ownedArray, ownedSet, ownedWeakMap, type OwnedArray, type OwnedSet } from "./owned-collections";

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
 * the subscriber's dependencies (singly linked, in read order) and, while observed, the dependency's subscribers
 * (doubly linked). Unobserved computed values keep only the forward list and check a global write epoch on read; a
 * computed that loses its last subscriber returns to that mode. A rerun reuses links in read order, so a steady effect
 * or computed allocates nothing when it updates, and the version a subscriber last saw lives on its link.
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
const unobservedComputedKind = 4;
/** A binding over a ref. */
const bindingKind = 5;
/** A binding over a getter, such as an unwrapped `derived`. */
const getterBindingKind = 6;
/**
 * Added to an effect's kind while it must run without a version check: after a forced write, or a write to a
 * signal it reads directly. Only an invalidation through a computed value needs the check.
 */
const runKind = 10;
// Nonnegative values are the last write epoch seen by a detached computed.
const cleanEpoch = -1;
const dirtyEpoch = -2;
// The validation slot of a computed.
const unvalidated = 0;
/** An observed computed promoted before validation was notified once; further notifications are redundant. */
const notifiedAfterPromotion = 1;
/** A detached computed found its dependencies unchanged after unrelated writes. */
const rechecked = 2;

type Subscriber = [kind: number, deps: Link | undefined, depsTail: Link | undefined, ...payload: unknown[]];

/** A computed value's state. The `Computed` object keeps only what a dependency needs. */
type ComputedSubscriber = [kind: number, deps: Link | undefined, depsTail: Link | undefined, owner: Computed<unknown>,
    checkedEpoch: number, cached: Result<unknown>, forced: boolean, evaluating: boolean, validation: number,
    read: (this: void) => unknown, plain: boolean, scheduler: Scheduler, name: string | undefined];

// First the subscriber links, then the scheduler's fields, then the owning scheduler and the work.
type EffectNode = [kind: number, deps: Link | undefined, depsTail: Link | undefined, execute: ReactiveTask[3],
    batch: ReactiveTask[4], cause: ReactiveTask[5], scheduler: Scheduler, effect: Job];

/**
 * A binding: an effect node whose work is a source, an apply function, an equality, an optional validation, the
 * last applied value and an optional target passed to apply. A shared apply function with a target, such as the
 * region it writes, needs no closure per binding. The scheduler slot is filled when a scope owns it; a host may
 * instead run it as a job.
 */
export type BindingState = [kind: number, deps: Link | undefined, depsTail: Link | undefined, execute: ReactiveTask[3],
    batch: ReactiveTask[4], cause: ReactiveTask[5], scheduler: Scheduler | undefined,
    source: ReadonlyRef<unknown> | ((this: void) => unknown), apply: (this: void, value: never, target: never) => void,
    equals: (this: void, previous: never, current: never) => boolean,
    validate: ((this: void, value: never) => Failure | undefined) | undefined, previous: unknown, target?: unknown];

type ReactiveNode = EffectNode | BindingState;

type Cleanup = (this: void) => unknown;

/** What a scope owns, in creation order. False marks an entry released before the scope. */
type Owned = ReactiveNode | ComputedSubscriber | Cleanup | Scope | false;

let activeSub: Subscriber | undefined;
let writeEpoch = 0;
let lastForcedEpoch = 0;
// Detached subscribers only need a history entry for the last forced version of a dependency.
const forcedVersions = ownedWeakMap<Dependency, number>();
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
        if (inCycle) path = path + (computation[12] ?? "<computed>") + " -> ";
    }
    return fail(path + (target[12] ?? "<computed>"));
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
    if (sub[0] !== unobservedComputedKind) appendSubscriber(link);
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
        // A computed nobody observes any more goes back to validating by write epoch.
        const owner = dep.subscriber;
        if (owner !== undefined && owner[0] === computedKind && !owner[7]) unobserveComputed(owner);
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
    if (sub[0] === unobservedComputedKind) return;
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
    if (sub[0] === unobservedComputedKind) return;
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
        else if (kind !== unobservedComputedKind) invalidateEffect(sub as ReactiveNode, force || direct);
        link = next;
    }
}

function publish(dep: Dependency, force = false) {
    // A computed that writes during its read needs the eager graph to distinguish writes to its dependencies
    // from unrelated writes. Attach it before advancing the version or delivering any notification.
    if (computations.length !== 0) observeActiveComputations();
    dep.version++;
    writeEpoch++;
    if (force) {
        lastForcedEpoch = writeEpoch;
        forcedVersions.set(dep, dep.version);
    }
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

/** The dependency side of a computed value. Its state lives in the subscriber tuple. */
class Computed<T> implements ReadonlyRef<Result<T>> {
    subs: Link | undefined = undefined;
    subsTail: Link | undefined = undefined;
    version = 0;
    readonly subscriber: ComputedSubscriber;

    constructor(read: (this: void) => unknown, plain: boolean, scheduler: Scheduler, name: string | undefined) {
        this.subscriber = [unobservedComputedKind, undefined, undefined, this, dirtyEpoch, closed, false, false, unvalidated,
            read, plain, scheduler, name];
    }

    get value(): Result<T> {
        return readComputed(this) as Result<T>;
    }
}

function readComputed(computed: Computed<unknown>): Result<unknown> {
    const sub = computed.subscriber;
    // Keep even the closing edge so either side of a failed cycle can invalidate it.
    if (sub[0] === stoppedKind) return closed;
    const link = track(computed);
    if (link !== undefined && sub[0] === unobservedComputedKind && link[1][0] !== unobservedComputedKind) observeComputed(sub);
    if (sub[7]) {
        // A caller can recover from the cycle and cache a successful fallback. Use observed invalidation for
        // its closing links so an unrelated epoch cannot turn that fallback into a different cached value.
        observeActiveComputations();
        return circularDependency(sub);
    }
    const checked = sub[4];
    if (checked !== cleanEpoch && checked !== writeEpoch) evaluate(sub);
    if (link !== undefined) link[2] = computed.version;
    return sub[5];
}

function observeActiveComputations() {
    for (const computed of computations) observeComputed(computed);
}

/** Promote the dependency chain once it participates in effect invalidation. */
function observeComputed(sub: ComputedSubscriber) {
    if (sub[0] !== unobservedComputedKind) return;
    sub[0] = computedKind;
    if (sub[4] === writeEpoch) sub[4] = cleanEpoch;
    let link = sub[1];
    while (link !== undefined) {
        const dep = link[0];
        appendSubscriber(link);
        const child = dep.subscriber;
        if (child !== undefined) observeComputed(child);
        link = link[3];
    }
}

/** Detach a computed whose last subscriber left: keep the forward links and validate by write epoch again. */
function unobserveComputed(sub: ComputedSubscriber) {
    // A clean value is current at this epoch; a dirty or not yet validated one keeps its marker.
    if (sub[4] === cleanEpoch) sub[4] = writeEpoch;
    sub[8] = unvalidated;
    let link = sub[1];
    while (link !== undefined) {
        const next = link[3];
        unlinkSub(link);
        link = next;
    }
    sub[0] = unobservedComputedKind;
}

function refreshComputed(sub: ComputedSubscriber) {
    if (sub[7]) {
        // A version check can meet a closing edge without calling the getter that reports a circular read.
        observeActiveComputations();
        return;
    }
    const checked = sub[4];
    if (checked !== cleanEpoch && checked !== writeEpoch && sub[0] !== stoppedKind) evaluate(sub);
}

/** Recover forced invalidations from the detached graph without evaluating branches the new read may drop. */
function hasDetachedForce(sub: ComputedSubscriber, visited?: OwnedSet<ComputedSubscriber>): boolean {
    let link = sub[1];
    while (link !== undefined) {
        const dep = link[0];
        const forced = forcedVersions.get(dep);
        if (forced !== undefined && forced > link[2]) return true;
        const child = dep.subscriber;
        if (child !== undefined) {
            if (child[6]) return true;
            const epoch = child[4];
            if (epoch >= 0 && epoch < lastForcedEpoch) {
                if (visited === undefined) visited = ownedSet<ComputedSubscriber>();
                if (!visited.has(child)) {
                    visited.add(child);
                    if (hasDetachedForce(child, visited)) return true;
                }
            }
        }
        link = link[3];
    }
    return false;
}

// The computed being read, whether its read compares with the cached result, and what the read produced. A protected
// read reports through these instead of a return value, so a successful read allocates no result wrapper.
let computing: ComputedSubscriber | undefined;
let comparing = false;
let evaluated: Result<unknown> = closed;

function runComputed(this: void): void {
    const sub = computing as ComputedSubscriber;
    const compare = comparing;
    const previous = sub[5];
    if (sub[10]) {
        const value = sub[9]();
        if (compare && previous.ok && sub[11].computedEquals(previous.value, value)) evaluated = previous;
        else if (compare) evaluated = ok(value);
        // A forced read publishes a distinct result even for a shared value such as `ok(true)`, so readers that
        // compare results by identity still see the forced update.
        else evaluated = { ok: true, value };
        return;
    }
    const next = sub[9]() as Result<unknown>;
    if (compare && previous.ok && next.ok && sub[11].computedEquals(previous.value, next.value)) evaluated = previous;
    else evaluated = next;
}

function evaluate(sub: ComputedSubscriber) {
    const computed = sub[3];
    let forced = sub[6];
    sub[6] = false;
    sub[7] = true;
    const checked = sub[4];
    const wasRechecked = sub[8] === rechecked;
    sub[8] = unvalidated;
    if (sub[0] === unobservedComputedKind) sub[4] = writeEpoch;
    else sub[4] = cleanEpoch;
    computations.push(sub);
    const previous = sub[5];
    if (!forced && checked >= 0 && checked < lastForcedEpoch) forced = hasDetachedForce(sub);
    if (forced || !previous.ok || hasChanges(sub)) {
        // Expose an in-progress forced read to any detached consumer that reenters before it publishes.
        if (forced) forcedVersions.set(computed, computed.version + 1);
        const outerComputing = computing;
        const outerComparing = comparing;
        computing = sub;
        comparing = !forced;
        const outcome = collect(sub, runComputed, sub[11].protect);
        computing = outerComputing;
        comparing = outerComparing;
        let next: Result<unknown> = closed;
        if (sub[0] !== stoppedKind) {
            if (outcome.ok) next = evaluated;
            else next = outcome;
        }
        evaluated = closed;
        if (forced || !next.ok || previous !== next) {
            sub[5] = next;
            computed.version++;
        }
    } else if (sub[0] === unobservedComputedKind && sub[1] !== undefined) {
        // Repeated reads between unrelated writes are cheaper with dependency invalidation.
        if (wasRechecked) observeComputed(sub);
        else sub[8] = rechecked;
    }
    computations.pop();
    sub[7] = false;
    if (sub[0] === stoppedKind) unlinkAll(sub);
    else if (!sub[5].ok) observeComputed(sub);
}

function invalidateComputed(sub: ComputedSubscriber, force: boolean) {
    const checked = sub[4];
    // Promotion can expose an unvalidated epoch while the computed is already evaluating. Only an observed
    // notification may suppress another propagation; keep the epoch until the detached versions are checked.
    if ((checked === dirtyEpoch || checked >= 0 && sub[8] === notifiedAfterPromotion) && (!force || sub[6])) return;
    if (checked >= 0) sub[8] = notifiedAfterPromotion;
    else sub[4] = dirtyEpoch;
    if (force) sub[6] = true;
    propagate(sub[3], force, false);
}

function stopComputed(sub: ComputedSubscriber) {
    if (sub[0] === stoppedKind) return;
    // Unlink while the kind still tells whether the links sit in subscriber lists.
    unlinkAll(sub);
    sub[0] = stoppedKind;
    sub[5] = closed;
    sub[6] = false;
    // The closed result is a new value: the version alone makes every consumer, detached or not, read it again.
    publish(sub[3]);
}

function invalidateEffect(node: ReactiveNode, run: boolean) {
    const kind = node[0];
    if (kind === stoppedKind) return;
    if (run && kind < runKind) node[0] = kind + runKind;
    (node[6] as Scheduler).enqueue(node);
}

let currentBinding: BindingState | undefined;

/** The run of every binding: read the source, compare, and apply untracked. Its state is the running node. */
function runBinding(this: void, state = currentBinding as BindingState): void | Failure {
    let next: unknown;
    if (state[0] === getterBindingKind) next = (state[7] as (this: void) => unknown)();
    else next = (state[7] as ReadonlyRef<unknown>).value;
    let current: unknown;
    if (typeof next === "object" && next !== null && "ok" in next) {
        const result = next as Result<unknown>;
        if (!result.ok) return result;
        current = result.value;
    } else current = next;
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
    }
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
    const protect = (node[6] as Scheduler).protect;
    let result: Result<void | Failure>;
    if (kind === bindingKind || kind === getterBindingKind) {
        const outer = currentBinding;
        currentBinding = node as BindingState;
        result = collect(node, runBinding, protect);
        currentBinding = outer;
    } else result = collect(node, (node as EffectNode)[7], protect);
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
    if (run || kind === everyKind || hasChanges(node)) return runEffect(node);
    return undefined;
}

function stopEffect(node: ReactiveNode) {
    node[0] = stoppedKind;
    (node[6] as Scheduler).dequeue(node);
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

/** Record an owned entry and return its position. */
function own(scope: Scope, entry: Owned): number {
    let owned = scope.owned;
    if (owned === undefined) {
        owned = ownedArray<Owned>();
        scope.owned = owned;
    }
    owned.push(entry);
    return owned.length - 1;
}

function scopeComputed(scope: Scope, read: (this: void) => unknown, plain: boolean, name?: string): ComputedRef<unknown> {
    if (scope.stale < 0) return ref<Result<unknown>>(closed) as unknown as ComputedRef<unknown>;
    const value = new Computed(read, plain, scope.scheduler, name);
    own(scope, value.subscriber);
    return value as unknown as ComputedRef<unknown>;
}

function observe(scope: Scope, effect: Job, everyInvalidation: boolean): Result<Cancel> {
    if (scope.stale < 0) return closed;
    let kind = effectKind;
    if (everyInvalidation) kind = everyKind;
    const node: EffectNode = [kind, undefined, undefined, executeEffect, undefined, undefined, scope.scheduler, effect];
    own(scope, node);
    function stop() {
        if (node[0] === stoppedKind) return;
        stopEffect(node);
        releaseNode(scope, node);
    }
    const failure = runEffect(node);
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
        node = [effectKind, undefined, undefined, executeEffect, undefined, undefined, scope.scheduler, effect];
    } else {
        node = effect;
        node[6] = scope.scheduler;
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

/** @internal Create a child scope that its parent disposes, and that leaves its parent when disposed first. */
export function adoptChild<Child extends Scope>(this: void, parent: Scope, child: Child): Child {
    if (parent.stale < 0) {
        child.stale = -1;
        return child;
    }
    child.parent = parent;
    child.slot = own(parent, child);
    return child;
}

function disposeScope(scope: Scope): Result<void> {
    if (scope.stale < 0) return ok(undefined);
    scope.stale = -1;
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
        if (kind === computedKind || kind === unobservedComputedKind) stopComputed(entry as ComputedSubscriber);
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

/** @internal The methods a scope has created so far. */
export interface BoundMethods {
    computed?: ReactiveScope["computed"];
    computedResult?: ReactiveScope["computedResult"];
    watchEffect?: ReactiveScope["watchEffect"];
    bindEffect?: ReactiveScope["bindEffect"];
    watch?: ReactiveScope["watch"];
    onDispose?: ReactiveScope["onDispose"];
    dispose?: ReactiveScope["dispose"];
    isActive?: ReactiveScope["isActive"];
    fork?: unknown;
    nextTick?: unknown;
    createRoutine?: unknown;
}

/** @internal */
export function boundMethods(this: void, scope: Scope): BoundMethods {
    let bound = scope.bound;
    if (bound === undefined) {
        bound = {};
        scope.bound = bound;
    }
    return bound;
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
            method = <T>(read: (this: void) => T, name?: string) =>
                scopeComputed(this, read, true, name) as unknown as ComputedRef<T>;
            bound.computed = method;
        }
        return method;
    }

    get computedResult(): ReactiveScope["computedResult"] {
        const bound = boundMethods(this);
        let method = bound.computedResult;
        if (method === undefined) {
            method = <T>(read: (this: void) => Result<T>, name?: string) =>
                scopeComputed(this, read, false, name) as unknown as ComputedRef<T>;
            bound.computedResult = method;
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
            method = (effect: Job) => observe(this, effect, false);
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
            method = <T>(read: (this: void) => T, change: (this: void, value: T, previous: T | undefined) => void | Failure,
                options?: boolean | WatchOptions<T>) => scopeWatch(this, read, change, options);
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
