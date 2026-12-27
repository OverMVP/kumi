import type { ElementRef, UIElement } from "../src/elements";
import { fail, ok } from "../src/result";
import { appContext } from "./app-ui";
import { bindAuraDispelTexture, type AuraDispelTextureOptions, type PreparedAuraAnimation, type AuraTooltipMode, configureAuraMouse } from "./aura-button";
import type { AuraButton } from "./aura-container";
import { bindAuraDurationText, bindAuraStackText, type AuraDurationTextOptions, type AuraStackTextOptions } from "./aura-countdown";
import type { FontString, FrameMap, Texture } from "./frames";
import { protect } from "./protect";
import { mountNativeArtwork } from "./view";

export interface AuraButtonRegions {
    dispel?(this: void, texture?: Texture, options?: AuraDispelTextureOptions, animation?: PreparedAuraAnimation): void;
    readonly icon: ElementRef<"image">;
    readonly applications?: ElementRef<"statusbar">;
    readonly count: ElementRef<"text">;
    readonly duration: ElementRef<"text">;
    readonly cooldown: ElementRef<"cooldown">;
}

/** A rectangular display can omit the stock icon and the labels it does not draw. */
export interface AuraButtonLayout {
    readonly width: number;
    readonly height: number;
    readonly icon?: false;
    readonly optionalLabels?: boolean;
    /** Let the game drive the captured bar, including while stacks are secret. */
    readonly applications?: Parameters<NonNullable<AuraButton["SetApplicationBar"]>>[1];
    readonly count?: false | AuraStackTextOptions;
    readonly duration?: false | AuraDurationTextOptions;
    readonly tooltip?: AuraTooltipMode;
}

/** Mount static JSX regions before Blizzard binds and restricts the button. */
export function mountAuraButton(this: void, button: AuraButton, size: number | AuraButtonLayout,
    render: (this: void, regions: AuraButtonRegions) => UIElement) {
    return createInitializer<undefined>(size, render)(button, undefined);
}

/**
 * Prepare one immutable JSX shape for repeated synchronous native initializers.
 * Render must be pure and independent of per-button data. Read current() only
 * in ref callbacks. Use mountAuraButton for dynamic trees or setup hooks.
 */
export function prepareAuraButton<T extends object>(this: void, size: number | AuraButtonLayout,
    render: (this: void, regions: AuraButtonRegions, current: (this: void) => T) => UIElement) {
    return createInitializer<T>(size, render, {});
}

function createInitializer<T>(size: number | AuraButtonLayout,
    render: (this: void, regions: AuraButtonRegions, current: (this: void) => T) => UIElement, prepared?: { tree?: UIElement }) {
    const layout: AuraButtonLayout = typeof size === "number" ? { width: size, height: size } : size;
    const { width, height } = layout;
    let active = false;
    let current: T | undefined;
    let dispel: Texture | undefined;
    let shown: PreparedAuraAnimation | undefined;
    let style: AuraDispelTextureOptions | undefined;
    let icon: Texture | undefined;
    let applications: FrameMap["StatusBar"] | undefined;
    let count: FontString | undefined;
    let duration: FontString | undefined;
    let cooldown: FrameMap["Cooldown"] | undefined;
    const capture: AuraButtonRegions = {
        dispel: (region, options, animation) => { dispel = region; style = options; shown = animation; },
        icon: region => { icon = region; },
        applications: region => { applications = region; },
        count: region => { count = region; },
        duration: region => { duration = region; },
        cooldown: region => { cooldown = region; },
    };
    const read = () => current as T;
    const build = () => render(capture, read);
    return (button: AuraButton, target: T) => {
        const context = appContext();
        if (context === undefined) return fail("Aura buttons require a running addon");
        if (active) return fail("Cannot reenter an aura initializer");
        if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return fail("Invalid aura button size");
        const sized = protect(() => button.SetSize(width, height));
        if (!sized.ok) return sized;
        active = true;
        current = target;
        const mounted = mountNativeArtwork(button, context.runtime, build, context.theme, prepared);
        const bar = applications;
        const image = icon, stack = count, border = dispel, clock = duration, swipe = cooldown, options = style, animation = shown;
        // Clear JSX refs before handing the saved handles to the native owner.
        const stopped = mounted.ok ? mounted.value.dispose() : mounted;
        active = false;
        current = undefined;
        icon = undefined;
        applications = undefined;
        count = undefined;
        dispel = undefined;
        duration = undefined;
        cooldown = undefined;
        style = undefined;
        shown = undefined;
        if (!stopped.ok) return stopped;
        const bound = bindRegions(button, layout, image, stack, border, clock, swipe, options, bar);
        // Optional motion must never prevent an otherwise valid static button.
        if (bound.ok && border !== undefined && animation !== undefined) animation(button, border);
        return bound;
    };
}

function bindRegions(button: AuraButton, layout: AuraButtonLayout, image?: Texture, stack?: FontString, border?: Texture,
    clock?: FontString, swipe?: FrameMap["Cooldown"], style?: AuraDispelTextureOptions, bar?: FrameMap["StatusBar"]) {
    const setIcon = layout.icon === false ? undefined : button.SetIcon;
    const setCooldown = swipe === undefined ? undefined : button.SetDurationCooldown;
    if (layout.icon !== false && (image === undefined || setIcon === undefined)) return fail("Aura button icon region is unavailable");
    if (swipe !== undefined && setCooldown === undefined) return fail("Aura duration cooldowns are unavailable");
    if (layout.count !== false && (!layout.optionalLabels || stack !== undefined) && (stack === undefined || button.SetApplicationCount === undefined)) return fail("Aura button count region is unavailable");
    if (layout.duration !== false && (!layout.optionalLabels || clock !== undefined) && (clock === undefined || button.SetDurationText === undefined)) return fail("Aura button duration region is unavailable");
    const range = layout.applications;
    if (range !== undefined) {
        const bind = button.SetApplicationBar;
        if (bar === undefined || bind === undefined) return fail("Aura application bars are unavailable");
        if (range.minApplications < 0 || range.minApplications >= range.maxApplications) return fail("Invalid aura application range");
        const attached = protect(() => bind.call(button, bar, range));
        if (!attached.ok) return attached;
    }
    if (border !== undefined) {
        const bound = bindAuraDispelTexture(button, border, style);
        if (!bound.ok) return bound;
    }
    if (image !== undefined && setIcon !== undefined) {
        const iconBound = protect(() => setIcon.call(button, image));
        if (!iconBound.ok) return iconBound;
    }
    if (swipe !== undefined && setCooldown !== undefined) {
        const bound = protect(() => setCooldown.call(button, swipe));
        if (!bound.ok) return bound;
    }
    if (layout.count !== false && stack !== undefined) {
        const stackBound = bindAuraStackText(button, stack, layout.count);
        if (!stackBound.ok) return stackBound;
    }
    const clockBound = clock === undefined || layout.duration === false ? ok(undefined) : bindAuraDurationText(button, clock, layout.duration);
    return clockBound.ok ? configureAuraMouse(button, layout.tooltip ?? "shown") : clockBound;
}
