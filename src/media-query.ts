import { ref, type ReadonlyRef, type Ref } from "./reactivity";
import { currentScope } from "./reactive-scope";
import { ownedArray, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord } from "./owned-collections";
import type { RuntimeScope } from "./runtime";

export type BreakpointTable = Readonly<Record<string, number>> & { readonly base: 0 };

export type MediaQuery<Name extends string> =
    | { readonly minWidth: Name; readonly maxWidth?: never; readonly reducedMotion?: never }
    | { readonly maxWidth: Name; readonly minWidth?: never; readonly reducedMotion?: never }
    | { readonly reducedMotion: true; readonly minWidth?: never; readonly maxWidth?: never };

export type MediaRead = (this: void, observer: MediaObserver<string>, owner: RuntimeScope) => void;

interface MediaElement {
    readonly mediaReads?: readonly MediaRead[];
}

// JSX creates child elements before native frames exist. Keep only actual hook reads until mount.
const pending = new Map<RuntimeScope, OwnedArray<MediaRead>>();
const owned = new Set<RuntimeScope>();

export function markMediaReads(this: void) {
    const scope = pending.size > 0 ? currentScope() : undefined;
    const reads = scope === undefined ? undefined : pending.get(scope);
    return reads === undefined ? 0 : reads.length;
}

export function attachMediaReads<Element extends MediaElement>(this: void, element: Element, mark: number): Element {
    const scope = pending.size > 0 ? currentScope() : undefined;
    const reads = scope === undefined ? undefined : pending.get(scope);
    if (reads === undefined || reads.length === mark) return element;
    const attached = reads.splice(mark) as OwnedArray<MediaRead>;
    if (reads.length === 0 && scope !== undefined) pending.delete(scope);
    if (element.mediaReads !== undefined) {
        for (const read of element.mediaReads as OwnedReadonlyArray<MediaRead>) attached.push(read);
    }
    return { ...(element as OwnedRecord<Element>), mediaReads: attached };
}

function captureRead<Value>(initial: Value, select: (this: void, observer: MediaObserver<string>) => ReadonlyRef<Value>): ReadonlyRef<Value> {
    const value = ref(initial);
    const scope = currentScope();
    if (scope === undefined) return value;
    let reads = pending.get(scope);
    if (reads === undefined) {
        reads = ownedArray<MediaRead>();
        pending.set(scope, reads);
        if (!owned.has(scope)) {
            owned.add(scope);
            scope.onDispose(() => { pending.delete(scope); owned.delete(scope); });
        }
    }
    reads.push((observer, owner) => {
        const source = select(observer);
        value.value = source.value;
        owner.watch(() => source.value, next => { value.value = next; });
    });
    return value;
}

export function createMediaHooks<Table extends BreakpointTable>(this: void, breakpoints: Table) {
    type Name = Extract<keyof Table, string>;
    return {
        useBreakpoint: () => captureRead("base" as Name, observer => observer.breakpoint as ReadonlyRef<Name>),
        useMediaQuery: (query: MediaQuery<Name>) => captureRead(
            query.reducedMotion !== true && (query.minWidth === undefined || breakpoints[query.minWidth] === 0),
            observer => observer.matches(query),
        ),
    };
}

export interface MediaObserver<Name extends string> {
    readonly breakpoint: ReadonlyRef<Name>;
    matches(this: void, query: MediaQuery<Name>): ReadonlyRef<boolean>;
    resize(this: void, width: number): void;
}

interface Threshold<Name> {
    readonly name: Name;
    readonly width: number;
    min?: Ref<boolean>;
    max?: Ref<boolean>;
}

function countReached<Name>(thresholds: OwnedReadonlyArray<Threshold<Name>>, width: number, inclusive: boolean) {
    let from = 0;
    let to = thresholds.length;
    while (from < to) {
        const candidate = Math.floor((from + to) / 2);
        const next = thresholds[candidate].width;
        if (next < width || inclusive && next === width) from = candidate + 1;
        else to = candidate;
    }
    return from;
}

export function createMediaObserver<Table extends BreakpointTable>(this: void, breakpoints: Table,
    reducedMotion: ReadonlyRef<boolean>): MediaObserver<Extract<keyof Table, string>> {
    type Name = Extract<keyof Table, string>;
    const thresholds = ownedArray<Threshold<Name>>();
    for (const name of Object.keys(breakpoints) as Name[]) thresholds.push({ name, width: breakpoints[name] });
    thresholds.sort((left, right) => {
        const order = left.width - right.width;
        return order !== 0 ? order : left.name < right.name ? -1 : 1;
    });
    const byName = new Map<Name, Threshold<Name>>();
    for (const threshold of thresholds) byName.set(threshold.name, threshold);
    const breakpoint = ref<Name>("base" as Name);
    let width = 0;
    let minCount = countReached(thresholds, width, true);
    let maxCount = countReached(thresholds, width, false);

    function matches(this: void, query: MediaQuery<Name>): ReadonlyRef<boolean> {
        const name = query.minWidth ?? query.maxWidth;
        if (name === undefined) return reducedMotion;
        const threshold = byName.get(name)!;
        return query.minWidth !== undefined
            ? threshold.min ??= ref(width >= threshold.width)
            : threshold.max ??= ref(width <= threshold.width);
    }

    function resize(this: void, nextWidth: number) {
        if (!Number.isFinite(nextWidth) || nextWidth < 0 || width === nextWidth) return;
        width = nextWidth;
        const nextMin = countReached(thresholds, width, true);
        const nextMax = countReached(thresholds, width, false);
        const grew = nextMin > minCount;
        for (let i = Math.min(minCount, nextMin); i < Math.max(minCount, nextMin); i += 1) {
            const signal = thresholds[i].min;
            if (signal !== undefined) signal.value = grew;
        }
        const shrank = nextMax < maxCount;
        for (let i = Math.min(maxCount, nextMax); i < Math.max(maxCount, nextMax); i += 1) {
            const signal = thresholds[i].max;
            if (signal !== undefined) signal.value = shrank;
        }
        if (minCount !== nextMin) breakpoint.value = thresholds[nextMin - 1].name;
        minCount = nextMin;
        maxCount = nextMax;
    }

    return { breakpoint, matches, resize };
}
