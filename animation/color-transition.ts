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
    const { now, maxStep, paint } = options;
    const { frameJobs } = scope;
    const active = ownedMap<Key, Track<Key>>();
    let painting: Track<Key> | undefined;
    const job = { lane: "normal", label: "Color transition" } as const;

    function retire(track: Track<Key>) {
        if (active.get(track.key) === track) active.delete(track.key);
        frameJobs.cancel(track);
    }

    function draw(key: Key, value: Color): Failure | undefined {
        const written = scope.protect(() => paint(key, value));
        return written.ok ? written.value ?? undefined : written;
    }

    function step(track: Track<Key>, elapsed: number): Failure | undefined {
        if (elapsed === 0) return;
        track.elapsed += Math.min(elapsed, maxStep);
        const progress = Math.min(1, track.elapsed / track.duration);
        if (progress === 1) {
            retire(track);
            return draw(track.key, track.to);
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
        const current = active.get(key);
        if (duration === 0) {
            if (current !== undefined) retire(current);
            return draw(key, to);
        }
        if (current !== undefined && same(current.to, to)) return;
        const time = scope.protect(now);
        if (!time.ok) return time;
        if (!Number.isFinite(time.value)) return fail("Color transition clock must be finite");
        if (current !== undefined && current !== painting) {
            copy(current.from, current.drawn);
            copy(current.to, to);
            current.duration = duration;
            current.ease = ease;
            current.elapsed = 0;
            current.lastFrame = time.value;
            return;
        }

        const source = current?.drawn ?? from;
        if (current !== undefined) retire(current);
        if (same(source, to)) return draw(key, to);
        const track: Track<Key> = {
            key, from: [...source], to: [...to], drawn: [...source], sample: [...source],
            duration, ease, elapsed: 0, lastFrame: time.value,
        };
        active.set(key, track);
        frameJobs.queue(track, () => {
            const time = scope.protect(now);
            if (!time.ok) {
                retire(track);
                return time;
            }
            const elapsed = time.value - track.lastFrame;
            if (!Number.isFinite(elapsed) || elapsed < 0) {
                retire(track);
                return fail("Color transition clock must advance by a finite interval");
            }
            track.lastFrame = time.value;
            return step(track, elapsed) ?? (active.get(key) === track);
        }, job);
    }

    function finish(key: Key) {
        const track = active.get(key);
        if (track === undefined) return;
        retire(track);
        return draw(key, track.to);
    }

    scope.onDispose(() => {
        for (const [, track] of active) frameJobs.cancel(track);
        active.clear();
    });

    return {
        start,
        retarget: (key, to) => {
            const track = active.get(key);
            if (track !== undefined) return start(key, track.drawn, to, track.duration, track.ease);
        },
        running: key => active.has(key),
        current: key => active.get(key)?.drawn,
        cancel: key => {
            const track = active.get(key);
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
        count: () => active.size,
        advance: elapsed => {
            if (!Number.isFinite(elapsed) || elapsed < 0) return fail("Color transition interval must be nonnegative and finite");
            let failure: Failure | undefined;
            const time = scope.protect(now);
            if (!time.ok) return time;
            if (!Number.isFinite(time.value)) return fail("Color transition clock must be finite");
            for (const track of [...active.values()]) {
                if (active.get(track.key) !== track) continue;
                track.lastFrame = time.value;
                const result = step(track, elapsed);
                failure ??= result;
            }
            return failure;
        },
    };
}
