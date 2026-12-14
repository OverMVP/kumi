import { currentScope, watch } from "../src/reactive-scope";
import { derived, type ReadonlyRef } from "../src/reactivity";
import { createCastClock } from "./cast-clock";
import type { CastDisplay } from "./cast-display";
import { paintCastIcon, paintCastInterruption, paintCastName } from "./cast-text";
import type { FontString, StatusBar, Texture } from "./frames";
import { onCleanup } from "./hooks";
import { reveal } from "./native";
import { protectNative } from "./protect";
import type { UnitModel } from "./unit";
import { useUnitCastBar, type UnitCastBarOptions } from "./unit-cast-bar";

export interface CastSource {
    readonly display: ReadonlyRef<CastDisplay | undefined>;
    expire?(this: void, completed: CastDisplay): void;
}

export interface CastBarOptions extends UnitCastBarOptions {
    showTime?(this: void): boolean;
    translate?(this: void, key: string): string;
    onPaint?(this: void, shown?: CastDisplay): void;
}

function defaultLabel(key: string) {
    return key;
}

function snapshot(bar: StatusBar) {
    const [min, max] = bar.GetMinMaxValues();
    const value = typeof bar.GetInterpolatedValue === "function" ? bar.GetInterpolatedValue() : bar.GetValue();
    return { min, max, value };
}
function restore(bar: StatusBar, sample: ReturnType<typeof snapshot>) {
    bar.SetMinMaxValues(sample.min, sample.max);
    bar.SetValue(sample.value);
}

/** One presentation per view. Pass the same source to multiple views to share native events. */
export function useCastBar(this: void, input: string | UnitModel | CastSource, options?: CastBarOptions) {
    const scope = currentScope();
    const source: CastSource = typeof input === "string" || "token" in input ? useUnitCastBar(input, options) : input;
    const display = source.display;
    const translate = options?.translate ?? defaultLabel;
    let bar: StatusBar | undefined;
    let result: StatusBar | undefined;
    let latency: StatusBar | undefined;
    let name: FontString | undefined;
    let time: FontString | undefined;
    let icon: Texture | undefined;
    let clock: ReturnType<typeof createCastClock> | undefined;
    let painted: CastDisplay | undefined;
    let held: ReturnType<typeof snapshot> | undefined;

    function finish(this: void) {
        if (painted?.kind === "timed") source.expire?.(painted);
    }

    function paintResult(target: StatusBar, next: Extract<CastDisplay, { kind: "result" }>) {
        if (held !== undefined) {
            const [restored] = protectNative(restore, target, held);
            if (restored) return;
        }
        target.SetMinMaxValues(0, 1);
        target.SetValue(next.fill ?? 0);
    }

    function paintProgress(next?: CastDisplay) {
        if (next !== painted) {
            held = undefined;
            // Capture before clearing the native timer. Keep opaque values in native sinks.
            if (
                bar !== undefined &&
                next?.kind === "result" &&
                next.fill === undefined &&
                painted?.kind === "timed" &&
                painted.cast === next.cast
            ) {
                const [ok, reading] = protectNative(snapshot, bar);
                if (ok) held = reading;
            }
        }
        painted = next;
        if (result !== undefined) {
            bar?.SetAlpha(next?.kind === "result" ? 0 : 1);
            result.SetAlpha(next?.kind === "result" ? 1 : 0);
            if (next?.kind === "result") paintResult(result, next);
        }
        if (bar === undefined || clock === undefined) return;
        let shown = next;
        if (next?.kind === "timed" && clock.start(next.cast)) {
            clock.play();
        } else {
            clock.stop();
            time?.SetText("");
            if (next?.kind === "result") {
                if (result === undefined) paintResult(bar, next);
            } else {
                bar.SetMinMaxValues(0, 1);
                bar.SetValue(0);
                shown = undefined;
            }
        }
        if (options?.onPaint !== undefined) options.onPaint(reveal(bar.IsVisible()) === true ? shown : undefined);
    }

    function paintName(next?: CastDisplay) {
        if (name === undefined) return;
        if (next === undefined) name.SetText("");
        else if (next.kind === "timed") paintCastName(name, next.cast);
        else paintCastInterruption(name, next.interrupter, translate);
    }

    function paintIcon(next?: CastDisplay) {
        if (icon === undefined) return;
        if (next === undefined) icon.SetTexture(undefined);
        else paintCastIcon(icon, next.cast);
    }

    function paintLatency(next?: CastDisplay) {
        if (latency !== undefined && next?.kind === "timed" && next.latency !== undefined)
            latency.SetReverseFill(next.latency.fromRight);
    }

    function sync(this: void) {
        const next = display.value;
        paintName(next);
        paintIcon(next);
        paintLatency(next);
        paintProgress(next);
    }

    function activeText() {
        return options?.showTime?.() === false ? undefined : time;
    }

    function syncText(this: void) {
        const text = activeText();
        if (clock === undefined || text === undefined || display.value?.kind !== "timed") time?.SetText("");
        clock?.setText(text);
    }

    function bindProgress(this: void, value?: StatusBar) {
        if (value === bar) return;
        clock?.dispose();
        clock = undefined;
        bar = value;
        if (value === undefined) {
            time?.SetText("");
            painted = undefined;
            held = undefined;
            options?.onPaint?.();
            return;
        }
        clock = createCastClock({
            scope,
            view: value,
            bar: value,
            text: activeText(),
            ownBarUpdate: true,
            hideOnFinish: false,
            onFinish: finish,
        });
        paintProgress(display.value);
    }

    function bindResult(this: void, value?: StatusBar) {
        result = value;
        const next = display.value;
        if (value === undefined) {
            bar?.SetAlpha(1);
            if (bar !== undefined && next?.kind === "result") paintResult(bar, next);
        } else {
            value.SetAlpha(next?.kind === "result" ? 1 : 0);
            if (next?.kind === "result") {
                bar?.SetAlpha(0);
                paintResult(value, next);
            }
        }
    }

    watch(() => display.value, sync);
    if (options?.showTime !== undefined) watch(options.showTime, syncText);
    onCleanup(() => bindProgress(undefined));

    return {
        display,
        shown: derived(() => display.value !== undefined),
        latencyFraction: derived(() => {
            const current = display.value;
            return current?.kind === "timed" ? (current.latency?.fraction ?? 0) : 0;
        }),
        refresh: sync,
        progress: bindProgress,
        result: bindResult,
        latency: (value?: StatusBar) => {
            latency = value;
            paintLatency(display.value);
        },
        name: (value?: FontString) => {
            name = value;
            paintName(display.value);
        },
        time: (value?: FontString) => {
            time = value;
            syncText();
        },
        icon: (value?: Texture) => {
            icon = value;
            paintIcon(display.value);
        },
    };
}

export type CastBarBinding = ReturnType<typeof useCastBar>;
