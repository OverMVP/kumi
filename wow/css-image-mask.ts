import { bindValue } from "../src/bindings";
import type { Binding } from "../src/elements";
import { setMaskPath } from "./texture-fill";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { cssTexturePath } from "./css-background-image";
import { api } from "./native";
import type { Frame, MaskTexture, Texture } from "./frames";

export function mountImageMask(scope: RuntimeScope, parent: Frame, texture: Texture, source: { path: Binding<string>; slice?: number },
    nativeOwned = false, ref?: (this: void, mask?: MaskTexture) => void): Result<void> {
    if (typeof parent.CreateMaskTexture !== "function" || typeof texture.AddMaskTexture !== "function"
        || typeof texture.RemoveMaskTexture !== "function") return fail("CSS mask-image requires native texture masks");

    let mask: MaskTexture | undefined;
    let attached = false;
    if (!nativeOwned || ref !== undefined) {
        const cleanup = scope.onDispose(() => {
            if (mask === undefined) return;
            if (attached) ref?.(undefined);
            if (nativeOwned) return;
            if (attached) texture.RemoveMaskTexture(mask);
            mask.Hide();
        });
        if (!cleanup.ok) return cleanup;
    }
    const applied = scope.protect(() => {
        const target = parent.CreateMaskTexture();
        mask = target;
        if (typeof source.path === "string") {
            if (!setMaskPath(target, cssTexturePath(source.path))) return fail(`Could not load CSS mask image ${source.path}`);
        } else {
            const failure = bindValue(scope, source.path, updateMask, undefined, undefined, target);
            if (failure !== undefined) return failure;
        }
        if (source.slice !== undefined) {
            const margin = source.slice;
            target.SetTextureSliceMargins(margin, margin, margin, margin);
            target.SetTextureSliceMode(api.Enum.UITextureSliceMode.Stretched);
        }
        target.SetAllPoints(texture);
        texture.AddMaskTexture(target);
        attached = true;
        ref?.(target);
        return ok(undefined);
    });
    const result = applied.ok ? applied.value : applied;
    if (!result.ok && nativeOwned && mask !== undefined) scope.protect(() => mask?.Hide());
    return result;
}

function updateMask(this: void, path: string, mask: MaskTexture) {
    if (!setMaskPath(mask, cssTexturePath(path))) throw new Error("Could not load mask image " + path);
}
