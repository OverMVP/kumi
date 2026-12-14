import { createFrame, type AnimationGroup, type FontString, type Frame, type StatusBar } from "./frames";
import { api, isSecret, reveal, type SecretValue } from "./native";
import { protectNative } from "./protect";
import { hookVisibility } from "./native-hooks";
import { currentScope } from "../src/reactive-scope";
import type { RuntimeScope } from "../src/runtime";
import { getUnitCastDuration, type UnitCast } from "./unit-cast";

type CastTick = (this: void) => void;

export interface CastClockOptions {
    /** Defaults to the current scope. Call dispose yourself for an unscoped clock. */
    scope?: RuntimeScope;
    view: Frame;
    bar: StatusBar;
    text?: FontString;
    /** Use a dedicated Kumi bar's OnUpdate slot for readable fallback timing. */
    ownBarUpdate?: boolean;
    /** Hide the view when a numeric fallback finishes. Defaults to true. */
    hideOnFinish?: boolean;
    /** Called after a numeric fallback finishes and the clock stops. */
    onFinish?: (this: void) => void;
    /** Wrap recurring text and fallback bar updates. */
    wrapTick?: (this: void, tick: CastTick) => CastTick;
}

type ActiveCast =
    | { kind: "native"; cast: UnitCast; showText: boolean }
    | { kind: "fallback"; start: number; end: number; drains: boolean; showText: boolean };

const textInterval = 0.1;
const secondsFormat = "%.1f";

function drains(cast: UnitCast) {
    return cast.channel && cast.empowerStages === undefined;
}

/** Drive the fill natively when WoW supplies a duration, with a readable timing fallback. */
export function createCastClock(
    this: void,
    {
        view,
        bar,
        text,
        ownBarUpdate = false,
        hideOnFinish = true,
        onFinish,
        wrapTick,
        scope = currentScope(),
    }: CastClockOptions,
) {
    const enums = api.Enum;
    const directions = enums?.StatusBarTimerDirection;
    const interpolation = enums === undefined ? undefined : enums.StatusBarInterpolation?.Immediate;
    type Formatter = (this: FontString, format: string, value: number | SecretValue<number>) => void;
    let formattedText = text?.SetFormattedText as Formatter | undefined;
    let active: ActiveCast | undefined;
    let animation: AnimationGroup | undefined;
    let driver: Frame | undefined;
    let fallbackTick: CastTick | undefined;
    let onBar = false;
    let nextTextAt = 0;
    let disposed = false;

    function stopFallback(this: void) {
        if (onBar) {
            bar.SetScript("OnUpdate", undefined);
            onBar = false;
        }
        driver?.Hide();
    }

    function pause(this: void) {
        animation?.Stop();
        stopFallback();
    }

    function stop(this: void) {
        if (disposed) return;
        active = undefined;
        pause();
        // A manual value takes the bar off the previous duration, including on detach.
        bar.SetMinMaxValues(0, 1);
        bar.SetValue(0);
    }

    function start(this: void, cast: UnitCast, showText = true) {
        if (disposed) return false;
        const { duration } = cast;
        if (bar.SetTimerDuration && (isSecret(duration) || duration !== undefined)) {
            const direction = drains(cast) ? directions?.RemainingTime : directions?.ElapsedTime;
            const [applied] = protectNative(
                bar.SetTimerDuration,
                bar,
                duration as Parameters<StatusBar["SetTimerDuration"]>[0],
                interpolation,
                direction,
            );
            if (applied) {
                if (bar.SetToTargetValue) protectNative(bar.SetToTargetValue, bar);
                active = { kind: "native", cast, showText };
                stopFallback();
                if (!showText) animation?.Stop();
                return true;
            }
        }
        const start = reveal(cast.startMS);
        const end = reveal(cast.endMS);
        if (start === undefined || end === undefined) {
            stop();
            return false;
        }
        stop();
        active = { kind: "fallback", start: start / 1000, end: end / 1000, drains: drains(cast), showText };
        nextTextAt = 0;
        return true;
    }

    type Duration = Parameters<StatusBar["SetTimerDuration"]>[0];
    /** @noalloc */
    function paintRemaining(duration: Duration) {
        formattedText!.call(text!, secondsFormat, duration.GetRemainingDuration());
    }

    function readEnd(duration: Duration) {
        return reveal(duration.GetEndTime());
    }

    /** @noalloc */
    function tickNative(this: void, cast: UnitCast) {
        if (text === undefined || formattedText === undefined) return;
        const refreshed = getUnitCastDuration(cast.unit, cast.channel, cast.empowerStages !== undefined);
        const duration = isSecret(refreshed) || refreshed !== undefined ? refreshed : cast.duration;
        if (isSecret(duration) || duration !== undefined) {
            const nativeDuration = duration as Parameters<StatusBar["SetTimerDuration"]>[0];
            const [remaining] = protectNative(paintRemaining, nativeDuration);
            if (remaining) return;
            const [read, end] = protectNative(readEnd, nativeDuration);
            if (read && typeof end === "number") {
                formattedText.call(text, secondsFormat, Math.max(0, end - api.GetTime()));
                return;
            }
        }
        const end = reveal(cast.endMS);
        if (end === undefined) text.SetText("");
        else formattedText.call(text, secondsFormat, Math.max(0, end / 1000 - api.GetTime()));
    }

    /** @noalloc */
    function tickFallback(this: void) {
        if (active?.kind !== "fallback") {
            stopFallback();
            return;
        }
        const now = api.GetTime();
        const progress = Math.max(0, Math.min(1, (now - active.start) / Math.max(0.001, active.end - active.start)));
        bar.SetValue(active.drains ? 1 - progress : progress);
        if (active.showText && text !== undefined && formattedText !== undefined && now >= nextTextAt) {
            formattedText.call(text, secondsFormat, Math.max(0, active.end - now));
            nextTextAt = now + textInterval;
        }
        if (now >= active.end) {
            if (hideOnFinish) {
                stop();
                view.Hide();
            } else {
                active = undefined;
                stopFallback();
            }
            onFinish?.();
        }
    }

    function tickNativeLoop(this: void) {
        if (active?.kind === "native" && active.showText) tickNative(active.cast);
    }

    function play(this: void) {
        if (!active || reveal(view.IsVisible()) !== true) return;
        if (active.kind === "fallback") {
            if (ownBarUpdate) {
                if (!onBar) {
                    fallbackTick ??= wrapTick?.(tickFallback) ?? tickFallback;
                    bar.SetScript("OnUpdate", fallbackTick);
                    onBar = true;
                }
            } else if (driver === undefined) {
                driver = createFrame("Frame", undefined, view);
                driver.SetScript("OnUpdate", wrapTick?.(tickFallback) ?? tickFallback);
            }
            driver?.Show();
            tickFallback();
        } else if (active.showText && text !== undefined && formattedText !== undefined) {
            tickNative(active.cast);
            if (animation === undefined) {
                animation = view.CreateAnimationGroup();
                animation.SetLooping("REPEAT");
                animation.CreateAnimation("Animation").SetDuration(textInterval);
                animation.SetScript("OnLoop", wrapTick?.(tickNativeLoop) ?? tickNativeLoop);
            }
            if (reveal(animation.IsPlaying()) !== true) animation.Play();
        }
    }

    function setText(this: void, next?: FontString) {
        if (disposed || text === next) return;
        text = next;
        formattedText = next?.SetFormattedText as Formatter | undefined;
        nextTextAt = 0;
        if (next === undefined) animation?.Stop();
        else play();
    }

    const hooks = hookVisibility(view, scope, play, pause);
    let unlink: (() => void) | undefined;
    function dispose(this: void) {
        if (disposed) return;
        unlink?.();
        unlink = undefined;
        if (hooks.ok) hooks.value();
        if (active !== undefined) stop();
        disposed = true;
        animation?.SetScript("OnLoop", undefined);
        driver?.SetScript("OnUpdate", undefined);
    }
    if (!hooks.ok) {
        disposed = true;
        scope?.report(hooks);
    } else {
        const cleanup = scope?.onDispose(dispose);
        if (cleanup !== undefined && !cleanup.ok) dispose();
        else unlink = cleanup?.value;
    }
    return { start, play, stop, setText, dispose };
}
