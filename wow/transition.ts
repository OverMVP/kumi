import type { RuntimeScope } from "../src/runtime";
import { fail } from "../src/result";
import { transitionProgress, type TransitionOptions } from "../src/transition";
import { createFrame, type FrameParent } from "./frames";

type Region = {
    SetAlpha(this: object, alpha: number): void;
    SetShown(this: object, shown: boolean): void;
};

export function animateVisibility(region: Region, parent: FrameParent, scope: RuntimeScope, motion: TransitionOptions,
    setOffset: (this: void, offset: number) => void) {
    const duration = motion.duration ?? 0.18;
    let driver: ReturnType<typeof createFrame<"Frame">> | undefined;
    let desired: boolean | undefined;
    let running = false;
    let alpha = 1;
    let offset = 0;

    function draw(opacity: number, y: number) {
        if (alpha !== opacity) region.SetAlpha(Math.max(0, Math.min(1, opacity)));
        if (offset !== y) setOffset(y);
        alpha = opacity;
        offset = y;
    }

    scope.onDispose(() => {
        running = false;
        driver?.SetScript("OnUpdate", undefined);
    });

    return (shown: boolean) => {
        if (desired === shown) return;
        const wasHidden = desired !== true && !running;
        desired = shown;
        const edgeAlpha = (shown ? motion.enter : motion.exit) === "none" ? 1 : 0;
        const edgeY = (shown ? motion.enterOffset : motion.exitOffset) ?? 0;
        const toAlpha = shown ? 1 : edgeAlpha;
        const toY = shown ? 0 : edgeY;
        if (duration <= 0 || (!shown && wasHidden)) {
            region.SetShown(shown);
            draw(toAlpha, toY);
            return;
        }
        if (shown && wasHidden) draw(edgeAlpha, edgeY);
        if (alpha === toAlpha && offset === toY) {
            running = false;
            driver?.SetScript("OnUpdate", undefined);
            region.SetShown(shown);
            return;
        }
        region.SetShown(true);
        driver ??= createFrame("Frame", undefined, parent);
        const fromAlpha = alpha;
        const fromY = offset;
        let elapsed = 0;
        running = true;
        function finish() {
            driver?.SetScript("OnUpdate", undefined);
            running = false;
            draw(toAlpha, toY);
            region.SetShown(shown);
        }
        driver.SetScript("OnUpdate", (_, delta) => {
            elapsed += delta;
            if (elapsed >= duration) {
                finish();
                return;
            }
            let progress = elapsed / duration;
            const timing = motion.timing;
            if (typeof timing === "function") {
                try {
                    progress = transitionProgress(timing, progress);
                } catch (error) {
                    finish();
                    const failure = fail(String(error));
                    scope.nextTick(() => failure);
                    return;
                }
            } else {
                progress = transitionProgress(timing, progress);
            }
            draw(fromAlpha + (toAlpha - fromAlpha) * progress, fromY + (toY - fromY) * progress);
        });
    };
}
