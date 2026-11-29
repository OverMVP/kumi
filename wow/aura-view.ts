import type { ElementRef, UIElement } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { fail } from "../src/result";
import { appContext } from "./app-ui";
import { configureAuraMouse } from "./aura-button";
import type { AuraButton } from "./aura-container";
import { bindAuraDurationText, bindAuraStackText } from "./aura-countdown";
import type { FontString, FrameMap, Texture } from "./frames";
import { protect } from "./protect";
import { mountNative, type NativeViewOptions } from "./view";

export interface AuraButtonRegions {
    readonly icon: ElementRef<"image">;
    readonly count: ElementRef<"text">;
    readonly duration: ElementRef<"text">;
    readonly cooldown: ElementRef<"cooldown">;
}

/** Mount static JSX regions before Blizzard binds and restricts the button. */
export function mountAuraButton(this: void, button: AuraButton, size: number,
    render: (this: void, regions: AuraButtonRegions) => UIElement) {
    const context = appContext();
    if (context === undefined) return fail("Aura buttons require a running addon");
    if (!Number.isFinite(size) || size <= 0) return fail("Invalid aura button size");
    const sized = protect(() => button.SetSize(size, size));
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
    if (image === undefined || stack === undefined || clock === undefined || button.SetIcon === undefined) {
        return fail("Aura button display regions are unavailable");
    }
    const setIcon = button.SetIcon;
    const iconBound = protect(() => setIcon.call(button, image));
    if (!iconBound.ok) return iconBound;
    if (swipe !== undefined) {
        const setCooldown = button.SetDurationCooldown;
        if (setCooldown === undefined) return fail("Aura duration cooldowns are unavailable");
        const bound = protect(() => setCooldown.call(button, swipe));
        if (!bound.ok) return bound;
    }
    const stackBound = bindAuraStackText(button, stack);
    if (!stackBound.ok) return stackBound;
    const clockBound = bindAuraDurationText(button, clock);
    return clockBound.ok ? configureAuraMouse(button, "shown") : clockBound;
}
