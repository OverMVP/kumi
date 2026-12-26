import { bindingComputed } from "./reactivity";
import { captureContexts, withContexts } from "./context";
import type { Element, ElementKey, UIElement } from "./elements";
import { ownedArray, ownedMap, type OwnedArray, type OwnedMap, type OwnedReadonlyArray, type OwnedRecord, type OwnedSet } from "./owned-collections";
import { withReactiveScope } from "./reactive-scope";
import { ref, type ReadonlyRef, type Ref } from "./reactivity";
import { fail, formatFailure, ok, type Failure, type Result } from "./result";
import type { RuntimeScope } from "./runtime";
import { TextBinding } from "./text-children";

export interface ListHost<View> {
    mount(this: void, tree: UIElement, scope: RuntimeScope): Result<View>;
    order(this: void, rows: readonly View[]): void;
}

export type MountKeyedList = <View>(this: void, scope: RuntimeScope, host: ListHost<View>) => Failure | undefined;

interface RowHost<View> extends ListHost<View> {
    readonly replaceOnly?: true;
}

type Props = Record<string, unknown>;
type ReadNode = (this: void) => UIElement;

interface Row<View> {
    tree: Ref<UIElement>;
    scope: RuntimeScope;
    view: View;
}

const layoutProps = new Set(["anchor", "width", "height", "opacity", "shown"]);
const bindingProps: Partial<Record<UIElement["kind"], ReadonlySet<string>>> = {
    frame: new Set(["nativeScale", "nativeImageLayers"]),
    image: new Set(["nativeDesaturated", "maskPath", "verticalGradient"]),
    texture: new Set(["src", "texCoords", "rotation", "nativeDesaturated", "maskPath", "verticalGradient"]),
    text: new Set(["value", "color", "fontSize"]),
    button: new Set(["value", "disabled", "checked", "secureAction", "secureActionSlot"]),
    cooldown: new Set(["value", "countdown"]),
    editbox: new Set(["value", "nativeImageLayers"]),
    checkbox: new Set(["checked", "disabled"]),
    range: new Set(["value", "disabled", "min", "max"]),
    listbox: new Set(["value", "disabled"]),
};
// `ref` is not proxied: a ref owns the handle it received, so a row with a different ref is mounted again.
const callbackProps = new Set(["onClick", "onChange", "onCommit", "onFocus", "onBlur", "onEnter", "onEscape", "onPointerEnter", "onPointerLeave",
    "onDrag", "onDragEnd", "onDragCancel", "onReceiveDrag", "onMove", "onMoveEnd", "onMoveCancel",
    "onShow", "onHide", "onClickOutside", "onDismiss", "onSourceChange"]);
const descriptorProps = new Set(["style", "src", "texCoords", "items", "data"]);

function propertyNames(props: Props) {
    return Object.keys(props).filter(name => name !== "children" && name !== "key" && props[name] !== undefined) as OwnedArray<string>;
}

function properties(node: UIElement): Props {
    return node.props as unknown as Props;
}

function canBind(kind: UIElement["kind"], name: string) {
    if (layoutProps.has(name)) return true;
    const local = bindingProps[kind] as OwnedSet<string> | undefined;
    return local !== undefined && local.has(name);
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
    const currentChildren = current.children as OwnedArray<UIElement>;
    const nextChildren = next.children as OwnedArray<UIElement>;
    if (current.kind !== next.kind || current.key !== next.key || currentChildren.length !== nextChildren.length) return false;
    const previous = properties(current);
    const changed = properties(next);
    const names = propertyNames(previous);
    if (names.length !== propertyNames(changed).length) return false;
    for (const name of names) {
        if (changed[name] === undefined) return false;
        if (canBind(current.kind, name) || callbackProps.has(name)) continue;
        if (name === "cssVars") {
            const before = propertyNames(previous[name] as Props);
            const after = changed[name] as Props;
            if (before.length !== propertyNames(after).length || before.some(variable => after[variable] === undefined)) return false;
        } else if (!equivalent(previous[name], changed[name], descriptorProps.has(name) ? 2 : 0)) return false;
    }
    return currentChildren.every((child, index) => compatible(child, nextChildren[index]));
}

function validateOverflow(current: UIElement, next: UIElement): Failure | undefined {
    if (current === next || current.kind !== next.kind || current.key !== next.key) return;
    if (overflowOf(current) !== overflowOf(next)) return fail("CSS overflow is fixed at mount");
    const currentChildren = current.children as OwnedArray<UIElement>;
    const nextChildren = next.children as OwnedArray<UIElement>;
    for (let index = 0; index < Math.min(currentChildren.length, nextChildren.length); index++) {
        const invalid = validateOverflow(currentChildren[index], nextChildren[index]);
        if (invalid !== undefined) return invalid;
    }
}

function overflowOf(element: UIElement) {
    const style = "style" in element.props ? element.props.style : undefined;
    return style && "overflow" in style ? style.overflow : undefined;
}

function boundProperty(value: unknown): Result<unknown> {
    if (value instanceof TextBinding) return value.value;
    if (typeof value === "object" && value !== null && "value" in value) {
        const current = (value as ReadonlyRef<unknown>).value;
        if (typeof current === "object" && current !== null && "ok" in current) return current as Result<unknown>;
        return ok(current);
    }
    return ok(value);
}

function bindRow(read: ReadNode, initial: UIElement, scope: RuntimeScope): UIElement {
    const props = { ...properties(initial) as OwnedRecord<Props> };
    for (const name of propertyNames(props)) {
        if (canBind(initial.kind, name)) {
            props[name] = bindingComputed(scope, () => boundProperty(properties(read())[name]));
        } else if (name === "cssVars") {
            const variables: Props = {};
            for (const variable of propertyNames(props[name] as Props)) {
                variables[variable] = bindingComputed(scope, () => boundProperty((properties(read())[name] as Props)[variable]));
            }
            props[name] = variables;
        } else if (callbackProps.has(name) && typeof props[name] === "function") {
            props[name] = (...args: unknown[]) => {
                const callback = properties(read())[name] as (this: void, ...args: unknown[]) => unknown;
                return callback(...args);
            };
        }
    }
    const children = (initial.children as OwnedArray<UIElement>).map((child, index) => bindRow(
        () => (read().children as OwnedArray<UIElement>)[index], child, scope));
    return { ...initial as OwnedRecord<UIElement>, props, children } as UIElement;
}

function validateKey(key: ElementKey | undefined, seen: { has(this: object, key: ElementKey): boolean }): Failure | undefined {
    if (typeof key !== "string" && (typeof key !== "number" || !Number.isFinite(key))) {
        return fail("Each reactive map row needs a string or finite numeric key");
    }
    if (seen.has(key)) return fail(`Duplicate reactive map key '${key}'`);
}

function releaseRow(scope: RuntimeScope, failure: Failure): Failure;
function releaseRow(scope: RuntimeScope, failure?: Failure): Failure | undefined;
function releaseRow(scope: RuntimeScope, failure?: Failure): Failure | undefined {
    const released = scope.dispose();
    if (released.ok) return failure;
    if (failure === undefined) return released;
    return { ok: false, reason: failure.reason + "\nRow cleanup: " + formatFailure(released), trace: failure.trace };
}

function rollbackRows(created: OwnedReadonlyArray<RuntimeScope>, failure: Failure): Failure {
    for (const scope of created) failure = releaseRow(scope, failure);
    return failure;
}

function mountRow<View>(node: UIElement, scope: RuntimeScope, host: RowHost<View>): Result<Row<View>> {
    const child = scope.fork();
    const tree = ref(node);
    const attempt = scope.protect(() => host.mount(host.replaceOnly ? node : bindRow(() => tree.value, node, child), child));
    const result = attempt.ok ? attempt.value : attempt;
    if (result.ok) return ok({ tree, scope: child, view: result.value });
    return releaseRow(child, result);
}

function mountList<View>(read: (this: void) => readonly UIElement[], scope: RuntimeScope, host: ListHost<View>) {
    let rows = new Map<ElementKey, Row<View>>() as OwnedMap<ElementKey, Row<View>>;

    function reconcile(input: readonly UIElement[]): Failure | undefined {
        const nodes = input as OwnedReadonlyArray<UIElement>;
        const seen = new Set<ElementKey>();
        for (const node of nodes) {
            const { key } = node;
            const invalid = validateKey(key, seen);
            if (invalid) return invalid;
            seen.add(key!);
        }
        for (const node of nodes) {
            const previous = rows.get(node.key!);
            if (previous === undefined) continue;
            const invalid = validateOverflow(previous.tree.value, node);
            if (invalid !== undefined) return invalid;
        }

        const next = new Map<ElementKey, Row<View>>();
        const created = ownedArray<RuntimeScope>();
        const order: View[] = [];
        for (const node of nodes) {
            const key = node.key!;
            let row = rows.get(key);
            if (!row || !compatible(row.tree.value, node)) {
                const mounted = mountRow(node, scope, host);
                if (!mounted.ok) return rollbackRows(created, mounted);
                row = mounted.value;
                created.push(row.scope);
            }
            next.set(key, row);
            order.push(row.view!);
        }

        let failure: Failure | undefined;
        for (const [key, row] of rows) {
            if (next.get(key) === row) continue;
            failure = releaseRow(row.scope, failure);
        }
        for (const node of nodes) next.get(node.key!)!.tree.value = node;
        rows = next as OwnedMap<ElementKey, Row<View>>;
        host.order(order);
        return failure;
    }

    const subscription = scope.watch(read, reconcile, true);
    scope.onDispose(() => rows.clear());
    return subscription.ok ? undefined : subscription;
}

/** @internal Reconciles a reactive list of already-built descriptors. */
export function jsxList(this: void, read: (this: void) => readonly UIElement[]): Element<"keyedList"> {
    return { kind: "keyedList", props: { mount: (scope, host) => mountList(read, scope, host) }, children: [] };
}

interface MapInput<Item> {
    item: Item;
    index: number;
}

interface MapRow<Item, View> {
    committedInput: MapInput<Item>;
    input: Ref<MapInput<Item>>;
    scope: RuntimeScope;
    view(this: void): View;
}

function mountMapRow<Item, Key extends ElementKey, View>(key: Key, initial: MapInput<Item>,
    render: (this: void, item: Item, index: number, key: Key) => UIElement,
    parent: RuntimeScope, host: RowHost<View>, reorder: (this: void) => void,
    contexts: ReturnType<typeof captureContexts>): Result<MapRow<Item, View>> {
    const scope = parent.fork();
    const input = ref(initial);
    let mounted: Row<View> | undefined;
    let renderScope: RuntimeScope | undefined;

    const subscription = scope.watch(() => {
        const { item, index } = input.value;
        const candidate = scope.fork();
        const result = withContexts(contexts, () => withReactiveScope(candidate, () => {
            const node = render(item, index, key);
            return node.key === key ? node : { ...node as OwnedRecord<UIElement>, key };
        }));
        return { candidate, result };
    }, ({ candidate, result }) => {
        if (!result.ok) {
            return releaseRow(candidate, result);
        }

        const previous = mounted;
        const node = result.value;
        const invalid = previous === undefined ? undefined : validateOverflow(previous.tree.value, node);
        if (invalid !== undefined) {
            return releaseRow(candidate, invalid);
        }
        let failure: Failure | undefined;
        if (!host.replaceOnly && previous && compatible(previous.tree.value, node)) {
            previous.tree.value = node;
        } else {
            const replacement = mountRow(node, scope, host);
            if (!replacement.ok) {
                return releaseRow(candidate, replacement);
            }
            mounted = replacement.value;
            if (previous) {
                failure = releaseRow(previous.scope);
                reorder();
            }
        }

        if (renderScope) failure = releaseRow(renderScope, failure);
        renderScope = candidate;
        return failure;
    }, true);

    if (!subscription.ok) {
        return releaseRow(scope, subscription);
    }
    return ok({ committedInput: initial, input, scope, view: () => mounted!.view });
}

function mountMap<Item, Key extends ElementKey, View>(read: (this: void) => readonly Item[],
    keyBy: (this: void, item: Item, index: number) => Key,
    render: (this: void, item: Item, index: number, key: Key) => UIElement,
    usesIndex: boolean, scope: RuntimeScope, host: RowHost<View>, contexts: ReturnType<typeof captureContexts>): Failure | undefined {
    let rows = ownedMap<Key, MapRow<Item, View>>();
    let keys: OwnedArray<Key> | undefined;
    let orderPending = false;

    function orderRows() {
        orderPending = false;
        const views: View[] = [];
        for (const [, row] of rows) views.push(row.view()!);
        host.order(views);
    }

    function reorder() {
        if (orderPending) return;
        orderPending = true;
        scope.nextTick(() => {
            if (orderPending) orderRows();
        }, "Next tick / reorder keyed rows");
    }

    function readInputs() {
        const items = read() as OwnedReadonlyArray<Item>;
        let inputs = keys === undefined || keys.length !== items.length ? ownedMap<Key, MapInput<Item>>() : undefined;
        let changes: OwnedArray<MapInput<Item>> | undefined;
        for (let index = 0; index < items.length; index++) {
            const item = items[index];
            const key = keyBy(item, index);
            // The matching prefix is already known to have valid, unique keys.
            // Stage replacements until the entire selector has succeeded.
            if (inputs === undefined) {
                if (keys![index] === key) {
                    if (rows.get(key)!.committedInput.item !== item) {
                        (changes ??= ownedArray<MapInput<Item>>()).push({ item, index });
                    }
                    continue;
                }
                inputs = ownedMap<Key, MapInput<Item>>();
                for (let i = 0; i < index; i++) {
                    const prior = keys![i];
                    inputs.set(prior, rows.get(prior)!.committedInput);
                }
                if (changes !== undefined) for (const change of changes) inputs.set(keys![change.index], change);
            }
            const invalid = validateKey(key, inputs);
            if (invalid) return invalid;
            const previous = rows.get(key)?.committedInput;
            const unchanged = previous && previous.item === item && (!usesIndex || previous.index === index);
            inputs.set(key, unchanged ? previous : { item, index });
        }
        if (inputs === undefined && changes === undefined) return;
        return ok({ inputs, changes });
    }

    function reconcile(inputs: OwnedMap<Key, MapInput<Item>>): Failure | undefined {
        const next = ownedMap<Key, MapRow<Item, View>>();
        const nextKeys = ownedArray<Key>();
        const created = ownedArray<RuntimeScope>();
        for (const [key, input] of inputs) {
            let row = rows.get(key);
            if (!row) {
                const mounted = mountMapRow(key, input, render, scope, host, reorder, contexts);
                if (!mounted.ok) return rollbackRows(created, mounted);
                row = mounted.value;
                created.push(row.scope);
            }
            next.set(key, row);
            nextKeys.push(key);
        }

        let failure: Failure | undefined;
        for (const [key, row] of rows) {
            if (next.has(key)) continue;
            failure = releaseRow(row.scope, failure);
        }
        for (const [key, input] of inputs) {
            const row = next.get(key)!;
            row.committedInput = input;
            row.input.value = input;
        }
        rows = next;
        keys = nextKeys;
        orderRows();
        return failure;
    }

    const subscription = scope.watch(readInputs, update => {
        if (update === undefined || !update.ok) return update;
        const { inputs, changes } = update.value;
        if (inputs !== undefined) return reconcile(inputs);
        if (changes !== undefined) for (const change of changes) {
            const row = rows.get(keys![change.index])!;
            row.committedInput = change;
            row.input.value = change;
        }
    }, true);
    scope.onDispose(() => {
        keys = undefined;
        rows.clear();
    });
    return subscription.ok ? undefined : subscription;
}

/** @internal The TSX transform calls this for keyed maps over reactive sources. */
export function jsxMap<Item, Key extends ElementKey>(this: void, read: (this: void) => readonly Item[],
    keyBy: (this: void, item: Item, index: number) => Key,
    render: (this: void, item: Item, index: number, key: Key) => UIElement, usesIndex = false): Element<"keyedList"> {
    const contexts = captureContexts();
    return { kind: "keyedList", props: { mount: (scope, host) => mountMap(read, keyBy, render, usesIndex, scope, host, contexts) }, children: [] };
}

/** @internal For rows with owner-specific refs. Their bindings live on the original nodes.
 * Replacing the owner must remount the row, so no property needs a forwarding computed. */
export function mapOwnedRows<Item, Key extends ElementKey>(this: void, read: (this: void) => readonly Item[],
    keyBy: (this: void, item: Item) => Key, render: (this: void, item: Item) => UIElement): Element<"keyedList"> {
    const contexts = captureContexts();
    return {
        kind: "keyedList",
        props: {
            mount: (scope, host) => mountMap(read, keyBy, render, false, scope,
                { mount: host.mount, order: host.order, replaceOnly: true }, contexts),
        },
        children: [],
    };
}
