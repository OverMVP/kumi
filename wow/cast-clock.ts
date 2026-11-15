import { createFrame, type AnimationGroup, type FontString, type Frame, type StatusBar } from "./frames";
import { api, isSecret, reveal, type SecretValue } from "./native";
import { protect } from "./protect";
import { getUnitCastDuration, type UnitCast } from "./unit-cast";

export interface CastClockOptions {
    view: Frame;
    bar: StatusBar;
    text?: FontString;
}

type ActiveCast =
    | { kind: "native"; cast: UnitCast }
    | { kind: "fallback"; start: number; end: number; drains: boolean };

type CastBar = StatusBar & { ClearTimerDuration?(this: object): void };

const textInterval = 0.1;
const secondsFormat = "%.1f";

function drains(cast: UnitCast) {
    return cast.channel && cast.empowerStages === undefined;
}

/** Drive the fill natively when WoW supplies a duration, with a readable timing fallback. */
export function createCastClock(this: void, { view, bar, text }: CastClockOptions) {
    const clearTimer = (bar as CastBar).ClearTimerDuration;
    const directions = api.Enum?.StatusBarTimerDirection;
    const interpolation = api.Enum?.StatusBarInterpolation?.Immediate;
    const formattedText = text?.SetFormattedText as ((this: FontString, format: string, value: number | SecretValue<number>) => void) | undefined;
    let active: ActiveCast | undefined;
    let animation: AnimationGroup | undefined;
    let driver: Frame | undefined;
    let nextTextAt = 0;

    function pause(this: void) {
        animation?.Stop();
        driver?.Hide();
    }

    function stop(this: void) {
        active = undefined;
        pause();
        if (clearTimer) protect(() => clearTimer.call(bar));
    }

    function start(this: void, cast: UnitCast) {
        const { duration } = cast;
        if (bar.SetTimerDuration && (isSecret(duration) || duration !== undefined)) {
            const direction = drains(cast) ? directions?.RemainingTime : directions?.ElapsedTime;
            const applied = protect(() =>
                bar.SetTimerDuration(duration as Parameters<StatusBar["SetTimerDuration"]>[0], interpolation, direction));
            if (applied.ok) {
                active = { kind: "native", cast };
                nextTextAt = 0;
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
        active = { kind: "fallback", start: start / 1000, end: end / 1000, drains: drains(cast) };
        nextTextAt = 0;
        bar.SetMinMaxValues(0, 1);
        return true;
    }

    function tickNative(this: void, cast: UnitCast) {
        if (!text || !formattedText) return;
        const refreshed = getUnitCastDuration(cast.unit, cast.channel, cast.empowerStages !== undefined);
        const duration = isSecret(refreshed) || refreshed !== undefined ? refreshed : cast.duration;
        if (isSecret(duration) || duration !== undefined) {
            const nativeDuration = duration as Parameters<StatusBar["SetTimerDuration"]>[0];
            const remaining = protect(() => formattedText.call(text, secondsFormat, nativeDuration.GetRemainingDuration()));
            if (remaining.ok) return;
            const end = protect(() => reveal(nativeDuration.GetEndTime()));
            if (end.ok && typeof end.value === "number") {
                formattedText.call(text, secondsFormat, Math.max(0, end.value - api.GetTime()));
                return;
            }
        }
        const end = reveal(cast.endMS);
        if (end === undefined) text.SetText("");
        else formattedText.call(text, secondsFormat, Math.max(0, end / 1000 - api.GetTime()));
    }

    function tickFallback(this: void) {
        if (active?.kind !== "fallback") {
            driver?.Hide();
            return;
        }
        const now = api.GetTime();
        const progress = Math.max(0, Math.min(1, (now - active.start) / Math.max(0.001, active.end - active.start)));
        bar.SetValue(active.drains ? 1 - progress : progress);
        if (text && formattedText && now >= nextTextAt) {
            formattedText.call(text, secondsFormat, Math.max(0, active.end - now));
            nextTextAt = now + textInterval;
        }
        if (now >= active.end) {
            stop();
            view.Hide();
        }
    }

    function play(this: void) {
        if (!active || reveal(view.IsVisible()) !== true) return;
        if (active.kind === "fallback") {
            animation?.Stop();
            if (!driver) {
                driver = createFrame("Frame", undefined, view);
                driver.SetScript("OnUpdate", tickFallback);
            }
            driver.Show();
            tickFallback();
        } else {
            driver?.Hide();
            tickNative(active.cast);
            if (!text) return;
            if (!animation) {
                animation = view.CreateAnimationGroup();
                animation.SetLooping("REPEAT");
                animation.CreateAnimation("Animation").SetDuration(textInterval);
                animation.SetScript("OnLoop", () => {
                    if (active?.kind === "native") tickNative(active.cast);
                });
            }
            if (reveal(animation.IsPlaying()) !== true) animation.Play();
        }
    }

    view.HookScript("OnShow", play);
    view.HookScript("OnHide", pause);
    return { start, play, stop };
}
