# Runtime performance

## Frame jobs

Use `createFrameJob(scope, run, options)` from `@kumi/core` when one view needs the same work across frames. Create the job once and check the returned `Result`. The handle owns a private key and retains a scheduler entry between runs.

| Call | Effect |
| --- | --- |
| `schedule()` | Queue work in the chosen lane. Multiple pending requests share one execution. |
| `queued()` | Read the lane or `undefined` when idle. |
| `cancel()` | Remove the entry and any pending run. The same handle can be scheduled again. |

Use a stable callback that reads the latest state. Return a failure to report a problem through the scheduler. Returning `true` requests another step. Disposing the scope releases queued and idle entries and prevents future scheduling. A job that queues itself while running can create a replacement entry. Frequent cancellation also forfeits reuse.

Native layout roots retain their layout and repair jobs. Each root reuses a workspace for boxes and measured geometry, discards surplus nodes after a smaller solve and releases references to native measurement callbacks. The public `solveLayout` still returns an independent result. Reusing the workspace trades a higher steady memory footprint for less garbage on repeated solves.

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
import type { RuntimeScope } from "@kumi/core";
import { createNativeSkinUpdates, type Frame, type NativeWindowSkin, type NativeSkinSurface } from "@kumi/wow";

export function panelUpdates(scope: RuntimeScope, skin: NativeWindowSkin, panel: Frame,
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
