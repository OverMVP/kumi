import { createElement, mergeRefs, type ElementRef } from "../src";
import { cycleAnimation, presets, type RegionAnimation } from "../animation";
import { createAnimation, createFrame, useAnimation, type AnimationRef, type AnimationTarget, type Frame, type Texture } from "../wow";

export function checkAnimationTypes(frame: Frame, texture: Texture) {
    // Region animations work on frames, textures and text, and travel with everything inside a frame.
    const pop = useAnimation(presets.popIn(), { autoplay: true });
    const frameRef: AnimationRef<AnimationTarget> = pop;
    createElement("div", { ref: pop.ref, width: 120, height: 40 }, createElement("span", { value: "Ready" }));
    createElement("text", { value: "Ready", ref: useAnimation(presets.fadeIn()).ref });
    createElement("image", { src: { path: "Interface\\Icons\\INV_Misc_QuestionMark" }, ref: pop.ref });

    // Rotation and flipbooks need a texture.
    const spin = useAnimation(presets.spin());
    createElement("image", { src: { path: "Interface\\Icons\\INV_Misc_QuestionMark" }, ref: spin.ref });
    // @ts-expect-error A frame cannot rotate.
    createElement("div", { ref: spin.ref, width: 10, height: 10 });
    // @ts-expect-error A frame cannot rotate.
    createAnimation(frame, presets.sway());
    createAnimation(texture, presets.sway());

    // Inline specs infer their target the same way.
    const glow = useAnimation({ loop: "bounce", steps: [{ alpha: [1, 0.3], duration: 0.6, ease: "inOut" }] });
    createElement("div", { ref: glow.ref });
    const turn = useAnimation({ steps: [{ rotate: 90, duration: 0.2 }] });
    // @ts-expect-error A frame cannot rotate.
    createElement("div", { ref: turn.ref });

    // A cycle without turn is a region animation.
    const drift = cycleAnimation({ period: 1, x: [{ t: 0, v: 0 }, { t: 0.5, v: 4 }] });
    if (drift.ok) {
        const region: RegionAnimation = drift.value;
        createAnimation(frame, region);
    }
    const spinning = cycleAnimation({ period: 1, turn: [{ t: 0, v: 0 }, { t: 0.5, v: 90 }] });
    // @ts-expect-error A turning cycle needs a texture.
    if (spinning.ok) createAnimation(frame, spinning.value);

    // Refs combine.
    const own: ElementRef<"frame"> = handle => handle?.SetAlpha(1);
    createElement("div", { ref: mergeRefs(pop.ref, own) });
    // @ts-expect-error Unknown preset options are rejected.
    presets.pulse({ speed: 2 });
    // @ts-expect-error Burst has no repeat count.
    presets.burst({ times: 2 });
    // @ts-expect-error Drift has no rotation option.
    presets.drift({ degrees: 90 });
    return { frameRef, panel: createFrame("Frame") };
}
