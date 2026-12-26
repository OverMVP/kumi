import type { KumiNode, MountedElementKind, NodeRect } from "../src/element-node";
import type { NativeHandle } from "../src/elements";
import { compileNodeSelector, type NodeQuery } from "../src/node-selectors";
import { ownedArray, type OwnedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Frame, FrameParent } from "./frames";
import { reveal } from "./native";
import { isCombatLocked } from "./frame-access";
import { protect } from "./protect";

type NodeVisitor = (this: void, node: LogicalNode) => boolean;
type NodeRegion = FrameParent & Partial<Pick<Frame, "IsVisible" | "IsShown" | "IsMouseOver" | "IsForbidden"
    | "GetRect" | "IsAnchoringSecret">> & {
    SetFocus?(this: object): void;
    HasFocus?(this: object): boolean;
    IsEnabled?(this: object): boolean;
};

interface Metadata {
    id?: string;
    part?: string;
    className?: string;
    data?: Readonly<Record<string, string>>;
    [attribute: `data-${string}`]: string | undefined;
}

export interface LogicalGroup {
    readonly scope: RuntimeScope;
    readonly parent?: LogicalNode;
    entries?: OwnedArray<LogicalGroup>;
}

export interface LogicalNode<Kind extends MountedElementKind = MountedElementKind> extends LogicalGroup {
    readonly kind: Kind;
    readonly region: NodeRegion;
    readonly metadata: Metadata;
    hitTarget?: Frame;
    view?: NativeViewNode<Kind>;
    snapshot?: OwnedReadonlyArray<NativeViewNode>;
    siblingIndex?: number;
}

function isNode(group: LogicalGroup): group is LogicalNode {
    return "kind" in group;
}

function logicalParent(group: LogicalGroup) {
    return isNode(group) ? group : group.parent;
}

function append(group: LogicalGroup, child: LogicalGroup) {
    if (group.entries === undefined) group.entries = ownedArray<LogicalGroup>();
    group.entries.push(child);
    const parent = logicalParent(group);
    if (parent !== undefined) parent.snapshot = undefined;
}

export function mountLogicalGroup(this: void, scope: RuntimeScope, group: LogicalGroup, attached = true): LogicalGroup {
    const parent = logicalParent(group);
    const branch: LogicalGroup = { scope, parent };
    if (attached) append(group, branch);
    if (scope !== group.scope) {
        scope.onDispose(() => clearLogicalGroup(branch));
    }
    return branch;
}

export function clearLogicalGroup(this: void, group: LogicalGroup) {
    group.entries = undefined;
    const parent = logicalParent(group);
    if (parent !== undefined) parent.snapshot = undefined;
}

export function orderLogicalRows(this: void, group: LogicalGroup, rows: readonly { logical: LogicalGroup }[]) {
    const entries = ownedArray<LogicalGroup>();
    for (const row of rows as OwnedReadonlyArray<{ logical: LogicalGroup }>) entries.push(row.logical);
    group.entries = entries;
    if (group.parent !== undefined) group.parent.snapshot = undefined;
}

function walk(group: LogicalGroup, visit: NodeVisitor, deep: boolean): boolean {
    if (group.entries === undefined || !group.scope.isActive()) return false;
    for (const entry of group.entries) {
        if (!isNode(entry)) {
            if (walk(entry, visit, deep)) return true;
        } else if (entry.scope.isActive() && (visit(entry) || (deep && walk(entry, visit, true)))) return true;
    }
    return false;
}

function readable(region: NodeRegion) {
    return typeof region.IsForbidden !== "function" || reveal(region.IsForbidden()) === false;
}

/** EditBox refs and logical nodes must agree on refusal, including a silent native refusal. */
export function focusRegion(region: NodeRegion): boolean {
    const focused = protect(() => {
        if (typeof region.SetFocus !== "function" || isCombatLocked() || !readable(region)) return false;
        if (region.IsEnabled !== undefined && reveal(region.IsEnabled()) !== true) return false;
        region.SetFocus();
        return region.HasFocus === undefined || reveal(region.HasFocus()) === true;
    });
    return focused.ok && focused.value;
}

class NativeViewNode<Kind extends MountedElementKind = MountedElementKind> implements KumiNode<Kind> {
    private dataSnapshot?: Readonly<Record<string, string>>;

    constructor(private mounted?: LogicalNode<Kind>) {}

    private current() {
        return this.mounted?.scope.isActive() === true ? this.mounted : undefined;
    }

    get kind() { return this.current()?.kind; }
    get parent(): NativeViewNode | undefined {
        const parent = this.current()?.parent;
        return parent === undefined ? undefined : expose(parent);
    }
    get native() { return this.current()?.region as NativeHandle<Kind> | undefined; }
    get id() { return reveal(this.current()?.metadata.id); }
    get part() { return reveal(this.current()?.metadata.part); }
    get className() { return reveal(this.current()?.metadata.className); }

    get data() {
        const state = this.current();
        if (state === undefined) return;
        if (this.dataSnapshot === undefined) {
            const data: Record<string, string> = {};
            for (const [name, raw] of Object.entries(reveal(state.metadata.data) ?? {})) {
                const value = reveal(raw);
                if (typeof value === "string") data[name] = value;
            }
            for (const [name, raw] of Object.entries(state.metadata)) {
                const value = reveal(raw);
                if (name.startsWith("data-") && typeof value === "string") data[name.slice(5)] = value;
            }
            this.dataSnapshot = data;
        }
        return this.dataSnapshot;
    }

    get children(): OwnedReadonlyArray<NativeViewNode> | undefined {
        const state = this.current();
        if (state === undefined) return;
        if (state.snapshot === undefined) {
            const result = ownedArray<NativeViewNode>();
            walk(state, node => {
                node.siblingIndex = result.length;
                result.push(expose(node));
                return false;
            }, false);
            state.snapshot = result;
        }
        return state.snapshot;
    }

    get firstChild(): NativeViewNode | undefined {
        const children = this.children;
        return children === undefined ? undefined : children[0];
    }
    get lastChild(): NativeViewNode | undefined {
        const children = this.children;
        return children === undefined ? undefined : children[children.length - 1];
    }
    get previousSibling(): NativeViewNode | undefined { return this.sibling(-1); }
    get nextSibling(): NativeViewNode | undefined { return this.sibling(1); }

    private sibling(offset: number): NativeViewNode | undefined {
        const state = this.current();
        const siblings = this.parent?.children;
        const index = state?.siblingIndex;
        if (siblings === undefined || index === undefined || siblings[index] !== this) return;
        return siblings[index + offset];
    }

    release() {
        this.mounted = undefined;
        this.dataSnapshot = undefined;
    }

    closest(selector: string): NodeQuery<KumiNode | undefined> | undefined {
        if (this.current() === undefined) return;
        const predicate = compileNodeSelector(selector);
        if (!predicate.ok) return predicate;
        for (let current: KumiNode | undefined = this; current !== undefined; current = current.parent) {
            if (predicate.value(current)) return ok(current);
        }
        return ok(undefined);
    }

    querySelector(selector: string): NodeQuery<KumiNode | undefined> | undefined {
        const state = this.current();
        if (state === undefined) return;
        const predicate = compileNodeSelector(selector);
        if (!predicate.ok) return predicate;
        let found: KumiNode | undefined;
        walk(state, entry => {
            const node = expose(entry);
            if (!predicate.value(node)) return false;
            found = node;
            return true;
        }, true);
        return ok(found);
    }

    querySelectorAll(selector: string): NodeQuery<readonly KumiNode[]> | undefined {
        const state = this.current();
        if (state === undefined) return;
        const predicate = compileNodeSelector(selector);
        if (!predicate.ok) return predicate;
        const matches: KumiNode[] = [];
        walk(state, entry => {
            const node = expose(entry);
            if (predicate.value(node)) matches.push(node);
            return false;
        }, true);
        return ok(matches);
    }

    contains(node: KumiNode) {
        if (this.current() === undefined) return;
        for (let current: KumiNode | undefined = node; current !== undefined; current = current.parent) {
            if (current === this) return true;
        }
        return false;
    }

    rect(): NodeRect | undefined {
        const region = this.current()?.region;
        if (region?.GetRect === undefined) return;
        const measured = protect(() => {
            if (!readable(region) || (region.IsAnchoringSecret !== undefined && reveal(region.IsAnchoringSecret()) !== false)) return;
            const [rawLeft, rawBottom, rawWidth, rawHeight] = region.GetRect!();
            const left = reveal(rawLeft), bottom = reveal(rawBottom), width = reveal(rawWidth), height = reveal(rawHeight);
            if (left === undefined || bottom === undefined || width === undefined || height === undefined
                || !Number.isFinite(left) || !Number.isFinite(bottom) || !Number.isFinite(width) || !Number.isFinite(height)) return;
            return { left, bottom, width, height };
        });
        return measured.ok ? measured.value : undefined;
    }

    isShown() {
        const region = this.current()?.region;
        if (region === undefined) return;
        const result = protect(() => {
            if (!readable(region)) return;
            return region.IsVisible === undefined ? reveal(region.IsShown?.()) : reveal(region.IsVisible());
        });
        return result.ok ? result.value : undefined;
    }

    focus() {
        const region = this.current()?.region;
        if (region === undefined) return;
        return this.isShown() === true && focusRegion(region);
    }

    mouseHit(): boolean | undefined {
        const state = this.current();
        return state === undefined ? false : hitViewNode(state);
    }
}

function hitSelf(node: LogicalNode): boolean | undefined {
    const target = node.hitTarget ?? node.region;
    const mouse = target.IsMouseOver;
    if (mouse === undefined) return false;
    if (!readable(target)) return;
    const visible = reveal(target.IsVisible?.());
    return visible === true ? reveal(mouse.call(target)) : visible;
}

export function hitViewNode(this: void, node: LogicalNode): boolean | undefined {
    if (!node.scope.isActive()) return false;
    const first = hitSelf(node);
    if (first === true) return true;
    let known = first === false;
    const hit = walk(node, child => {
        const result = hitSelf(child);
        if (result === undefined) known = false;
        return result === true;
    }, true);
    return hit ? true : known ? false : undefined;
}

function expose<Kind extends MountedElementKind>(node: LogicalNode<Kind>): NativeViewNode<Kind> {
    if (node.view !== undefined) return node.view;
    const view = new NativeViewNode(node);
    node.view = view;
    const cleanup = node.scope.onDispose(() => view.release());
    if (!cleanup.ok) view.release();
    return view;
}

const noMetadata: Metadata = {};

/**
 * Keep only what node queries read: id, part, class and data attributes. Holding the element's props would keep its
 * merged style, CSS variables and callbacks alive for the view's lifetime.
 */
function slimMetadata(props: Metadata): Metadata {
    let slim: Metadata | undefined;
    const { id, part, className, data } = props;
    if (id !== undefined || part !== undefined || className !== undefined || data !== undefined) slim = { id, part, className, data };
    for (const key of Object.keys(props)) {
        if (!key.startsWith("data-")) continue;
        if (slim === undefined) slim = {};
        slim[key as `data-${string}`] = props[key as `data-${string}`];
    }
    return slim ?? noMetadata;
}

export function mountViewNode<Kind extends MountedElementKind>(this: void, scope: RuntimeScope, group: LogicalGroup,
    kind: Kind, region: FrameParent, props: Metadata): LogicalNode<Kind> {
    const node: LogicalNode<Kind> = { scope, parent: logicalParent(group), kind, region, metadata: slimMetadata(props) };
    append(group, node);
    return node;
}

/** Clear an attached ref even if its callback disposes the view synchronously. */
export function attachViewRef<Value>(this: void, scope: RuntimeScope, ref: ((this: void, value?: Value) => void) | undefined,
    value: (this: void) => Value): Failure | undefined {
    if (ref === undefined) return;
    const cleanup = scope.onDispose(() => ref(undefined));
    if (!cleanup.ok) return cleanup;
    const exposed = scope.protect(() => ref(value()));
    if (!exposed.ok) return exposed;
}

export function finishViewNode<Kind extends MountedElementKind>(this: void, scope: RuntimeScope, node: LogicalNode<Kind>,
    ref?: (this: void, value?: KumiNode<Kind>) => void): Failure | undefined {
    if (ref !== undefined) return attachViewRef(scope, ref, () => expose(node));
}
