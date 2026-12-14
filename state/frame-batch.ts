import { createFrameJob, type FrameLane } from "../src/frame-scheduler";
import { ownedMap } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import type { RuntimeScope } from "../src/runtime";
import type { FrameWork } from "../src/scheduling";
import { batch } from "./setup-store-persistence";

interface Item<Key, Data> {
    readonly key: Key;
    readonly data: Data;
    revision: number;
    order: number;
    since?: number;
    previous?: Item<Key, Data>;
    next?: Item<Key, Data>;
}

export interface FrameBatchOptions<Key, Data, Change> {
    readonly label: string;
    readonly scope?: RuntimeScope;
    readonly lane?: FrameLane;
    active?(this: void): boolean;
    /** Visit a pending selected slot first, counting it against the same limit. */
    first?(this: void): Key | undefined;
    /** Finish a previous burst before rotating in new arrivals. */
    readonly finishBurst?: boolean;
    revision(this: void, key: Key): number;
    create(this: void, key: Key): Data;
    /** Fresh also covers a different unit taking over an already queued slot. */
    merge(this: void, data: Data, change: Change, fresh: boolean, key: Key): void;
    /** Snapshot any required flags before a native read that can notify this key again. */
    apply(this: void, key: Key, data: Data): void;
}

/** One reusable record per stable slot in a bounded pool. Process a burst in first-request order. */
export function useFrameBatch<Key extends object, Data extends object, Change>(
    this: void,
    work: FrameWork,
    options: FrameBatchOptions<Key, Data, Change>,
) {
    const scope = options.scope ?? currentScope();
    if (scope === undefined) throw new Error("useFrameBatch needs a runtime scope");
    const records = ownedMap<Key, Item<Key, Data>>();
    const limit = work.maxItems ?? Infinity;
    const age: { since?: number } | undefined = work.targetMs === undefined ? undefined : {};
    let head: Item<Key, Data> | undefined;
    let tail: Item<Key, Data> | undefined;
    let serial = 0;
    let cutoff = 0;
    let pending = 0;
    let yieldToBacklog = false;
    let scheduled = false;
    const handle = createFrameJob(scope, flush, { lane: options.lane, label: options.label, work, pending: age });
    if (!handle.ok) throw new Error(handle.reason);
    const job = handle.value;
    const jobs = job.scheduler ?? scope.frameJobs;
    scope.onDispose(clear);

    function clear(this: void) {
        records.clear();
        head = tail = undefined;
        if (age !== undefined) age.since = undefined;
        serial = cutoff = pending = 0;
        yieldToBacklog = false;
        scheduled = false;
    }

    function unlink(item: Item<Key, Data>) {
        if (item.previous !== undefined) item.previous.next = item.next;
        else {
            head = item.next;
            if (age !== undefined) age.since = head?.since;
        }
        if (item.next !== undefined) item.next.previous = item.previous;
        else tail = item.previous;
        item.previous = item.next = undefined;
        item.order = 0;
        pending--;
    }

    function visit(item: Item<Key, Data>) {
        unlink(item);
        if (options.revision(item.key) === item.revision) options.apply(item.key, item.data);
    }

    function drain(this: void) {
        if (!options.finishBurst || head === undefined || head.order > cutoff) cutoff = serial;
        // The absolute scheduler deadline stays fixed for this job. An unlimited flush has no deadline.
        const remaining = work.sliceMs === undefined ? 0 : jobs.remainingMs();
        const reserve =
            work.sliceMs === undefined || !Number.isFinite(remaining) ? 0 : Math.max(0, remaining - work.sliceMs);
        let count = 0;
        const key = yieldToBacklog ? undefined : options.first?.();
        yieldToBacklog = false;
        const first = key === undefined ? undefined : records.get(key);
        if (first !== undefined && first.order !== 0) {
            visit(first);
            count++;
            if (count >= limit || jobs.remainingMs() <= reserve) {
                yieldToBacklog = head !== undefined && head.order <= cutoff;
                return;
            }
        }
        while (head !== undefined && head.order <= cutoff) {
            visit(head);
            count++;
            if (count >= limit || jobs.remainingMs() <= reserve) break;
        }
    }

    function flush(this: void) {
        if (options.active?.() === false) {
            clear();
            return;
        }
        scope!.report(batch(drain));
        scheduled = head !== undefined;
        return scheduled;
    }

    function request(this: void, key: Key, change: Change) {
        if (!scope!.isActive()) return;
        const revision = options.revision(key);
        let item = records.get(key);
        if (item === undefined) {
            item = { key, data: options.create(key), revision, order: 0 };
            records.set(key, item);
        }
        if (item.order !== 0 && revision !== item.revision) unlink(item);
        options.merge(item.data, change, item.order === 0, key);
        item.revision = revision;
        if (item.order !== 0) return;
        if (age !== undefined) {
            item.since = jobs.nowMs?.();
            if (head === undefined) age.since = item.since;
        }
        item.order = ++serial;
        item.previous = tail;
        pending++;
        if (tail === undefined) head = item;
        else tail.next = item;
        tail = item;
        if (!scheduled) {
            scheduled = true;
            job.schedule();
        }
    }

    return {
        request,
        pending: () => pending,
        cancel(this: void) {
            job.cancel();
            clear();
        },
    };
}
