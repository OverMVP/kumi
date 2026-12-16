import { hostFrames } from "../src/frame-scheduler";
import type { RuntimeScope } from "../src/runtime";
import { ownedMap } from "../src/owned-collections";
import { fail, type Failure } from "../src/result";
import { easeProgress } from "./ease";
import type { Ease } from "./spec";

type RGBA = [red: number, green: number, blue: number, alpha: number];
type Color = Readonly<RGBA>;

export interface ColorTransitionOptions<Key extends object> {
    now(this: void): number;
    maxStep: number;
    paint(this: void, key: Key, value: Color): void | Failure;
}

export interface ColorTransitions<Key extends object> {
    start(this: void, key: Key, from: Color, to: Color, duration: number, ease: Ease): Failure | undefined;
    retarget(this: void, key: Key, to: Color): Failure | undefined;
    running(this: void, key: Key): boolean;
    /** The source before the first step, then the last successfully painted value. */
    current(this: void, key: Key): Color | undefined;
    cancel(this: void, key: Key): void;
    finish(this: void, key: Key): Failure | undefined;
    flush(this: void): Failure | undefined;
    count(this: void): number;
    /** @internal Advances legacy deterministic frame probes using their supplied frame interval. */
    advance(this: void, elapsed: number): Failure | undefined;
}

interface Track<Key> {
    readonly key: Key;
    readonly from: RGBA;
    readonly to: RGBA;
    readonly drawn: RGBA;
    readonly sample: RGBA;
    tick(this: void): boolean | Failure;
    duration: number;
    ease: Ease;
    elapsed: number;
    lastFrame: number;
}

function copy(target: RGBA, source: Color) {
    target[0] = source[0];
    target[1] = source[1];
    target[2] = source[2];
    target[3] = source[3];
}

function same(left: Color, right: Color) {
    return left[0] === right[0] && left[1] === right[1] && left[2] === right[2] && left[3] === right[3];
}

function finite(color: Color) {
    return Number.isFinite(color[0]) && Number.isFinite(color[1])
        && Number.isFinite(color[2]) && Number.isFinite(color[3]);
}

/** Interpolate ordinary RGBA channels on the scope's existing frame budget. */
export function createColorTransitions<Key extends object>(this: void, scope: RuntimeScope,
    options: ColorTransitionOptions<Key>): ColorTransitions<Key> {
    return colorDriver(scope, options, false);
}

/** @internal CSS owns one target for the entire scope and can reuse its private buffers. */
export function createStyleTransitions<Key extends object>(this: void, scope: RuntimeScope,
    options: ColorTransitionOptions<Key>): ColorTransitions<Key> {
    return colorDriver(scope, options, true);
}

function colorDriver<Key extends object>(scope: RuntimeScope, options: ColorTransitionOptions<Key>, reuse: boolean): ColorTransitions<Key> {
    const { now, maxStep, paint } = options;
    const frameJobs = hostFrames(scope);
    const active = ownedMap<Key, Track<Key>>();
    let painting: Track<Key> | undefined;
    let spare: Track<Key> | undefined;
    const job = { lane: "normal", label: "Color transition", retain: reuse } as const;

    function runningTrack(key: Key) {
        const track = active.get(key);
        return track === spare ? undefined : track;
    }

    function retire(track: Track<Key>) {
        if (active.get(track.key) === track) active.delete(track.key);
        frameJobs.cancel(track);
    }

    // Keep callbacks stable across samples. The protected calls return void on success
    // so the runtime can reuse its shared result instead of boxing every timestamp.
    let timestamp = 0;
    function readTime() { timestamp = now(); }
    let paintKey: Key | undefined;
    let paintValue: Color | undefined;
    function write() { return paint(paintKey!, paintValue!); }
    function draw(key: Key, value: Color): Failure | undefined {
        paintKey = key;
        paintValue = value;
        const written = scope.protect(write);
        paintKey = undefined;
        paintValue = undefined;
        return written.ok ? written.value ?? undefined : written;
    }

    function step(track: Track<Key>, elapsed: number): Failure | undefined {
        if (elapsed === 0) return;
        track.elapsed += Math.min(elapsed, maxStep);
        const progress = Math.min(1, track.elapsed / track.duration);
        if (progress === 1) {
            if (!reuse || spare) {
                retire(track);
                return draw(track.key, track.to);
            }
            // CSS keeps a single idle slot. Never recycle it during a nested paint.
            spare = track;
            const previous = painting;
            painting = track;
            const failure = draw(track.key, track.to);
            painting = previous;
            return failure;
        }
        const eased = easeProgress(track.ease, progress);
        for (let index = 0; index < 4; index++) {
            track.sample[index] = track.from[index] * (1 - eased) + track.to[index] * eased;
        }

        const previous = painting;
        painting = track;
        const failure = draw(track.key, track.sample);
        painting = previous;
        if (failure !== undefined) retire(track);
        else copy(track.drawn, track.sample);
        return failure;
    }

    function start(key: Key, from: Color, to: Color, duration: number, ease: Ease) {
        if (!scope.isActive()) return;
        if (!Number.isFinite(maxStep) || maxStep <= 0) return fail("Color transition maximum step must be positive and finite");
        if (!Number.isFinite(duration) || duration < 0) return fail("Color transition duration must be nonnegative and finite");
        if (!finite(from) || !finite(to)) return fail("Color transition channels must be finite");
        const current = runningTrack(key);
        if (duration === 0) {
            if (current !== undefined) retire(current);
            return draw(key, to);
        }
        if (current !== undefined && same(current.to, to)) return;
        const time = scope.protect(readTime);
        if (!time.ok) return time;
        const started = timestamp;
        if (!Number.isFinite(started)) return fail("Color transition clock must be finite");
        if (current !== undefined && current !== painting) {
            copy(current.from, current.drawn);
            copy(current.to, to);
            current.duration = duration;
            current.ease = ease;
            current.elapsed = 0;
            current.lastFrame = started;
            return;
        }

        const source = current?.drawn ?? from;
        if (current !== undefined) retire(current);
        if (same(source, to)) return draw(key, to);
        if (spare !== undefined && spare === painting && spare.key === key) {
            retire(spare);
            spare = undefined;
        }
        if (spare !== undefined && spare.key === key) {
            const ready = spare;
            spare = undefined;
            copy(ready.from, source);
            copy(ready.drawn, source);
            copy(ready.to, to);
            ready.duration = duration;
            ready.ease = ease;
            ready.elapsed = 0;
            ready.lastFrame = started;
            frameJobs.queue(ready, ready.tick, job);
            return;
        }
        const track = makeTrack(key, source, to, duration, ease, started);
        active.set(key, track);
        frameJobs.queue(track, track.tick, job);
    }

    function makeTrack(key: Key, source: Color, to: Color, duration: number, ease: Ease, started: number) {
        const track: Track<Key> = {
            key, from: [...source], to: [...to], drawn: [...source], sample: [...source],
            duration, ease, elapsed: 0, lastFrame: started, tick,
        };
        function tick(this: void): boolean | Failure {
            if (spare === track) return false;
            const time = scope.protect(readTime);
            if (!time.ok) {
                retire(track);
                return time;
            }
            const elapsed = timestamp - track.lastFrame;
            if (!Number.isFinite(elapsed) || elapsed < 0) {
                retire(track);
                return fail("Color transition clock must advance by a finite interval");
            }
            track.lastFrame = timestamp;
            return step(track, elapsed) ?? (runningTrack(key) === track);
        }
        return track;
    }

    function finish(key: Key) {
        const track = runningTrack(key);
        if (track === undefined) return;
        retire(track);
        return draw(key, track.to);
    }

    scope.onDispose(() => {
        for (const [, track] of active) frameJobs.cancel(track);
        spare = undefined;
        active.clear();
    });

    return {
        start,
        retarget: (key, to) => {
            const track = runningTrack(key);
            if (track !== undefined) return start(key, track.drawn, to, track.duration, track.ease);
        },
        running: key => runningTrack(key) !== undefined,
        current: key => runningTrack(key)?.drawn,
        cancel: key => {
            const track = runningTrack(key);
            if (track !== undefined) retire(track);
        },
        finish,
        flush: () => {
            let failure: Failure | undefined;
            for (const key of [...active.keys()]) {
                const result = finish(key);
                failure ??= result;
            }
            return failure;
        },
        count: () => active.size - (spare ? 1 : 0),
        advance: elapsed => {
            if (!Number.isFinite(elapsed) || elapsed < 0) return fail("Color transition interval must be nonnegative and finite");
            let failure: Failure | undefined;
            const time = scope.protect(now);
            if (!time.ok) return time;
            if (!Number.isFinite(time.value)) return fail("Color transition clock must be finite");
            for (const track of [...active.values()]) {
                if (runningTrack(track.key) !== track) continue;
                track.lastFrame = time.value;
                const result = step(track, elapsed);
                failure ??= result;
            }
            return failure;
        },
    };
}
