type MarkSink = (this: void, source: string, label: string, first?: string | number, second?: string | number) => void;

let sink: MarkSink | undefined;

type ViewTiming = (this: void, label: string, ms: number, steps?: number, view?: string) => void;
type ViewInput = (this: void, view: string, slot: number, kind: string) => void;
let viewTiming: ViewTiming | undefined;
let viewInput: ViewInput | undefined;

/** Inner view jobs overlap the host update. Keep their timings separate from frame totals. */
export function setDevViewTiming(this: void, next?: ViewTiming, input?: ViewInput) {
    viewTiming = next;
    viewInput = input;
}

/** Record a bounded slot index and a static input category for the next reactive slice of this view. */
export function devViewInput(this: void, view: string, slot: number, kind: string): void {
    viewInput?.(view, slot, kind);
}

export function devViewTiming(this: void) {
    return viewTiming;
}

/** `@kumi/devtools` installs a sink while a trace records. Marks cost one comparison the rest of the time. */
export function setDevMarkSink(this: void, next: MarkSink | undefined): void {
    sink = next;
}

interface Gauge {
    readonly name: string;
    read(this: void): number;
}

const gauges: Gauge[] = [];

/**
 * Register a value a DevTools trace reads once per second while a trace records, such as how many nameplates are shown. Nothing
 * runs outside a trace. Release the registration with the owner's scope.
 */
export function registerDevGauge(this: void, source: string, label: string, read: (this: void) => number): (this: void) => void {
    const gauge: Gauge = { name: source + "." + label, read };
    gauges.push(gauge);
    return () => {
        const at = gauges.indexOf(gauge);
        if (at >= 0) gauges.splice(at, 1);
    };
}

/** Every registered gauge as `name=value`, joined by commas. Empty when no module registered one. */
export function readDevGauges(this: void): string {
    const parts: string[] = [];
    for (const gauge of gauges) parts.push(gauge.name + "=" + String(Math.round(gauge.read())));
    return parts.join(",");
}

/**
 * Leave a note on the DevTools trace of `@kumi/devtools`: which module did what, when. Pass values as arguments rather than building a
 * string, so a call allocates nothing while no trace is recording.
 */
export function devMark(this: void, source: string, label: string, first?: string | number, second?: string | number): void {
    if (sink !== undefined) sink(source, label, first, second);
}
