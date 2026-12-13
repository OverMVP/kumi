declare function consumePayload(this: void, ...args: unknown[]): void;

/** @noalloc */
export function forwardTwice(...args: unknown[]) {
    for (let i = 0; i < 2; i++) consumePayload(...args);
}

/** @hot */
export function snapshot() {
    return [1, 2, 3];
}
