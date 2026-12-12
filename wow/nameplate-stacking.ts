import { ownedWeakMap } from "../src/owned-collections";
import { canAccessRegion, canWriteRegion } from "./frame-access";
import { createFrame, type Frame } from "./frames";
import type { NativeNameplate } from "./nameplate-host";
import { reveal } from "./native";
import { anchorNativeRegion, fillNativeRegion } from "./native-placement";
import { protect } from "./protect";

export interface NameplateStackBounds {
    readonly width: number;
    readonly height: number;
    readonly offsetY: number;
}

interface StackRegion {
    readonly frame: Frame;
    owner?: NativeNameplate;
    bounds?: NameplateStackBounds;
}

// The client retains the frame and has no nil reset. A region must never travel
// with an addon slot or a pooled Blizzard UnitFrame to another carrier.
const regions = ownedWeakMap<Frame, StackRegion>();

export function applyStackBounds(this: void, host: NativeNameplate, bounds: NameplateStackBounds): boolean {
    const base = host.base;
    const result = protect(() => {
        if (!canAccessRegion(base) || typeof reveal(base.SetStackingBoundsFrame) !== "function") return false;
        if (base.GetUnit !== undefined && reveal(base.GetUnit()) !== host.unit) return false;
        let region = regions.get(base);
        if (region?.owner === host && region.bounds === bounds) return true;
        if (!canWriteRegion(base)) return false;
        if (region === undefined) {
            const frame = createFrame("Frame", undefined, base);
            // Stacking measures artwork. An empty frame has no rendered extent.
            const extent = frame.CreateTexture(undefined, "BACKGROUND");
            extent.SetColorTexture(1, 1, 1, 0);
            fillNativeRegion(extent, frame);
            region = { frame };
            regions.set(base, region);
        }
        const frame = region.frame;
        if (!canWriteRegion(frame)) return false;
        frame.ClearAllPoints();
        frame.SetSize(bounds.width, bounds.height);
        anchorNativeRegion(frame, "CENTER", base, "CENTER", 0, bounds.offsetY);
        base.SetStackingBoundsFrame?.(frame);
        region.owner = host;
        region.bounds = bounds;
        return true;
    });
    return result.ok && result.value;
}

export function releaseStackBounds(this: void, host: NativeNameplate): void {
    const region = regions.get(host.base);
    if (region?.owner !== host) return;
    region.owner = undefined;
    region.bounds = undefined;
    protect(() => {
        if (canWriteRegion(region.frame) && canAccessRegion(host.base)) fillNativeRegion(region.frame, host.base);
    });
}
