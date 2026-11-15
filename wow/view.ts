import type { Anchor, Binding, Element, Runtime, RuntimeScope, StatusBarValue, TransitionOptions, UIElement } from "../src";
import { bindValue } from "../src/bindings";
import { bindImageSize, positiveImageDimension } from "../src/images";
import { fail, ok, type Failure, type Result } from "../src/result";
import { hexToRGB } from "../utils/colors";
import { createFrame, type FontString, type FrameMap, type FrameParent, type StatusBar, type Texture } from "./frames";
import { api, isSecret, reveal } from "./native";
import { protect } from "./protect";
import { animateVisibility } from "./transition";

type Frame = FrameMap["Frame"];
type Region = Pick<ReturnType<Frame["CreateFontString"]>, "ClearAllPoints" | "SetWidth" | "SetHeight" | "SetPoint" | "SetShown" | "SetAlpha">;
type Layout = Element<"frame">["props"];
type StatusBarProps = Element<"statusbar">["props"];
type NativeStatusBarValue = Parameters<StatusBar["SetValue"]>[0];
const headingSizes = [24, 20, 18, 16, 14, 12] as const;
export interface NativeViewOptions {
    frame?(this: void, frame: Frame, props: Layout, scope: RuntimeScope): void;
    text?(this: void, text: FontString, props: Element<"text">["props"], scope: RuntimeScope): void;
    fontSize?(this: void, text: FontString, size: number): void;
    image?(this: void, texture: Texture, parent: Frame, props: Element<"image">["props"]): void;
    statusbar?(this: void, bar: StatusBar, props: StatusBarProps, scope: RuntimeScope): void;
    slot?(this: void, parent: Frame, name: string, scope: RuntimeScope): Frame | FontString | undefined;
}

function bind<T extends string | boolean | number | Anchor>(scope: RuntimeScope, value: Binding<T>,
    apply: (this: void, value: T) => void) {
    return bindValue(scope, value, apply, (previous, current) => !isSecret(previous) && !isSecret(current) && previous === current);
}

function place(region: Region, parent: FrameParent, props: Layout, scope: RuntimeScope, motion?: TransitionOptions) {
    let point: Anchor["point"] | undefined;
    let x = 0, y = 0, motionOffset = 0;
    let opacity = 1, motionAlpha = 1;
    const width = props.width ?? props.style?.width;
    const height = props.height ?? props.style?.height;
    const baseOpacity = props.opacity ?? props.style?.opacity;
    const anchor = (at: Anchor["point"], x: number, y: number) => {
        if (!props.fullWidth) {
            region.SetPoint(at, parent, at, x, y);
            return;
        }
        const left = at.startsWith("TOP") ? "TOPLEFT" : at.startsWith("BOTTOM") ? "BOTTOMLEFT" : "LEFT";
        const right = at.startsWith("TOP") ? "TOPRIGHT" : at.startsWith("BOTTOM") ? "BOTTOMRIGHT" : "RIGHT";
        region.SetPoint(left, parent, left, x, y);
        region.SetPoint(right, parent, right, x, y);
    };
    const layoutFailure = bind(scope, props.anchor ?? { point: "CENTER" }, next => {
        const nextX = next.x ?? 0, nextY = next.y ?? 0;
        if (point === next.point && x === nextX && y === nextY) return;
        if (point !== undefined && point !== next.point) region.ClearAllPoints();
        point = next.point;
        x = nextX;
        y = nextY;
        anchor(point, x, y + motionOffset);
    }) ?? (!props.fullWidth && width !== undefined ? bind(scope, width, value => region.SetWidth(value)) : undefined)
        ?? (height !== undefined ? bind(scope, height, value => region.SetHeight(value)) : undefined)
        ?? (baseOpacity !== undefined ? bind(scope, baseOpacity, value => {
            opacity = value;
            region.SetAlpha(opacity * motionAlpha);
        }) : undefined);
    if (layoutFailure) return layoutFailure;
    const visibilityTarget = motion && baseOpacity !== undefined ? {
        SetShown(this: object, shown: boolean) { region.SetShown(shown); },
        SetAlpha(this: object, alpha: number) {
            motionAlpha = alpha;
            region.SetAlpha(opacity * motionAlpha);
        },
    } : region;
    const show = motion ? animateVisibility(visibilityTarget, parent, scope, motion, offset => {
        motionOffset = offset;
        anchor(point ?? "CENTER", x, y + offset);
    })
        : (shown: boolean) => region.SetShown(shown);
    if (motion || props.shown !== undefined) return bind(scope, props.shown ?? true, show);
}

/** Box a WoW number so application refs can publish it without comparing the number. */
export function statusBarValue(this: void, value: NativeStatusBarValue): StatusBarValue {
    return { nativeValue: value } as StatusBarValue;
}

function readStatusBarBinding(binding: Binding<StatusBarValue>): Result<StatusBarValue> {
    if (typeof binding === "number" || "nativeValue" in binding) return ok(binding);
    const value = binding.value;
    return typeof value === "object" && "ok" in value ? value : ok(value);
}

function unwrapStatusBarValue(value: StatusBarValue): NativeStatusBarValue {
    return typeof value === "number" ? value : value.nativeValue as NativeStatusBarValue;
}

function bindStatusBar(scope: RuntimeScope, bar: StatusBar, { min, max, value, smooth }: StatusBarProps): Failure | undefined {
    const interpolation = smooth ? api.Enum?.StatusBarInterpolation?.ExponentialEaseOut : undefined;
    let previousMin: StatusBarValue | undefined;
    let previousMax: StatusBarValue | undefined;
    let previousValue: StatusBarValue | undefined;
    const subscription = scope.watchEffect(() => {
        const nextMin = readStatusBarBinding(min);
        const nextMax = readStatusBarBinding(max);
        const nextValue = readStatusBarBinding(value);
        if (!nextMin.ok) return nextMin;
        if (!nextMax.ok) return nextMax;
        if (!nextValue.ok) return nextValue;

        // Compare plain numbers and wrapper identities only. The payload reaches native setters directly.
        const boundsChanged = previousMin !== nextMin.value || previousMax !== nextMax.value;
        if (boundsChanged) bar.SetMinMaxValues(unwrapStatusBarValue(nextMin.value), unwrapStatusBarValue(nextMax.value));
        if (boundsChanged || previousValue !== nextValue.value) {
            bar.SetValue(unwrapStatusBarValue(nextValue.value), interpolation);
        }
        previousMin = nextMin.value;
        previousMax = nextMax.value;
        previousValue = nextValue.value;
    });
    return subscription.ok ? undefined : subscription;
}

function onlyChild(node: Element<"transition">) {
    return node.children.length === 1 ? node.children[0] : undefined;
}

function mountFrame(frame: Frame, parent: FrameParent, node: Element<"frame">, scope: RuntimeScope,
    options?: NativeViewOptions, motion?: TransitionOptions): Failure | undefined {
    const placed = place(frame, parent, node.props, scope, motion);
    if (placed) return placed;
    options?.frame?.(frame, node.props, scope);
    for (const child of node.children) {
        const failure = mountChild(frame, child, scope, options);
        if (failure) return failure;
    }
}

function mountChild(parent: Frame, node: UIElement, scope: RuntimeScope, options?: NativeViewOptions,
    motion?: TransitionOptions): Failure | undefined {
    switch (node.kind) {
        case "fragment": {
            for (const child of node.children) {
                const failure = mountChild(parent, child, scope, options, motion);
                if (failure) return failure;
            }
            return;
        }
        case "keyedList":
            return node.props.mount(scope, {
                mount: (tree, rowScope) => {
                    const row = createFrame("Frame", undefined, parent);
                    row.Hide();
                    rowScope.onDispose(() => row.Hide());
                    row.SetAllPoints(parent);
                    const failure = mountChild(row, tree, rowScope, options, motion);
                    return failure ?? ok(row);
                },
                order: rows => {
                    for (const row of rows) if (!row.IsShown()) row.Show();
                },
            });
        case "transition": {
            const child = onlyChild(node);
            return child ? mountChild(parent, child, scope, options, node.props) : fail("Transition expects exactly one child");
        }
        case "frame":
            return mountFrame(createFrame("Frame", undefined, parent), parent, node, scope, options, motion);
        case "slot": {
            const widget = options?.slot?.(parent, node.props.name, scope);
            if (!widget) return fail(`No native widget for slot '${node.props.name}'`);
            return place(widget, parent, node.props, scope, motion);
        }
        case "text": {
            const { value, align, font, fontSize, color, heading, style } = node.props;
            const text = parent.CreateFontString(undefined, "OVERLAY", font ?? "GameFontNormal");
            const placed = place(text, parent, node.props, scope, motion);
            if (placed) return placed;
            options?.text?.(text, node.props, scope);
            if (align) text.SetJustifyH(align);
            const size = fontSize ?? style?.fontSize ?? (heading === undefined ? undefined : headingSizes[heading - 1]);
            return (size === undefined ? undefined : bind(scope, size, next => {
                if (isSecret(next) || !Number.isFinite(next) || next <= 0) return;
                if (options?.fontSize) options.fontSize(text, next);
                else text.SetTextHeight(next);
            })) ?? (color === undefined ? undefined : bind(scope, color, next => {
                if (isSecret(next)) return;
                const channels = hexToRGB(next);
                if (channels) text.SetTextColor(channels[0], channels[1], channels[2], 1);
            })) ?? bind(scope, value, next => text.SetText(next));
        }
        case "image": {
            const { src, width, height, style } = node.props;
            const size = bindImageSize(scope, src, width ?? style?.width, height ?? style?.height);
            const imageWidth = positiveImageDimension(scope, size.width);
            if (!imageWidth.ok) return imageWidth;
            const imageHeight = positiveImageDimension(scope, size.height);
            if (!imageHeight.ok) return imageHeight;
            const texture = parent.CreateTexture(undefined, "ARTWORK");
            texture.SetTexture(src.path);
            texture.SetTexCoord(0, src.uMax ?? 1, 0, src.vMax ?? 1);
            const placed = place(texture, parent, { ...node.props, width: imageWidth.value, height: imageHeight.value }, scope, motion);
            if (placed) return placed;
            options?.image?.(texture, parent, node.props);
            return;
        }
        case "statusbar": {
            const bar = createFrame("StatusBar", undefined, parent);
            scope.onDispose(() => bar.Hide());
            bar.SetStatusBarTexture("Interface\\TargetingFrame\\UI-StatusBar");
            const placed = place(bar, parent, node.props, scope, motion);
            if (placed) return placed;
            options?.statusbar?.(bar, node.props, scope);
            return bindStatusBar(scope, bar, node.props);
        }
        case "button": {
            const { value, disabled, onClick } = node.props;
            const button = createFrame("Button", undefined, parent, "UIPanelButtonTemplate");
            const failure = place(button, parent, node.props, scope, motion) ??
                bind(scope, value, next => button.SetText(next)) ??
                (disabled === undefined ? undefined : bind(scope, disabled, next => button.SetEnabled(!next)));
            if (failure) return failure;
            if (onClick) {
                button.SetScript("OnClick", () => { if (scope.isActive()) onClick(); });
                scope.onDispose(() => button.SetScript("OnClick", undefined));
            }
            return;
        }
        case "editbox": {
            const { value, maxLetters, onChange, onBlur } = node.props;
            const edit = createFrame("EditBox", undefined, parent, "InputBoxTemplate");
            const placed = place(edit, parent, node.props, scope, motion);
            if (placed) return placed;
            edit.SetAutoFocus(false);
            if (maxLetters !== undefined) edit.SetMaxLetters(maxLetters);
            const bound = bind(scope, value, next => { if (reveal(edit.GetText()) !== next) edit.SetText(next); });
            if (bound) return bound;
            if (onChange) {
                edit.SetScript("OnTextChanged", (_, userInput) => {
                    if (!userInput || !scope.isActive()) return;
                    const text = reveal(edit.GetText());
                    if (text !== undefined) onChange(text);
                });
            }
            if (onBlur) edit.SetScript("OnEditFocusLost", () => { if (scope.isActive()) onBlur(); });
            scope.onDispose(() => {
                edit.SetScript("OnTextChanged", undefined);
                edit.SetScript("OnEditFocusLost", undefined);
                edit.ClearFocus();
            });
            return;
        }
        case "checkbox": {
            const { checked, disabled, label, onChange } = node.props;
            const check = createFrame("CheckButton", undefined, parent, "UICheckButtonTemplate");
            const caption = check.CreateFontString(undefined, "OVERLAY", "GameFontNormal");
            caption.SetPoint("LEFT", check, "RIGHT", 4, 0);
            caption.SetText(label);
            let current = false;
            const failure = place(check, parent, node.props, scope, motion) ?? bind(scope, checked, value => {
                if (isSecret(value)) return;
                current = value;
                check.SetChecked(value);
            }) ?? bind(scope, disabled ?? false, value => check.SetEnabled(!value && onChange !== undefined));
            if (failure || !onChange) return failure;
            check.SetScript("OnClick", () => {
                if (!scope.isActive()) return;
                const next = check.GetChecked();
                check.SetChecked(current);
                if (next !== current) onChange(next);
            });
            scope.onDispose(() => check.SetScript("OnClick", undefined));
            return;
        }
        case "range": {
            const { value, disabled, label, min, max, step = 1, onChange } = node.props;
            if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step) || max <= min || step <= 0) {
                return fail("Invalid slider range");
            }
            const slider = createFrame("Slider", undefined, parent, "OptionsSliderTemplate");
            slider.SetOrientation("HORIZONTAL");
            slider.SetMinMaxValues(min, max);
            slider.SetValueStep(step);
            slider.SetObeyStepOnDrag(true);
            const caption = slider.CreateFontString(undefined, "OVERLAY", "GameFontNormal");
            caption.SetPoint("BOTTOM", slider, "TOP", 0, 4);
            caption.SetText(label);
            let current = min;
            const failure = place(slider, parent, node.props, scope, motion) ?? bind(scope, value, next => {
                if (isSecret(next) || !Number.isFinite(next)) return;
                slider.SetValue(next, false);
                current = reveal(slider.GetValue()) ?? min;
            }) ?? bind(scope, disabled ?? false, next => slider.SetEnabled(!next && onChange !== undefined));
            if (failure || !onChange) return failure;
            slider.SetScript("OnValueChanged", (_, raw, userInput) => {
                if (!userInput || !scope.isActive()) return;
                const next = reveal(raw);
                if (next === undefined || next === current) return;
                slider.SetValue(current, false);
                onChange(next);
            });
            scope.onDispose(() => slider.SetScript("OnValueChanged", undefined));
            return;
        }
        case "listbox": {
            const { value, disabled, label, items = [], placeholder = label, onChange } = node.props;
            const dropdown = createFrame("DropdownButton", undefined, parent, "WowStyle1DropdownTemplate");
            let current: string | undefined;
            const failure = place(dropdown, parent, node.props, scope, motion) ?? bind(scope, disabled ?? false,
                next => dropdown.SetEnabled(!next && onChange !== undefined));
            if (failure) return failure;
            dropdown.SetupMenu((_, menu) => {
                for (const { key, label } of items) menu.CreateRadio(label, () => current === key, () => {
                    if (scope.isActive() && dropdown.IsEnabled() && current !== key) onChange?.(key);
                });
            });
            scope.onDispose(() => dropdown.SetupMenu(() => {}));
            return bind(scope, value, next => {
                if (isSecret(next)) return;
                current = next;
                dropdown.SetDefaultText(items.find(item => item.key === next)?.label ?? placeholder);
                dropdown.GenerateMenu();
            });
        }
        default:
            return fail(`Cannot mount '${node.kind}' inside a native frame`);
    }
}

/** Build one WoW frame tree and bind reactive props for its mounted lifetime. */
export function mountNative(parent: FrameParent, runtime: Runtime, render: (this: void, scope: RuntimeScope) => UIElement,
    options?: NativeViewOptions) {
    const scope = runtime.scope();
    const result = protect(() => {
        let tree = render(scope);
        let motion: TransitionOptions | undefined;
        while (tree.kind === "transition" || tree.kind === "fragment") {
            if (tree.kind === "transition") motion = tree.props;
            const child = tree.children.length === 1 ? tree.children[0] : undefined;
            if (!child) return fail("A native view must return one root frame");
            tree = child;
        }
        if (tree.kind !== "frame") return fail("A native view must return a frame");
        const frame = createFrame("Frame", undefined, parent);
        scope.onDispose(() => frame.Hide());
        const failure = mountFrame(frame, parent, tree, scope, options, motion);
        if (failure) return failure;
        return ok({ frame, dispose: scope.dispose });
    });
    const mounted = result.ok ? result.value : result;
    if (!mounted.ok) protect(scope.dispose);
    return mounted;
}
