import { ok, type Result, type RuntimeScope } from "@kumi/core";
import { cycleAnimation, type AnimationCycle } from "@kumi/animation";
import { createAnimation, playWhileVisible, type AnimationControl, type Frame, type MotionMode, type Texture } from "@kumi/wow";

/**
 * One-shot alert: fade and pop in together, hold, then fade out. The hold changes per call.
 * Before: modules/combat-alert/wow/install.ts built three animations by hand and set orders and delays.
 */
export function alertMotion(frame: Frame, scope: RuntimeScope, motion: (this: void) => MotionMode): Result<(this: void, hold: number) => void> {
    const created = createAnimation(frame, {
        steps: [
            { alpha: [0, 1], duration: 0.12 },
            { at: "<", scale: [1.3, 1], duration: 0.18, ease: "out" },
            { id: "fadeOut", alpha: [1, 0], duration: 0.45 },
        ],
    }, { scope, motion, onFinish: () => frame.SetAlpha(0) });
    if (!created.ok) return created;
    const alert = created.value;
    return ok(hold => {
        alert.set("fadeOut", { delay: Math.max(0, hold) });
        frame.SetAlpha(1);
        alert.play();
    });
}

/**
 * Looping glow without scripts, safe on textures inside aura buttons.
 * Before: shared/lib/aura-pulse.ts.
 */
export function pulse(glow: Texture): Result<AnimationControl> {
    const created = createAnimation(glow, {
        loop: "bounce",
        steps: [{ alpha: [0.9, 0.15], duration: 0.8, ease: "inOut" }],
    });
    if (created.ok) created.value.play();
    return created;
}

/**
 * A keyframe cycle on a ring sprite: absolute keys, a phase to start from, and offsets scaled with the view.
 * Before: platform/wow/rank-ring-motion.ts with bakeCycle and a manual SetOffset per baked move.
 */
export function ringSprite(sprite: Texture, host: Frame, scope: RuntimeScope, cycle: AnimationCycle, scale: number,
    motion: (this: void) => MotionMode): Result<AnimationControl> {
    const spec = cycleAnimation(cycle);
    if (!spec.ok) return spec;
    const created = createAnimation(sprite, spec.value, { scope, distance: scale, motion });
    if (created.ok) playWhileVisible(host, scope, created.value);
    return created;
}

export const sparkle: AnimationCycle = {
    period: 2.4,
    phase: 0.6,
    lean: true,
    origin: "CENTER",
    x: [{ t: 0, v: 0 }, { t: 0.6, v: 6, ease: "out" }, { t: 1.2, v: 10 }],
    y: [{ t: 0, v: 0, ease: "inOut" }, { t: 1.2, v: 4 }],
    alpha: [{ t: 0, v: 0, ease: "inOut" }, { t: 0.6, v: 1, ease: "inOut" }, { t: 1.2, v: 0 }],
    scale: [{ t: 0, v: 0.6, ease: "out" }, { t: 0.6, v: 1 }, { t: 1.2, v: 0.6 }],
    turn: [{ t: 0, v: 0 }, { t: 1.2, v: 90 }],
};
