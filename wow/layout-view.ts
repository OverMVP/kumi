import { hostFrames } from "../src/frame-scheduler";
import { devBuild } from "../src/dev-build";
import { devWork } from "../src/dev-work";
import type { Binding, Element, Lifetime } from "../src";
import { isBindingRef } from "../src/bindings";
import { relativeLength, resolveLayoutLength, type LayoutLength } from "../src/layout-length";
import { createLayoutSolver, isIntrinsicWidth, type FlexLayout, type FlexNode, type LayoutStyle, type LayoutRect, type LayoutSize } from "../src/flex-layout";
import { parseGridPlacement, parseGridTracks } from "../src/grid-tracks";
import { ownedWeakMap, type OwnedArray, type OwnedLuaArray, type OwnedReadonlyArray, type OwnedRecord, type OwnedSet } from "../src/owned-collections";
import { fail, ok, type Failure, type Result } from "../src/result";
import type { Job } from "../src/scheduler";
import { canAccessRegion } from "./frame-access";
import type { FontString, Frame, FrameParent } from "./frames";
import { api, isSecret, reveal } from "./native";
import { hookScript } from "./native-hooks";
import { physicalPixel, watchDisplayMetrics } from "./pixel";
import { protect } from "./protect";
import { createProtectedLayoutUpdate, type ProtectedLayoutUpdate } from "./protected-layout";

type Layout = Omit<Element<"frame">["props"], "ref"> & {
    fitRect?(this: void, rect: LayoutRect): LayoutRect;
};
type Geometry = Pick<FontString, "ClearAllPoints" | "SetPoint" | "SetSize" | "SetShown" | "IsShown" | "GetSize" | "IsForbidden" | "GetObjectType">
    & Partial<Pick<Frame, "IsProtected" | "CanChangeProtectedState" | "GetParent" | "IsAnchoringRestricted" | "GetDebugName">>
    & { IsRectValid?(this: Geometry): unknown; IsVisible?(this: Geometry): unknown };
type RectParent = { IsRectValid?(this: RectParent): unknown };
type Measure = NonNullable<FlexNode["measure"]>;
type Role = "region" | "anchor" | "ancestor";
type LayoutFailure = Failure & { readonly combat?: true };
type LayoutWrites = { count: number };

export interface NativeLayoutDiagnostics {
    enabled(this: void): boolean;
    committed(this: void, writes: number): void;
}

const layoutJob = { label: "Native layout", retain: true, startup: true };
const numberKeys = ["gap", "rowGap", "columnGap", "flexGrow", "flexShrink", "order", "aspectRatio"] as const;
const lengthKeys = ["width", "height", "flexBasis"] as const;
const limitKeys = ["minWidth", "minHeight", "maxWidth", "maxHeight"] as const;
const insetKeys = ["top", "right", "bottom", "left"] as const;
const edgeKeys = ["padding", "margin"] as const;
const trackKeys = ["gridTemplateColumns", "gridTemplateRows", "gridAutoRows"] as const;
const placementKeys = ["gridColumn", "gridRow"] as const;
const alignment = ["flex-start", "center", "flex-end", "stretch"] as const;
const distribution = ["flex-start", "center", "flex-end", "start", "end", "space-between", "space-around", "space-evenly", "stretch"] as const;
const enums = {
    flexDirection: ["row", "column", "row-reverse", "column-reverse"],
    flexWrap: ["nowrap", "wrap"],
    position: ["static", "relative", "absolute"],
    justifyContent: distribution,
    alignContent: distribution,
    justifySelf: ["auto", "start", "center", "end", "stretch"],
    alignItems: ["start", "end", ...alignment],
    justifyItems: ["start", "center", "end", "stretch"],
    alignSelf: ["auto", "start", "end", ...alignment],
} as const;
const layoutEnums = Object.entries(enums);
const missingLayoutValue = ok(undefined);
const empty: LayoutSize = { width: 0, height: 0 };
// The client gives a region with a zero side no rect, and its anchored children none either (a browser still paints
// an empty box's overflow). Laid-out boxes keep a sliver instead (2026-11-21, owner's /ku probe dumps).
const sliver = 0.01;
const repairJob = { label: "Native layout anchors", retain: true };
// Frames a stale anchor is waited on: the page body around it gets its rect within a few frames.
export const nativeAnchorRepairFrames = 20;
const relativeRoots = ownedWeakMap<Geometry, true>();

export function markRelativeLayout(this: void, frame: Frame, scope: Lifetime): Result<void> {
    const cleanup = scope.onDispose(() => { relativeRoots.delete(frame); });
    if (cleanup.ok) relativeRoots.set(frame, true);
    return cleanup.ok ? ok(undefined) : cleanup;
}

export function isNativeRelativeRoot(this: void, frame: Frame): boolean {
    return relativeRoots.has(frame);
}

function insideRelativeLayout(region: Geometry): boolean {
    let current: Geometry | undefined = region;
    while (current !== undefined && canAccessRegion(current)) {
        if (relativeRoots.has(current)) return true;
        current = reveal(current.GetParent?.()) as Geometry | undefined;
    }
    return false;
}

export function readLayoutValue<T>(this: void, binding: Binding<T> | undefined): Result<T | undefined> {
    if (isSecret(binding)) return fail("Layout properties require readable values");
    if (binding === undefined) return missingLayoutValue;
    if (binding === null) return fail("Invalid layout binding");
    if (!isBindingRef(binding)) return ok(binding as T);
    const value = binding.value;
    if (isSecret(value)) return fail("Layout properties require readable values");
    if (typeof value === "object" && value !== null && "ok" in value) {
        const state = value as Result<T>;
        if (state.ok && isSecret(state.value)) return fail("Layout properties require readable values");
        return state;
    }
    return ok(value as T);
}

function validNumber(value: unknown, signed = false): value is number {
    return !isSecret(value) && typeof value === "number" && Number.isFinite(value) && (signed || value >= 0);
}

function insets(value: unknown, signed: boolean): boolean {
    if (validNumber(value, signed)) return true;
    if (isSecret(value) || !Array.isArray(value)) return false;
    const amounts = value as OwnedLuaArray<unknown>;
    const length = amounts.length;
    if (length < 2 || length > 4) return false;
    for (let index = 0; index < length; index++) {
        if (!validNumber(amounts[index], signed)) return false;
    }
    return true;
}

function resolveLayout(props: Layout): Result<LayoutStyle> {
    const { style } = props;
    let display = style?.display;
    if (style?.layoutDisplay !== undefined) {
        const flow = readLayoutValue(style.layoutDisplay);
        if (!flow.ok) return flow;
        display = flow.value;
    }
    const result: LayoutStyle = { display: display === "none" ? undefined : display };
    for (const key of numberKeys) {
        const next = readLayoutValue(style?.[key]);
        if (!next.ok) return next;
        if (next.value === undefined) continue;
        if (!validNumber(next.value, key === "order") || key === "order" && !Number.isInteger(next.value)
            || key === "aspectRatio" && next.value === 0) return fail("Invalid layout " + key);
        result[key] = next.value;
    }
    for (const key of lengthKeys) {
        const size = readLayoutValue(key === "flexBasis" ? style?.flexBasis : props[key] ?? style?.[key]);
        if (!size.ok) return size;
        if (size.value === undefined) continue;
        if (size.value !== "auto" && !validNumber(size.value)
            && !(key === "width" && isIntrinsicWidth(size.value)) && relativeLength(size.value) === undefined) {
            return fail("Invalid layout " + key);
        }
        if (key === "width") result.width = size.value;
        else if (!isIntrinsicWidth(size.value)) result[key] = size.value;
    }
    for (const key of limitKeys) {
        const limit = readLayoutValue(style?.[key]);
        if (!limit.ok) return limit;
        if (limit.value === undefined) continue;
        if (!validNumber(limit.value) && relativeLength(limit.value) === undefined) return fail("Invalid layout " + key);
        result[key] = limit.value;
    }
    for (const key of insetKeys) {
        const inset = readLayoutValue(style?.[key]);
        if (!inset.ok) return inset;
        if (inset.value === undefined) continue;
        if (!validNumber(inset.value, true) && relativeLength(inset.value, true) === undefined) return fail("Invalid layout " + key);
        result[key] = inset.value;
    }
    for (const key of edgeKeys) {
        const next = readLayoutValue(style?.[key]);
        if (!next.ok) return next;
        if (next.value === undefined) continue;
        if (!insets(next.value, key === "margin")) return fail("Invalid layout " + key);
        result[key] = next.value;
    }
    for (const [key, choices] of layoutEnums) {
        const next = readLayoutValue(style?.[key as keyof typeof enums]);
        if (!next.ok) return next;
        if (next.value === undefined) continue;
        if (!(choices as readonly string[] as OwnedReadonlyArray<string>).includes(next.value)) return fail("Invalid layout " + key);
        (result as Record<string, unknown>)[key] = next.value;
    }
    if (style?.gridTemplateAreas !== undefined) {
        const areas = readLayoutValue(style.gridTemplateAreas);
        if (!areas.ok) return areas;
        result.gridTemplateAreas = areas.value;
    }
    if (style?.gridArea !== undefined) {
        const area = readLayoutValue(style.gridArea);
        if (!area.ok) return area;
        result.gridArea = area.value;
    }
    for (const key of trackKeys) {
        const value = readLayoutValue(style?.[key]);
        if (!value.ok) return value;
        if (value.value === undefined) continue;
        const plan = key === "gridTemplateColumns" ? style?.gridTemplateColumnsPlan
            : key === "gridTemplateRows" ? style?.gridTemplateRowsPlan : style?.gridAutoRowsPlan;
        const tracks = plan !== undefined && plan.source === value.value ? plan.tracks
            : typeof value.value === "string" ? parseGridTracks(value.value, key === "gridTemplateColumns") : undefined;
        if (tracks === undefined) return fail("Invalid " + key);
        result[key] = tracks;
    }
    for (const key of placementKeys) {
        const place = readLayoutValue(style?.[key]);
        if (!place.ok) return place;
        if (place.value === undefined) continue;
        const parsed = typeof place.value === "string" ? parseGridPlacement(place.value) : undefined;
        if (parsed === undefined) return fail("Invalid " + key);
        result[key] = parsed.span;
        if (key === "gridColumn") result.gridColumnStart = parsed.start;
        else result.gridRowStart = parsed.start;
    }
    return ok(result);
}

function sameLayoutValue(previous: unknown, current: unknown): boolean {
    if (previous === current) return true;
    if (Array.isArray(previous) && Array.isArray(current)) {
        const before = previous as OwnedLuaArray<unknown>;
        const after = current as OwnedLuaArray<unknown>;
        const length = before.length;
        if (length !== after.length) return false;
        for (let index = 0; index < length; index++) {
            if (!sameLayoutValue(before[index], after[index])) return false;
        }
        return true;
    }
    if (typeof previous !== "object" || previous === null || typeof current !== "object" || current === null) return false;
    const fields = Object.entries(previous);
    const next = current as Record<string, unknown>;
    return fields.length === Object.keys(next).length && fields.every(([key, value]) => sameLayoutValue(value, next[key]));
}

function layoutFailure(region: Geometry, kind: string, role: Role, reason: string, combat?: true): LayoutFailure {
    const name = protect(() => readableString(region.GetDebugName?.()));
    const description = name.ok && name.value !== undefined && name.value !== "" ? `${kind} ${name.value}` : kind;
    return { ok: false, reason: `${reason} (layout ${role}: ${description})`, combat };
}

function acceptRegion(region: Geometry, role: Role = "region", placement?: "absolute"): Result<void> {
    if (!canAccessRegion(region)) return fail("Layout region is inaccessible");
    const kind = reveal(region.GetObjectType());
    if (kind === undefined) return fail("Layout region is unreadable");
    if (kind !== "FontString" && kind !== "Texture" && typeof region.IsProtected !== "function") {
        return layoutFailure(region, kind, role, "Layout requires readable frame protection. Use an explicit anchor.");
    }
    // Protection propagates up to parents and anchor targets, never down to children. Layout only inspects
    // an ancestor and writes no geometry to it, so its protection (UIParent is explicitly protected) is irrelevant.
    if (role === "ancestor") return ok(undefined);
    if (typeof region.IsProtected === "function") {
        const [state, explicit] = region.IsProtected();
        const protectedState = reveal(state);
        const explicitState = reveal(explicit);
        if (role === "anchor" && placement === "absolute" && protectedState === true && explicitState === true) {
            // Absolute placement changes the child only. A protected parent can be its anchor outside combat.
            if (reveal(api.InCombatLockdown()) !== false) {
                return layoutFailure(region, kind, role, "Absolute layout is waiting for its protected anchor to leave combat.", true);
            }
            return ok(undefined);
        }
        const inherited = protectedState === true && explicitState === false;
        const unsafe = "Layout requires unprotected frames. Use an explicit anchor for protected frames.";
        if (explicitState === true || protectedState !== false && !inherited) return layoutFailure(region, kind, role, unsafe);
        const restricted = region.IsAnchoringRestricted?.();
        if ((region.IsAnchoringRestricted !== undefined || inherited) && reveal(restricted) !== false) {
            const relative = protectedState === false && reveal(restricted) === true && insideRelativeLayout(region);
            if (!relative) return layoutFailure(region, kind, role, "Layout requires a readable and unrestricted anchor.");
        }
        if (inherited) {
            if (reveal(api.InCombatLockdown()) !== false) {
                return layoutFailure(region, kind, role, "Layout is waiting for inherited protection to clear after combat.", true);
            }
            if (reveal(region.CanChangeProtectedState?.()) !== true) return layoutFailure(region, kind, role, unsafe);
        }
    }
    return ok(undefined);
}

function acceptParent(parent: FrameParent, initialRole: Role = "anchor", placement?: "absolute"): Result<Frame> {
    let current = reveal(parent) as Frame | undefined;
    if (current === undefined) return fail("Layout requires a readable native parent");
    const initial = current;
    const visited = new Set<Frame>();
    while (current !== undefined) {
        if (visited.has(current) || typeof current.IsProtected !== "function") return fail("Layout requires readable parent protection");
        const accessible = acceptRegion(current, current === initial ? initialRole : "ancestor", placement);
        if (!accessible.ok) return accessible;
        visited.add(current);
        const owner = current.GetParent();
        if (isSecret(owner)) return fail("Layout requires readable parent protection");
        current = owner as Frame | undefined;
    }
    return ok(initial);
}

export function validateLayoutParent(this: void, region: Geometry, parent: FrameParent, placement?: "absolute"): Result<Frame> {
    const safe = acceptRegion(region);
    return safe.ok ? acceptParent(parent, "anchor", placement) : safe;
}

function readSize(region: Geometry): LayoutSize {
    if (reveal(region.IsAnchoringRestricted?.()) === true && insideRelativeLayout(region)) return empty;
    const [width, height] = region.GetSize();
    return { width: validNumber(width) ? width : 0, height: validNumber(height) ? height : 0 };
}

export function layoutSizeParent(this: void, parent: FrameParent): Frame | undefined {
    const allowed = protect(() => {
        const frame = reveal(parent) as Frame | undefined;
        if (!canAccessRegion(frame)) return;
        const restricted = frame.IsAnchoringRestricted;
        if (isSecret(restricted) || restricted !== undefined && reveal(frame.IsAnchoringRestricted?.()) !== false) return;
        return frame;
    });
    if (allowed.ok) return allowed.value;
}

/** Use only readable geometry as the containing box for a percentage. */
export function readLayoutParentSize(this: void, parent: FrameParent): Partial<LayoutSize> | undefined {
    const frame = layoutSizeParent(parent);
    if (frame === undefined) return;
    const read = protect(() => {
        const [width, height] = frame.GetSize();
        return { width: validNumber(width) ? width : undefined, height: validNumber(height) ? height : undefined };
    });
    if (read.ok) return read.value;
}

function usesPercentageSize(style: LayoutStyle): boolean {
    return relativeLength(style.width) !== undefined || relativeLength(style.height) !== undefined
        || limitKeys.some(key => relativeLength(style[key]) !== undefined);
}

export function insetLayoutSize(this: void, extent: number | undefined, start: LayoutLength | undefined, end: LayoutLength | undefined): number | undefined {
    if (extent === undefined) return;
    const a = resolveLayoutLength(start, extent, true);
    const b = resolveLayoutLength(end, extent, true);
    if (a !== undefined && b !== undefined && Number.isFinite(a) && Number.isFinite(b)) {
        return Math.max(0, extent - a - b);
    }
}

type Flow = NativeLayoutItem | { rows: readonly NativeLayoutItem[] };

export interface NativeLayoutGroup {
    readonly owner?: NativeLayoutItem;
    readonly enqueue: (this: void, container?: NativeLayoutItem) => void;
    readonly children: OwnedArray<Flow>;
    readonly visibility: OwnedSet<NativeLayoutItem>;
    readonly textMeasure: (this: void, text: FontString, source?: (this: void) => string | undefined, nowrap?: boolean, maxLines?: number) => Measure;
}
export type StageInitialLayout = (this: void, job: Job) => boolean;

export class NativeLayoutItem {
    readonly group: NativeLayoutGroup;
    readonly container?: NativeLayoutItem;
    private box?: LayoutRect;
    private style?: LayoutStyle;
    private shown = true;
    private visual = true;
    private lastRect?: LayoutRect;
    private fitRect?: Layout["fitRect"];
    private repairOnShow = false;
    private naturalSize?: LayoutSize;
    private leafSnapshot?: Snapshot;

    constructor(readonly region: Geometry, readonly parent: FrameParent, readonly inFlow: boolean,
        readonly fullWidth: boolean, readonly isContainer: boolean, group: NativeLayoutGroup, private readonly measure?: Measure,
        private readonly minContentWidth?: FlexNode["minContentWidth"], private readonly afterWidth?: (this: void, width: number) => void) {
        this.container = group.owner;
        this.group = { ...group as OwnedRecord<NativeLayoutGroup>, owner: this, children: [] as Flow[] as OwnedArray<Flow> };
    }

    bind(props: Layout, scope: Lifetime): Result<void> {
        this.fitRect = props.fitRect;
        const sub = scope.watchEffect(() => {
            const next = resolveLayout(props);
            if (!next.ok) return next;
            const shown = props.style?.display === "none" ? ok(false) : props.style?.transitions?.visibility
                ? ok(this.shown) : readLayoutValue(props.shown);
            if (!shown.ok) return shown;
            const visible = shown.value !== false;
            const changed = this.style === undefined || !sameLayoutValue(this.style, next.value);
            if (visible === this.shown && !changed) return;
            const visibilityChanged = visible !== this.shown;
            this.style = next.value;
            if (changed) this.leafSnapshot = undefined;
            this.shown = visible;
            if (visibilityChanged && (!visible || !this.inFlow && !changed)) this.updateVisibility();
            if (changed || this.inFlow) this.group.enqueue(this.container);
        });
        if (!sub.ok) return sub;
        this.region.SetShown(false);
        return ok(undefined);
    }

    visibility(shown: boolean, collapse = false): void {
        if (collapse && this.shown !== shown) {
            this.shown = shown;
            if (this.inFlow) this.group.enqueue(this.container);
        }
        this.visual = shown;
        this.updateVisibility();
    }

    retire(): void {
        // A keyed list can still reference the row until it publishes its new order.
        this.shown = false;
        this.box = undefined;
        this.group.visibility.delete(this);
        if (acceptRegion(this.region).ok) this.region.SetShown(false);
    }

    private updateVisibility() {
        if (this.lastRect === undefined) return;
        if (acceptRegion(this.region).ok) this.commitVisibility();
        else {
            this.group.visibility.add(this);
            this.group.enqueue();
        }
    }

    commitVisibility(writes?: LayoutWrites): void {
        this.region.SetShown(this.shown && this.visual);
        if (writes !== undefined) writes.count++;
        this.group.visibility.delete(this);
    }

    // A definite border box insulates the parent from intrinsic changes below it. Remember
    // the actual allocation (including shrink/grow) and the unsnapped origin, never a solver slot.
    rememberBox(point: LayoutRect): void {
        this.box = this.inFlow && this.isContainer && typeof this.style?.width === "number"
            && typeof this.style?.height === "number" ? point : undefined;
    }

    localBox(): LayoutRect | undefined {
        if (this.box === undefined) return;
        let current: NativeLayoutItem | undefined = this;
        while (current !== undefined) {
            if (!current.shown) return;
            current = current.container;
        }
        return this.box;
    }

    snapshot(): Snapshot {
        if (this.leafSnapshot !== undefined) return this.leafSnapshot;
        const entries = this.isContainer ? this.visibleChildren() : undefined;
        const snapshot: Snapshot = {
            item: this,
            entries,
            node: {
                style: this.style ?? {},
                fullWidth: this.fullWidth,
                children: entries === undefined ? undefined : entries.map(({ node }) => node),
                measure: this.isContainer ? undefined : this.measure ?? (() => this.naturalSize ??= readSize(this.region)),
                minContentWidth: this.minContentWidth,
            },
        };
        if (!this.isContainer) this.leafSnapshot = snapshot;
        return snapshot;
    }

    private visibleChildren(): OwnedArray<Snapshot> {
        const entries = [] as Snapshot[] as OwnedArray<Snapshot>;
        for (const child of this.group.children) {
            if (child instanceof NativeLayoutItem) {
                if (child.shown) entries.push(child.snapshot());
                continue;
            }
            for (const item of child.rows as OwnedReadonlyArray<NativeLayoutItem>) {
                if (item.shown) entries.push(item.snapshot());
            }
        }
        return entries;
    }

    /** Place the region and flag a moved or newly visible stale anchor for repair. */
    commit(rect: LayoutRect, writes?: LayoutWrites): boolean {
        if (this.fitRect !== undefined) rect = this.fitRect(rect);
        const previous = this.lastRect;
        const { region, parent } = this;
        let moved = false;
        if (this.inFlow && (previous === undefined || previous.x !== rect.x || previous.y !== rect.y)) {
            if (previous === undefined) region.ClearAllPoints();
            region.SetPoint("TOPLEFT", parent, "TOPLEFT", rect.x, -rect.y);
            if (writes !== undefined) writes.count += previous === undefined ? 2 : 1;
            moved = true;
        }
        if (previous === undefined || previous.width !== rect.width || previous.height !== rect.height) {
            region.SetSize(Math.max(sliver, rect.width), Math.max(sliver, rect.height));
            if (writes !== undefined) writes.count++;
            moved = true;
        }
        if (previous === undefined || previous.width !== rect.width) this.afterWidth?.(rect.width);
        this.lastRect = rect;
        if (previous === undefined || reveal(region.IsShown()) !== (this.shown && this.visual)) {
            this.commitVisibility(writes);
        }
        if (this.repairOnShow && reveal(region.IsVisible?.()) === true) {
            this.repairOnShow = false;
            moved = true;
        }
        return moved && this.inFlow;
    }

    /**
     * The client can leave a shown region without a rect when its anchor was set while the parent had none yet (a page
     * body still being placed), and does not resolve it again on its own: the first section of a settings page stays
     * invisible and leaves a gap above the rest (2026-11-21; 2026-11-22 owner's /ku probe dumps - the probe sets the same
     * anchor again and the section appears). Wait for the parent's rect while visible, or resume on show if hidden.
     */
    repairAnchor(): "done" | "wait" | "hidden" {
        const last = this.lastRect;
        const { region } = this;
        if (last === undefined) return "done";
        if (reveal(region.IsAnchoringRestricted?.()) === true) return "done";
        if (reveal(region.IsRectValid?.()) !== false) return "done";
        const visible = reveal(region.IsVisible?.());
        if (visible !== true) {
            this.repairOnShow = visible === false;
            return this.repairOnShow ? "hidden" : "done";
        }
        const parent = reveal(this.parent) as RectParent | undefined;
        if (parent === undefined) return "done";
        if (reveal(parent.IsRectValid?.()) !== true) return "wait";
        if (!acceptRegion(region).ok) return "done";
        region.ClearAllPoints();
        region.SetPoint("TOPLEFT", this.parent, "TOPLEFT", last.x, -last.y);
        return "done";
    }
}

interface Snapshot {
    item: NativeLayoutItem;
    node: FlexNode;
    entries?: OwnedArray<Snapshot>;
}

function validateTree(tree: Snapshot): Result<void> {
    const own = acceptRegion(tree.item.region);
    if (!own.ok) return own;
    if (tree.item.inFlow) {
        const anchor = reveal(tree.item.parent) as Frame | undefined;
        if (anchor === undefined) return fail("Layout requires a readable native parent");
        const accepted = acceptRegion(anchor, "anchor");
        if (!accepted.ok) return accepted;
    }
    for (const child of tree.entries ?? []) {
        const nested = validateTree(child);
        if (!nested.ok) return nested;
    }
    return ok(undefined);
}

function snappedRect(rect: LayoutRect, point: LayoutRect, pixel: number): LayoutRect {
    const snap = (edge: number) => Math.floor(edge / pixel + 0.5) * pixel;
    const x = point.x + rect.x;
    const y = point.y + rect.y;
    const left = snap(x);
    const top = snap(y);
    return {
        x: left - snap(point.x), y: top - snap(point.y),
        width: snap(x + rect.width) - left, height: snap(y + rect.height) - top,
    };
}

function finiteLayout(result: FlexLayout): boolean {
    const { x, y, width, height } = result.rect;
    return Number.isFinite(x) && Number.isFinite(y) && validNumber(width) && validNumber(height)
        && (result.children as OwnedReadonlyArray<FlexLayout>).every(child => finiteLayout(child));
}

function commitTree(tree: Snapshot, result: FlexLayout, origin: LayoutRect, pixel: number,
    moved: OwnedArray<NativeLayoutItem>, writes?: LayoutWrites): void {
    const rect = result.rect;
    if (tree.item.commit(snappedRect(rect, origin, pixel), writes)) moved.push(tree.item);
    const entries = tree.entries;
    if (entries === undefined) return;
    const point = { ...rect as OwnedRecord<LayoutRect>, x: origin.x + rect.x, y: origin.y + rect.y };
    tree.item.rememberBox(point);
    commitChildren(entries, result, point, pixel, moved, writes);
}

function commitChildren(entries: OwnedReadonlyArray<Snapshot>, result: FlexLayout, point: LayoutRect, pixel: number,
    moved: OwnedArray<NativeLayoutItem>, writes?: LayoutWrites): void {
    const children = result.children as OwnedReadonlyArray<FlexLayout>;
    for (let index = 0; index < entries.length; index++) commitTree(entries[index], children[index], point, pixel, moved, writes);
}

function readableString(value: unknown): string | undefined {
    const plain = reveal(value);
    return typeof plain === "string" ? plain : undefined;
}

function createTextMeasurer(root: Frame, retry: (this: void) => void, pixel: (this: void) => number): NativeLayoutGroup["textMeasure"] {
    let scratch: FontString | undefined;
    return (text, source, nowrap, maxLines) => {
        let lastText: string | undefined;
        let lastPath: string | undefined;
        let lastSize: number | undefined;
        let lastFlags: string | undefined;
        let lastSpacing: number | undefined;
        let lastWrap = false;
        let lastWidth: number | undefined;
        let natural: LayoutSize | undefined;
        let snapped: LayoutSize | undefined;
        let measuredPixel: number | undefined;
        let wrapped: LayoutSize | undefined;
        let fallback = empty;
        let retried = false;

        function measure(width: number | undefined): LayoutSize | undefined {
            if (lastText === undefined || lastPath === undefined || lastSize === undefined || lastSize <= 0) return;
            scratch ??= root.CreateFontString();
            const measurement = scratch;
            measurement.SetShown(false);
            measurement.SetFont(lastPath, lastSize, lastFlags);
            measurement.SetSpacing(lastSpacing ?? 0);
            measurement.SetMaxLines?.(nowrap ? 1 : maxLines ?? 0);
            measurement.SetWordWrap(lastWrap);
            measurement.SetWidth(0);
            measurement.SetText(lastText);
            const naturalWidth = measurement.GetStringWidth();
            if (width !== undefined && width > 0) measurement.SetWidth(width);
            const height = measurement.GetStringHeight();
            const measuredWidth = validNumber(naturalWidth) && naturalWidth > 0 ? naturalWidth
                : lastWrap ? undefined : reveal(text.GetUnboundedStringWidthForText?.(lastText));
            if (validNumber(measuredWidth) && measuredWidth > 0 && validNumber(height) && height > 0) {
                return { width: measuredWidth, height };
            }
        }

        return width => {
            const content = source === undefined ? readableString(text.GetText()) : source();
            const [rawPath, rawSize, rawFlags] = text.GetFont();
            const path = readableString(rawPath), flags = readableString(rawFlags);
            const size = reveal(rawSize), spacing = reveal(text.GetSpacing());
            const wrap = nowrap !== true && reveal(text.CanWordWrap()) === true;
            if (content !== lastText || path !== lastPath || size !== lastSize || flags !== lastFlags
                || spacing !== lastSpacing || wrap !== lastWrap) {
                lastText = content;
                lastPath = path;
                lastSize = validNumber(size) ? size : undefined;
                lastFlags = flags;
                lastSpacing = validNumber(spacing, true) ? spacing : undefined;
                lastWrap = wrap;
                natural = undefined;
                snapped = undefined;
                wrapped = undefined;
                retried = false;
            }
            if (content === "" || content === undefined) return empty;
            if (width === undefined || !wrap) {
                natural ??= measure(undefined);
                if (natural !== undefined) {
                    if (wrap) return fallback = natural;
                    // The native box snaps both edges independently. Reserve enough pixels for the full label.
                    const unit = pixel();
                    if (snapped === undefined || unit !== measuredPixel) {
                        measuredPixel = unit;
                        const live = reveal(text.GetUnboundedStringWidthForText?.(content));
                        const width = validNumber(live) ? Math.max(live, natural.width) : natural.width;
                        snapped = { width: (Math.ceil(width / unit) + 1) * unit, height: natural.height };
                    }
                    return fallback = snapped;
                }
            } else {
                if (lastWidth !== width) {
                    lastWidth = width;
                    wrapped = undefined;
                }
                wrapped ??= measure(width);
                if (wrapped !== undefined) return fallback = wrapped;
            }
            if (!retried) {
                retried = true;
                retry();
            }
            return fallback;
        };
    };
}

export function isAbsoluteFill(this: void, props: Layout): boolean {
    const { style } = props;
    return props.anchor === undefined && style?.position === "absolute"
        && style.top === 0 && style.right === 0 && style.bottom === 0 && style.left === 0 && style.autoMargin === undefined
        && props.width === undefined && style.width === undefined && props.height === undefined && style.height === undefined;
}

export function mountLayoutRoot(this: void, frame: Frame, parent: FrameParent, props: Layout, scope: Lifetime,
    diagnostics?: NativeLayoutDiagnostics, stageInitial?: StageInitialLayout, measure?: Measure, label?: string): Result<NativeLayoutItem> {
    // A root made for a module view names it in its job, so a trace can tell which view a layout pass belongs to.
    const job = label === undefined ? layoutJob : { label: layoutJob.label + " " + label, retain: true, startup: true };
    // The root keeps its own anchors. A zero-inset absolute root gets both axes from its containing block.
    const supported = acceptParent(parent, "ancestor");
    if (!supported.ok) return supported;
    const safe = acceptRegion(frame);
    if (!safe.ok) return safe;
    const owner = supported.value;
    const frames = hostFrames(scope);
    const key = {};
    const fillsParent = isAbsoluteFill(props);
    const readWidth = fillsParent || props.fullWidth === true;
    if (props.nativeRelativeLayout === true && readWidth) return fail("Native relative layout requires a root with its own dimensions");
    const measured = readWidth ? readSize(owner) : empty;
    let availableWidth = readWidth ? measured.width : undefined;
    let availableHeight = fillsParent ? measured.height : undefined;
    let tracksContainingSize = false;
    const canStretch = props.anchor === undefined && props.style?.autoMargin === undefined;
    let scale = reveal(frame.GetEffectiveScale());
    let committing = false;
    let waiting = false;
    let deferred: ProtectedLayoutUpdate | undefined;
    let lastFailure: string | undefined;
    let root: NativeLayoutItem;
    const visibility = new Set<NativeLayoutItem>() as OwnedSet<NativeLayoutItem>;
    const initial = stageInitial === undefined ? undefined : () => scope.isActive() ? layout(true) : undefined;
    let dirty: NativeLayoutItem | undefined;
    let full = true;
    const enqueue = (container?: NativeLayoutItem) => {
        if (!scope.isActive() || waiting) return;
        if (!full) {
            let boundary = container;
            while (boundary !== undefined && boundary.localBox() === undefined) boundary = boundary.container;
            if (boundary === undefined || dirty !== undefined && dirty !== boundary) full = true;
            else dirty = boundary;
        }
        if (initial !== undefined && stageInitial?.(initial) === true) return;
        frames.queue(key, layout, job);
    };
    // Only the regions the last layout moved are checked, parents first, for a few frames at most; a region drops out
    // as soon as it has a rect or has been anchored again (A279 walked the whole tree for up to 120 frames).
    const repairKey = {};
    let pending = [] as NativeLayoutItem[] as OwnedArray<NativeLayoutItem>;
    let repairs = 0;
    let observingShow = false;
    let hiddenAnchors = false;
    function resumeRepairs(this: void) {
        if (hiddenAnchors) enqueue();
    }
    function repair(this: void) {
        const attempt = protect(() => {
            const waiting = [] as NativeLayoutItem[] as OwnedArray<NativeLayoutItem>;
            for (const item of pending) {
                const state = item.repairAnchor();
                if (state === "wait") waiting.push(item);
                if (state === "hidden") {
                    hiddenAnchors = true;
                    if (!observingShow) {
                        const shown = hookScript(frame, "OnShow", resumeRepairs, scope);
                        if (!shown.ok) return shown;
                        observingShow = true;
                    }
                }
            }
            return ok(waiting);
        });
        pending = attempt.ok && attempt.value.ok ? attempt.value.value : [] as NativeLayoutItem[] as OwnedArray<NativeLayoutItem>;
        if (pending.length > 0 && scope.isActive() && ++repairs < nativeAnchorRepairFrames) frames.queue(repairKey, repair, repairJob);
        else pending = [] as NativeLayoutItem[] as OwnedArray<NativeLayoutItem>;
    }
    let pixel = 1;
    const solveLayout = createLayoutSolver();
    let solveBranch: ReturnType<typeof createLayoutSolver> | undefined;
    const textMeasure = createTextMeasurer(frame, () => scope.nextTick(enqueue, "Next tick / remeasure text"), () => pixel);

    function layout(this: void, initial?: true) {
        const attempt = protect(() => {
            const live = acceptParent(owner, "ancestor");
            if (!live.ok) return live;
            const nextPixel = physicalPixel(frame);
            const candidate = !full && nextPixel === pixel && !hiddenAnchors && lastFailure === undefined ? dirty : undefined;
            dirty = undefined;
            full = false;
            const box = candidate?.localBox();
            const local = candidate !== undefined && box !== undefined;
            if (local) {
                const ancestors = acceptParent(candidate.parent, "ancestor");
                if (!ancestors.ok) return ancestors;
            }
            const tree = local ? candidate.snapshot() : root.snapshot();
            const allowed = validateTree(tree);
            if (!allowed.ok) return allowed;
            for (const item of visibility) {
                const safe = acceptRegion(item.region);
                if (!safe.ok) return safe;
            }
            pixel = nextPixel;
            const style = tree.node.style;
            const absolute = canStretch && style.position === "absolute";
            const stretchWidth = absolute && (style.width === undefined || style.width === "auto") && style.left !== undefined && style.right !== undefined;
            const stretchHeight = absolute && (style.height === undefined || style.height === "auto") && style.top !== undefined && style.bottom !== undefined;
            if (!local) tracksContainingSize = usesPercentageSize(style) || (stretchWidth || stretchHeight) && !fillsParent;
            const containing = !local && tracksContainingSize ? readLayoutParentSize(owner) : undefined;
            const width = stretchWidth ? insetLayoutSize(containing?.width, style.left, style.right) ?? availableWidth : availableWidth;
            const height = stretchHeight ? insetLayoutSize(containing?.height, style.top, style.bottom) ?? availableHeight : availableHeight;
            if (local && solveBranch === undefined) solveBranch = createLayoutSolver();
            const result = local ? solveBranch!(tree.node, box) : solveLayout(tree.node, { width, height }, containing);
            if (!finiteLayout(result)) return fail("Layout resolved nonfinite geometry");
            committing = true;
            const moved = [] as NativeLayoutItem[] as OwnedArray<NativeLayoutItem>;
            const measuring = diagnostics?.enabled() === true;
            let writes = measuring ? { count: 0 } : undefined;
            if (devBuild) {
                if (devWork() !== undefined && writes === undefined) writes = { count: 0 };
            }
            if (local && tree.entries !== undefined) commitChildren(tree.entries, result, box, pixel, moved, writes);
            else commitTree(tree, result, { ...empty, x: 0, y: 0 }, pixel, moved, writes);
            for (const item of [...visibility]) item.commitVisibility(writes);
            if (hiddenAnchors && reveal(frame.IsVisible()) === true) hiddenAnchors = false;
            if (moved.length > 0) {
                const queued = new Set(pending);
                for (const item of moved) if (!queued.has(item)) pending.push(item);
                repairs = 0;
                frames.queue(repairKey, repair, repairJob);
            }
            if (devBuild) {
                devWork()?.count("layouts");
                devWork()?.count("writes", writes?.count ?? 0);
            }
            if (measuring && writes !== undefined) diagnostics?.committed(writes.count);
            return ok(undefined);
        });
        committing = false;
        const result = attempt.ok ? attempt.value : attempt;
        if (result.ok) { lastFailure = undefined; return; }
        full = true;
        if (initial === true) return result;
        if ((result as LayoutFailure).combat === true) {
            if (deferred === undefined) {
                const update = createProtectedLayoutUpdate(() => {
                    waiting = false;
                    return layout();
                }, { scope, label: job.label });
                if (!update.ok) return update;
                deferred = update.value;
            }
            waiting = true;
            const next = deferred.request();
            if (!next.ok) { waiting = false; return next; }
            return;
        }
        if (lastFailure !== result.reason) {
            lastFailure = result.reason;
            return result;
        }
    }

    root = new NativeLayoutItem(frame, parent, false, props.fullWidth === true, measure === undefined,
        { enqueue, children: [] as Flow[] as OwnedArray<Flow>, visibility, textMeasure }, measure);
    const cleanup = scope.onDispose(() => {
        frames.cancel(key);
        frames.cancel(repairKey);
        pending = [] as NativeLayoutItem[] as OwnedArray<NativeLayoutItem>;
    });
    if (!cleanup.ok) return cleanup;
    // Absolute flex descendants (rank, cast labels) have their own layout roots. They travel
    // with the same relative host, even though only its outermost frame declares the flag.
    let relative: boolean | undefined = props.nativeRelativeLayout;
    const resize = hookScript(owner, "OnSizeChanged", () => {
        if (committing) return;
        if (!readWidth && !tracksContainingSize && (relative ??= insideRelativeLayout(frame))) return;
        const size = readWidth ? readSize(owner) : empty;
        const width = readWidth ? size.width : undefined;
        const height = fillsParent ? size.height : undefined;
        const currentScale = reveal(frame.GetEffectiveScale());
        if (!tracksContainingSize && width === availableWidth && height === availableHeight && currentScale === scale) return;
        availableWidth = width;
        availableHeight = height;
        scale = currentScale;
        enqueue();
    }, scope);
    if (!resize.ok) return resize;
    const metrics = watchDisplayMetrics(scope, () => enqueue());
    if (!metrics.ok) return metrics;
    const installed = root.bind(props, scope);
    return installed.ok ? ok(root) : installed;
}

export function attachLayoutItem(this: void, group: NativeLayoutGroup, region: Geometry, parent: FrameParent, props: Layout,
    scope: Lifetime, container = false, measure?: Measure, detached = false, minContentWidth?: FlexNode["minContentWidth"],
    afterWidth?: (this: void, width: number) => void): Result<NativeLayoutItem> {
    const safe = validateLayoutParent(region, parent);
    if (!safe.ok) return safe;
    const item = new NativeLayoutItem(region, parent, true, props.fullWidth === true, container, group, measure, minContentWidth, afterWidth);
    const remove = scope.onDispose(() => {
        const index = group.children.indexOf(item);
        if (index >= 0) group.children.splice(index, 1);
        item.retire();
        group.enqueue(group.owner);
    });
    if (!remove.ok) return remove;
    const installed = item.bind(props, scope);
    if (!installed.ok) return installed;
    if (!detached) group.children.push(item);
    return ok(item);
}
