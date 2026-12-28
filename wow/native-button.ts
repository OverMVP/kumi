import { hostFrames } from "../src/frame-scheduler";
import { createElement, type Element, type FC } from "../src/elements";
import { ownedSet, type OwnedRecord, type OwnedSet } from "../src/owned-collections";
import { derived, ref, type ReadonlyRef, type SignalRef } from "../src/reactivity";
import { ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { ElementStyleInput } from "./element-events";
import { asTexture, canAccessRegion, canWriteRegion, isCombatLocked, readFrameHeight, readFrameScale, readFrameWidth } from "./frame-access";
import type { Button, Frame } from "./frames";
import { nativeAnchorRepairFrames, type StageInitialLayout } from "./layout-view";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { api, reveal } from "./native";
import { createNativeButtonLayer } from "./native-button-layer";
import { hookScript, hookSecureMethod, restoreReplacedScriptHook } from "./native-hooks";
import { buttonFill, canPlaceStockRailInCombat } from "./native-rail-placement";
import { visitNativeFontStrings } from "./native-window-art";
import { createNativeWindowSkin, type NativeWindowSkin } from "./native-window-skin";
import { createProtectedLayoutUpdate, finishProtectedRestore } from "./protected-layout";

export interface NativeButtonSource {
    read(this: void): Button | undefined;
    observe?(this: void, scope: RuntimeScope, refresh: (this: void) => void): Result<void>;
    /** Place the stock control after its slot's first layout when the view stages layout. */
    readonly stageInitialPlacement?: true;
    /** A composite stock layout can preserve the positions of its unselected controls during a move. */
    readonly layout?: {
        place(this: void, button: Button, view: Frame, invalidate: (this: void) => void): Result<boolean>;
        release(this: void, button: Button): Result<boolean>;
    };
}

export interface NativeButtonViewProps {
    readonly label: ReadonlyRef<string>;
    readonly disabled: ReadonlyRef<boolean>;
    readonly selected: ReadonlyRef<boolean>;
}

export interface NativeButtonProps {
    /** The visual button. The original client button continues to receive input. */
    readonly view?: FC<NativeButtonViewProps>;
    /** Reserve a fixed layout slot for the original artwork when no view is supplied. */
    readonly slot?: { readonly width: number; readonly height: number };
    /** Fit the view to the stock location when another layout already owns the native button. */
    readonly placement?: "native";
}

interface ButtonState {
    readonly label: SignalRef<string>;
    readonly disabled: SignalRef<boolean>;
    readonly selected: SignalRef<boolean>;
    readonly visible: SignalRef<boolean>;
    readonly ready: SignalRef<boolean>;
    readonly width: SignalRef<number>;
    readonly height: SignalRef<number>;
}

interface StockButtonBinding {
    readonly source: NativeButtonSource;
    readonly state: ButtonState;
    readonly customArt: boolean;
    readonly measureStock: boolean;
    readonly placement?: NativeButtonProps["placement"];
}

type Refresh = (this: void) => void;
interface ButtonClaim {
    held: boolean;
    readonly waiting: OwnedSet<Refresh>;
}
const claims = weakKeys({});
const stockScripts = ["OnShow", "OnHide", "OnSizeChanged", "OnEnable", "OnDisable", "OnEnter", "OnLeave", "OnMouseDown", "OnMouseUp"] as const;
const placementJob = { lane: "normal", label: "Place native button" } as const;
type StockScript = (typeof stockScripts)[number];

function buttonClaim(button: Button) {
    let claim = rawField<ButtonClaim>(claims, button);
    if (claim === undefined) {
        claim = { held: false, waiting: ownedSet<Refresh>() };
        setRawField(claims, button, claim);
    }
    return claim;
}

declare module "../src/elements" {
    interface NativeElementBindings {
        button: StockButtonBinding;
    }
}

/** Place a live WoW button using the layout and CSS of a JSX button. */
export function NativeButton(this: void, { source, view, placement, slot }: NativeButtonProps & { readonly source: NativeButtonSource }): Element<"button"> {
    const state: ButtonState = {
        label: ref(""), disabled: ref(false), selected: ref(false), visible: ref(false), ready: ref(false), width: ref(1), height: ref(1),
    };
    const visual = view === undefined
        ? createElement("button", { unstyled: true, opacity: 0, width: slot?.width ?? state.width, height: slot?.height ?? state.height })
        : view({ label: state.label, disabled: state.disabled, selected: state.selected });
    if (visual.kind !== "button") throw new Error("A native button view must render a <button>");
    const authoredShown = visual.props.shown;
    const shown = derived(() => {
        if (!state.visible.value) return false;
        if (typeof authoredShown === "boolean" || authoredShown === undefined) return authoredShown ?? true;
        const value = reveal(authoredShown.value);
        return typeof value === "boolean" ? value : value?.ok === true && reveal(value.value) === true;
    });
    return {
        ...visual as OwnedRecord<typeof visual>,
        props: { ...visual.props as OwnedRecord<typeof visual.props>, shown, nativeBinding: { source, state, customArt: view !== undefined, measureStock: view === undefined && slot === undefined, placement } },
    };
}

function report(result: Result<unknown>) {
    if (!result.ok) api.geterrorhandler()(result.reason);
}

function fadeStockArtwork(button: Button, skin: NativeWindowSkin): Failure | undefined {
    const labels = visitNativeFontStrings(button, label => {
        const faded = skin.fade(label);
        if (!faded.ok) return faded;
    });
    if (!labels.ok) return labels;
    for (const raw of [...button.GetRegions()]) {
        const texture = asTexture(raw);
        if (texture === undefined) continue;
        const faded = skin.fade(texture);
        if (!faded.ok) return faded;
    }
}

interface ActiveButton {
    readonly button: Button;
    readonly owner: RuntimeScope;
    readonly skin: NativeWindowSkin;
    readonly layer: ReturnType<typeof createNativeButtonLayer>;
}

/** @internal The visual widget never owns the hit target or writes the stock input scripts. */
export function bindStockButton(this: void, visual: Button, binding: StockButtonBinding, scope: RuntimeScope,
    paint: ElementStyleInput | undefined, stageInitialLayout?: StageInitialLayout): Failure | undefined {
    const { source, state, customArt, measureStock, placement } = binding;
    const rail = placement === "native" ? undefined : source.layout;
    let active: ActiveButton | undefined;
    let waiting: ButtonClaim | undefined;
    let measured = false;
    let rectRetries = 0;

    function invalidate(this: void) { state.ready.value = false; }

    function restore(current: ActiveButton): Result<boolean> {
        const styled = current.skin.restore();
        if (!styled.ok || !styled.value) return styled;
        const geometry = rail?.release(current.button);
        if (geometry !== undefined && (!geometry.ok || !geometry.value)) return geometry;
        return current.layer.restore();
    }

    function place(this: void): Failure | undefined {
        const current = active;
        if (current === undefined || !canWriteRegion(visual) || !canWriteRegion(current.button)) return;
        const { button, skin } = current;
        const target = placement === "native" ? button : visual;
        const moved = placement === "native" ? visual : button;
        const hasLayout = reveal(visual.IsVisible()) === true && (readFrameWidth(target) ?? 0) > 0 && (readFrameHeight(target) ?? 0) > 0;
        const waitingForRect = hasLayout && source.stageInitialPlacement === true && reveal(target.IsRectValid?.()) === false;
        if (!hasLayout || waitingForRect) {
            invalidate();
            const restored = restore(current);
            if (!restored.ok) return restored;
            // Recheck after the final anchor repair even if placement runs first on that frame.
            if (waitingForRect && rectRetries <= nativeAnchorRepairFrames) {
                rectRetries++;
                hostFrames(scope).queue(binding, enqueuePlacement, placementJob);
            }
            return;
        }
        rectRetries = 0;
        if (measureStock && !measured) return;
        const placed = rail === undefined ? skin.place(moved, buttonFill(target)) : rail.place(button, visual, invalidate);
        if (!placed.ok || !placed.value) {
            invalidate();
            if (!placed.ok) return placed;
            return;
        }
        if (placement !== "native") {
            const layered = current.layer.fit(visual);
            if (!layered.ok || !layered.value) {
                invalidate();
                const restored = restore(current);
                if (!restored.ok) return restored;
                if (!layered.ok) return layered;
                return;
            }
        }
        // A stock rail paints new faces on hover and restores texture alpha on leave.
        // Its input frame is separate from the JSX artwork, so mask the whole stock subtree once.
        if (customArt && rail !== undefined) {
            const masked = skin.fade(button);
            if (!masked.ok || !masked.value) {
                invalidate();
                return masked.ok ? undefined : masked;
            }
            // Stock counters and icon borders can be drawn independently of frame alpha.
            // Keep their own alphas in the same reversible skin as the input frame.
        }
        const artwork = customArt ? fadeStockArtwork(button, skin) : undefined;
        state.ready.value = artwork === undefined;
        return artwork;
    }
    const update = createProtectedLayoutUpdate(place, { scope, label: "Native button placement" });
    if (!update.ok) return update;
    const request = update.value.request;
    function enqueuePlacement(this: void) {
        // First placement can run a frame after login, already in lockdown. Rail
        // placement checks the entire anchor chain before writing any button.
        if (active && rail && isCombatLocked() && canPlaceStockRailInCombat(rail)) {
            const failure = place();
            if (failure || state.ready.value) return failure;
        }
        const placed = request();
        if (!placed.ok) return placed;
    }
    function placeInitial(this: void) {
        if (!scope.isActive()) return;
        const failure = enqueuePlacement();
        if (failure === undefined && state.visible.value && !state.ready.value && rectRetries === 0) {
            hostFrames(scope).queue(binding, enqueuePlacement, placementJob);
        }
        return failure;
    }
    function placeSoon(this: void) {
        if (!scope.isActive()) return;
        rectRetries = 0;
        if (source.stageInitialPlacement === true && stageInitialLayout?.(placeInitial) === true) return;
        hostFrames(scope).queue(binding, enqueuePlacement, placementJob);
    }
    const cleanup = scope.onDispose(() => hostFrames(scope).cancel(binding));
    if (!cleanup.ok) return cleanup;

    function measure(button: Button) {
        const width = readFrameWidth(button);
        const height = readFrameHeight(button);
        const stockScale = readFrameScale(button);
        const viewScale = readFrameScale(visual);
        if (width === undefined || height === undefined || width <= 0 || height <= 0
            || stockScale === undefined || stockScale <= 0 || viewScale === undefined || viewScale <= 0) return;
        const scale = stockScale / viewScale;
        const nextWidth = width * scale;
        const nextHeight = height * scale;
        if (!Number.isFinite(nextWidth) || !Number.isFinite(nextHeight)) return;
        measured = true;
        if (Math.abs(state.width.value - nextWidth) > 0.01) state.width.value = nextWidth;
        if (Math.abs(state.height.value - nextHeight) > 0.01) state.height.value = nextHeight;
    }

    function refreshState(this: void) {
        const button = active?.button;
        if (!canAccessRegion(button)) {
            state.visible.value = false;
            return;
        }
        const mode = reveal(button.GetButtonState());
        const disabled = reveal(button.IsEnabled()) === false || mode === "DISABLED";
        const selected = mode === "PUSHED";
        state.label.value = reveal(button.GetText()) ?? "";
        state.disabled.value = disabled;
        state.selected.value = selected;
        paint?.set("disabled", disabled);
        paint?.set("checked", selected);
        const visible = reveal(button.IsVisible()) === true;
        if (!visible) {
            paint?.set("hover", false);
            paint?.set("active", false);
        }
        state.visible.value = visible;
    }

    function refreshVisibility(this: void) {
        const button = active?.button;
        if (measureStock && canAccessRegion(button)) measure(button);
        refreshState();
        placeSoon();
    }

    function watchButton(button: Button, owner: RuntimeScope): Result<unknown> {
        for (const script of ["OnShow", "OnHide"] as const) {
            const hooked = hookScript(button, script, refreshVisibility, owner);
            if (!hooked.ok) return hooked;
        }
        if (measureStock) {
            const sized = hookScript(button, "OnSizeChanged", refreshVisibility, owner);
            if (!sized.ok) return sized;
        }
        for (const script of ["OnEnable", "OnDisable"] as const) {
            const hooked = hookScript(button, script, refreshVisibility, owner);
            if (!hooked.ok) return hooked;
        }
        const enter = hookScript(button, "OnEnter", () => paint?.set("hover", true), owner);
        if (!enter.ok) return enter;
        const leave = hookScript(button, "OnLeave", () => {
            paint?.set("hover", false);
            paint?.set("active", false);
        }, owner);
        if (!leave.ok) return leave;
        const down = hookScript(button, "OnMouseDown", () => paint?.set("active", !state.disabled.value), owner);
        if (!down.ok) return down;
        const up = hookScript(button, "OnMouseUp", () => paint?.set("active", false), owner);
        if (!up.ok) return up;
        const selected = hookSecureMethod(button, "SetButtonState", refreshState, owner);
        if (!selected.ok) return selected;
        const label = hookSecureMethod(button, "SetText", refreshState, owner);
        if (!label.ok) return label;
        const pending = ownedSet<StockScript>();
        const reattach = createProtectedLayoutUpdate(() => {
            for (const script of pending) {
                const restored = restoreReplacedScriptHook(button, script);
                if (!restored.ok) return restored;
                pending.delete(script);
            }
        }, { scope: owner, label: "Restore stock button script observers" });
        if (!reattach.ok) return reattach;
        const reattachAfterCombat = reattach.value.request;
        return hookSecureMethod(button, "SetScript", (_, raw) => {
            const script = reveal(raw) as StockScript | undefined;
            if (script === undefined || !stockScripts.includes(script)) return;
            if (canWriteRegion(button)) report(restoreReplacedScriptHook(button, script));
            else {
                pending.add(script);
                report(reattachAfterCombat());
            }
        }, owner);
    }

    function refresh(this: void) {
        if (!scope.isActive()) return;
        waiting?.waiting.delete(refresh);
        waiting = undefined;
        const next = source.read();
        if (next !== active?.button) {
            const previous = active;
            active = undefined;
            measured = false;
            state.ready.value = false;
            previous?.owner.dispose();
            paint?.set("hover", false);
            paint?.set("active", false);
            if (canAccessRegion(next) && !canWriteRegion(next)) {
                state.visible.value = false;
                report(retry.request());
                return;
            }
            if (canAccessRegion(next)) {
                const claim = buttonClaim(next);
                if (claim.held) {
                    waiting = claim;
                    claim.waiting.add(refresh);
                    state.visible.value = false;
                    return;
                }
                const owner = scope.fork();
                const skin = createNativeWindowSkin(owner);
                if (skin.ok) {
                    const watched = watchButton(next, owner);
                    if (watched.ok) {
                        const nextActive = { button: next, owner, skin: skin.value, layer: createNativeButtonLayer(next) };
                        const registered = owner.onDispose(() => finishProtectedRestore(() => {
                            const restored = restore(nextActive);
                            if (!restored.ok || !restored.value) return restored;
                            claim.held = false;
                            for (const refreshWaiting of [...claim.waiting]) refreshWaiting();
                            return ok(true);
                        }));
                        if (registered.ok) {
                            claim.held = true;
                            active = nextActive;
                        } else report(registered);
                    } else report(watched);
                } else {
                    report(skin);
                }
                if (active === undefined) owner.dispose();
            }
        }
        refreshVisibility();
    }

    const deferred = createProtectedLayoutUpdate(refresh, { scope, label: "Bind native button" });
    if (!deferred.ok) return deferred;
    const retry = deferred.value;
    const unsubscribe = scope.onDispose(() => waiting?.waiting.delete(refresh));
    if (!unsubscribe.ok) return unsubscribe;
    visual.EnableMouse(false);
    for (const script of ["OnShow", "OnHide", "OnSizeChanged"] as const) {
        const hooked = hookScript(visual, script, placeSoon, scope);
        if (!hooked.ok) return hooked;
    }
    const observed = source.observe?.(scope, refresh);
    if (observed?.ok === false) return observed;
    refresh();
}
