import { ownedMap } from "../src/owned-collections";
import type { RuntimeScope } from "../src/runtime";

interface Entry<T> {
    readonly item: T;
    generation: number;
    ready: boolean;
    busy: boolean;
    previous?: Entry<T>;
    next?: Entry<T>;
}

/** Register a stable slot once. Keep unavailable or detached visuals outside the ready queue.
 * Only registration allocates entries. Capture generation(id) to validate deferred work. */
export function createFramePool<T extends object>(this: void, scope?: RuntimeScope, reuse: "fifo" | "recent" = "fifo") {
    const records = ownedMap<number, Entry<T>>();
    let head: Entry<T> | undefined;
    let tail: Entry<T> | undefined;
    let sequence = 0;
    let count = 0;

    function unlink(entry: Entry<T>) {
        const { previous, next } = entry;
        if (previous === undefined) head = next;
        else previous.next = next;
        if (next === undefined) tail = previous;
        else next.previous = previous;
        entry.previous = undefined;
        entry.next = undefined;
        count--;
    }
    function append(entry: Entry<T>) {
        entry.previous = tail;
        if (tail === undefined) head = entry;
        else tail.next = entry;
        tail = entry;
        count++;
    }
    function register(this: void, id: number, item: T, ready = true): boolean {
        if (records.has(id) || scope?.isActive() === false) return false;
        const entry: Entry<T> = { item, generation: 0, busy: false, ready };
        records.set(id, entry);
        if (ready) append(entry);
        return true;
    }
    function setReady(this: void, id: number, ready: boolean) {
        const entry = records.get(id);
        if (entry === undefined || entry.ready === ready) return;
        entry.ready = ready;
        if (entry.busy) return;
        if (ready) append(entry);
        else unlink(entry);
    }
    function acquire(this: void, id?: number): T | undefined {
        const entry = id === undefined ? head : records.get(id);
        if (entry === undefined || entry.busy || !entry.ready) return;
        unlink(entry);
        entry.busy = true;
        entry.generation = ++sequence;
        return entry.item;
    }
    function generation(this: void, id: number): number | undefined {
        const entry = records.get(id);
        return entry?.busy === true ? entry.generation : undefined;
    }
    function release(this: void, id: number, expected?: number): boolean {
        const entry = records.get(id);
        if (entry === undefined || !entry.busy || (expected !== undefined && entry.generation !== expected))
            return false;
        entry.busy = false;
        if (entry.ready) {
            // First mounts keep registration order. Recycled slots can retain costly native children.
            if (reuse === "recent" && head !== undefined) {
                entry.next = head;
                head.previous = entry;
                head = entry;
                count++;
            } else append(entry);
        }
        return true;
    }
    function clear(this: void) {
        records.clear();
        head = undefined;
        tail = undefined;
        count = 0;
    }
    scope?.onDispose(clear);
    return {
        register,
        setReady,
        get: (id: number) => records.get(id)?.item,
        peek: () => head?.item,
        acquire,
        generation,
        release,
        clear,
        available: () => count,
    };
}
