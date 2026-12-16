# Animation

Use a native preset for a fade, pulse or other effect on an existing region. Use `useSlide` when you need to read the changing position from a reactive binding.

## Replay a fade

The starter displays the same greeting on Home and the HUD. Both use a shared fade description. Each card creates its own controller, attaches it to its text region with `ref` and calls `play()` when the wave count changes.

- [Copy the complete message component](best-practices.md#share-descriptions-keep-playback-local) and see what Kumi allocates at each step.
- [Open GreetingCard.tsx](../templates/addon/src/modules/greeting/ui/GreetingCard.tsx) to see the same pattern with styles and a notice.

Use alpha presets such as `fadeIn`, `flash`, `pulse` and `glimmer` on text. Scaling a font string stretches the glyphs. Reserve scale presets such as `popIn` for artwork.

Pass `{ autoplay: true }` as the second argument to `useAnimation` to play when the element mounts. For decoration that should run while a condition holds, use `useAnimationWhile(spec, active)` from `@kumi/wow`. Bind its `ref` and `shown` to the same element. It stops playback and hides the decoration when the predicate becomes false or Reduce Motion is enabled. The native group is created on first play and reused while the element stays mounted.

## Sliding between positions

Call `useSlide` in component setup with a function that reads the current target. Its returned ref starts at the initial target and animates to later targets from its current position.

```tsx
import type { Anchor } from "@kumi/core";
import { useSlide } from "@kumi/animation";
import { computed } from "@kumi/state";

function SwitchThumb(props: ThumbProps) {
    const x = useSlide(() => props.checked.value ? 27 : 3, { duration: 0.14, ease: "out" });
    const anchor = computed<Anchor>(() => ({ point: "LEFT", x: x.value }));
    return <image src={props.art} anchor={anchor} nativePixelSnap={false} />;
}
```

Durations are in seconds. A zero duration applies the target immediately. Slides stop when the component is disposed.

## Spring motion

Use `useSpring` when a coordinate needs to retain its velocity as the target changes, for example when a dragged element returns to a snap point.

```ts
import { useSpring } from "@kumi/animation";

const x = useSpring(() => snapTarget.value, { frequency: 4 });
```

The spring uses critical damping and settles once it reaches the target. It uses the same motion preference as `useSlide`.

## Staggered reveal

Use `useStaggeredReveal` to move or fade a fixed group along a shared timeline. The group opens in order and closes in reverse. Changing direction continues from the current positions. Keep the container visible while the animation closes, and gate user actions from the requested open state.

```tsx
import { useStaggeredReveal } from "@kumi/animation";
import type { Anchor } from "@kumi/core";
import { computed } from "@kumi/state";

const reveal = useStaggeredReveal(() => expanded.value, 6, { duration: 0.2, stagger: 0.024 });
const firstOpacity = computed(() => reveal.progress(0));
const firstAnchor = computed<Anchor>(() => ({ point: "CENTER", y: 90 * firstOpacity.value }));

<div shown={computed(reveal.visible)}>
    <image src={art} anchor={firstAnchor} opacity={firstOpacity} />
</div>
```

`duration` is the travel time of one item. `stagger` adds a delay for each successive item. Both values are in seconds.

## Presets

`fadeIn`, `fadeOut`, `popIn`, `popOut`, `slideIn`, `slideOut`, `pulse`, `blink`, `breathe`, `heartbeat`, `float`, `shake`, `hop`, `flash`, `burst`, `ripple`, `glimmer`, `attention`, `drift`, `beacon`, `enter`, `exit`, `spin`, `sway`, `flipbook`.

Each preset takes options such as `duration`, `scale` or `distance`:

```ts
presets.slideIn("top", { duration: 0.2, distance: 12 })
presets.shake({ times: 2 })
```

## Reduced motion

Set an application-wide motion preference with `configureAnimations` from `@kumi/animation`:

```ts
configureAnimations({ motion: () => settings.reduceMotion ? "reduced" : "full" });
```

In reduced mode `useSlide`, `useSpring` and `useStaggeredReveal` apply the target immediately, including when the preference changes during motion. Native one-shot animations finish immediately when played, and native loops freeze on their first pose. Pass a `motion` callback to override the app default for a specific animation:

```ts
const pop = useAnimation(presets.popIn(), { motion: () => settings.reducedMotion ? "reduced" : "full" });
```

Use `isReducedMotion()` from `@kumi/animation` in a reactive reader to control when a loop should play. For example, keep an attention outline visible and pause its pulse while reduced motion is enabled.

`createAnimation(target, spec, { scope: false })` leaves cleanup with the caller. Use it for native integrations that need to release or transfer a group under their own access rules.
