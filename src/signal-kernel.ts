import type { Equality, Ref } from "./reactivity";

/** Internal Lua codegen boundary. The owner supplies the reactive graph operations. */
export function createSignalFactory<Dependency>(
    track: (this: void, dependency: Dependency) => void,
    notify: (this: void, dependency: Dependency, forced: boolean) => void,
    makeDependency: (this: void) => Dependency,
): {
    create<Value>(this: void, initial: Value, equals?: Equality<Value>): Ref<Value>;
    owns(this: void, value: unknown): boolean;
    guard<Value>(this: void, signal: Ref<Value>, before: (this: void, next: Value) => void):
        { peek(this: void): Value; detach(this: void): void } | undefined;
} {
    class Signal<Value> implements Ref<Value> {
        private readonly observers = makeDependency();

        constructor(private current: Value, private readonly equals: Equality<Value> | true = true) {}

        get value(): Value {
            track(this.observers);
            return this.current;
        }

        set value(next: Value) {
            const { current, equals } = this;
            if (equals === true) {
                if (next === current) return;
            } else if (equals !== false && equals(current, next)) return;
            this.current = next;
            notify(this.observers, equals === false);
        }

        guard(before: (this: void, next: Value) => void) {
            if (Object.getOwnPropertyDescriptor(this, "value") !== undefined) return undefined;
            Object.defineProperty(this, "value", {
                configurable: true,
                get: () => {
                    track(this.observers);
                    return this.current;
                },
                set: (next: Value) => {
                    const { current, equals } = this;
                    if (equals === true) {
                        if (next === current) return;
                    } else if (equals !== false && equals(current, next)) return;
                    before(next);
                    this.current = next;
                    notify(this.observers, equals === false);
                },
            });
            return {
                peek: () => this.current,
                detach: () => { delete (this as { value?: Value }).value; },
            };
        }
    }

    return {
        create: (initial, equals) => new Signal(initial, equals),
        owns: value => value instanceof Signal,
        guard: (signal, before) => signal instanceof Signal ? signal.guard(before) : undefined,
    };
}
