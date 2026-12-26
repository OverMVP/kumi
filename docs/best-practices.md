# Allocation best practices

Start with two questions. **How often does this code run? What can change between runs?** A table built once for an open settings window has a different cost from a table rebuilt for every visible unit on every health event.

In generated Lua, arrays and object literals commonly become tables. A function created inside a callback can become a new closure. Kumi can [eliminate some of these operations](compiler.md), so count work in the emitted path before rewriting readable code.

## Put invariants at the right level

An invariant is a value that stays the same for the work you are repeating. Move it just outside that work, to a place where all its inputs are still valid.

| What stays the same? | Where to compute it | What ends that guarantee? |
| --- | --- | --- |
| A fixed fade, a list of supported formats, a lookup table | Module constant | The module is loaded again |
| Row spacing shared by a party | Parent setup, with a computed value if configurable | The spacing setting changes or the parent unmounts |
| A unit reading used by several controls | One model for the unit, shared by its consumers | The unit changes or the last consumer leaves |
| The animation controller for one text region | Component setup | That region is detached |
| The current threshold while scanning one list | Local variable before the loop | The next scan |

A TypeScript `const` prevents reassignment. It does not freeze a Lua table. Share a description only if every consumer treats it as read-only. A mutable scratch array, a pending timer or a native frame belongs to the instance using it.

## Share descriptions, keep playback local

The starter shows the same greeting on the HUD and Home. Both messages use the same fade. Each message can appear and disappear independently.

**`src/modules/greeting/ui/Message.tsx`**

```tsx
import { presets } from "@kumi/animation";
import type { Binding } from "@kumi/core";
import { watch, type ReadonlyRef } from "@kumi/state";
import { useAnimation } from "@kumi/wow";

const MESSAGE_FADE = presets.fadeIn({ from: 0.25, duration: 0.3 });

interface MessageProps {
    message: Binding<string>;
    waves: ReadonlyRef<number>;
}

export function Message({ message, waves }: MessageProps) {
    const refresh = useAnimation(MESSAGE_FADE);
    watch(waves, () => {
        refresh.play();
    });
    return <span value={message} ref={refresh.ref} />;
}
```

| When | Work |
| --- | --- |
| Module initialization | Construct the options, fade description, steps and alpha range once. |
| Each mounted message | Create its controller, register the watcher and attach the text region. |
| Wave count changes | Replay the attached animation. The watcher does not construct another preset. |

Putting `presets.fadeIn(...)` inside setup would construct a description **per mount**. Moving it outside saves repeated setup work when several instances use it. If the duration comes from a user's settings, keep that dependency with the owner that can update it.

**Try it.** Open Home, press Wave, close the window and press Wave on the HUD. The remaining message should still animate. See the [complete card](../templates/addon/src/modules/greeting/ui/GreetingCard.tsx) and [both consumers](project-structure.md#follow-a-click).

## Bind one value and cache shared calculations

For a single native property, use a ref or a [supported JSX expression](reactivity-and-hooks.md#bindings-in-jsx). A named `computed` is useful when several readers need the same calculation.

**`src/modules/greeting/ui/WaveCount.tsx`**

```tsx
import { computed, type ReadonlyRef } from "@kumi/state";

interface WaveCountProps {
    active: ReadonlyRef<boolean>;
    waves: ReadonlyRef<number>;
}

export function WaveCount({ active, waves }: WaveCountProps) {
    const opacity = computed(() => (active.value ? 1 : 0.5));
    const label = computed(() => String(waves.value));
    return <span opacity={opacity} value={label} />;
}
```

Both bindings follow their sources. Reading `active.value` once into a number during setup would freeze the opacity. The compiler can lower this single-use scalar projection to a lightweight getter.

Now consider the [greeting store](../templates/addon/src/modules/greeting/model/greeting.store.ts). It formats a message from three inputs and exposes the result to both cards.

**`src/modules/greeting/model/greeting.store.ts` · inside the store setup**

```ts
const message = computed(() => greetings.message(style.value, player.value, waves.value));
```

Both cards read the same result. A money update changes the balance without invalidating the message. Opening a second card reuses the store's computed value.

## Share a model across a group

Start with one `useUnit("target")` and pass that model to both the bar and its text, as in the [target HUD](../README.md#target-health-hud). When independent rows or panels need the same unit, the common parent can own a keyed source.

**`src/modules/party/model/roster.ts`**

```ts
import { createSharedSource } from "@kumi/core";
import { useUnit } from "kumi/ui";

export function useRoster() {
    return createSharedSource((token: string) => useUnit(token));
}
```

Call `const acquire = useRoster()` **once in the parent setup**. Pass `acquire` to the children. Each child calls `const unit = acquire("party1")` once in its own setup. Two consumers of that key now share the unit model. A different token gets its own model. The last release disposes the keyed subscriptions.

- Calling `useRoster()` inside every row creates separate caches. Calling `acquire` inside a getter registers another cleanup on each read.
- A token describes a slot. The player occupying it can change at the same health percentage. Let the unit model handle owner changes. Keep hover, selection and native controls local.
- Only share a source when its inputs and lifetime match. For aura queries, include the unit, spell and helpful or harmful filter in the key. Never key a cache by a secret game value.

See [shared sources](reactivity-and-hooks.md#shared-sources) for sources that combine an initial read with event-driven refresh.

## Move work out of a loop

Suppose a settings page shows how many rows meet a configured threshold. It only needs a count. Calling `scores.filter(score => score >= minimum.value).length` requests an intermediate array and reads the setting for every element.

**`src/modules/party/model/countVisible.ts`**

```ts
import type { ReadonlyRef } from "@kumi/state";

/** @noalloc */
export function countVisible(scores: readonly number[], minimum: ReadonlyRef<number>) {
    const threshold = minimum.value;
    let count = 0;
    for (const score of scores) {
        if (score >= threshold) count++;
    }
    return count;
}
```

Read the threshold inside the tracked calculation but before the loop. Each scan observes the latest value. The function can operate on ordinary addon data. Restricted health, aura and cooldown readings must stay on [client-supported paths](wow-api.md).

In a Forever release build that calls this helper, the generated loop looks like this. The example uses descriptive local names. The threshold is read once per call and the loop does not build a results table.

**`build/addons/MyAddon/MyAddon.lua` · illustrative excerpt**

```lua
local threshold = minimum["value"]
local count = 0
for _, score in ipairs(scores) do
    if score >= threshold then
        count = count + 1
    end
end
return count
```

When the UI actually needs the filtered rows, build that list once per membership change. A count and a list can then share the same result. Avoid a second scan just to eliminate a temporary that readers already need.

## Keep row identity stable

Separate **which rows exist** from **what each row displays**.

| Change | Update |
| --- | --- |
| A player joins, leaves or moves to another slot | The keyed membership list |
| A visible player's health changes | The bar and label bound to that unit |
| The user adjusts a row's appearance | A local class or [CSS variable](styling.md#anchoring-a-hud) |
| The user closes a large list | Suspend the list's source when hidden or let its owner unmount |

Prefer an existing stable ID for the key. Rebuilding the entire list with a spread or `map` in a health callback creates new values even if membership is identical. If the data source always returns a fresh snapshot, compare the fields that define membership before notifying the list. A comparison also costs time. Keep it off paths that already provide a reliable change signal.

## Coalesce repeated events

A burst of notifications can describe one final state. Register one job during setup and schedule its existing callback. Read the latest state when it runs.

**`src/modules/inventory/model/refresh.ts`**

```ts
import { useFrameJob } from "@kumi/core";
import { useEvent } from "@kumi/wow";

export function useInventoryRefresh(read: (this: void) => void) {
    const refresh = useFrameJob(read, { lane: "normal", label: "Refresh inventory" });
    useEvent("BAG_UPDATE_DELAYED", refresh.schedule);
}
```

Requests that arrive while the job is pending share one execution. A later event can queue the next run. The [backpack example](../examples/backpack.ts) also skips painting when the API returns the previous snapshot.

This works for a current inventory, roster or layout. If every event carries a delta that matters, apply each delta and coalesce only the paint. Otherwise a burst of three increments could become one.

## Verify the change

1. **Check the source.** Run `npm run check` in the addon. Start with `@hot` on a frequent function. Use `@noalloc` for small helpers whose local operations must stay free of detected allocations. [Diagnostic codes](rules.md#lua-allocation-diagnostics) describe the checks.
2. **Inspect the generated path.** Build with an explicit target. Search the Lua under `build/addons/` for the component source path or a distinctive string. In `GreetingCard.tsx`, the fade constructor belongs to module initialization. The watcher calls playback. Generated local names can change across builds.
3. **Exercise the lifetime.** Mount two consumers, change the input, remove one, change it again and remove the last. Check for stale output, repeated callbacks and updates after disposal.
4. **Measure the relevant workload.** Compare the same roster size, events and visible controls. Separate mount cost from repeated updates. Use the [development profiler](devtools.md) for client traces and the [Lua benchmarks](runtime-performance.md#performance-tests) for repeatable SDK checks.

A clean allocation diagnostic covers the operations the analyzer recognizes. Calls into helpers, string formatting and native APIs can still allocate. Keep a simpler implementation when the extra cache costs more than the work it replaces.
