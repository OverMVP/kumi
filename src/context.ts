import type { Protect } from "./result";

interface ContextFrame {
    readonly key: object;
    readonly value: unknown;
    readonly previous?: ContextFrame;
}

let current: ContextFrame | undefined;

/** @internal Save the context of a render callback that will run later. */
export function captureContexts() {
    return current;
}

/** @internal Run a protected callback with the context it was created in. */
export function withContexts<Output>(captured: ContextFrame | undefined, render: (this: void) => Output): Output {
    const previous = current;
    current = captured;
    const result = render();
    current = previous;
    return result;
}

export function createContext<Value>() {
    const key = {};

    function run<Output>(value: Value, render: (this: void) => Output, protect: Protect) {
        return withContexts({ key, value, previous: current }, () => protect(render));
    }

    function use(): Value | undefined {
        for (let frame = current; frame !== undefined; frame = frame.previous) {
            if (frame.key === key) return frame.value as Value;
        }
    }

    return { run, use };
}
