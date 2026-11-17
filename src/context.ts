import type { Protect } from "./result";

export function createContext<Value>() {
    let current: Value | undefined;

    function run<Output>(value: Value, render: (this: void) => Output, protect: Protect) {
        const previous = current;
        current = value;
        const result = protect(render);
        current = previous;
        return result;
    }

    return { run, use: () => current };
}
