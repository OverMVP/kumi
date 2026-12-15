/** @internal The SDK installs this observer only for a running development trace. */
export interface WorkObserver {
    event(this: void, name: string): void;
    count(this: void, field: "listeners" | "computed" | "effects" | "bindings" | "applied" | "layouts" | "writes", n?: number): void;
    queue(this: void, key: object): void;
    take(this: void, key: object): void;
    cancel(this: void, key: object): void;
    leave(this: void): void;
}
let observer: WorkObserver | undefined;
export function observeWork(this: void, next?: WorkObserver) { observer = next; }
export function devWork(this: void) { return observer; }
