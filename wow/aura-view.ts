import type { ElementRef, UIElement } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { fail, ok } from "../src/result";
import { appContext } from "./app-ui";
import { configureAuraMouse } from "./aura-button";
import type { AuraButton } from "./aura-container";
import { bindAuraDurationText, bindAuraStackText, type AuraDurationTextOptions } from "./aura-countdown";
import type { FontString, FrameMap, Texture } from "./frames";
import { protect } from "./protect";
import { mountNative, type NativeViewOptions } from "./view";

export interface AuraButtonRegions {
    readonly icon: ElementRef<"image">;
    readonly count: ElementRef<"text">;
    readonly duration: ElementRef<"text">;
    readonly cooldown: ElementRef<"cooldown">;
}

/** A rectangular display can omit the stock icon and the labels it does not draw. */
export interface AuraButtonLayout {
    readonly width: number;
    readonly height: number;
    readonly icon?: false;
    readonly count?: false;
    readonly duration?: false | AuraDurationTextOptions;
}

/** Mount static JSX regions before Blizzard binds and restricts the button. */
export function mountAuraButton(this: void, button: AuraButton, size: number | AuraButtonLayout,
    render: (this: void, regions: AuraButtonRegions) => UIElement) {
    const context = appContext();
    if (context === undefined) return fail("Aura buttons require a running addon");
    const layout: AuraButtonLayout = typeof size === "number" ? { width: size, height: size } : size;
    const { width, height } = layout;
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return fail("Invalid aura button size");
    const sized = protect(() => button.SetSize(width, height));
    if (!sized.ok) return sized;
    let icon: Texture | undefined;
    let count: FontString | undefined;
    let duration: FontString | undefined;
    let cooldown: FrameMap["Cooldown"] | undefined;
    const mounted = mountNative(button, context.runtime, () => render({
        icon: region => { icon = region; },
        count: region => { count = region; },
        duration: region => { duration = region; },
        cooldown: region => { cooldown = region; },
    }), { ...context.theme as OwnedRecord<NativeViewOptions>, regionsOnly: "native-owned" });
    if (!mounted.ok) return mounted;
    const image = icon, stack = count, clock = duration, swipe = cooldown;
    // Stop JSX bindings while the regions are still readable. Native updates own them from here.
    const stopped = mounted.value.dispose();
    if (!stopped.ok) return stopped;
    const setIcon = layout.icon === false ? undefined : button.SetIcon;
    const setCooldown = swipe === undefined ? undefined : button.SetDurationCooldown;
    if (layout.icon !== false && (image === undefined || setIcon === undefined)) return fail("Aura button icon region is unavailable");
    if (swipe !== undefined && setCooldown === undefined) return fail("Aura duration cooldowns are unavailable");
    if (layout.count !== false && (stack === undefined || button.SetApplicationCount === undefined)) return fail("Aura button count region is unavailable");
    if (layout.duration !== false && (clock === undefined || button.SetDurationText === undefined)) return fail("Aura button duration region is unavailable");
    if (image !== undefined && setIcon !== undefined) {
        const iconBound = protect(() => setIcon.call(button, image));
        if (!iconBound.ok) return iconBound;
    }
    if (swipe !== undefined && setCooldown !== undefined) {
        const bound = protect(() => setCooldown.call(button, swipe));
        if (!bound.ok) return bound;
    }
    if (layout.count !== false && stack !== undefined) {
        const stackBound = bindAuraStackText(button, stack);
        if (!stackBound.ok) return stackBound;
    }
    const clockBound = clock === undefined || layout.duration === false ? ok(undefined) : bindAuraDurationText(button, clock, layout.duration);
    return clockBound.ok ? configureAuraMouse(button, "shown") : clockBound;
}
