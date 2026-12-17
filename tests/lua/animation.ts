/** Lua 5.1 behavior test for @kumi/animation and its native backend. */
import { createRuntime } from "../../src/runtime";
import { finalAlpha, planAnimation, type RegionAnimation } from "../../animation/spec";
import { cycleAnimation, scaleFactors, type AnimationCycle } from "../../animation/cycle";
import { easeProgress } from "../../animation/ease";
import { configureAnimations, createAnimation, createTicker, playWhileVisible, useAnimation, useAnimationWhile,
    type AnimationTarget } from "../../wow/animation";
import * as presets from "../../animation/presets";
import { createElement } from "../../src/elements";
import { jsxMap } from "../../src/keyed-list";
import type { OwnedRecord } from "../../src/owned-collections";
import { ref as signal } from "../../src/reactivity";
import { withReactiveScope } from "../../src/reactive-scope";
import type { Job } from "../../src/scheduler";
import { mountNative } from "../../wow/view";
import { cssMotion } from "../../wow/css-motion";
import { api } from "../../wow/native";
import type { Texture } from "../../wow/frames";

declare function print(this: void, ...values: unknown[]): void;
declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function observeControl(this: void, control: object): void;
declare function liveControls(this: void): number;

type Call = [string, ...unknown[]];
let failures = 0;
let checks = 0;

function check(condition: boolean, label: string) {
    checks++;
    if (!condition) {
        failures++;
        print("FAIL " + label);
    }
}

function near(left: number, right: number) {
    return Math.abs(left - right) < 1e-6;
}

function describe(calls: Call[]) {
    return calls.map(call => call.map(part => String(part)).join(" ")).join("; ");
}

class MockAnimation {
    calls: Call[] = [];
    constructor(readonly kind: string) {}
    record(name: string, ...args: unknown[]) { this.calls.push([name, ...args]); }
    SetOrder(order: number) { this.record("SetOrder", order); }
    SetDuration(value: number) { this.record("SetDuration", value); }
    SetStartDelay(value: number) { this.record("SetStartDelay", value); }
    SetEndDelay(value: number) { this.record("SetEndDelay", value); }
    SetSmoothing(value: string) { this.record("SetSmoothing", value); }
    SetFromAlpha(value: number) { this.record("SetFromAlpha", value); }
    SetToAlpha(value: number) { this.record("SetToAlpha", value); }
    SetScaleFrom(x: number, y: number) { this.record("SetScaleFrom", x, y); }
    SetScaleTo(x: number, y: number) { this.record("SetScaleTo", x, y); }
    SetOrigin(point: string, x: number, y: number) { this.record("SetOrigin", point, x, y); }
    SetDegrees(value: number) { this.record("SetDegrees", value); }
    SetFlipBookRows(value: number) { this.record("rows", value); }
    SetFlipBookColumns(value: number) { this.record("columns", value); }
    SetFlipBookFrames(value: number) { this.record("frames", value); }
    SetOffset(x: number, y: number) { this.record("SetOffset", x, y); }
    last(name: string) {
        for (let index = this.calls.length - 1; index >= 0; index--) if (this.calls[index][0] === name) return this.calls[index];
        return undefined;
    }
}

class MockGroup {
    calls: Call[] = [];
    animations: MockAnimation[] = [];
    scripts: Record<string, ((this: void) => void) | undefined> = {};
    playing = false;
    paused = false;
    CreateAnimation(kind: string) {
        const animation = new MockAnimation(kind);
        this.animations.push(animation);
        return animation;
    }
    SetLooping(value: string) { this.calls.push(["SetLooping", value]); }
    SetToFinalAlpha(value: boolean) { this.calls.push(["SetToFinalAlpha", value]); }
    SetAnimationSpeedMultiplier(value: number) { this.calls.push(["SetSpeed", value]); }
    SetScript(name: string, handler?: (this: void) => void) {
        this.calls.push(["SetScript", name, handler === undefined ? "nil" : "fn"]);
        this.scripts[name] = handler;
    }
    Play(reverse?: boolean, offset?: number) {
        this.calls.push(["Play", reverse === undefined ? "-" : reverse, offset === undefined ? "-" : offset]);
        this.playing = true;
        this.paused = false;
    }
    Pause() { this.calls.push(["Pause"]); this.paused = true; }
    Stop() { this.calls.push(["Stop"]); this.playing = false; this.paused = false; }
    IsPlaying() { return this.playing; }
    IsPaused() { return this.paused; }
}

class MockRegion {
    IsProtected() { return false; }
    IsForbidden() { return false; }
    HasScript() { return true; }
    groups: MockGroup[] = [];
    alpha = 1;
    hooks: Record<string, ((this: void) => void)[]> = {};
    visible = true;
    CreateAnimationGroup() {
        const group = new MockGroup();
        this.groups.push(group);
        return group;
    }
    SetAlpha(value: number) { this.alpha = value; }
    HookScript(name: string, handler: (this: void) => void) { (this.hooks[name] ??= []).push(handler); }
    IsVisible() { return this.visible; }
    fire(name: string) { for (const handler of this.hooks[name] ?? []) handler(); }
}

const runtime = createRuntime(() => () => {});
(api as unknown as Record<string, unknown>).InCombatLockdown = () => false;
loadstring(`
    local controls=setmetatable({}, {__mode="k"})
    function observeControl(control) controls[control]=true end
    function liveControls()
        collectgarbage("collect"); collectgarbage("collect")
        local n=0
        for _ in pairs(controls) do n=n+1 end
        return n
    end
`)();
function temporaryPlayback(host: MockRegion) {
    const owner = runtime.scope();
    const playback = { resume: () => {}, stop: () => {} };
    observeControl(playback);
    playWhileVisible(host as never, owner, playback as never);
    owner.dispose();
}
const permanent = new MockRegion();
for (let i = 0; i < 40; i++) temporaryPlayback(permanent);
check(liveControls() === 0 && permanent.hooks.OnShow.length === 1 && permanent.hooks.OnHide.length === 1,
    "A long-lived frame releases every playback object after unmount");
const asTarget = (region: MockRegion) => region as unknown as AnimationTarget;

// 1. Timeline positions.
const alertSpec = {
    steps: [
        { alpha: [0, 1] as const, duration: 0.12 },
        { at: "<" as const, scale: [1.3, 1] as const, duration: 0.18, ease: "out" as const },
        { id: "fadeOut", alpha: [1, 0] as const, duration: 0.45 },
    ],
};
const plan = planAnimation(alertSpec);
check(plan.ok, "plan alert");
if (plan.ok) {
    check(plan.value.steps.map(step => step.start).join(",") === "0,0,0.18", "alert starts " + plan.value.steps.map(step => step.start).join(","));
    check(near(plan.value.length, 0.63), "alert length " + plan.value.length);
}

// 2. Native calls of a one-shot animation.
let finished = 0;
let mode: "full" | "reduced" = "full";
const scope = runtime.scope();
const region = new MockRegion();
const alert = createAnimation(asTarget(region), alertSpec, { scope, motion: () => mode, onFinish: () => { finished++; } });
check(alert.ok, "create alert");
if (alert.ok) {
    const group = region.groups[0];
    check(group.animations.map(item => item.kind).join(",") === "Alpha,Scale,Alpha", "kinds");
    check(describe(group.animations[1].calls) === "SetOrder 1; SetDuration 0.18; SetStartDelay 0; SetEndDelay 0; SetSmoothing OUT; SetScaleFrom 1.3 1.3; SetScaleTo 1 1",
        "scale calls: " + describe(group.animations[1].calls));
    check(group.animations[2].last("SetStartDelay")?.[1] === 0.18, "fadeOut delay");
    check(group.scripts.OnFinished !== undefined, "OnFinished set");

    alert.value.play();
    check(describe(group.calls.slice(-2)) === "Stop; Play - -", "play restarts: " + describe(group.calls.slice(-2)));
    alert.value.play({ reverse: true });
    check(describe(group.calls.slice(-1)) === "Play true 0", "reverse play: " + describe(group.calls.slice(-1)));
    const changed = alert.value.set("fadeOut", { delay: 2 });
    check(changed.ok, "set ok");
    check(near(group.animations[2].last("SetStartDelay")?.[1] as number, 2.18), "set delay applied");
    check(near(alert.value.length(), 2.63), "length after set");
    check(!alert.value.set("missing", { delay: 1 }).ok, "unknown id fails");
    check(!alert.value.set("fadeOut", { scale: [1, 2] }).ok, "kind change fails");
    check(!alert.value.set("fadeOut", { delay: -1 }).ok, "negative delay fails");
    check(near(group.animations[2].last("SetStartDelay")?.[1] as number, 2.18), "failed set leaves native delay");

    group.scripts.OnFinished?.();
    check(finished === 1, "onFinish from native script");

    mode = "reduced";
    const playsBefore = group.calls.filter(call => call[0] === "Play").length;
    alert.value.play();
    check(group.calls.filter(call => call[0] === "Play").length === playsBefore, "reduced one-shot does not play");
    check(finished === 2, "reduced one-shot finishes at once");

    scope.dispose();
    check(group.scripts.OnFinished === undefined, "dispose clears script");
    alert.value.play();
    check(group.calls.filter(call => call[0] === "Play").length === playsBefore, "no play after dispose");
}

// 3. Loops and reduced motion.
mode = "reduced";
const loopRegion = new MockRegion();
const loop = createAnimation(asTarget(loopRegion), { loop: "bounce", steps: [{ alpha: [0.9, 0.15], duration: 0.8, ease: "inOut" }] },
    { motion: () => mode });
check(loop.ok, "create loop");
if (loop.ok) {
    const group = loopRegion.groups[0];
    check(group.calls[0][1] === "BOUNCE", "bounce looping");
    check(!("OnFinished" in group.scripts), "loop has no scripts");
    loop.value.play();
    check(describe(group.calls.slice(-3)) === "Stop; Play - -; Pause", "reduced loop freezes: " + describe(group.calls.slice(-3)));
    mode = "full";
    loop.value.resume();
    check(group.playing && !group.paused, "resume after freeze");
    const count = group.calls.length;
    loop.value.resume();
    check(group.calls.length === count, "resume keeps a running loop");
}

// 4. Validation.
check(!planAnimation({ steps: [] }).ok, "empty fails");
check(!planAnimation({ steps: [{ alpha: [0, 1.2], duration: 1 }] }).ok, "alpha range");
check(!planAnimation({ steps: [{ scale: [0, 1], duration: 1 }] }).ok, "scale positive");
check(!planAnimation({ steps: [{ id: "a", alpha: [0, 1], duration: 1 }, { id: "a", alpha: [1, 0], duration: 1 }] }).ok, "duplicate id");
check(!planAnimation({ steps: [{ move: [1, 1], duration: 0 }] }).ok, "zero duration");
check(!planAnimation({ steps: [{ flipbook: { rows: 2, columns: 2, frames: 5 }, duration: 1 }] }).ok, "flipbook fits");

// 5. Keyframe cycle baked like animation-cycle.ts.
const sparkle: AnimationCycle = {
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
const baked = cycleAnimation(sparkle);
check(baked.ok, "cycle bakes");
if (baked.ok) {
    const moves = baked.value.steps.filter(step => step.move !== undefined);
    const xs = moves.filter(step => step.move![1] === 0 && step.move![0] !== 0);
    check(xs.map(step => step.at + ":" + step.move![0]).join(",") === "0:4,0.6:-10,1.8:6", "x segments " + xs.map(step => step.at + ":" + step.move![0]).join(","));
    const ys = moves.filter(step => step.move![0] === 0);
    check(ys.map(step => step.at + ":" + step.move![1] + ":" + step.ease).join(",") === "0:2:out,0.6:-4:linear,1.8:2:in",
        "y split at phase " + ys.map(step => step.at + ":" + step.move![1] + ":" + step.ease).join(","));
    const alphas = baked.value.steps.filter(step => step.alpha !== undefined);
    check(alphas.length === 3, "alpha keeps every segment");
    const scales = baked.value.steps.filter(step => step.scale !== undefined);
    // Lean drops the unchanged 0.6 -> 0.6 segment; the final segment stays to keep the period.
    check(scales.length === 2 && scales[0].origin?.point === "CENTER", "scale relative with origin " + scales.length);
    let product = 1;
    for (const step of scales) product *= (step.scale![1] as readonly [number, number])[0];
    check(near(product, 1), "scale segments return to start");
    check(!cycleAnimation({ period: 1, x: [{ t: 0.5, v: 0 }, { t: 0.2, v: 1 }] }).ok, "unordered keys fail");

    const sprite = new MockRegion();
    const host = new MockRegion();
    const ringScope = runtime.scope();
    // The cycle turns, so the type requires a texture.
    const ring = createAnimation(sprite as unknown as Texture, baked.value, { scope: ringScope, distance: 2 });
    check(ring.ok, "ring creates");
    if (ring.ok) {
        const group = sprite.groups[0];
        check(group.calls[0][1] === "REPEAT", "cycle repeats");
        const offsets = group.animations.filter(item => item.kind === "Translation").map(item => item.last("SetOffset")!.slice(1).join("/"));
        check(offsets.slice(0, 3).join(",") === "8/0,-20/0,12/0", "distance scales offsets " + offsets.join(","));
        playWhileVisible(host as never, ringScope, ring.value);
        check(group.playing, "visible host starts the loop");
        host.fire("OnHide");
        check(!group.playing, "hidden host stops");
        host.fire("OnShow");
        check(group.playing, "shown host resumes");
        ringScope.dispose();
        host.fire("OnHide");
        host.fire("OnShow");
        check(!group.playing, "disposed scope ignores hooks");
        const again = runtime.scope();
        playWhileVisible(host as never, again, ring.value);
        again.dispose();
        check(host.hooks.OnShow.length === 1 && host.hooks.OnHide.length === 1, "Hooks are shared across remounts");
    }
}

// 6. Ticker.
const tickerRegion = new MockRegion();
const closed = runtime.scope();
closed.dispose();
check(!createTicker(asTarget(tickerRegion), 0.1, () => {}, closed).ok && tickerRegion.groups.length === 0,
    "Disposed scopes cannot allocate a ticker");
let ticks = 0;
const ticker = createTicker(asTarget(tickerRegion), 0.1, () => {
    ticks++;
    return ticks < 3;
});
check(ticker.ok, "ticker");
if (ticker.ok) {
    const group = tickerRegion.groups[0];
    ticker.value.start();
    group.scripts.OnLoop?.();
    group.scripts.OnLoop?.();
    check(ticker.value.isRunning(), "ticker runs");
    group.scripts.OnLoop?.();
    check(!ticker.value.isRunning() && ticks === 3, "ticker stops on false");
}

// 7. Easing curves.
check(easeProgress("out", 0.5) === 0.875 && easeProgress("in", 0.5) === 0.125 && easeProgress("inOut", 0.5) === 0.5, "cubic easing");

// 8. Presets plan and return to rest.
const regionPresets = {
    fadeIn: presets.fadeIn(), fadeOut: presets.fadeOut(), pulse: presets.pulse(), blink: presets.blink(), breathe: presets.breathe(),
    heartbeat: presets.heartbeat(), float: presets.float(), popIn: presets.popIn(), popOut: presets.popOut(), slideIn: presets.slideIn("left"),
    slideOut: presets.slideOut("top"), shake: presets.shake(), hop: presets.hop(), flash: presets.flash(), ripple: presets.ripple({ rest: 0.4 }),
    burst: presets.burst(), glimmer: presets.glimmer(), attention: presets.attention(), drift: presets.drift(), beacon: presets.beacon(),
    enter: presets.enter(), exit: presets.exit(),
};
for (const [name, spec] of Object.entries(regionPresets)) check(planAnimation(spec).ok, "preset " + name);
check(planAnimation(presets.spin()).ok && planAnimation(presets.sway()).ok, "texture presets");
check(planAnimation(presets.flipbook({ rows: 4, columns: 4, frames: 16 }, 1)).ok, "flipbook preset");
function netMove(spec: { steps: readonly { move?: readonly [number, number] }[] }) {
    let x = 0, y = 0;
    for (const step of spec.steps) if (step.move) { x += step.move[0]; y += step.move[1]; }
    return near(x, 0) && near(y, 0);
}
check(netMove(regionPresets.shake) && netMove(regionPresets.hop) && netMove(regionPresets.slideIn), "moves return to the anchor");
check(near(presets.shake({ duration: 0.3 }).steps.reduce((sum, step) => sum + step.duration, 0), 0.3), "shake keeps its duration");
let beat = 1;
for (const step of regionPresets.heartbeat.steps) beat *= (step as { scale: readonly [number, number] }).scale[1];
check(near(beat, 1), "heartbeat returns to scale 1");
const swayTurn = presets.sway().steps.reduce((sum, step) => sum + step.rotate, 0);
check(near(swayTurn, 0), "sway returns to its angle");

const spinTurn = presets.spin().steps.reduce((sum, step) => sum + step.rotate, 0);
check(near(spinTurn % 360, 0), "spin returns to the same angle after a full turn");

function netScale(spec: RegionAnimation): boolean {
    let x = 1;
    let y = 1;
    for (const step of spec.steps) {
        if (!step.scale) continue;
        const [fromX, fromY] = scaleFactors(step.scale[0]);
        const [toX, toY] = scaleFactors(step.scale[1]);
        x *= toX / fromX;
        y *= toY / fromY;
    }
    return near(x, 1) && near(y, 1);
}

const glimmerPlan = planAnimation(regionPresets.glimmer);
if (glimmerPlan.ok) {
    check(glimmerPlan.value.loop === "repeat" && near(glimmerPlan.value.length, 3.2)
        && near(glimmerPlan.value.steps[1].endDelay, 1.2), "glimmer holds transparent before repeating");
    check(regionPresets.glimmer.steps[0].alpha?.[0] === 0 && finalAlpha(glimmerPlan.value) === 0,
        "glimmer returns to transparent");
}

const repeatedAttention = presets.attention({ times: 3, scale: 1.2, duration: 0.6 });
const attentionPlan = planAnimation(repeatedAttention);
check(attentionPlan.ok && attentionPlan.value.loop === undefined && near(attentionPlan.value.length, 0.6)
    && attentionPlan.value.steps.length === 6 && netScale(repeatedAttention), "attention returns to scale 1 after three pops");

check(presets.attention({ times: 1e16 }).steps.length === 32, "attention bounds the number of generated native steps");

const driftPlan = planAnimation(regionPresets.drift);
if (driftPlan.ok) {
    const fade = driftPlan.value.steps[2];
    const reset = driftPlan.value.steps[3];
    check(driftPlan.value.loop === "repeat" && near(driftPlan.value.length, 4) && netMove(regionPresets.drift),
        "drift returns to the anchor within the configured period");
    check(regionPresets.drift.steps[1].alpha?.[0] === 0 && finalAlpha(driftPlan.value) === 0
        && near(fade.start + fade.duration, reset.start), "drift starts transparent and resets once the fade ends");
}

const beaconPlan = planAnimation(regionPresets.beacon);
if (beaconPlan.ok) {
    const [light, grow] = beaconPlan.value.steps;
    check(beaconPlan.value.loop === "bounce" && light.start === grow.start && light.duration === grow.duration
        && light.step.alpha?.[0] === 1 && light.step.alpha?.[1] === 0.3
        && grow.step.scale?.[0] === 1.04 && grow.step.scale?.[1] === 1,
        "beacon reverses synchronized scale and alpha to restore the bright pose");
}

const slideEnter = presets.enter({ slide: "left", distance: 12 });
const enterPlan = planAnimation(slideEnter);
check(enterPlan.ok && enterPlan.value.steps.length === 4 && enterPlan.value.steps[2].start === 0
    && slideEnter.steps[2].move?.[0] === -12 && netMove(slideEnter)
    && enterPlan.value.keepFinalAlpha && finalAlpha(enterPlan.value) === 1, "enter places a pop and a slide on the same timeline");
const slideExit = presets.exit({ slide: "top", distance: 12 });
const exitPlan = planAnimation(slideExit);
check(exitPlan.ok && exitPlan.value.steps.length === 2 && exitPlan.value.steps[1].start === 0
    && slideExit.steps[0].move?.[1] === 12 && exitPlan.value.keepFinalAlpha
    && finalAlpha(exitPlan.value) === 0, "exit slides and fades out together");

const burstRegion = new MockRegion();
const burst = createAnimation(asTarget(burstRegion), regionPresets.burst);
check(burst.ok, "create native burst");
if (burst.ok) {
    const group = burstRegion.groups[0];
    const [grow, fade] = group.animations;
    check(group.animations.map(item => item.kind).join(",") === "Scale,Alpha"
        && grow.last("SetSmoothing")?.[1] === "OUT" && fade.last("SetSmoothing")?.[1] === "OUT"
        && grow.last("SetStartDelay")?.[1] === fade.last("SetStartDelay")?.[1], "burst grows and fades in parallel with OUT smoothing");
    check(describe([grow.last("SetScaleFrom")!, grow.last("SetScaleTo")!]) === "SetScaleFrom 1 1; SetScaleTo 1.35 1.35"
        && fade.last("SetFromAlpha")?.[1] === 0.9 && fade.last("SetToAlpha")?.[1] === 0, "burst uses the proc scale and alpha range");
}

// 9. useAnimation through a ref: plays requested before mount, disposes on release.
mode = "full";
const early = useAnimation(presets.pulse());
early.play();
check(!early.isPlaying() && !early.control().ok, "nothing before mount");
check(early.set("missing", { delay: 1 }).ok === false, "set checks ids before mount");
const target = new MockRegion();
early.ref(asTarget(target));
check(target.groups.length === 1 && target.groups[0].playing, "pending play runs on mount");
early.ref(undefined);
check(!target.groups[0].playing && !early.control().ok, "release disposes");
const detachedStop = early.stop;
check(detachedStop === early.stop, "an animation method keeps its callback identity");
const callbacks = Object.keys(early as OwnedRecord<typeof early>);
check(callbacks.includes("ref") && callbacks.includes("stop") && callbacks.includes("control"),
    "animation callbacks remain own enumerable properties");
let intercepted = 0;
early.stop = () => {
    intercepted++;
    detachedStop();
};
early.play();
early.stop();
const stopped = new MockRegion();
early.ref(asTarget(stopped));
check(intercepted === 1 && stopped.groups.length === 1 && !stopped.groups[0].playing,
    "a replacement callback can call detached stop to cancel pending play");
early.ref();
const named = useAnimation({ steps: [{ id: "show", alpha: [0, 1], duration: 0.2 }] });
check(named.set("show", { delay: 0.5 }).ok, "set before mount");
named.setSpeed(2);
const later = new MockRegion();
named.ref(asTarget(later));
check(near(later.groups[0].animations[0].last("SetStartDelay")?.[1] as number, 0.5), "mount uses the changed spec");
const remounted = new MockRegion();
named.ref(asTarget(remounted));
check(describe(remounted.groups[0].calls).includes("SetSpeed 2")
    && near(remounted.groups[0].animations[0].last("SetStartDelay")?.[1] as number, 0.5), "remount keeps the changed spec and speed");
named.ref();

const pulseScope = runtime.scope();
const pulsing = signal(true);
const reducedMotion = signal(true);
configureAnimations({ motion: () => reducedMotion.value ? "reduced" : "full" });
const lazy = withReactiveScope(pulseScope, () => useAnimationWhile(presets.pulse(), () => pulsing.value, 0.1));
check(lazy.ok, "create a conditional animation");
if (lazy.ok) {
    const decorative = new MockRegion();
    lazy.value.ref(asTarget(decorative));
    check(decorative.groups.length === 0, "reduced motion needs no native animation group");
    reducedMotion.value = false;
    runtime.frameJobs.step(true);
    check(decorative.groups.length === 1 && decorative.groups[0].playing, "first activation creates and plays the group");
    pulsing.value = false;
    runtime.frameJobs.step(true);
    check(!decorative.groups[0].playing, "deactivation stops the group");
    pulsing.value = true;
    runtime.frameJobs.step(true);
    check(decorative.groups.length === 1 && decorative.groups[0].playing, "reactivation reuses the group");
    const replacement = new MockRegion();
    lazy.value.ref(asTarget(replacement));
    check(!decorative.groups[0].playing && replacement.groups.length === 1 && replacement.groups[0].playing,
        "an active decoration plays on its replacement region");
    lazy.value.ref();
    check(!replacement.groups[0].playing, "clearing the ref releases the replacement group");
}
pulseScope.dispose();
configureAnimations({});

// 10. The renderer passes the frame to the ref; children are created inside it and travel with it.
class MockText extends MockRegion {
    text?: string;
    constructor(readonly owner: MockFrame) { super(); }
    SetPoint() {}
    ClearAllPoints() {}
    SetWidth() {}
    SetHeight() {}
    SetShown() {}
    SetText(value: string) { this.text = value; }
    SetJustifyH() {}
    SetTextHeight() {}
    SetTextColor() {}
}
class MockFrame extends MockRegion {
    GetObjectType() { return "Frame"; }
    shown = true;
    texts: MockText[] = [];
    constructor(readonly parent?: MockFrame) { super(); }
    SetPoint() {}
    ClearAllPoints() {}
    SetWidth() {}
    SetHeight() {}
    SetShown(shown: boolean) { this.shown = shown; }
    Show() { this.shown = true; }
    Hide() { this.shown = false; }
    IsShown() { return this.shown; }
    SetFrameLevel() {}
    SetAllPoints() {}
    GetFrameLevel() { return 1; }
    CreateFontString() {
        const text = new MockText(this);
        this.texts.push(text);
        return text;
    }
}
const created: MockFrame[] = [];
(api as unknown as Record<string, unknown>).CreateFrame = (_kind: string, _name?: string, parent?: MockFrame) => {
    const frame = new MockFrame(parent);
    created.push(frame);
    return frame;
};
const hostFrame = new MockFrame();
class RestSheet extends MockRegion {
    cropped = false;
    GetObjectType() { return "Texture"; }
    GetParent() { return hostFrame; }
    SetTexCoord(l: number, r: number, t: number, b: number) { this.cropped = l === 0 && r === 0.125 && t === 0 && b === 0.125; }
}
const sheet = new RestSheet();
const sheetOwner = runtime.scope();
configureAnimations({ motion: () => "reduced" });
check(cssMotion.playback(sheetOwner, sheet as unknown as Texture, true,
    presets.flipbook({ rows: 8, columns: 8, frames: 32 }, 1.8)) === undefined, "Bind CSS flipbook");
const book = sheet.groups[0].animations[0];
check(sheet.cropped && !sheet.groups[0].playing && book.last("frames")?.[1] === 32
    && book.last("rows")?.[1] === 8 && book.last("columns")?.[1] === 8, "Reduced motion shows a single rest cell");
sheetOwner.dispose();
configureAnimations({});
const cssVisible = signal(true);
const jobsBeforePulse = runtime.frameJobs.inspect().jobs.length;
let cssFrame: MockFrame | undefined;
const cssView = mountNative(hostFrame as never, runtime, () => createElement("div", {
    width: 20, height: 20, shown: cssVisible, style: { animation: { loop: "bounce", steps: [{ alpha: [1, 0.62], duration: 1.1 }] } },
    ref: frame => { cssFrame = frame as unknown as MockFrame; },
}));
if (!cssView.ok) error(cssView.reason);
const pulseGroup = cssFrame!.groups[0]!;
check(pulseGroup.playing, "CSS animation plays on mount");
cssFrame!.fire("OnHide");
check(!pulseGroup.playing, "CSS animation stops when the native frame hides");
cssFrame!.fire("OnShow");
check(pulseGroup.playing && cssFrame!.groups.length === 1, "CSS animation reuses the group on show");
check(runtime.frameJobs.inspect().jobs.length === jobsBeforePulse, "Native CSS keyframes need no recurring Lua job");
cssView.value.dispose();
check(!pulseGroup.playing, "CSS animation stops when the owner is released");
created.pop();
const banner = useAnimation(presets.popIn(), { autoplay: true });
let seen: unknown;
const mounted = mountNative(hostFrame as never, runtime, () => createElement("div", { width: 120, height: 40, ref: (frame?: unknown) => { seen = frame; } },
    createElement("div", { width: 100, height: 20, ref: banner.ref }, createElement("span", { value: "Ready" }))));
check(mounted.ok, "mount " + (mounted.ok ? "" : mounted.reason));
if (mounted.ok) {
    const [root, inner] = created;
    check(seen === root, "root ref gets the root frame");
    check(inner.parent === root, "inner frame lives inside the root");
    check(inner.texts.length === 1 && inner.texts[0].text === "Ready", "text is created by the animated frame");
    check(inner.groups.length === 1 && inner.groups[0].playing, "the animation runs on the frame that holds the text");
    mounted.value.dispose();
    check(seen === undefined, "ref cleared on release");
    check(!inner.groups[0].playing && !banner.control().ok, "animation released with the element");
}

// 11. Refs in keyed rows own their handle: a changed ref mounts the row again, a removed row releases it.
const jobs: Job[] = [];
const listRuntime = createRuntime((_, job) => {
    jobs.push(job);
    return () => {
        const index = jobs.indexOf(job);
        if (index >= 0) jobs.splice(index, 1);
    };
});
function flushJobs() {
    for (let guard = 0; jobs.length > 0 && guard < 1000; guard++) jobs.shift()!();
}
type Handle = unknown;
const handles: Record<string, Handle> = {};
const calls: string[] = [];
function rowRef(name: string) {
    return (handle?: Handle) => {
        calls.push(name + (handle === undefined ? ":release" : ":attach"));
        handles[name] = handle;
    };
}
const refA = rowRef("a");
const refB = rowRef("b");
const refA2 = rowRef("a2");
interface RowItem { id: string; ref: (handle?: Handle) => void }
const rowItems = signal<readonly RowItem[]>([{ id: "a", ref: refA }, { id: "b", ref: refB }]);
const listHost = new MockFrame();
const listMount = mountNative(listHost as never, listRuntime, () => createElement("div", { width: 100, height: 100 },
    jsxMap(() => rowItems.value, item => item.id, item => createElement("div", { width: 10, height: 10, ref: item.ref }))));
check(listMount.ok, "list mounts");
check(calls.join(",") === "a:attach,b:attach", "rows attach once " + calls.join(","));
calls.length = 0;
rowItems.value = [rowItems.value[1], rowItems.value[0]];
flushJobs();
check(calls.length === 0, "reordering keeps refs " + calls.join(","));
rowItems.value = [{ id: "a", ref: refA }, rowItems.value[0]];
flushJobs();
const attachedA = handles.a;
check(calls.every(call => !call.startsWith("b")), "an untouched row keeps its ref " + calls.join(","));
check(attachedA !== undefined, "a row with the same ref keeps a handle");
calls.length = 0;
rowItems.value = [{ id: "a", ref: refA2 }, rowItems.value[1]];
flushJobs();
check(calls.includes("a:release") && calls.includes("a2:attach") && handles.a === undefined && handles.a2 !== undefined,
    "a changed ref releases the old one and attaches the new one " + calls.join(","));
calls.length = 0;
rowItems.value = [rowItems.value[0]];
flushJobs();
check(calls.join(",") === "b:release" && handles.b === undefined, "a removed row releases its ref " + calls.join(","));
if (listMount.ok) listMount.value.dispose();
check(handles.a2 === undefined, "disposing the view releases the remaining refs");

print(checks + " checks, " + failures + " failed");
if (failures > 0) error("animation tests failed");
