import type { KumiNode, MountedElementKind, NodeRect } from "../src/element-node";
import type { NativeHandle } from "../src/elements";
import { compileNodeSelector, type NodeQuery } from "../src/node-selectors";
import { ok, type Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Frame, FrameParent } from "./frames";
import { api, reveal } from "./native";
import { protect } from "./protect";

type NodeVisitor = (this: void, node: NativeViewNode) => boolean;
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
    readonly parent?: NativeViewNode;
    entries: (NativeViewNode | LogicalGroup)[];
}

interface MountedState<Kind extends MountedElementKind> {
    readonly scope: RuntimeScope;
    readonly parent?: NativeViewNode;
    readonly kind: Kind;
    readonly region: NodeRegion;
    readonly metadata: Metadata;
    readonly children: LogicalGroup;
    hitTarget?: Frame;
    data?: Readonly<Record<string, string>>;
}

function walk(group: LogicalGroup, visit: NodeVisitor, deep: boolean): boolean {
    for (const entry of group.entries) {
        if (!(entry instanceof NativeViewNode)) {
            if (walk(entry, visit, deep)) return true;
        } else if (entry.kind !== undefined && (visit(entry) || (deep && walk(entry.childGroup(), visit, true)))) return true;
    }
    return false;
}

function readable(region: NodeRegion) {
    return typeof region.IsForbidden !== "function" || reveal(region.IsForbidden()) === false;
}

export class NativeViewNode<Kind extends MountedElementKind = MountedElementKind> implements KumiNode<Kind> {
    private mounted?: MountedState<Kind>;

    constructor(scope: RuntimeScope, group: LogicalGroup, kind: Kind, region: FrameParent, metadata: Metadata) {
        this.mounted = { scope, parent: group.parent, kind, region, metadata, children: { parent: this as NativeViewNode, entries: [] } };
    }

    private current() {
        return this.mounted?.scope.isActive() === true ? this.mounted : undefined;
    }

    get kind() { return this.current()?.kind; }
    get parent(): NativeViewNode | undefined { return this.current()?.parent; }
    get native() { return this.current()?.region as NativeHandle<Kind> | undefined; }
    get id() { return reveal(this.current()?.metadata.id); }
    get part() { return reveal(this.current()?.metadata.part); }
    get className() { return reveal(this.current()?.metadata.className); }

    get data() {
        const state = this.current();
        if (state === undefined) return;
        if (state.data === undefined) {
            const data: Record<string, string> = {};
            for (const [name, raw] of Object.entries(reveal(state.metadata.data) ?? {})) {
                const value = reveal(raw);
                if (typeof value === "string") data[name] = value;
            }
            for (const [name, raw] of Object.entries(state.metadata)) {
                const value = reveal(raw);
                if (name.startsWith("data-") && typeof value === "string") data[name.slice(5)] = value;
            }
            state.data = data;
        }
        return state.data;
    }

    get children(): readonly NativeViewNode[] | undefined {
        const state = this.current();
        if (state === undefined) return;
        const result: NativeViewNode[] = [];
        walk(state.children, node => { result.push(node); return false; }, false);
        return result;
    }

    get firstChild() { return this.children?.[0]; }
    get lastChild() { const children = this.children; return children?.[children.length - 1]; }
    get previousSibling(): NativeViewNode | undefined { return this.sibling(-1); }
    get nextSibling(): NativeViewNode | undefined { return this.sibling(1); }

    private sibling(offset: number): NativeViewNode | undefined {
        const siblings = this.parent?.children;
        if (siblings === undefined) return;
        const index = siblings.indexOf(this as NativeViewNode);
        return index < 0 ? undefined : siblings[index + offset];
    }

    childGroup() { return this.mounted!.children; }
    setHitTarget(frame: Frame) { if (this.mounted !== undefined) this.mounted.hitTarget = frame; }
    release() { this.mounted = undefined; }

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
        walk(state.children, node => {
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
        walk(state.children, node => {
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
        if (region.SetFocus === undefined || reveal(api.InCombatLockdown()) !== false || this.isShown() !== true) return false;
        const focused = protect(() => {
            if (!readable(region) || (region.IsEnabled !== undefined && reveal(region.IsEnabled()) !== true)) return false;
            region.SetFocus!();
            return region.HasFocus === undefined || reveal(region.HasFocus()) === true;
        });
        return focused.ok && focused.value;
    }

    private hitSelf(): boolean | undefined {
        const state = this.current();
        if (state === undefined) return false;
        const target = state.hitTarget ?? state.region;
        const mouse = target.IsMouseOver;
        if (mouse === undefined) return false;
        if (!readable(target)) return;
        const visible = reveal(target.IsVisible?.());
        return visible === true ? reveal(mouse.call(target)) : visible;
    }

    mouseHit(): boolean | undefined {
        const state = this.current();
        if (state === undefined) return false;
        const first = this.hitSelf();
        if (first === true) return true;
        let known = first === false;
        const hit = walk(state.children, node => {
            const result = node.hitSelf();
            if (result === undefined) known = false;
            return result === true;
        }, true);
        return hit ? true : known ? false : undefined;
    }
}

export function mountViewNode<Kind extends MountedElementKind>(this: void, scope: RuntimeScope, group: LogicalGroup,
    kind: Kind, region: FrameParent, metadata: Metadata): NativeViewNode<Kind> {
    const node = new NativeViewNode(scope, group, kind, region, metadata);
    const entry = node as NativeViewNode;
    group.entries.push(entry);
    scope.onDispose(() => {
        const index = group.entries.indexOf(entry);
        if (index >= 0) group.entries.splice(index, 1);
        node.release();
    });
    return node;
}

export function finishViewNode<Kind extends MountedElementKind>(this: void, scope: RuntimeScope, node: NativeViewNode<Kind>,
    ref?: (this: void, value?: KumiNode<Kind>) => void): Failure | undefined {
    if (ref === undefined) return;
    const exposed = scope.protect(() => ref(node));
    if (!exposed.ok) return exposed;
    scope.onDispose(() => ref(undefined));
}
