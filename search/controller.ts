import { createFrameJob } from "../src/frame-scheduler";
import type { OwnedReadonlyArray } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import { ref, type ReadonlyRef } from "../src/reactivity";
import type { SearchIndex } from "./search-index";

export interface SearchController<T> {
    readonly input: ReadonlyRef<string>;
    readonly active: ReadonlyRef<boolean>;
    readonly results: ReadonlyRef<readonly T[]>;
    readonly selected: ReadonlyRef<T | undefined>;
    change(this: void, text: string): void;
    refresh(this: void): void;
    move(this: void, direction: -1 | 1): void;
    flush(this: void): T | undefined;
    clear(this: void): void;
}

/** One job per mounted search box. Outside a scope the same controller runs synchronously. */
export function useSearch<T>(this: void, source: SearchIndex<T> | ((this: void, text: string) => readonly T[])): SearchController<T> {
    const query = typeof source === "function" ? source : source.query;
    const input = ref("");
    const active = ref(false);
    const empty: readonly T[] = [];
    const results = ref<readonly T[]>(empty);
    const selected = ref<T | undefined>(undefined);
    let cursor = 0;
    function run(this: void) {
        const rows = active.value ? query(input.value) : empty;
        cursor = 0;
        results.value = rows;
        selected.value = (rows as OwnedReadonlyArray<T>)[0];
    }
    const owner = currentScope();
    const bound = owner === undefined ? undefined : createFrameJob(owner, run, { label: "Search", lane: "user" });
    if (bound !== undefined && !bound.ok) owner?.report(bound);
    const job = bound?.ok ? bound.value : undefined;
    function refresh(this: void) {
        if (job !== undefined && active.value) job.schedule();
        else {
            job?.cancel();
            run();
        }
    }
    function change(this: void, text: string) {
        input.value = text;
        active.value = text.trim() !== "";
        refresh();
    }
    function flush(this: void) {
        if (job !== undefined && job.queued() !== undefined) {
            job.cancel();
            run();
        }
        return selected.value;
    }
    function move(this: void, direction: -1 | 1) {
        flush();
        const rows = results.value as OwnedReadonlyArray<T>;
        const count = rows.length;
        if (count === 0) return;
        cursor = (cursor + direction + count) % count;
        selected.value = rows[cursor];
    }
    function clear(this: void) { change(""); }
    return { input, active, selected, results, change, refresh, flush, move, clear };
}
