# Runtime performance

## Initial HUD paint

With the default login lifecycle and SDK-owned event dispatcher, Kumi processes pending reactive
updates and native layout after the addon's login listeners and its first world-entry delivery.
Nested views share the parent's time limit and keep their usual combat protection. Each pass
stops between jobs after 500 ms, 512 jobs or eight turns per scheduler, whichever comes first.
Login and initial world entry each get their own budget. A pass ends as soon as its work is done.
Remaining work resumes on the regular frame driver. Later zone changes use normal frame budgets.

This is an internal scheduling step. Timers, explicit `nextTick` callbacks and application frame jobs
stay asynchronous. Immediate startup and externally provided event dispatchers retain their own timing.

## Frame jobs

Give `scope.nextTick(job, "Next tick / action slots")` a stable label when the deferred work can be expensive.
The label travels with the existing callback record. It does not change order, batching or cancellation.
Use `layoutLabel` on manually mounted native views. Scroll content inherits its owner's label with a suffix.

Import `devBuild` from `@kumi/core` and guard trace-only calls and gauge registration with `if (devBuild)`.
The addon compiler omits the guarded branch in release builds, including plugin entries. Keep diagnostic
arguments inside the guard. Use bounded slot numbers and fixed categories for `devViewInput(view, slot, kind)`.
The recorder counts distinct input slots between reactive slices. An input may resolve to an unchanged value.

Use `useFrameJob(run, options)` from `@kumi/core` during component or store setup. The current lifetime owns the job. The scheduler retains its entry between runs.

```ts
import { useFrameJob } from "@kumi/core";
import { useEvent } from "@kumi/wow";

export function useInventoryRefresh(read: (this: void) => void) {
    const refresh = useFrameJob(read, { lane: "normal", label: "Refresh inventory" });
    useEvent("BAG_UPDATE_DELAYED", refresh.schedule);
}
```

Use `useNextTick(run, label)` for several synchronous requests that should settle together after reactive updates. The hook returns a request function. For a native adapter that already has an owner, `bindFrameJob(owner, run, options)` reports registration failures to that owner. It returns undefined if registration fails or the adapter has no owner. An adapter with a synchronous fallback can run it explicitly.

| Call | Effect |
| --- | --- |
| `schedule()` | Queue work in the chosen lane. Multiple pending requests share one execution. |
| `remainingMs()` | Read the time left in this job’s current pass. Return `true` from the callback to continue later. |
| `queued()` | Read the lane or `undefined` when idle. |
| `cancel()` | Remove the entry and any pending run. The same handle can be scheduled again. |

Use a stable callback that reads the latest state. Return a failure to report a problem through the scheduler. Returning `true` requests another step. Disposing the scope releases queued and idle entries and prevents future scheduling. A job that queues itself while running can create a replacement entry. Frequent cancellation also forfeits reuse.

Native layout roots retain their layout and repair jobs. Each root reuses a workspace for boxes and measured geometry, discards surplus nodes after a smaller solve and releases references to native measurement callbacks. The public `solveLayout` still returns an independent result. Reusing the workspace trades a higher steady memory footprint for less garbage on repeated solves.

Grid roots reuse cell records, track sizes and offsets. The compiled track definitions stay read-only, so two instances of the same class can have different widths. Ordinary row-major grids skip collision checks. Explicit positioning and row spans need additional checks for occupied cells.

A change inside one visible flow container with fixed numeric width and height can reuse its last assigned box. A separate workspace is created on the first local solve. For example, changing an icon inside a fixed-size tile leaves text in neighboring tiles unmeasured. Changing the tile's own size invalidates its parent. Changes across multiple boundaries, display scale changes and recovery after a failed layout can trigger a full root solve. Use content-sized containers wherever the outer size must follow the children.

## Preparing repeated views

Create one queue in the scope that owns the pool. Hand its schedule function to all the lists in that pool.

```ts
import { createPreparationQueue, currentScope } from "@kumi/core";
import { useCombat, useEvent } from "@kumi/wow";

const combat = useCombat();
const rows = createPreparationQueue(currentScope(), {
    label: "Prepare raid rows",
    blocked: () => combat.value,
    limit: 6,
});
useEvent("PLAYER_REGEN_ENABLED", rows.resume);
// Pass scheduleInitialization: rows.schedule to useAuraList.
```

The default limit is one distinct step per scheduler pass. The deadline can stop a pass sooner. Returning `true` keeps a step for the next pass. Scheduling the same function twice shares one entry. Use its cancellation callback to retire it. `cancel()` clears the queue and `pending()` counts outstanding entries. Scope disposal cancels everything.

Use `active` to reject registrations while a feature is inactive. Use `blocked` to retain pending work without polling. Call `resume()` after the blocker clears. The queue checks both conditions between steps. Keep the actual protected operations guarded too. One synchronous step can exceed the remaining time.

By default work runs in registration order. For pooled plates, `prioritizeLive: true` selects visible primary work, then visible optional work, then spare slots using the two getters passed to `schedule`. Enable `warmup` only for work that may use spare startup passes.

## Sharing the frame budget

Set `frameLimits` once at startup. The default time budget is 2 ms in combat and 4 ms outside combat.
`maxJobs` counts scheduled callbacks. A callback can process several units, so a separate
`maxItems` caps the number of records processed by a batch. Both limits are cooperative.
The scheduler can yield between units. It cannot interrupt a native call already running.

```ts
import { defineScheduling, scheduleStore } from "@kumi/core"

export const hud = defineScheduling({
    raid: { weight: 3, work: { health: { priority: "urgent", targetMs: 16, maxItems: 12 } } },
    plates: { weight: 2, work: { health: { priority: "urgent", targetMs: 33, maxItems: 12 } } },
})
```

In `@Module`, use `scheduling: hud.plates` for the whole module. For a module containing both
gameplay and settings, declare all stores as usual and set
`scheduling: { stores: [scheduleStore(useRaidFrames, hud.raid)] }`. Assign `scheduling: hud.raid`
to the separate HUD module. Scopes inherit their owner's policy. Reading an imported store
keeps the original owner's policy. An unconfigured module keeps its existing scheduling.

Use `useFrameBatch` from `@kumi/state` during component or store setup for a bounded set of slots.

```ts
const updates = useFrameBatch<Member, { range: boolean }, boolean>(hud.raid.work.health, {
    label: "Raid health",
    revision: member => member.owner.value,
    create: () => ({ range: false }),
    merge: (flags, range, fresh) => { flags.range = fresh ? range : flags.range || range },
    apply: (member, flags) => { member.refreshHealth(flags.range) },
})
```

Call `updates.request(member, false)` on a health change and `updates.request(member, true)` on a
maximum change. Both requests share one slot record. Changing the revision invalidates pending
work. Read the flags before triggering any operation that could enqueue the same member again.
Use `first` to select a pending target inside the same limit and `finishBurst` to drain older requests first.
Disposing the scope releases the queue. Calling `cancel()` clears it while keeping the handle usable.
Inside a scheduled HUD, data batches share the host scheduler with module stores. Closing the HUD
cancels its pending batch. Keep native writes in the view so its own combat and layout rules still apply.

Priority selects the existing user, normal or idle lane. A background job follows the idle lane's combat delay.
The optional `targetMs` helps choose between ready peers based on the oldest pending change.
It is a latency goal. The client frame rate and non-interruptible work affect actual latency.
Weights divide available time among competing owners in the same foreground lane.
With weights 3 and 2 and 2 ms available, the first share is about 1.2 ms for raid or 0.8 ms for plates.
Unused time stays available to subsequent jobs. A callback must yield between items to respect its share.

## Reading a container

Keep one prior snapshot per bag ID. [The backpack example](../examples/backpack.ts) passes it to `readBagContainerDelta` and uses identity to skip painting. The function still checks every live slot, including quest, lock, filter and new-item flags. When only bag metadata changes, the slots array can be shared. A different container ID starts a fresh snapshot. Treat snapshots and slots as immutable.

An unavailable container returns a successful `undefined`. An inaccessible slot has kind `"unavailable"`. Revalidate a live slot before an operation with `readBagSlot`. Cooldowns change independently and remain available through `readBagSlotCooldown`.

For archive writes see [incremental saves](stores.md#incremental-saves). For a plain readable Lua record, `forEachRecordEntry` from `@kumi/wow` traverses raw key/value pairs without building a key list. Order is unspecified. Do not insert keys during traversal. Use a snapshot if callbacks need to mutate the key set.

```ts
import { forEachRecordEntry } from "@kumi/wow";

export function pinnedCount(pins: Record<number, boolean>) {
    let count = 0;
    forEachRecordEntry(pins, (_slot, pinned) => {
        if (pinned) count++;
    });
    return count;
}
```

## Native window updates

Use `createNativeSkinUpdates` with the scope that owns the skin. The controller batches requests by phase. A hover calls `updateAppearance()`, a caption change calls `updateContent()` and a resize calls `updateLayout()`. Use `updateAll()` for initial presentation.

```ts
import type { Lifetime } from "@kumi/core";
import { createNativeSkinUpdates, type Frame, type NativeWindowSkin, type NativeSkinSurface } from "@kumi/wow";

export function panelUpdates(scope: Lifetime, skin: NativeWindowSkin, panel: Frame,
    surface: NativeSkinSurface, title: (this: void) => string) {
    return createNativeSkinUpdates(scope, skin, {
        layout: ui => ui.place(panel, { width: 420, height: 560, managedPanel: "deferReflow" }),
        content: ui => ui.caption(panel, title(), {}),
        appearance: ui => ui.panel(panel, surface),
    });
}
```

The factory returns a `Result`. Each pass returns `Result<boolean>`. A failed or incomplete pass stays eligible for `retry()` after the underlying condition changes. Other passes can still run. A hover leaves deferred geometry alone. Call `flush()` for synchronous execution. For managed panels, request the layout pass again after combat if the panel needs a final native reflow. The skin still owns restoration and validates live geometry before skipping a repeated placement.

## Frequent native calls

Stable event and script subscriptions reuse the current listener snapshot. Changes made during a callback apply to nested and subsequent deliveries. A canceled listener is skipped immediately. Use scoped native hooks on reusable frames.

`renderUnitHealthText` passes restricted health values directly to native formatters. Native cast clocks refresh the duration on text ticks so a timing change can reach the same clock. A clock owned by a scope releases its visibility callbacks and update scripts on disposal. For an unscoped clock call `dispose()` on permanent removal. `stop()` allows another cast.

## Performance tests

From the SDK checkout, run `npm run test:performance` with Node, Cargo and Lua 5.1 or Python with lupa. The runner compiles the fixtures, checks a direct vararg forwarding call in generated Lua and verifies a warning and a compilation error for the [allocation annotations](rules.md#lua-allocation-diagnostics).

The fixtures warm the operation, collect garbage and temporarily pause the collector to inspect allocation deltas. They cover hot paths with stable inputs, native mocks and specific layout sizes. Separate tests check identity, cleanup, rollback and changing inputs. These tests track Lua allocation regressions. Real frame time also depends on native calls, rendering, event frequency and other addons.
