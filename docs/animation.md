# Animating settings feedback

On the [settings page](styling.md), changing **Show panel** updates a line of text in the footer. Fade in the new text once. Pulse the dot beside it only while the HUD is enabled and the user can see the Settings page.

## Replay a fade

Create a hook in the greeting module. Both effects use native animation groups. The timing descriptions are constant across page instances. Each instance needs its own playback controls.

**`src/modules/greeting/ui/animation.ts`**

```ts
import { presets } from "@kumi/animation";
import { watch } from "@kumi/state";
import { useAnimation, useAnimationWhile, useWindow } from "@kumi/wow";

const FADE = presets.fadeIn({ from: 0.4, duration: 0.18 });
const PULSE = presets.pulse({ high: 1, low: 0.5, duration: 0.9 });

export function usePanelMotion(visible: (this: void) => boolean) {
    const window = useWindow();
    const feedback = useAnimation(FADE);
    const indicator = useAnimationWhile(PULSE, () => window.isOpen && window.path === "/settings" && visible());
    watch(visible, () => {
        feedback.play();
    });
    return { feedback, indicator };
}
```

The two effects have different triggers.

- `watch(visible, …)` reacts to changes in the saved HUD setting. Opening the page displays the current status immediately. Switching the HUD on or off replays the fade.
- `useAnimationWhile` also reads the window and route. A page can stay mounted after navigation. Leaving Settings or closing the window must stop the pulse even when the HUD stays enabled. The first play creates the group. Turning the HUD back on reuses it while the image stays mounted.

### Attach the effects

Import the hook above the stylesheet.

**`src/modules/greeting/widgets/GreetingSettings.tsx`**

```diff
+import { usePanelMotion } from "../ui/animation";
 import styles from "./GreetingSettings.module.css";
```

Call it once in component setup. Pass a reader so the hook can observe changes to the store.

**`src/modules/greeting/widgets/GreetingSettings.tsx`**

```diff
 export function GreetingSettings() {
     const greeting = useGreetingStore();
+    const motion = usePanelMotion(() => greeting.showHud);
```

Replace the two children of the footer. The indicator owns the visibility of the dot. The text always stays readable, including when a save fails.

**`src/modules/greeting/widgets/GreetingSettings.tsx`**

```diff
-                        <image className={styles.dot} src={dot} nativePixelSnap={false} />
-                        <span className={styles.status} value={status} />
+                        <image
+                            ref={motion.indicator.ref}
+                            shown={motion.indicator.shown}
+                            className={styles.dot}
+                            src={dot}
+                            nativePixelSnap={false}
+                        />
+                        <span ref={motion.feedback.ref} className={styles.status} value={status} />
```

Open **Settings** with the default values. Turn **Show panel** off and look for **HUD hidden**. The dot disappears. Choose **Reset panel** to bring it back, then navigate to **Home**. The loop should stop when you leave the page.

Use `{ autoplay: true }` as the second argument to `useAnimation` for an entrance effect on mount. For feedback on repeated events, see the [greeting card](best-practices.md#share-descriptions-keep-playback-local). It shares the fade description across two surfaces and plays each instance independently.

## CSS transitions and keyframes

For a button hover, put a transition such as `transition: background-color 140ms ease-out` on the base class and change the background in `:hover`. Color, background color, border color, opacity and visibility can each have their own timing. Keep a single owner for each property. The footer already animates alpha through a hook.

A visibility transition follows a mounted element's `shown` binding. The element retains its space through exit and a reversal starts at the current alpha. Removing the element or switching to `display: none` skips the exit. These transitions use the component's frame queue.

Local `@keyframes` compile into native steps. Include both endpoints and the same properties at every stop. Supported tracks include opacity, uniform scale, two pixel translation offsets and texture rotation in degrees. Start translation and rotation at zero. Choose `infinite` for repeat or `infinite alternate` for bounce. A flipbook needs a sheet texture, rows, columns and frame count. Use a readable `shown` binding so hiding and showing the region can stop and reuse its group.

## Sliding between positions

For a switch thumb, `useSlide` from `@kumi/animation` takes a target reader and returns a reactive position. The initial position matches the first target. Further changes start from the current position. Durations are in seconds. Zero duration snaps to the target. Pass the position through a [CSS variable](styling.md#anchoring-a-hud) when the layout needs the current coordinate.

## Spring motion

Use `useSpring` for a dragged element returning to a snap point. It retains velocity when the target changes. The spring uses critical damping. The `frequency` option controls how fast it settles.

## Staggered reveal

For a fixed row of toolbar buttons, `useStaggeredReveal` takes an open-state reader, an item count and timing options. Read `progress(index)` for each item starting at zero. `duration` is the travel time of one item and `stagger` is the delay between items, both in seconds. Items close in reverse order. A reversal continues from the current positions. Keep the container visible through exit with the returned `visible` reader and disable input as soon as closing starts.

## Presets

| Use | Presets from `@kumi/animation` |
| --- | --- |
| Text and opacity | `fadeIn`, `fadeOut`, `flash`, `pulse`, `blink`, `glimmer` |
| Entry and exit | `popIn`, `popOut`, `slideIn`, `slideOut`, `enter`, `exit` |
| Emphasis | `breathe`, `heartbeat`, `shake`, `hop`, `burst`, `ripple`, `attention`, `beacon` |
| Moving artwork | `float`, `drift`, `spin`, `sway`, `flipbook` |

Prefer alpha effects for text. Scaling a font string stretches the glyphs.

## Wheel scrolling

Enable `smoothScroll` in the app theme or use `smooth` on a viewport. Supply a duration in seconds to tune the wheel animation for the whole application. The default is 0.14 seconds. A duration of zero makes scrolling immediate.

```ts
import { configureAnimations } from "@kumi/animation";
import { ref } from "@kumi/state";

const duration = ref(0.2);
configureAnimations({ scrollDuration: () => duration.value });
```

Changing the ref affects the next wheel input, including in an already mounted viewport. The current movement keeps its timing. Each wheel notch still moves 30 logical pixels. Reduced motion takes precedence. If the app already configures `motion`, pass both readers in the same call.

## Reduced motion

Set the app preference through `configureAnimations` in `@kumi/animation`. Its `motion` reader returns `"reduced"` or `"full"`. A specific `useAnimation` call can supply its own `motion` reader.

With reduced motion, the status appears immediately and `useAnimationWhile` hides the decorative dot. Keep essential information in the label. Slides, springs and staggered reveals apply their targets immediately, including when the preference changes mid-motion. Native one-shots finish immediately when played. Ordinary native loops hold their first pose and CSS flipbooks keep their first cell.
