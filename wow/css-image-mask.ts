import type { CssV1Style } from "../src/css-v1";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { cssTexturePath } from "./css-background-image";
import { api } from "./native";
import type { Frame, MaskTexture, Texture } from "./frames";

export function mountImageMask(scope: RuntimeScope, parent: Frame, texture: Texture, source: NonNullable<CssV1Style["maskImage"]> & { slice?: number },
    nativeOwned = false): Result<void> {
    if (typeof parent.CreateMaskTexture !== "function" || typeof texture.AddMaskTexture !== "function"
        || typeof texture.RemoveMaskTexture !== "function") return fail("CSS mask-image requires native texture masks");

    let mask: MaskTexture | undefined;
    let attached = false;
    if (!nativeOwned) {
        const cleanup = scope.onDispose(() => {
            if (mask === undefined) return;
            if (attached) texture.RemoveMaskTexture(mask);
            mask.Hide();
        });
        if (!cleanup.ok) return cleanup;
    }
    const applied = scope.protect(() => {
        const target = parent.CreateMaskTexture();
        mask = target;
        const path = cssTexturePath(source.path);
        if (target.SetTexture(path, "CLAMPTOBLACKADDITIVE", "CLAMPTOBLACKADDITIVE") === false) {
            return fail(`Could not load CSS mask image ${source.path}`);
        }
        if (source.slice !== undefined) {
            const margin = source.slice;
            target.SetTextureSliceMargins(margin, margin, margin, margin);
            target.SetTextureSliceMode(api.Enum.UITextureSliceMode.Stretched);
        }
        target.SetAllPoints(texture);
        texture.AddMaskTexture(target);
        attached = true;
        return ok(undefined);
    });
    const result = applied.ok ? applied.value : applied;
    if (!result.ok && nativeOwned && mask !== undefined) scope.protect(() => mask?.Hide());
    return result;
}
