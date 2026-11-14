import type { Element, ElementKey, UIElement } from "./elements";
import { ref, type ReadonlyRef, type Ref } from "./reactivity";
import { fail, ok, type Failure, type Result } from "./result";
import type { RuntimeScope } from "./runtime";

interface ListHost<View> {
    mount(this: void, tree: UIElement, scope: RuntimeScope): Result<View>;
    order(this: void, rows: readonly View[]): void;
}

export type MountKeyedList = <View>(this: void, scope: RuntimeScope, host: ListHost<View>) => Failure | undefined;

type Props = Record<string, unknown>;
type ReadNode = (this: void) => UIElement;

interface Row<View> {
    tree: Ref<UIElement>;
    scope: RuntimeScope;
    view: View;
}

const layoutProps = new Set(["anchor", "width", "height", "opacity", "shown"]);
const bindingProps: Partial<Record<UIElement["kind"], ReadonlySet<string>>> = {
    text: new Set(["value", "color", "fontSize"]),
    button: new Set(["value", "disabled"]),
    editbox: new Set(["value"]),
    checkbox: new Set(["checked", "disabled"]),
    range: new Set(["value", "disabled"]),
    listbox: new Set(["value", "disabled"]),
};
const callbackProps = new Set(["onClick", "onChange", "onFocus", "onBlur", "onEnter", "onEscape", "onPointerEnter", "onPointerLeave", "onDrag", "onDragEnd", "onDragCancel"]);
const descriptorProps = new Set(["style", "src", "items"]);

function propertyNames(props: Props) {
    return Object.keys(props).filter(name => name !== "children" && name !== "key" && props[name] !== undefined);
}

function properties(node: UIElement): Props {
    return node.props as unknown as Props;
}

function canBind(kind: UIElement["kind"], name: string) {
    return layoutProps.has(name) || bindingProps[kind]?.has(name) === true;
}

function equivalent(left: unknown, right: unknown, depth: number): boolean {
    if (left === right) return true;
    if (depth === 0 || typeof left !== "object" || typeof right !== "object" || left === null || right === null) return false;
    // Compare plain layout, asset and option descriptors by value.
    const props = left as Props;
    const other = right as Props;
    const keys = Object.keys(props);
    return keys.length === Object.keys(other).length && keys.every(key => equivalent(props[key], other[key], depth - 1));
}

function compatible(current: UIElement, next: UIElement): boolean {
    if (current === next) return true;
    if (current.kind !== next.kind || current.key !== next.key || current.children.length !== next.children.length) return false;
    const previous = properties(current);
    const changed = properties(next);
    const names = propertyNames(previous);
    if (names.length !== propertyNames(changed).length) return false;
    for (const name of names) {
        if (changed[name] === undefined) return false;
        if (canBind(current.kind, name) || callbackProps.has(name)) continue;
        if (!equivalent(previous[name], changed[name], descriptorProps.has(name) ? 2 : 0)) return false;
    }
    return current.children.every((child, index) => compatible(child, next.children[index]));
}

function boundProperty(value: unknown): Result<unknown> {
    if (typeof value === "object" && value !== null && "value" in value) {
        const current = (value as ReadonlyRef<unknown>).value;
        if (typeof current === "object" && current !== null && "ok" in current) return current as Result<unknown>;
        return ok(current);
    }
    return ok(value);
}

function bindRow(read: ReadNode, initial: UIElement, scope: RuntimeScope): UIElement {
    const props = { ...properties(initial) };
    for (const name of propertyNames(props)) {
        if (canBind(initial.kind, name)) {
            props[name] = scope.computedResult(() => boundProperty(properties(read())[name]));
        } else if (callbackProps.has(name) && typeof props[name] === "function") {
            props[name] = (...args: unknown[]) => {
                const callback = properties(read())[name] as (this: void, ...args: unknown[]) => unknown;
                return callback(...args);
            };
        }
    }
    const children = initial.children.map((child, index) => bindRow(() => read().children[index], child, scope));
    return { ...initial, props, children } as UIElement;
}

function mountList<View>(read: (this: void) => readonly UIElement[], scope: RuntimeScope, host: ListHost<View>) {
    let rows = new Map<ElementKey, Row<View>>();

    function reconcile(nodes: readonly UIElement[]): Failure | undefined {
        const seen = new Set<ElementKey>();
        for (const { key } of nodes) {
            if (typeof key !== "string" && (typeof key !== "number" || !Number.isFinite(key))) {
                return fail("Each reactive map row needs a string or finite numeric key");
            }
            if (seen.has(key)) return fail(`Duplicate reactive map key '${key}'`);
            seen.add(key);
        }

        const next = new Map<ElementKey, Row<View>>();
        const created: RuntimeScope[] = [];
        const order: View[] = [];
        for (const node of nodes) {
            const key = node.key!;
            let row = rows.get(key);
            if (!row || !compatible(row.tree.value, node)) {
                const child = scope.fork();
                created.push(child);
                const tree = ref(node);
                const attempt = scope.protect(() => host.mount(bindRow(() => tree.value, node, child), child));
                const result = attempt.ok ? attempt.value : attempt;
                if (!result.ok) {
                    for (const staged of created) staged.dispose();
                    return result;
                }
                row = { tree, scope: child, view: result.value };
            }
            next.set(key, row);
            order.push(row.view);
        }

        let failure: Failure | undefined;
        for (const [key, row] of rows) {
            if (next.get(key) === row) continue;
            const disposed = row.scope.dispose();
            if (!disposed.ok) failure ??= disposed;
        }
        for (const node of nodes) next.get(node.key!)!.tree.value = node;
        rows = next;
        host.order(order);
        return failure;
    }

    const subscription = scope.watch(read, reconcile, true);
    scope.onDispose(() => rows.clear());
    return subscription.ok ? undefined : subscription;
}

/** @internal The TSX transform calls this for reactive map children. */
export function jsxList(this: void, read: (this: void) => readonly UIElement[]): Element<"keyedList"> {
    return { kind: "keyedList", props: { mount: (scope, host) => mountList(read, scope, host) }, children: [] };
}
