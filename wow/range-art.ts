import { fail, ok } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { createFrame, type FrameMap } from "./frames";
import { isSecret } from "./native";

/** Place the skin's hosts on the same travel interval as the native slider thumb. */
export function mountRangeArt(this: void, slider: FrameMap["Slider"], size: number, scope: RuntimeScope) {
    if (isSecret(size) || !Number.isFinite(size) || size <= 0) return fail("Invalid native slider thumb size");
    const backdrop = slider as unknown as { SetBackdrop?(this: object, info?: unknown): void };
    backdrop.SetBackdrop?.(undefined);

    const nativeThumb = slider.CreateTexture(undefined, "OVERLAY");
    nativeThumb.SetTexture("Interface\\Buttons\\WHITE8X8");
    nativeThumb.SetAlpha(0);
    nativeThumb.SetSize(size, size);
    slider.SetThumbTexture(nativeThumb);

    const track = createFrame("Frame", undefined, slider);
    const fill = createFrame("Frame", undefined, slider);
    const thumb = createFrame("Frame", undefined, slider);
    const cleanup = scope.onDispose(() => { track.Hide(); fill.Hide(); thumb.Hide(); });
    if (!cleanup.ok) return cleanup;

    track.SetHeight(size);
    track.SetPoint("LEFT", slider, "LEFT", size / 2, 0);
    track.SetPoint("RIGHT", slider, "RIGHT", -size / 2, 0);
    fill.SetHeight(size);
    fill.SetPoint("LEFT", track, "LEFT");
    fill.SetPoint("RIGHT", nativeThumb, "CENTER");
    thumb.SetPoint("TOPLEFT", nativeThumb, "TOPLEFT");
    thumb.SetPoint("BOTTOMRIGHT", nativeThumb, "BOTTOMRIGHT");
    return ok({ track, fill, thumb });
}
