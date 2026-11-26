import type { Binding } from "../src/elements";
import type { NativeImageLayer } from "../src/images";
import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import type { RuntimeScope } from "../src/runtime";
import type { Frame, Texture } from "./frames";
import { readLayoutValue, validateLayoutParent } from "./layout-view";
import { anchorNativeRegion } from "./native-placement";

interface MountedLayer {
    texture: Texture;
    layout?: NativeImageLayer;
}

export function mountImageLayers(frame: Frame, scope: RuntimeScope, source: Binding<readonly NativeImageLayer[]>) {
    const mounted = ownedArray<MountedLayer>();
    let visible = 0;
    scope.onDispose(() => {
        for (const { texture } of mounted) texture.Hide();
    });
    const observed = scope.watchEffect(() => {
        const next = readLayoutValue(source);
        if (!next.ok) return next;
        const layers = next.value as OwnedReadonlyArray<NativeImageLayer> | undefined;
        if (layers === undefined || visible === 0 && layers.length === 0) return;
        const anchor = validateLayoutParent(frame, frame, "absolute");
        if (!anchor.ok) return anchor;
        for (let index = 0; index < layers.length; index++) {
            const layout = layers[index];
            let layer = mounted[index];
            if (layer === undefined) {
                const texture = frame.CreateTexture(undefined, "ARTWORK");
                layer = mounted[index] = { texture };
                texture.Hide();
                texture.SetSnapToPixelGrid?.(false);
                texture.SetTexelSnappingBias?.(0);
            }
            const { texture, layout: before } = layer;
            if (before !== layout) {
                if (before?.source !== layout.source) texture.SetTexture(layout.source);
                if (before?.width !== layout.width || before.height !== layout.height) {
                    texture.SetSize(Math.max(0.01, layout.width), Math.max(0.01, layout.height));
                }
                if (before?.x !== layout.x || before.y !== layout.y) {
                    if (before !== undefined) texture.ClearAllPoints();
                    anchorNativeRegion(texture, "TOPLEFT", frame, "TOPLEFT", layout.x, -layout.y);
                }
                layer.layout = layout;
            }
            if (index >= visible) texture.Show();
        }
        for (let index = layers.length; index < visible; index++) mounted[index].texture.Hide();
        visible = layers.length;
    });
    return observed.ok ? undefined : observed;
}
