import type { Binding, Element, Runtime, RuntimeScope, TransitionOptions, UIElement } from "../src";
import { fail, ok, type Failure } from "../src/result";
import { createFrame, type FrameMap, type FrameParent } from "./frames";
import { isSecret, reveal } from "./native";
import { protect } from "./protect";
import { animateVisibility } from "./transition";

type Frame = FrameMap["Frame"];
type Region = Pick<ReturnType<Frame["CreateFontString"]>, "SetWidth" | "SetHeight" | "SetPoint" | "SetShown" | "SetAlpha">;
type Layout = Element<"frame">["props"];

function bind<T extends string | boolean>(scope: RuntimeScope, value: Binding<T>, apply: (this: void, value: T) => void) {
    if (typeof value !== "object") {
        apply(value);
        return;
    }
    let previous: T | undefined;
    const subscription = scope.watchEffect(() => {
        const next = value.value;
        if (typeof next === "object" && !next.ok) return next;
        const current = typeof next === "object" ? next.value : next;
        const readable = !isSecret(current);
        if (readable && previous === current) return;
        apply(current);
        previous = readable ? current : undefined;
    });
    if (!subscription.ok) return subscription;
}

function place(region: Region, parent: FrameParent, props: Layout, scope: RuntimeScope, motion?: TransitionOptions) {
    const anchor = props.anchor;
    const point = anchor?.point ?? "CENTER";
    const x = anchor?.x ?? 0;
    const y = anchor?.y ?? 0;
    region.SetPoint(point, parent, point, x, y);
    if (props.width !== undefined) region.SetWidth(props.width);
    if (props.height !== undefined) region.SetHeight(props.height);
    const show = motion ? animateVisibility(region, parent, scope, motion, offset => region.SetPoint(point, parent, point, x, y + offset))
        : (shown: boolean) => region.SetShown(shown);
    if (motion || props.shown !== undefined) return bind(scope, props.shown ?? true, show);
}

function onlyChild(node: Element<"transition">) {
    return node.children.length === 1 ? node.children[0] : undefined;
}

function mountChild(parent: Frame, node: UIElement, scope: RuntimeScope, motion?: TransitionOptions): Failure | undefined {
    switch (node.kind) {
        case "transition": {
            const child = onlyChild(node);
            return child ? mountChild(parent, child, scope, node.props) : fail("Transition expects exactly one child");
        }
        case "frame": {
            const frame = createFrame("Frame", undefined, parent);
            const placed = place(frame, parent, node.props, scope, motion);
            if (placed) return placed;
            for (const child of node.children) {
                const failure = mountChild(frame, child, scope);
                if (failure) return failure;
            }
            return;
        }
        case "text": {
            const { value, align, font } = node.props;
            const text = parent.CreateFontString(undefined, "OVERLAY", font ?? "GameFontNormal");
            const placed = place(text, parent, node.props, scope, motion);
            if (placed) return placed;
            if (align) text.SetJustifyH(align);
            return bind(scope, value, next => text.SetText(next));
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
        default:
            return fail(`Cannot mount '${node.kind}' inside a native frame`);
    }
}

/** Build one WoW frame tree and bind reactive props for its mounted lifetime. */
export function mountNative(parent: FrameParent, runtime: Runtime, render: (this: void, scope: RuntimeScope) => UIElement) {
    const scope = runtime.scope();
    const result = protect(() => {
        let tree = render(scope);
        let motion: TransitionOptions | undefined;
        while (tree.kind === "transition") {
            motion = tree.props;
            const child = onlyChild(tree);
            if (!child) return fail("Transition expects exactly one child");
            tree = child;
        }
        if (tree.kind !== "frame") return fail("A native view must return a frame");
        const frame = createFrame("Frame", undefined, parent);
        scope.onDispose(() => frame.Hide());
        const placed = place(frame, parent, tree.props, scope, motion);
        if (placed) return placed;
        for (const child of tree.children) {
            const failure = mountChild(frame, child, scope);
            if (failure) return failure;
        }
        return ok({ frame, dispose: scope.dispose });
    });
    const mounted = result.ok ? result.value : result;
    if (!mounted.ok) protect(scope.dispose);
    return mounted;
}
