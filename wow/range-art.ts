import { fail, ok } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { createFrame, type FrameMap, type Texture } from "./frames";
import { isSecret, reveal } from "./native";
import { hookLayoutSize } from "./native-hooks";
import { protect } from "./protect";

/** Place the skin's hosts on the same travel interval as the native slider thumb. */
export function mountRangeArt(this: void, slider: FrameMap["Slider"], size: number, scope: RuntimeScope) {
    if (isSecret(size) || !Number.isFinite(size) || size <= 0) return fail("Invalid native slider thumb size");

    const nativeThumb = slider.CreateTexture(undefined, "OVERLAY");
    let previousThumb: { texture: Texture; shown: boolean } | undefined;
    const cleanup = scope.onDispose(() => {
        if (previousThumb === undefined) {
            nativeThumb.Hide();
            return;
        }
        const { texture, shown } = previousThumb;
        const current = protect(() => slider.GetThumbTexture());
        if (current.ok && !isSecret(current.value)) {
            if (current.value !== nativeThumb) {
                nativeThumb.Hide();
                return;
            }
            protect(() => slider.SetThumbTexture(texture));
            const restored = protect(() => slider.GetThumbTexture());
            if (restored.ok && !isSecret(restored.value) && restored.value === texture) {
                nativeThumb.Hide();
                texture.SetShown(shown);
                return;
            }
        }
        // Keep a visible native thumb when an existing one cannot be restored.
        nativeThumb.SetAlpha(1);
        nativeThumb.Show();
    });
    if (!cleanup.ok) return cleanup;
    nativeThumb.SetTexture("Interface\\Buttons\\WHITE8X8");
    nativeThumb.SetSize(size, size);

    const track = createFrame("Frame", undefined, slider);
    scope.onDispose(() => track.Hide());
    const fill = createFrame("Frame", undefined, slider);
    scope.onDispose(() => fill.Hide());
    const thumb = createFrame("Frame", undefined, slider);
    scope.onDispose(() => thumb.Hide());

    const level = reveal(slider.GetFrameLevel());
    if (level !== undefined) {
        track.SetFrameLevel(level + 1);
        fill.SetFrameLevel(level + 2);
        thumb.SetFrameLevel(level + 3);
    }

    track.SetHeight(size);
    track.SetPoint("LEFT", slider, "LEFT", size / 2, 0);
    track.SetPoint("RIGHT", slider, "RIGHT", -size / 2, 0);
    fill.SetHeight(size);
    fill.SetPoint("LEFT", track, "LEFT");
    // The client may leave the invisible template thumb unpositioned until the
    // first pointer event. Owned sliders already know their value before then.
    let lastOffset = -1;
    function sync(this: void) {
        const width = reveal(slider.GetWidth());
        const value = reveal(slider.GetValue());
        const [low, high] = slider.GetMinMaxValues();
        if (width === undefined || value === undefined || isSecret(low) || isSecret(high)) return;
        const fraction = high > low ? Math.max(0, Math.min(1, (value - low) / (high - low))) : 0;
        const offset = Math.max(0, width - size) * fraction;
        if (offset === lastOffset) return;
        lastOffset = offset;
        thumb.SetPoint("CENTER", track, "LEFT", offset, 0);
        fill.SetShown(offset > 0);
    }

    function installThumb(owned = false) {
        if (!scope.isActive()) return fail("The reactive scope has been disposed");
        const previous = slider.GetThumbTexture() as Texture | undefined;
        if (isSecret(previous)) return fail("Native slider thumb is unreadable");
        if (previous !== undefined) {
            const shown = reveal(previous.IsShown());
            if (shown === undefined) return fail("Native slider thumb visibility is unreadable");
            previousThumb = { texture: previous, shown };
        }
        slider.SetThumbTexture(nativeThumb);
        const installed = slider.GetThumbTexture();
        if (isSecret(installed) || installed !== nativeThumb) return fail("Native slider thumb was not installed");
        previous?.Hide();
        nativeThumb.SetAlpha(0);
        if (!owned) {
            // External hosts may change bounds and values outside the binding.
            fill.SetPoint("RIGHT", nativeThumb, "CENTER");
            thumb.SetPoint("TOPLEFT", nativeThumb, "TOPLEFT");
            thumb.SetPoint("BOTTOMRIGHT", nativeThumb, "BOTTOMRIGHT");
            return;
        }
        thumb.SetSize(size, size);
        fill.SetPoint("RIGHT", thumb, "CENTER");
        const layout = hookLayoutSize(slider, sync);
        if (!layout.ok) return layout;
        const cleanupLayout = scope.onDispose(layout.value);
        if (!cleanupLayout.ok) {
            layout.value();
            return cleanupLayout;
        }
        sync();
    }

    return ok({ track, fill, thumb, installThumb, sync });
}
