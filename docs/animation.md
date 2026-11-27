# Animation

Animations play on the game's native animation system, so they cost nothing between frames.

```tsx
import { presets } from "@kumi/animation";
import { watch } from "@kumi/state";
import { useAnimation } from "@kumi/wow";

export function GreetingCard(props: GreetingCardProps) {
    const refresh = useAnimation(presets.fadeIn({ from: 0.25, duration: 0.3 }));
    watch(() => props.waves.value, () => { refresh.play(); });
    return <span value={props.message} ref={refresh.ref} />;
}
```

Animate text with alpha: `fadeIn`, `flash`, `pulse`, `glimmer`. Scale presets such as `popIn` stretch a font string's glyphs; use them on icons and frames.

`useAnimation(spec)` returns a `ref` for the element and `play()`. Pass `{ autoplay: true }` to play when the element mounts.

## Presets

`fadeIn`, `fadeOut`, `popIn`, `popOut`, `slideIn`, `slideOut`, `pulse`, `blink`, `breathe`, `heartbeat`, `float`, `shake`, `hop`, `flash`, `burst`, `ripple`, `glimmer`, `attention`, `drift`, `beacon`, `enter`, `exit`, `spin`, `sway`, `flipbook`.

Each preset takes options such as `duration`, `scale` or `distance`:

```ts
presets.slideIn("top", { duration: 0.2, distance: 12 })
presets.shake({ times: 2 })
```

## Reduced motion

Pass `motion` to follow a player setting:

```ts
const pop = useAnimation(presets.popIn(), { motion: () => settings.reducedMotion ? "reduced" : "full" });
```
