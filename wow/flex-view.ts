import type { Binding, Element, RuntimeScope } from "../src";
import { solveFlex, type FlexLayout, type FlexNode, type FlexStyle, type LayoutRect, type LayoutSize } from "../src/flex-layout";
import { fail, ok, type Result } from "../src/result";
import { canAccessRegion } from "./frame-access";
import type { FontString, Frame, FrameParent } from "./frames";
import { api, isSecret, reveal } from "./native";
import { hookScript } from "./native-hooks";
import { protect } from "./protect";

type Layout = Omit<Element<"frame">["props"], "ref">;
type Geometry = Pick<FontString, "ClearAllPoints" | "SetPoint" | "SetSize" | "SetShown" | "IsShown" | "GetSize" | "IsForbidden" | "GetObjectType">
    & Partial<Pick<Frame, "IsProtected">>;
type Measure = NonNullable<FlexNode["measure"]>;

const beforeMount = { label: "Native flex layout" };
const numberKeys = ["gap", "flexGrow", "flexShrink", "minWidth", "minHeight", "maxWidth", "maxHeight"] as const;
const lengthKeys = ["width", "height", "flexBasis"] as const;
const alignment = ["flex-start", "center", "flex-end", "stretch"] as const;
const enums = {
    flexDirection: ["row", "column"],
    justifyContent: ["flex-start", "center", "flex-end", "space-between"],
    alignItems: alignment,
    alignSelf: ["auto", ...alignment],
} as const;
const empty: LayoutSize = { width: 0, height: 0 };

function read<T>(binding: Binding<T> | undefined): Result<T | undefined> {
    if (isSecret(binding)) return fail("Flex properties require readable values");
    if (binding === undefined) return ok(undefined);
    if (binding === null) return fail("Invalid flex binding");
    if (typeof binding !== "object" || !("value" in binding)) return ok(binding as T);
    const value = binding.value;
    if (isSecret(value)) return fail("Flex properties require readable values");
    if (typeof value === "object" && value !== null && "ok" in value) {
        const state = value as Result<T>;
        if (state.ok && isSecret(state.value)) return fail("Flex properties require readable values");
        return state;
    }
    return ok(value as T);
}

function validNumber(value: unknown, signed = false): value is number {
    return !isSecret(value) && typeof value === "number" && Number.isFinite(value) && (signed || value >= 0);
}

function insets(value: unknown, signed: boolean): boolean {
    return validNumber(value, signed) || Array.isArray(value) && value.length >= 2 && value.length <= 4
        && value.every(amount => validNumber(amount, signed));
}

function resolveFlex(props: Layout): Result<FlexStyle> {
    const { style } = props;
    const result: FlexStyle = {};
    for (const key of numberKeys) {
        const next = read(style?.[key]);
        if (!next.ok) return next;
        if (next.value === undefined) continue;
        if (!validNumber(next.value)) return fail("Invalid flex " + key);
        result[key] = next.value;
    }
    for (const key of lengthKeys) {
        const size = read(key === "flexBasis" ? style?.flexBasis : props[key] ?? style?.[key]);
        if (!size.ok) return size;
        if (size.value === undefined) continue;
        if (size.value !== "auto" && !validNumber(size.value)) return fail("Invalid flex " + key);
        result[key] = size.value;
    }
    for (const key of ["padding", "margin"] as const) {
        const next = read(style?.[key]);
        if (!next.ok) return next;
        if (next.value === undefined) continue;
        if (!insets(next.value, key === "margin")) return fail("Invalid flex " + key);
        result[key] = next.value;
    }
    for (const [key, choices] of Object.entries(enums)) {
        const next = read(style?.[key as keyof typeof enums]);
        if (!next.ok) return next;
        if (next.value === undefined) continue;
        if (!(choices as readonly string[]).includes(next.value)) return fail("Invalid flex " + key);
        (result as Record<string, unknown>)[key] = next.value;
    }
    return ok(result);
}

function acceptRegion(region: Geometry): Result<void> {
    if (!canAccessRegion(region)) return fail("Flex region is inaccessible");
    const kind = reveal(region.GetObjectType());
    if (kind === undefined) return fail("Flex region is unreadable");
    if (kind !== "FontString" && kind !== "Texture" && typeof region.IsProtected !== "function") {
        return fail("Flex requires readable frame protection. Use an explicit anchor.");
    }
    if (typeof region.IsProtected === "function") {
        const [state] = region.IsProtected();
        if (reveal(state) !== false) return fail("Flex requires unprotected frames. Use an explicit anchor for protected frames.");
    }
    return ok(undefined);
}

function acceptParent(parent: FrameParent): Result<Frame> {
    let current = reveal(parent) as Frame | undefined;
    if (current === undefined) return fail("Flex requires a readable native parent");
    const initial = current;
    const visited = new Set<Frame>();
    while (current !== undefined) {
        if (visited.has(current) || typeof current.IsProtected !== "function") return fail("Flex requires readable parent protection");
        const accessible = acceptRegion(current);
        if (!accessible.ok) return accessible;
        visited.add(current);
        const owner = current.GetParent();
        if (isSecret(owner)) return fail("Flex requires readable parent protection");
        current = owner as Frame | undefined;
    }
    return ok(initial);
}

function readSize(region: Pick<Geometry, "GetSize">): LayoutSize {
    const [width, height] = region.GetSize();
    return { width: validNumber(width) ? width : 0, height: validNumber(height) ? height : 0 };
}

type Flow = NativeFlexItem | { rows: readonly NativeFlexItem[] };

export interface NativeFlexGroup {
    readonly enqueue: (this: void) => void;
    readonly children: Flow[];
    readonly textMeasure: (this: void, text: FontString) => Measure;
}

export class NativeFlexItem {
    readonly group: NativeFlexGroup;
    private style: FlexStyle = {};
    private shown = true;
    private visual = true;
    private lastRect?: LayoutRect;
    private naturalSize?: LayoutSize;

    constructor(readonly region: Geometry, readonly parent: FrameParent, readonly inFlow: boolean,
        readonly fullWidth: boolean, readonly isContainer: boolean, group: NativeFlexGroup, private readonly measure?: Measure) {
        this.group = { ...group, children: [] };
    }

    bind(props: Layout, scope: RuntimeScope): Result<void> {
        const sub = scope.watchEffect(() => {
            const next = resolveFlex(props);
            if (!next.ok) return next;
            const shown = read(props.shown);
            if (!shown.ok) return shown;
            this.style = next.value;
            const visible = shown.value !== false;
            if (visible !== this.shown && this.lastRect !== undefined) {
                const accepted = acceptRegion(this.region);
                if (!accepted.ok) return accepted;
                if (!visible) this.region.SetShown(false);
            }
            this.shown = visible;
            this.group.enqueue();
        });
        if (!sub.ok) return sub;
        this.region.SetShown(false);
        return ok(undefined);
    }

    visibility(shown: boolean): void {
        this.visual = shown;
        if (this.lastRect !== undefined && acceptRegion(this.region).ok) this.region.SetShown(shown && this.shown);
    }

    snapshot(): Snapshot {
        const entries = this.isContainer ? this.visibleChildren() : undefined;
        return {
            item: this,
            entries,
            node: {
                style: this.style,
                fullWidth: this.fullWidth,
                children: entries?.map(({ node }) => node),
                measure: this.isContainer ? undefined : this.measure ?? (() => this.naturalSize ??= readSize(this.region)),
            },
        };
    }

    private visibleChildren(): Snapshot[] {
        const entries: Snapshot[] = [];
        for (const child of this.group.children) {
            const items = child instanceof NativeFlexItem ? [child] : child.rows;
            for (const item of items) {
                if (item.shown) entries.push(item.snapshot());
            }
        }
        return entries;
    }

    commit(rect: LayoutRect): void {
        const previous = this.lastRect;
        const { region, parent } = this;
        if (this.inFlow && (previous === undefined || previous.x !== rect.x || previous.y !== rect.y)) {
            if (previous === undefined) region.ClearAllPoints();
            region.SetPoint("TOPLEFT", parent, "TOPLEFT", rect.x, -rect.y);
        }
        if (previous === undefined || previous.width !== rect.width || previous.height !== rect.height) {
            region.SetSize(rect.width, rect.height);
        }
        this.lastRect = rect;
        if (previous === undefined || reveal(region.IsShown()) !== (this.shown && this.visual)) {
            region.SetShown(this.shown && this.visual);
        }
    }
}

interface Snapshot {
    item: NativeFlexItem;
    node: FlexNode;
    entries?: Snapshot[];
}

function validateTree(tree: Snapshot): Result<void> {
    const own = acceptRegion(tree.item.region);
    if (!own.ok) return own;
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
        && result.children.every(child => finiteLayout(child));
}

function commitTree(tree: Snapshot, result: FlexLayout, origin: LayoutRect, pixel: number): void {
    const rect = result.rect;
    tree.item.commit(snappedRect(rect, origin, pixel));
    const entries = tree.entries;
    if (entries === undefined) return;
    const point = { ...rect, x: origin.x + rect.x, y: origin.y + rect.y };
    for (let index = 0; index < entries.length; index++) commitTree(entries[index], result.children[index], point, pixel);
}

function readableString(value: unknown): string | undefined {
    const plain = reveal(value);
    return typeof plain === "string" ? plain : undefined;
}

function createTextMeasurer(root: Frame, retry: (this: void) => void): NativeFlexGroup["textMeasure"] {
    let scratch: FontString | undefined;
    return text => {
        let lastText: string | undefined;
        let lastPath: string | undefined;
        let lastSize: number | undefined;
        let lastFlags: string | undefined;
        let lastSpacing: number | undefined;
        let lastWrap = false;
        let lastWidth: number | undefined;
        let natural: LayoutSize | undefined;
        let wrapped: LayoutSize | undefined;
        let fallback = empty;
        let retried = false;

        function measure(width: number | undefined): LayoutSize | undefined {
            if (lastText === undefined || lastPath === undefined || lastSize === undefined || lastSize <= 0) return;
            scratch ??= root.CreateFontString();
            const measurement = scratch;
            measurement.SetShown(false);
            measurement.SetFont(lastPath, lastSize, lastFlags);
            if (lastSpacing !== undefined) measurement.SetSpacing(lastSpacing);
            measurement.SetWordWrap(lastWrap);
            measurement.SetWidth(0);
            measurement.SetText(lastText);
            const naturalWidth = measurement.GetStringWidth();
            if (width !== undefined && width > 0) measurement.SetWidth(width);
            const height = measurement.GetStringHeight();
            if (validNumber(naturalWidth) && naturalWidth > 0 && validNumber(height) && height > 0) {
                return { width: naturalWidth, height };
            }
        }

        return width => {
            const content = readableString(text.GetText());
            const [rawPath, rawSize, rawFlags] = text.GetFont();
            const path = readableString(rawPath), flags = readableString(rawFlags);
            const size = reveal(rawSize), spacing = reveal(text.GetSpacing());
            const wrap = reveal(text.CanWordWrap()) === true;
            if (content !== lastText || path !== lastPath || size !== lastSize || flags !== lastFlags
                || spacing !== lastSpacing || wrap !== lastWrap) {
                lastText = content;
                lastPath = path;
                lastSize = validNumber(size) ? size : undefined;
                lastFlags = flags;
                lastSpacing = validNumber(spacing, true) ? spacing : undefined;
                lastWrap = wrap;
                natural = undefined;
                wrapped = undefined;
                retried = false;
            }
            if (content === "" || content === undefined) return empty;
            if (width === undefined || !wrap) {
                natural ??= measure(undefined);
                if (natural !== undefined) return fallback = natural;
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

function localPixel(frame: Frame): number {
    const [, screenHeight] = api.GetPhysicalScreenSize();
    const scale = frame.GetEffectiveScale();
    return validNumber(scale) && scale > 0 && validNumber(screenHeight) && screenHeight > 0 ? 768 / screenHeight / scale : 1;
}

export function mountFlexRoot(this: void, frame: Frame, parent: FrameParent, props: Layout, scope: RuntimeScope): Result<NativeFlexItem> {
    const supported = acceptParent(parent);
    if (!supported.ok) return supported;
    const safe = acceptRegion(frame);
    if (!safe.ok) return safe;
    const owner = supported.value;
    const key = {};
    let available = readSize(owner);
    let committing = false;
    let root: NativeFlexItem;
    const enqueue = () => { if (scope.isActive()) scope.frameJobs.queue(key, layout, beforeMount); };
    const textMeasure = createTextMeasurer(frame, () => scope.nextTick(enqueue));

    function layout(this: void) {
        const attempt = protect(() => {
            const live = acceptParent(owner);
            if (!live.ok) return live;
            const tree = root.snapshot();
            const allowed = validateTree(tree);
            if (!allowed.ok) return allowed;
            const result = solveFlex(tree.node, props.fullWidth ? { width: available.width } : undefined);
            if (!finiteLayout(result)) return fail("Flex resolved nonfinite geometry");
            const pixel = localPixel(frame);
            committing = true;
            commitTree(tree, result, { ...empty, x: 0, y: 0 }, pixel);
            return ok(undefined);
        });
        committing = false;
        const result = attempt.ok ? attempt.value : attempt;
        if (!result.ok) return result;
    }

    root = new NativeFlexItem(frame, parent, false, props.fullWidth === true, true, { enqueue, children: [], textMeasure });
    const cleanup = scope.onDispose(() => scope.frameJobs.cancel(key));
    if (!cleanup.ok) return cleanup;
    const resize = hookScript(owner, "OnSizeChanged", () => {
        if (committing) return;
        const next = readSize(owner);
        if (next.width === available.width && next.height === available.height) return;
        available = next;
        enqueue();
    }, scope);
    if (!resize.ok) return resize;
    const installed = root.bind(props, scope);
    return installed.ok ? ok(root) : installed;
}

export function attachFlexItem(this: void, group: NativeFlexGroup, region: Geometry, parent: FrameParent, props: Layout,
    scope: RuntimeScope, container = false, measure?: Measure, detached = false): Result<NativeFlexItem> {
    const safe = acceptRegion(region);
    if (!safe.ok) return safe;
    const item = new NativeFlexItem(region, parent, true, props.fullWidth === true, container, group, measure);
    const remove = scope.onDispose(() => {
        const index = group.children.indexOf(item);
        if (index >= 0) group.children.splice(index, 1);
        if (acceptRegion(region).ok) region.SetShown(false);
        group.enqueue();
    });
    if (!remove.ok) return remove;
    const installed = item.bind(props, scope);
    if (!installed.ok) return installed;
    if (!detached) group.children.push(item);
    return ok(item);
}
