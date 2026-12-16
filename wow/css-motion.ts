import { hostFrames } from "../src/frame-scheduler";
import { isReducedMotion } from "../animation/motion-policy";
import type { AnimationSpec } from "../animation/spec";
import type { Binding } from "../src/elements";
import type { OwnedReadonlyArray } from "../src/owned-collections";
import { fail, type Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { transitionProgress, type TransitionOptions } from "../src/transition";
import { createAnimation } from "./animation";
import type { Frame, Texture, FrameParent } from "./frames";
import { readLayoutValue } from "./layout-view";
import { api, reveal } from "./native";
import { hookVisibility } from "./native-hooks";
import { animateVisibility } from "./transition";

function playback(scope: RuntimeScope, region: FrameParent, shown: Binding<boolean> | undefined, spec: AnimationSpec): Failure | undefined {
    const target = region as Texture;
    const texture = region.GetObjectType() === "Texture";
    const steps = spec.steps as OwnedReadonlyArray<AnimationSpec["steps"][number]>;
    for (const step of steps) {
        if (!texture && (step.rotate !== undefined || step.flipbook !== undefined)) return fail("Rotation and flipbooks require a texture");
    }
    const created = createAnimation(target, spec, { scope });
    if (!created.ok) return created;
    const control = created.value;
    const host = texture || region.GetObjectType() === "FontString" ? target.GetParent() as Frame | undefined : region as Frame;
    let visible = host === undefined || reveal(host.IsVisible()) === true;
    let enabled = false;
    let running = false;
    function sync() {
        const play = visible && enabled;
        if (play === running) return;
        running = play;
        if (play) control.play();
        else control.stop();
    }
    if (host) {
        const hooked = hookVisibility(host as Frame, scope, () => { visible = true; sync(); }, () => { visible = false; sync(); });
        if (!hooked.ok) return hooked;
    }
    const watched = scope.watchEffect(() => {
        const active = readLayoutValue(shown);
        if (!active.ok) return active;
        const reduced = isReducedMotion();
        enabled = active.value !== false && !reduced;
        sync();
        const book = steps[0]?.flipbook;
        if (book && reduced) target.SetTexCoord(0, 1 / book.columns, 0, 1 / book.rows);
    });
    return watched.ok ? undefined : watched;
}

const job = { lane: "normal", label: "CSS opacity", retain: true } as const;

function tween(scope: RuntimeScope, options: TransitionOptions, draw: (this: void, value: number) => void,
    visibility?: (this: void, shown: boolean) => void) {
    const key = {};
    let current: number | undefined;
    let desired: number | undefined;
    let from = 0;
    let start = 0;
    const duration = options.duration ?? 0;
    const jobs = hostFrames(scope);
    scope.onDispose(() => jobs.cancel(key));

    function finish(to: number) {
        current = to;
        draw(to);
        if (to === 0 && desired === to) visibility?.(false);
    }

    function step(this: void) {
        const to = desired;
        if (to === undefined) return false;
        const progress = (api.GetTime() - start) / duration;
        if (progress >= 1 || isReducedMotion()) {
            finish(to);
            return false;
        }
        current = from + (to - from) * transitionProgress(options.timing, Math.max(0, progress));
        draw(current);
        return true;
    }

    return (to: number) => {
        const reduced = isReducedMotion();
        if (desired === to && (!reduced || current === to)) return;
        desired = to;
        if (visibility && to === 1) visibility(true);
        from = current ?? (visibility ? 0 : to);
        if (from === to || duration <= 0 || reduced) {
            if (jobs.queued(key) !== undefined) jobs.cancel(key);
            return finish(to);
        }
        current = from;
        draw(from);
        start = api.GetTime();
        // Reversals reuse the pending job and begin at the last displayed opacity.
        jobs.queue(key, step, job);
    };
}

export const cssMotion = { playback, tween, animateVisibility };
