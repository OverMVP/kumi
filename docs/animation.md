# Animation

`@kumi/animation` describes native WoW animations as data. `@kumi/wow` builds one `AnimationGroup` from that data and
returns a controller. The client runs the animation, so a playing animation costs no Lua per frame.

```ts
import { createAnimation } from "@kumi/wow";

const alert = createAnimation(frame, {
    steps: [
        { alpha: [0, 1], duration: 0.12 },
        { at: "<", scale: [1.3, 1], duration: 0.18, ease: "out" },
        { id: "fadeOut", alpha: [1, 0], duration: 0.45 },
    ],
}, { scope, motion: () => reduceMotion() ? "reduced" : "full", onFinish: () => frame.SetAlpha(0) });

if (alert.ok) {
    alert.value.set("fadeOut", { delay: hold });
    alert.value.play();
}
```

## In TSX: animate through `ref`

`useAnimation(spec, options)` returns a handle with a `ref` and playback methods. The renderer passes the element's native
handle to `ref` once it and its children mount, and passes nothing when the element is released. The animation is
built on mount and disposed on release, so no scope is passed around.

```tsx
import { mergeRefs } from "@kumi/core";
import { presets } from "@kumi/animation";
import { useAnimation } from "@kumi/wow";

export function ReadyBadge({ onReady }: { onReady(this: void): void }) {
    const pop = useAnimation(presets.popIn(), { autoplay: true });
    const nudge = useAnimation(presets.shake({ distance: 3 }));
    return (
        <div ref={mergeRefs(pop.ref, nudge.ref)} width={140} height={32}>
            <span>Ready</span>
            <button value="Again" anchor={{ point: "RIGHT" }} onClick={() => { nudge.play(); onReady(); }} />
        </div>
    );
}
```

**An animation on a frame moves everything inside it.** The frame is the parent of its JSX children, so `alpha`, `scale` and
`move` on a `<div>` also fade, scale and move its text, images and child frames.

- `play()`, `set()` and `setSpeed()` called before the mount are kept and applied when the element mounts.
- `autoplay` plays on every mount.
- `control()` returns the mounted controller, or a failure while there is none.
- `mergeRefs(a, b)` from `@kumi/core` combines refs on one element.

### Which element accepts which animation

The type of `ref` follows the spec:

| Spec contains | `ref` accepts | Elements |
|---|---|---|
| only `alpha`, `scale`, `move` | any animatable region | `<div>`, `<box>`, `<button>`, `<scrollview>`, `<statusbar>`, `<image>`, `<text>`, `<span>`, headings |
| `rotate` or `flipbook` | `Texture` only | `<image>` |

`<div ref={useAnimation(presets.spin()).ref}>` does not compile: WoW cannot rotate a frame. `createAnimation` has the same
overloads, and `cycleAnimation` returns a region spec when the cycle has no `turn`. Inputs keep their focus `ref`;
to animate an input, wrap it in a `<div>`.

## Scope without passing it

- **Through `ref`:** the element's mount owns the animation. This works inside list rows too.
- **`createAnimation` and `createTicker` in a component's setup:** they use the component's scope when `scope` is left
  out (`currentScope()` from `@kumi/core`). Outside setup, pass `scope` or call `dispose()` yourself.

## Defaults

`configureAnimations({ motion })` sets the application-wide motion policy, for example from the player's
reduced-motion setting. An animation's own `motion` option overrides it.

## Presets

`presets` from `@kumi/animation` returns typed specs.

**Region presets:**
- `fadeIn`, `fadeOut`;
- `pulse`, `blink`, `breathe`, `heartbeat`, `float`;
- `popIn`, `popOut`;
- `slideIn(side)`, `slideOut(side)`;
- `shake`, `hop`, `flash`, `ripple`.
- `burst` grows a proc or impact and fades it away in 0.45 seconds, from scale 1 to 1.35 and alpha 0.9 to 0.
- `glimmer` fades an accent up to alpha 0.7 and back to zero over 2 seconds, then rests for 1.2 seconds.
- `attention` nudges a badge with one scale pop to 1.15 and back over 0.22 seconds. Increase `times` to fit up to 16 pops in the same duration.
- `drift` lifts a mote by 8 pixels over a 4-second loop, reaching alpha 1 before fading out and resetting while transparent.
- `beacon` pulses an alert between alpha 1 at scale 1.04 and alpha 0.3 at scale 1, spending 0.45 seconds on each leg.
- `enter` shows an alert with `popIn` over 0.18 seconds. Optionally set `slide` to the side it enters from and `distance` in pixels (8 by default).
- `exit` fades an alert out over 0.12 seconds. Optionally set `slide` to the side it leaves towards and `distance` in pixels (8 by default).

**Texture presets:** `spin`, `sway`, `flipbook`. For continuous ring rotation, use `spin({ duration, degrees })` with a full turn
of `-360` clockwise or `360` counterclockwise and a duration in seconds per turn.

## Steps

A step animates one property:

| Property | Value | Native animation |
|---|---|---|
| `alpha: [from, to]` | absolute opacity, 0 to 1 | `Alpha` |
| `scale: [from, to]` | factor or `[x, y]`, relative to the region's scale | `Scale` |
| `rotate: degrees` | counterclockwise, relative | `Rotation` |
| `move: [x, y]` | pixel offset from the anchor | `Translation` |
| `flipbook: { rows, columns, frames }` | sprite sheet frames | `FlipBook` |

`scale` and `rotate` accept `origin: { point, x, y }`.

Timing: `duration` (seconds, required), `delay`, `endDelay`, `ease` (`"linear"`, `"in"`, `"out"`, `"inOut"`).

Position on the timeline:
- **Default:** a step starts when the previous step ends.
- **`at: "<"`:** the step starts together with the previous step.
- **`at: seconds`:** an absolute start time.

`loop: "repeat" | "bounce"` loops the whole group. `keepFinalAlpha` keeps the last alpha after a one-shot finishes.

The plan is validated before any native call. Invalid durations, alpha outside 0 to 1, non-positive scale, duplicate
ids, and a flipbook larger than its sheet all return a `Result` failure.

## Native layout

Every step uses order 1 and starts through its start delay. This is the layout of Blizzard's own alert animations,
and the keyframe cycles of the rank rings already use it. Transforms compose as on any `AnimationGroup`:
- moves add up;
- scale steps multiply;
- alpha is absolute.

## Controller

- `play(options?)` restarts from the beginning. Use `{ reverse, offset }` for a reversed or offset play. Without options it calls `Play()`.
- `resume()` plays a stopped or paused group and leaves a running one alone. Use it to keep loops alive.
- `pause()`, `stop()`, `isPlaying()`.
- `set(id, patch)` changes a named step between plays: timing, or values of the same kind. The timeline is
  planned again, so later steps move with a changed delay or duration.
- `setSpeed(multiplier)`, `length()`.
- `group` exposes the native group for integrations the controller does not cover.

## Motion policy

`motion` is read on every play. Its value decides what `play()` does:

| `motion()` | Loop | One-shot |
|---|---|---|
| `"full"` | plays | plays |
| `"reduced"` | stops on its first pose (play, then pause) | does not play; applies the final alpha when `keepFinalAlpha` is set, then calls `onFinish` |

The policy matches the Lua Motion rule that reduced motion degrades to the end state.

## Lifetime

A `scope` (explicit or the component's) stops the group and clears its script when it is disposed, and so does `dispose()`.
A native group cannot be destroyed, so create an animation once per region and play it many times.

`playWhileVisible(frame, scope, ...controls)` resumes on `OnShow` and stops on `OnHide`. Hooks cannot be removed; the scope
only disables them.

**Restricted regions.** The client shows and hides aura buttons with restricted values. On them, leave out `onFinish`
and `playWhileVisible`, because they add scripts. Native loops without scripts are safe.

## Keyframe cycles

`cycleAnimation(cycle)` bakes absolute keyframes into the steps of one repeating group:
- `x`, `y`, `alpha`, `scale` and `turn` channels;
- `phase` starts the loop part-way through the period;
- `lean` skips segments that do not change.

The baking is the one the rank rings and health accents use. The `distance` option of `createAnimation` multiplies every
move, for art drawn at a different scale.

```ts
const spec = cycleAnimation({ period: 2.4, phase: 0.6, lean: true, origin: "CENTER",
    alpha: [{ t: 0, v: 0, ease: "inOut" }, { t: 0.6, v: 1, ease: "inOut" }, { t: 1.2, v: 0 }],
    x: [{ t: 0, v: 0 }, { t: 0.6, v: 6, ease: "out" }, { t: 1.2, v: 10 }] });
if (spec.ok) createAnimation(sprite, spec.value, { scope, distance: ringScale });
```

## Ticker

`createTicker(region, interval, tick, scope?)` calls `tick` every `interval` seconds from a repeating native animation.
Return `false` to stop. Lua runs only on ticks, unlike an `OnUpdate` counter.

## Easing for frame tweens

`easeProgress(ease, t)` gives the cubic curves of the Lua Motion engine for values the client cannot animate natively.
Native steps map the same names to WoW smoothing (`NONE`, `IN`, `OUT`, `IN_OUT`).

## Compared with Anime.js 4

**Kept:**
- property tracks with `[from, to]` values;
- timeline positions: sequential by default, `"<"` for "with the previous step", absolute seconds;
- named steps that can be changed between plays;
- `loop` with `"bounce"` as alternate;
- keyframes, as cycles;
- one `ease` vocabulary.

**Left out:**
- spring and custom bezier easing;
- per-target stagger functions;
- `onUpdate` callbacks during native playback;
- relative string values such as `"+=10"`;
- loop counts;
- seek and scrub on a running group.

Native groups cannot express these without per-frame Lua, or they would hide a cost. A shared frame tween driver is the
place for scripted values. The RGBA driver below uses the same easing names.

## Lua output

Specs compile to plain table literals. The controller is a table of closures called with `.`, and native methods use `:`.
`npm run check` includes the target type checks in `tests/animation-types.ts`. Run `npm run test:lua -- tests/lua/animation.ts` to exercise native calls under Lua 5.1.

## Interpolate an RGBA value

Use `createColorTransitions` from `@kumi/animation` when the owner needs the actual RGBA channels every frame.
Pass its runtime scope, a clock in seconds, a maximum elapsed step and the painter. Supply readable `[red, green, blue, alpha]` tuples.
The normal frame lane limits work across active colors. Retargeting starts from the last interpolated color and repeating a destination preserves the current tween.

Cancel to keep the latest color drawn, or finish to paint the endpoint. Flush completes all active destinations. Disposing the scope releases queued work.
Invalid timing or channel values return a failure and preserve any existing track. A duration of zero draws immediately.
A failed deferred paint retires its track. The caller owns native getters and setters, target visibility and reduced-motion policy.
