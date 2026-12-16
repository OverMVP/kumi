import type { Element, NativeStyle, RuntimeScope, TransitionOptions } from "../src";
import { type OwnedRecord } from "../src/owned-collections";
import { fail, ok, type Failure } from "../src/result";
import { type StyleEnvironment } from "../src/style-variables";
import { type FontString, type FrameMap, type Texture } from "./frames";
import { type ReadCssStyle } from "./css-style";
import { bindEditTextAlign } from "./css-text";
import { mountImageLayers } from "./image-layers";
import { bindElementEvents } from "./element-events";
import { isSecret, reveal } from "./native";
import { hookSecureMethod } from "./native-hooks";
import { readLayoutValue, type NativeLayoutGroup } from "./layout-view";
import { attachViewRef, finishViewNode, mountViewNode, type LogicalGroup } from "./view-nodes";
import { bindStatePaint, createNativePaintState } from "./state-paint";
import { bind, bindFramePaint, mediaPaint, placeFrame, interactiveControlPaint, bindSkinCaption } from "./view-bindings";
import { type Frame, type MountOptions, type NativeViewOptions, type ManualControlBindings } from "./view";

declare const GameFontNormal: Parameters<FrameMap["EditBox"]["SetFontObject"]>[0];

function bindEditInsets(edit: FrameMap["EditBox"], padding: NativeStyle["padding"], scope: RuntimeScope, hint?: FontString): Failure | undefined {
    function placeHint(left: number, right: number, top: number, bottom: number) {
        if (hint === undefined) return;
        hint.ClearAllPoints();
        hint.SetPoint("TOPLEFT", edit, "TOPLEFT", left, -top);
        hint.SetPoint("BOTTOMRIGHT", edit, "BOTTOMRIGHT", -right, bottom);
    }
    if (hint !== undefined) {
        const [left, right, top, bottom] = edit.GetTextInsets();
        placeHint(left, right, top, bottom);
    }
    if (padding === undefined) return;
    type Insets = readonly [number, number, number, number];
    let original: Insets | undefined;
    let previous: Insets | undefined;
    const observed = scope.watchEffect(() => {
        const read = readLayoutValue(padding);
        if (!read.ok) return read;
        const value = read.value;
        if (value === undefined) {
            if (original === undefined) return;
            edit.SetTextInsets(...original);
            placeHint(...original);
            original = undefined;
            previous = undefined;
            return;
        }
        const [top, right = top, bottom = top, left = right] = typeof value === "number" ? [value] : value;
        const insets = [left, right, top, bottom] as const;
        if (insets.some(amount => isSecret(amount) || !Number.isFinite(amount) || amount < 0)) return fail("Invalid edit box padding");
        const applied = previous;
        if (applied !== undefined && insets.every((amount, index) => amount === applied[index])) return;
        if (original === undefined) {
            const [nativeLeft, nativeRight, nativeTop, nativeBottom] = edit.GetTextInsets();
            original = [nativeLeft, nativeRight, nativeTop, nativeBottom];
        }
        edit.SetTextInsets(left, right, top, bottom);
        placeHint(left, right, top, bottom);
        previous = insets;
    });
    return observed.ok ? undefined : observed;
}

export function mountEditBox(edit: FrameMap["EditBox"], parent: Frame, node: Element<"editbox">, scope: RuntimeScope, options: MountOptions, group: LogicalGroup,
    inputSkin: NativeViewOptions["inputSkin"], styledInput: NativeViewOptions["inputSkin"], skinnedHint: boolean,
    motion?: TransitionOptions, environment?: StyleEnvironment, flow?: NativeLayoutGroup, liveStyle?: ReadCssStyle,
    rootControl?: { unanchored?: boolean; attach(this: void, frame: Frame): void }, manualControl?: ManualControlBindings): Failure | undefined {
    const { style } = node.props;
    const { value, type, placeholder, unstyled, maxLetters, disabled, onChange, onFocus, onBlur, onEnter, onEscape, ref } = node.props;
    rootControl?.attach(edit);
    if (styledInput !== undefined) {
        for (const raw of [...edit.GetRegions()]) {
            const region = reveal(raw) as Texture | undefined;
            if (region !== undefined && reveal(region.GetObjectType()) === "Texture") region.Hide();
        }
    }
    if (unstyled) edit.SetFontObject(GameFontNormal);
    const paint = createNativePaintState(node.props.style, environment);
    const eventPaint = interactiveControlPaint(paint, manualControl?.flush);
    const geometry = rootControl?.unanchored === true ? { ...node.props as OwnedRecord<typeof node.props>, unanchored: true } : node.props;
    const placed = placeFrame(edit, parent, geometry, scope, motion, false, flow, paint);
    if (placed) return placed;
    edit.SetAutoFocus(false);
    if (type === "password") edit.SetPassword(true);
    if (maxLetters !== undefined) edit.SetMaxLetters(maxLetters);
    const hint = placeholder !== undefined || skinnedHint ? edit.CreateFontString(undefined, "OVERLAY", "GameFontDisableSmall") : undefined;
    const insetHint = styledInput?.caption.position === "absolute" ? undefined : hint;
    insetHint?.SetJustifyH("LEFT");
    insetHint?.SetJustifyV("MIDDLE");
    insetHint?.SetWordWrap(false);
    hint?.SetText(placeholder ?? "");
    let enabled = true;
    const bound = bind(scope, value, next => {
        if (isSecret(next)) return;
        if (reveal(edit.GetText()) !== next) edit.SetText(next);
        hint?.SetShown(next === "");
    }) ?? (disabled === undefined ? undefined : bind(scope, disabled, next => {
        if (isSecret(next)) return;
        enabled = !next;
        edit.SetEnabled(enabled);
        paint?.set("disabled", next);
    }));
    if (bound) return bound;
    if (onChange !== undefined || hint !== undefined) {
        edit.SetScript("OnTextChanged", (_, userInput) => {
            if (!scope.isActive()) return;
            if (userInput ? !enabled : !skinnedHint) return;
            const text = reveal(edit.GetText());
            if (text === undefined) return;
            hint?.SetShown(text === "");
            if (userInput) onChange?.(text);
        });
    }
    const focusPaint = paint?.needs("focus") === true;
    const nativeFocus = styledInput === undefined ? undefined : edit.GetScript("OnEditFocusGained");
    const nativeBlur = styledInput === undefined ? undefined : edit.GetScript("OnEditFocusLost");
    if (onFocus || focusPaint) edit.SetScript("OnEditFocusGained", frame => {
        nativeFocus?.(frame);
        if (!enabled || !scope.isActive()) return;
        if (focusPaint) eventPaint?.set("focus", true);
        onFocus?.();
    });
    if (onBlur || focusPaint) edit.SetScript("OnEditFocusLost", frame => {
        nativeBlur?.(frame);
        if (!scope.isActive()) return;
        if (focusPaint) eventPaint?.set("focus", false);
        onBlur?.();
    });
    if (onEnter) edit.SetScript("OnEnterPressed", () => {
        if (!enabled || !scope.isActive()) return;
        const text = reveal(edit.GetText());
        if (text !== undefined) onEnter(text);
    });
    if (onEscape) edit.SetScript("OnEscapePressed", () => { if (enabled && scope.isActive()) onEscape(); });
    scope.onDispose(() => {
        edit.SetScript("OnTextChanged", undefined);
        if (onFocus || focusPaint) edit.SetScript("OnEditFocusGained", nativeFocus);
        edit.SetScript("OnEditFocusLost", nativeBlur);
        if (onEnter) edit.SetScript("OnEnterPressed", undefined);
        if (onEscape) edit.SetScript("OnEscapePressed", undefined);
        edit.ClearFocus();
    });
    if (ref) {
        const attached = attachViewRef(scope, ref, () => ({
            focus: () => {
                if (!scope.isActive() || !enabled || reveal(edit.IsVisible()) !== true) return false;
                edit.SetFocus();
                return true;
            },
            blur: () => {
                if (scope.isActive()) edit.ClearFocus();
            },
        }));
        if (attached !== undefined) return attached;
    }
    if (node.props.nativeImageLayers !== undefined) {
        const layers = mountImageLayers(edit, scope, node.props.nativeImageLayers);
        if (layers !== undefined) return layers;
    }
    options?.input?.(edit, node.props, scope, hint);
    if (styledInput !== undefined) {
        function syncEnabled() {
            const actual = reveal(edit.IsEnabled());
            if (actual === undefined) return;
            enabled = actual;
            eventPaint?.set("disabled", !actual);
        }
        syncEnabled();
        const hooked = hookSecureMethod(edit, "SetEnabled", syncEnabled, scope);
        if (!hooked.ok) return hooked;
    }
    if (hint !== undefined && placeholder !== undefined && inputSkin !== undefined) {
        const styled = bindSkinCaption(hint, placeholder, inputSkin.caption, scope, options, environment,
            styledInput === undefined ? undefined : { parent: edit });
        if (styled !== undefined) return styled;
    }
    const insets = bindEditInsets(edit, unstyled || styledInput !== undefined ? style?.padding : undefined, scope, insetHint);
    if (insets !== undefined) return insets;
    const alignment = bindEditTextAlign(edit, scope, style, liveStyle);
    if (alignment !== undefined) return alignment;
    const authoredColor = (unstyled || styledInput !== undefined) && (style?.color !== undefined || mediaPaint(style, "color"));
    const text = paint?.usesColor === true || authoredColor
        ? bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion, liveStyle }, undefined, {
            fallback: () => ok((liveStyle?.() ?? style)?.color),
            read: () => edit.GetTextColor(),
            write: (r, g, b, a) => edit.SetTextColor(r, g, b, a),
        }) : undefined;
    return text ?? bindFramePaint(edit, node.props.style, paint, scope, options, motion, environment, liveStyle, undefined,
        node.props.nativeRoundedArt)
        ?? (eventPaint === undefined ? undefined
            : bindElementEvents(edit, {}, scope, options.newEventScope, options.elementEvents, undefined, true, undefined,
                eventPaint, styledInput !== undefined))
        ?? finishViewNode(scope, mountViewNode(scope, group, "editbox", edit, node.props), node.props.nodeRef);
}
