import type { Runtime, RuntimeScope, UIElement } from "../src";
import { mountNative, type FrameParent, type FrameStrata, type NativeRootLayer } from "../wow";

export function checkRootLayer(parent: FrameParent, runtime: Runtime, render: (this: void, scope: RuntimeScope) => UIElement) {
    const strata: FrameStrata = "FULLSCREEN_DIALOG";
    const rootLayer: NativeRootLayer = { strata, level: 0 };
    mountNative(parent, runtime, render, { rootLayer });
    mountNative(parent, runtime, render, { rootLayer: { strata: "TOOLTIP" } });
    // @ts-expect-error Only native strata names are accepted.
    mountNative(parent, runtime, render, { rootLayer: { strata: "MODAL" } });
}
