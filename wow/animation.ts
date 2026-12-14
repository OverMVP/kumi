import { ownedArray, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import type { RuntimeScope } from "../src/runtime";
import { fail, ok, type Result } from "../src/result";
import { computed, currentScope, watch } from "../src/reactive-scope";
import { nativeSmoothing } from "../animation/ease";
import { isReducedMotion, type MotionMode } from "../animation/motion-policy";
import { finalAlpha, planAnimation, type AlphaStep, type AnimationPlan, type AnimationSpec, type AnimationStep, type FlipBookStep,
    type MoveStep, type PlannedStep, type RegionAnimation, type RegionStep, type RotateStep, type ScaleStep } from "../animation/spec";
import { scaleFactors } from "../animation/cycle";
import type { AnimationGroup, Frame, NativeAnimationOf, Texture } from "./frames";
import { reveal } from "./native";
import { hookVisibility } from "./native-hooks";
import { protect } from "./protect";

type NativeAnimation = ReturnType<AnimationGroup["CreateAnimation"]>;

/**
 * A region that owns native animation groups: a frame, a texture or a font string.
 * Animating a frame moves, scales and fades everything inside it.
 */
export interface AnimationTarget {
    CreateAnimationGroup(this: object, name?: string, template?: string): AnimationGroup;
    SetAlpha(this: object, alpha: number): void;
}

/** The region type a spec needs: rotation and flipbooks work on textures only. */
export type TargetOf<Step extends AnimationStep> = [Exclude<Step, RegionStep>] extends [never] ? AnimationTarget : Texture;

export { configureAnimations, type AnimationDefaults, type MotionMode } from "../animation/motion-policy";

export interface NativeAnimationOptions {
    /**
     * Stops the group and clears its script when the scope is disposed. Inside a component's setup the
     * component's scope is used when this is left out. Pass false when an integration owns cleanup.
     */
    scope?: RuntimeScope | false;
    /** Multiplies every move offset, for views that scale their art. */
    distance?: number;
    /** Native speed multiplier. */
    speed?: number;
    /** Overrides the default motion policy for this animation. Read on every play. */
    motion?: (this: void) => MotionMode;
    /**
     * Called once a one-shot animation ends, and at once when reduced motion skips it.
     * Leave it out for regions whose visibility the client controls with restricted values, such as aura buttons.
     */
    onFinish?: (this: void) => void;
}

export interface PlayOptions {
    reverse?: boolean;
    /** Seconds into the animation. */
    offset?: number;
}

/** Fields a named step can change between plays. */
export type StepPatch = Partial<Pick<AnimationStep, "duration" | "delay" | "endDelay" | "ease">> & {
    alpha?: AlphaStep["alpha"];
    scale?: ScaleStep["scale"];
    rotate?: number;
    move?: MoveStep["move"];
};

/** Playback of one native animation group. */
export interface AnimationPlayback {
    /** Start from the beginning, restarting a running animation. */
    play(this: void, options?: PlayOptions): void;
    /** Play a stopped or paused animation without restarting a running one. Use it to keep loops alive. */
    resume(this: void): void;
    pause(this: void): void;
    stop(this: void): void;
    isPlaying(this: void): boolean;
    /** Change a named step. The timeline is planned again, so later steps follow a changed delay or duration. */
    set(this: void, id: string, patch: StepPatch): Result<void>;
    setSpeed(this: void, multiplier: number): void;
    /** Seconds of one pass, after the latest `set`. */
    length(this: void): number;
}

export interface AnimationControl extends AnimationPlayback {
    /** Stop for good and clear the group's script. The native group itself cannot be destroyed. */
    dispose(this: void): void;
    /** The native group, for integrations the controller does not cover. */
    readonly group: AnimationGroup;
}

const looping = { repeat: "REPEAT", bounce: "BOUNCE" } as const;

function applyTiming(animation: NativeAnimation, step: PlannedStep) {
    animation.SetOrder(1);
    animation.SetDuration(step.duration);
    animation.SetStartDelay(step.start);
    animation.SetEndDelay(step.endDelay);
    animation.SetSmoothing(nativeSmoothing(step.ease));
}

function applyValues(animation: NativeAnimation, step: AnimationStep, distance: number) {
    if (step.alpha !== undefined) {
        const alpha = animation as NativeAnimationOf<"Alpha">;
        alpha.SetFromAlpha(step.alpha[0]);
        alpha.SetToAlpha(step.alpha[1]);
    } else if (step.scale !== undefined) {
        const scale = animation as NativeAnimationOf<"Scale">;
        const [fromX, fromY] = scaleFactors(step.scale[0]);
        const [toX, toY] = scaleFactors(step.scale[1]);
        scale.SetScaleFrom(fromX, fromY);
        scale.SetScaleTo(toX, toY);
        if (step.origin) scale.SetOrigin(step.origin.point, step.origin.x ?? 0, step.origin.y ?? 0);
    } else if (step.rotate !== undefined) {
        const rotation = animation as NativeAnimationOf<"Rotation">;
        rotation.SetDegrees(step.rotate);
        const origin = (step as RotateStep).origin;
        if (origin) rotation.SetOrigin(origin.point, origin.x ?? 0, origin.y ?? 0);
    } else if (step.move !== undefined) {
        const move = animation as NativeAnimationOf<"Translation">;
        move.SetOffset(step.move[0] * distance, step.move[1] * distance);
    } else {
        const book = animation as NativeAnimationOf<"FlipBook">;
        const { rows, columns, frames, frameWidth, frameHeight } = (step as FlipBookStep).flipbook;
        book.SetFlipBookRows(rows);
        book.SetFlipBookColumns(columns);
        book.SetFlipBookFrames(frames);
        if (frameWidth !== undefined) book.SetFlipBookFrameWidth(frameWidth);
        if (frameHeight !== undefined) book.SetFlipBookFrameHeight(frameHeight);
    }
}

function createStep(group: AnimationGroup, step: PlannedStep): NativeAnimation {
    switch (step.kind) {
        case "alpha": return group.CreateAnimation("Alpha");
        case "scale": return group.CreateAnimation("Scale");
        case "rotate": return group.CreateAnimation("Rotation");
        case "move": return group.CreateAnimation("Translation");
        case "flipbook": return group.CreateAnimation("FlipBook");
    }
}

/** @internal The native owner may need no per-step controls. */
export function populateAnimation(group: AnimationGroup, plan: AnimationPlan, distance: number, animations?: OwnedArray<NativeAnimation>) {
    if (plan.loop) group.SetLooping(looping[plan.loop]);
    if (plan.keepFinalAlpha) group.SetToFinalAlpha(true);
    for (const step of plan.steps as OwnedReadonlyArray<PlannedStep>) {
        const animation = createStep(group, step);
        applyTiming(animation, step);
        applyValues(animation, step.step, distance);
        animations?.push(animation);
    }
}

function patchSteps(supplied: readonly AnimationStep[], id: string, patch: StepPatch): Result<{ steps: OwnedArray<AnimationStep>; index: number }> {
    const steps = supplied as OwnedReadonlyArray<AnimationStep>;
    const index = steps.findIndex(step => step.id === id);
    if (index < 0) return fail("Unknown animation step " + id);
    const step = steps[index];
    // A patch keeps the step's kind. Changing it would need a new native animation.
    if ((patch.alpha !== undefined && step.alpha === undefined) || (patch.scale !== undefined && step.scale === undefined)
        || (patch.rotate !== undefined && step.rotate === undefined) || (patch.move !== undefined && step.move === undefined)) {
        return fail("A step patch cannot change the kind of step");
    }
    const next = steps.slice() as OwnedArray<AnimationStep>;
    next[index] = { ...step as OwnedRecord<AnimationStep>, ...patch as OwnedRecord<StepPatch> } as AnimationStep;
    return ok({ steps: next, index });
}

/**
 * Build one native animation group from a spec. The group is created once; play it as often as needed.
 * Steps share order 1 and start through their delays, the layout of Blizzard's alert animations.
 * Rotation and flipbook steps need a texture; the overloads check that at compile time.
 */
export function createAnimation(this: void, target: AnimationTarget, spec: RegionAnimation, options?: NativeAnimationOptions): Result<AnimationControl>;
export function createAnimation(this: void, target: Texture, spec: AnimationSpec, options?: NativeAnimationOptions): Result<AnimationControl>;
export function createAnimation(this: void, target: AnimationTarget, spec: AnimationSpec,
    options: NativeAnimationOptions = {}): Result<AnimationControl> {
    return build(target, spec, options, options.scope === false ? undefined : options.scope ?? currentScope());
}

function build(target: AnimationTarget, spec: AnimationSpec, options: Omit<NativeAnimationOptions, "scope">,
    scope: RuntimeScope | undefined): Result<AnimationControl> {
    const planned = planAnimation(spec);
    if (!planned.ok) return planned;
    if (scope && !scope.isActive()) return fail("Cannot animate after the scope has been disposed");
    const distance = options.distance ?? 1;
    if (!Number.isFinite(distance)) return fail("Animation distance must be a number");

    const created = protect(() => {
        const group = target.CreateAnimationGroup();
        const animations = ownedArray<NativeAnimation>();
        populateAnimation(group, planned.value, distance, animations);
        return { group, animations };
    });
    if (!created.ok) return created;
    const { group, animations } = created.value;
    let plan: AnimationPlan = planned.value;
    let steps: readonly AnimationStep[] = spec.steps;
    let released = false;
    const onFinish = options.onFinish;
    const scripted = onFinish !== undefined && !plan.loop;

    if (scripted) group.SetScript("OnFinished", () => { if (!released) onFinish(); });
    if (options.speed !== undefined) group.SetAnimationSpeedMultiplier(options.speed);

    function reduced() {
        return isReducedMotion(options.motion);
    }

    function skipToEnd() {
        group.Stop();
        const alpha = plan.keepFinalAlpha ? finalAlpha(plan) : undefined;
        if (alpha !== undefined) target.SetAlpha(alpha);
        onFinish?.();
    }

    function freeze() {
        // Pause on the first pose. The group's transforms stay applied while it is paused.
        group.Stop();
        group.Play();
        group.Pause();
    }

    function dispose() {
        if (released) return;
        released = true;
        group.Stop();
        if (scripted) group.SetScript("OnFinished", undefined);
    }

    const control: AnimationControl = {
        group,
        play: playOptions => {
            if (released) return;
            if (reduced()) {
                if (plan.loop) freeze();
                else skipToEnd();
                return;
            }
            group.Stop();
            // Without options this is the plain Play() the addon already uses.
            if (playOptions) group.Play(playOptions.reverse === true, playOptions.offset ?? 0);
            else group.Play();
        },
        resume: () => {
            if (released) return;
            if (reduced()) {
                if (plan.loop) freeze();
                return;
            }
            if (reveal(group.IsPlaying()) !== true || reveal(group.IsPaused()) === true) group.Play();
        },
        pause: () => { group.Pause(); },
        stop: () => { group.Stop(); },
        isPlaying: () => reveal(group.IsPlaying()) === true && reveal(group.IsPaused()) !== true,
        set: (id, patch) => {
            const patched = patchSteps(steps, id, patch);
            if (!patched.ok) return patched;
            const replanned = planAnimation({ ...spec as OwnedRecord<AnimationSpec>, steps: patched.value.steps });
            if (!replanned.ok) return replanned;
            const applied = protect(() => {
                for (const step of replanned.value.steps as OwnedReadonlyArray<PlannedStep>) applyTiming(animations[step.index], step);
                applyValues(animations[patched.value.index], patched.value.steps[patched.value.index], distance);
            });
            if (!applied.ok) return applied;
            plan = replanned.value;
            steps = patched.value.steps;
            return ok(undefined);
        },
        setSpeed: multiplier => {
            if (Number.isFinite(multiplier) && multiplier > 0) group.SetAnimationSpeedMultiplier(multiplier);
        },
        length: () => plan.length,
        dispose,
    };

    scope?.onDispose(dispose);
    return ok(control);
}

export interface AnimationRefOptions extends Omit<NativeAnimationOptions, "scope"> {
    /** Play when the element mounts. */
    autoplay?: boolean;
}

/**
 * An animation attached through a JSX `ref`. It is built when the element mounts and disposed with it, so it
 * needs no scope. Playback calls before the mount are kept: `play` plays on mount and `set` changes the spec.
 */
export interface AnimationRef<Target> extends AnimationPlayback {
    readonly ref: (this: void, target?: Target) => void;
    /** The mounted animation, or a failure explaining why there is none. */
    control(this: void): Result<AnimationControl>;
}

const notMounted = fail("The animated element is not mounted");

class AnimationRefState {
    private mounted: Result<AnimationControl> = notMounted;
    private pending: PlayOptions | true | undefined;
    private speed: number | undefined;

    constructor(private current: AnimationSpec, private readonly options: AnimationRefOptions) {
        this.pending = options.autoplay ? true : undefined;
        this.speed = options.speed;
    }

    attach(target?: AnimationTarget): void {
        if (this.mounted.ok) this.mounted.value.dispose();
        if (target === undefined) {
            this.mounted = notMounted;
            this.pending = this.options.autoplay ? true : undefined;
            return;
        }
        // The renderer clears the ref when it releases the element.
        const mounted = build(target, this.current, { ...this.options as OwnedRecord<AnimationRefOptions>, speed: this.speed }, undefined);
        this.mounted = mounted;
        if (!mounted.ok) return;
        const pending = this.pending;
        if (pending !== undefined) mounted.value.play(pending === true ? undefined : pending);
        this.pending = this.options.autoplay ? true : undefined;
    }

    play(options?: PlayOptions): void {
        if (this.mounted.ok) this.mounted.value.play(options);
        else this.pending = options ?? true;
    }

    control(): Result<AnimationControl> {
        return this.mounted;
    }

    resume(): void {
        if (this.mounted.ok) this.mounted.value.resume();
        else this.pending ??= true;
    }

    pause(): void {
        if (this.mounted.ok) this.mounted.value.pause();
    }

    stop(): void {
        if (this.mounted.ok) this.mounted.value.stop();
        else this.pending = undefined;
    }

    isPlaying(): boolean {
        return this.mounted.ok && this.mounted.value.isPlaying();
    }

    set(id: string, patch: StepPatch): Result<void> {
        if (this.mounted.ok) {
            const changed = this.mounted.value.set(id, patch);
            if (!changed.ok) return changed;
        }
        const current = this.current;
        const patched = patchSteps(current.steps, id, patch);
        if (!patched.ok) return patched;
        const next = { ...current as OwnedRecord<AnimationSpec>, steps: patched.value.steps };
        const valid = planAnimation(next);
        if (!valid.ok) return valid;
        this.current = next;
        return ok(undefined);
    }

    setSpeed(multiplier: number): void {
        if (!Number.isFinite(multiplier) || multiplier <= 0) return;
        this.speed = multiplier;
        if (this.mounted.ok) this.mounted.value.setSpeed(multiplier);
    }

    length(): number {
        return this.mounted.ok ? this.mounted.value.length() : lengthOf(this.current);
    }
}

/**
 * Animate a JSX element through its `ref`. On a frame the animation moves, scales and fades everything inside it.
 *
 * ```tsx
 * const pop = useAnimation(presets.popIn(), { autoplay: true });
 * return <div ref={pop.ref} width={120} height={40}><span>Ready</span></div>;
 * ```
 */
export function useAnimation<const Step extends AnimationStep>(this: void, spec: AnimationSpec<Step>,
    options: AnimationRefOptions = {}): AnimationRef<TargetOf<Step>> {
    const state = new AnimationRefState(spec, options);
    return {
        ref: target => state.attach(target as AnimationTarget | undefined),
        control: () => state.control(),
        play: options => state.play(options),
        resume: () => state.resume(),
        pause: () => state.pause(),
        stop: () => state.stop(),
        isPlaying: () => state.isPlaying(),
        set: (id, patch) => state.set(id, patch),
        setSpeed: multiplier => state.setSpeed(multiplier),
        length: () => state.length(),
    };
}

/** Play a decorative animation while active, and hide its element when motion is reduced. */
export function useAnimationWhile<const Step extends AnimationStep>(this: void, spec: AnimationSpec<Step>,
    active: (this: void) => boolean, offset?: number) {
    let target: AnimationTarget | undefined;
    let control: AnimationControl | undefined;
    let playing = false;
    const playOptions = offset === undefined ? undefined : { offset };
    const visible = () => active() && !isReducedMotion();

    function play(region: AnimationTarget) {
        if (control === undefined) {
            const created = build(region, spec, {}, undefined);
            if (!created.ok) return;
            control = created.value;
        }
        control.play(playOptions);
    }

    watch(visible, enabled => {
        playing = enabled;
        if (!enabled) control?.stop();
        else if (target !== undefined) play(target);
    }, { immediate: true });
    function ref(this: void, region?: TargetOf<Step>) {
        control?.dispose();
        control = undefined;
        target = region as AnimationTarget | undefined;
        if (target !== undefined && playing) play(target);
    }
    return { ref, shown: computed(visible) };
}

function lengthOf(spec: AnimationSpec) {
    const plan = planAnimation(spec);
    return plan.ok ? plan.value.length : 0;
}

/**
 * Keep animations running only while a frame is visible. Release both subscriptions with the scope.
 * Do not use it on aura buttons or other frames the client shows and hides with restricted values.
 */
export function playWhileVisible(this: void, frame: Frame, scope: RuntimeScope, ...controls: AnimationPlayback[]): void {
    if (!scope.isActive()) return;
    function show() { for (const control of controls) control.resume(); }
    function hide() { for (const control of controls) control.stop(); }
    const hooked = hookVisibility(frame, scope, show, hide);
    if (!hooked.ok) return scope.report(hooked);
    if (reveal(frame.IsVisible()) === true) show();
}

export interface Ticker {
    start(this: void): void;
    stop(this: void): void;
    isRunning(this: void): boolean;
}

/**
 * Call `tick` every `interval` seconds from a looping native animation. The client keeps the time, so no
 * Lua runs between ticks, unlike an OnUpdate counter. Return false from `tick` to stop.
 * Inside a component's setup the ticker stops with the component when `scope` is left out.
 */
export function createTicker(this: void, target: Pick<AnimationTarget, "CreateAnimationGroup">, interval: number,
    tick: (this: void) => boolean | void, scope: RuntimeScope | undefined = currentScope()): Result<Ticker> {
    if (!Number.isFinite(interval) || interval <= 0) return fail("A ticker needs a positive interval");
    if (scope !== undefined && !scope.isActive()) return fail("Cannot create a ticker after scope disposal");
    const created = protect(() => {
        const group = target.CreateAnimationGroup();
        group.SetLooping("REPEAT");
        group.CreateAnimation("Animation").SetDuration(interval);
        return group;
    });
    if (!created.ok) return created;
    const group = created.value;
    let released = false;
    group.SetScript("OnLoop", () => {
        if (released) return;
        if (tick() === false) group.Stop();
    });
    function release() {
        released = true;
        group.Stop();
        group.SetScript("OnLoop", undefined);
    }
    const cleanup = scope?.onDispose(release);
    if (cleanup !== undefined && !cleanup.ok) {
        release();
        return cleanup;
    }
    return ok({
        start: () => { if (!released && reveal(group.IsPlaying()) !== true) group.Play(); },
        stop: () => { group.Stop(); },
        isRunning: () => reveal(group.IsPlaying()) === true,
    });
}
