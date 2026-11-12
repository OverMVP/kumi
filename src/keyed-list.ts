import type { Binding, Element, ElementKey, UIElement } from "./elements";
import { ref, type ReadonlyRef, type Ref } from "./reactivity";
import { fail, type Failure, type Result } from "./result";
import type { RuntimeScope } from "./runtime";

export interface ForProps<Item> {
    each: Binding<readonly Item[]>;
    keyBy(this: void, item: Item): ElementKey;
    children(this: void, item: ReadonlyRef<Item>, index: ReadonlyRef<number>, scope: RuntimeScope): UIElement;
}

interface ListHost<View> {
    mount(this: void, tree: UIElement, scope: RuntimeScope): Result<View>;
    order(this: void, rows: readonly View[]): void;
}

export type MountKeyedList = <View>(this: void, scope: RuntimeScope, host: ListHost<View>) => Failure | undefined;

interface Row<Item, View> {
    item: Ref<Item>;
    index: Ref<number>;
    scope: RuntimeScope;
    view: View;
}

function mountList<Item, View>({ each, keyBy, children }: ForProps<Item>, scope: RuntimeScope, host: ListHost<View>) {
    let rows = new Map<ElementKey, Row<Item, View>>();
    const read = () => "value" in each ? each.value : each;

    function reconcile(items: readonly Item[]): Failure | undefined {
        const keys: ElementKey[] = [];
        const seen = new Set<ElementKey>();
        for (const item of items) {
            const key = keyBy(item);
            if (typeof key !== "string" && (typeof key !== "number" || !Number.isFinite(key))) {
                return fail("For keys must be strings or finite numbers");
            }
            if (seen.has(key)) return fail(`Duplicate For key '${key}'`);
            seen.add(key);
            keys.push(key);
        }

        const next = new Map<ElementKey, Row<Item, View>>();
        const created: RuntimeScope[] = [];
        const order: View[] = [];
        for (let index = 0; index < items.length; index++) {
            const key = keys[index];
            let row = rows.get(key);
            if (!row) {
                const child = scope.fork();
                created.push(child);
                const item = ref(items[index]);
                const position = ref(index);
                const attempt = scope.protect(() => host.mount(children(item, position, child), child));
                const result = attempt.ok ? attempt.value : attempt;
                if (!result.ok) {
                    for (const staged of created) staged.dispose();
                    return result;
                }
                row = { item, index: position, scope: child, view: result.value };
            }
            next.set(key, row);
            order.push(row.view);
        }

        let failure: Failure | undefined;
        for (const [key, row] of rows) {
            if (next.has(key)) continue;
            const disposed = row.scope.dispose();
            if (!disposed.ok) failure ??= disposed;
        }
        for (let index = 0; index < items.length; index++) {
            const row = next.get(keys[index])!;
            row.item.value = items[index];
            row.index.value = index;
        }
        rows = next;
        host.order(order);
        return failure;
    }

    const subscription = scope.watch(read, value => {
        if ("ok" in value) return value.ok ? reconcile(value.value) : value;
        return reconcile(value);
    }, true);
    scope.onDispose(() => rows.clear());
    return subscription.ok ? undefined : subscription;
}

export function For<Item>(this: void, props: ForProps<Item>): Element<"keyedList"> {
    return {
        kind: "keyedList",
        props: { mount: (scope, host) => mountList(props, scope, host) },
        children: [],
    };
}
