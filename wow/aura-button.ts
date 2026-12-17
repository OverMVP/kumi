import { planAnimation, type AnimationSpec } from "../animation/spec";
import { isReducedMotion } from "../animation/motion-policy";
import { populateAnimation } from "./animation";
import { fail, ok, type Result } from "../src/result";
import type { AnimationGroup, Frame, Texture } from "./frames";
import { api, type WoWGlobals } from "./native";
import { protect } from "./protect";

type NativeEnums = WoWGlobals["Enum"];
type DispelTextureStyle = keyof NativeEnums["CustomAuraButtonDispelTypeTextureStyle"];
type StealableFilter = keyof NativeEnums["CustomAuraButtonDispelTypeStealableFilter"];

export type AuraDispelColorMap = Readonly<Partial<Record<string, object>>>;

interface NativeDispelTextureOptions {
    style: number;
    showWhenHarmful: boolean;
    showWhenHelpful: boolean;
    showWithoutDispelType: boolean;
    stealableFilter?: number;
    customDispelColorMap?: AuraDispelColorMap;
}

export interface AuraDispelTarget {
    AddDispelTypeTexture?(this: object, texture: Texture, options: NativeDispelTextureOptions): void;
}

interface AuraAnimationTarget {
    AddAuraShownAnimation?(this: object, group: AnimationGroup): void;
}

/** Give an initialized animation group to the client for the lifetime of the displayed aura. */
export function bindAuraShownAnimation(this: void, button: Frame & AuraAnimationTarget, group: AnimationGroup): Result<void> {
    const bind = button.AddAuraShownAnimation;
    if (bind === undefined) return fail("Aura visibility animations are unavailable");
    return protect(() => bind.call(button, group));
}

export type PreparedAuraAnimation = (this: void, button: Frame & AuraAnimationTarget, texture: Texture,
    existing?: AnimationGroup) => Result<AnimationGroup | undefined>;

/** Plan once per artwork. The native button owns playback, including subsequent reuse.
 * Pass a previously cleared group only for the same button and texture. */
export function prepareAuraAnimation(this: void, spec: AnimationSpec): PreparedAuraAnimation {
    const plan = planAnimation(spec);
    return (button, texture, existing) => {
        if (!plan.ok) return plan;
        if (button.AddAuraShownAnimation === undefined || isReducedMotion()) return ok(undefined);
        return protect(() => {
            const group = existing ?? texture.CreateAnimationGroup();
            populateAnimation(group, plan.value, 1);
            if (existing === undefined) button.AddAuraShownAnimation!(group);
            return group;
        });
    };
}

/** Keep the client's registration but remove its tracks before switching to static art. */
export function clearAuraAnimation(this: void, group: AnimationGroup) {
    return protect(() => {
        group.Stop();
        group.RemoveAnimations();
    });
}

export interface AuraDispelTextureOptions {
    style?: DispelTextureStyle;
    showWhenHarmful?: boolean;
    showWhenHelpful?: boolean;
    showWithoutDispelType?: boolean;
    stealableFilter?: StealableFilter;
    colors?: AuraDispelColorMap;
    fallbackToDefaultColors?: boolean;
    /** Tint to retain if registration fails. */
    fallbackTint?: readonly [red: number, green: number, blue: number, alpha: number];
}

/** Register a native tint or icon. The client selects and colors the region from the aura it displays. */
export function bindAuraDispelTexture(button: Frame & AuraDispelTarget, texture: Texture, options: AuraDispelTextureOptions = {}): Result<void> {
    const add = button.AddDispelTypeTexture;
    const style = api.Enum?.CustomAuraButtonDispelTypeTextureStyle?.[options.style ?? "PreserveAsset"];
    if (add === undefined || style === undefined) return fail("Aura dispel textures are unavailable");
    const filter = options.stealableFilter;
    const stealableFilter = filter === undefined ? undefined : api.Enum?.CustomAuraButtonDispelTypeStealableFilter?.[filter];
    if (filter !== undefined && stealableFilter === undefined) return fail("Aura stealable filter is unavailable");
    const settings: NativeDispelTextureOptions = {
        style,
        showWhenHarmful: options.showWhenHarmful ?? true,
        showWhenHelpful: options.showWhenHelpful ?? false,
        showWithoutDispelType: options.showWithoutDispelType ?? false,
        stealableFilter,
    };
    const result = protect(() => {
        texture.SetVertexColor(1, 1, 1, 1);
        const nativeOptions = options.colors === undefined ? settings : { ...settings, customDispelColorMap: options.colors };
        add.call(button, texture, nativeOptions);
    });
    if (result.ok) return result;
    const fallback = options.colors === undefined || options.fallbackToDefaultColors === false
        ? result : protect(() => add.call(button, texture, settings));
    if (!fallback.ok && options.fallbackTint !== undefined) {
        const [red, green, blue, alpha] = options.fallbackTint;
        protect(() => texture.SetVertexColor(red, green, blue, alpha));
    }
    return fallback;
}

interface AuraTooltipTarget {
    SetHideTooltipInCombat?(this: object, hidden: boolean): void;
}

export type AuraTooltipMode = "shown" | "combat" | "hidden";

/** Configure hover while letting clicks pass through to the unit frame below the aura. */
export function configureAuraMouse(button: Frame & AuraTooltipTarget, mode: AuraTooltipMode): Result<void> {
    const setTooltip = button.SetHideTooltipInCombat;
    const tooltip = mode !== "hidden" && setTooltip !== undefined
        ? protect(() => setTooltip.call(button, mode === "combat"))
        : undefined;
    const hover = protect(() => button.SetMouseMotionEnabled?.(mode !== "hidden"));
    // Configuring tooltips may re-enable clicks. Attempt this last even when a tooltip call fails.
    const clicks = protect(() => button.SetMouseClickEnabled?.(false));
    if (tooltip !== undefined && !tooltip.ok) return tooltip;
    return !hover.ok ? hover : clicks;
}
