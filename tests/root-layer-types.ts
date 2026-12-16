import type { Runtime } from "../src/runtime";
import type { Lifetime, UIElement } from "../src";
import { mountNative } from "../wow/view";
import { type FrameParent, type FrameStrata, type NativeRootLayer } from "../wow";

export function checkRootLayer(parent: FrameParent, runtime: Runtime, render: (this: void, scope: Lifetime) => UIElement) {
    const strata: FrameStrata = "FULLSCREEN_DIALOG";
    const rootLayer: NativeRootLayer = { strata, level: 0 };
    mountNative(parent, runtime, render, { rootLayer });
    mountNative(parent, runtime, render, { rootLayer: { strata: "TOOLTIP" } });
    // @ts-expect-error Only native strata names are accepted.
    mountNative(parent, runtime, render, { rootLayer: { strata: "MODAL" } });
}
