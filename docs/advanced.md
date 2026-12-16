# Advanced

For recurring work, use [scoped frame jobs](runtime-performance.md#frame-jobs). The same guide covers reusable layout storage and coalescing native window updates.

Most addons need only modules, stores, components, views and the window. This page lists the lower-level tools behind them, for the cases that need more control. Each function has documentation comments in the SDK source.

## Attach a component to an existing frame

Use module `views` for HUD elements and `window` for routed pages. When Blizzard supplies the parent frame, attach a component to its current owner.

```tsx
import { type Lifetime } from "@kumi/core";
import { attachView, type Frame } from "@kumi/wow";

export function attachLabel(owner: Lifetime, parent: Frame, label: string) {
    return attachView(owner, parent, () => (
        <div width={100} height={20}><span value={label} /></div>
    ));
}
```

The attachment is released with the owner. When Blizzard recycles a frame sooner, call `result.value.dispose()` after checking `result.ok`. The special owner `"addon"` keeps an attachment alive across module shutdown for deferred restoration of native anchors after combat. Release it explicitly once restoration succeeds. For secure buttons, declare a module view so the host can defer protected changes.

## Secure builders

For protected UI beyond a single `secureAction` button, `@kumi/wow` has builders that install restricted handlers on native frames. Call them during setup, outside combat:

| Builder | Use |
| --- | --- |
| `secureToggle(button, popup, options)` | Toggle a protected popup, with Escape to close. |
| `secureFlyout(button, options)` | A flyout of up to twelve spells or actions. |
| `secureKeyPress(button, options)` | React to both click phases and key bindings. |
| `secureClickPassthrough(button, options)` | Forward a click once. |
| `stateDriver(frame, state, macroCondition)` | Show, hide or switch state with a macro condition such as `[combat]`. |
| `createSecureGroupHeader(parent, layout)` | Prepare native party, raid or party-pet buttons outside combat. Read visible unit tokens in native slot order while the client manages roster changes in combat. |
| `secureActionPaging(header, options)` | Page an action bar. `onPage` reports the selected page for unprotected visuals. |
| `secureOverrideBindings(owner, clicks)` | Bind keys to buttons. |
| `secureSnippet(body, options)` | A restricted Lua snippet, compiled at build time. |

Each returns a `Result` with `dispose()`.

## Protected layout

| Operation | During combat |
| --- | --- |
| Visibility, text, texture and progress on an owned, unprotected HUD | An already mounted view with `combatUpdates: true` can update its visuals. |
| Protected frame placement or visibility, secure attributes and override bindings | Use the protected API and wait for combat to end when required. |
| View mount and disposal, or taking over and restoring a Blizzard frame | Kumi waits for combat to end, including on views with `combatUpdates: true`. |

`createProtectedLayoutUpdate(update, { scope })` runs protected work when the client reports that combat has ended. An unreadable protection or combat state keeps the guarded path in use. Keep direct native calls in refs, hooks and callbacks within the same rules.

When a protected native control uses an addon frame as an anchor target, retain that frame until native placement has been restored. Pass a restore callback to `finishProtectedRestore` and return `ok(false)` when restoration has to wait for combat to end. Dispose the anchor frame after successful restoration inside that callback.

## Native hooks

Use `attachNameplateVisual(frame, unit, carrier)` to parent a mounted `nativeRelativeLayout` root to the carrier the client currently reports for that unit. An addon can then set its own anchor with `anchorNativeRegion` without measuring the native carrier. Reparenting preserves the levels of readable, unprotected descendants and leaves inaccessible descendants to the client. Use `isNameplateVisualAvailable(frame)` to check a pooled visual after an attachment failure. Keep the stock layer available until attachment and replacement paint both succeed.

Use `nameplateHost(unit)` to read the current carrier and stock UnitFrame. A failed result with `excluded: true` identifies an ineligible plate. Other failures can be retried while the unit is still present. `nameplateOwnership(host)` returns `true` for a confirmed owner, `false` when it detects a change, and `undefined` when it cannot confirm the owner. `observeNameplateDriver` installs the available driver hooks for a runtime scope. Keep the public nameplate events as a fallback.

Use `attachNameplate(visual, host)` to center the visual on the carrier and use the stock health anchor when the carrier path is unavailable. Pass the successful attachment to `snapshotNameplate`. Call `suspendNameplate` after the addon surface appears, and use `muteNameplateLayer` as replacements for the aura, cast and control layers become ready. Use `nameplateTakeoverMatches` to decide whether a refreshed host still matches a takeover. On release, park the visual with `parkNameplateVisual` and restore the stock state with `restoreNameplate`. Keep the takeover until restoration succeeds.

### Pooled nameplate driver

Create a driver in a store or component setup. The adapter supplies the slot state, unit data and presentation. The SDK handles discovery, carrier ownership, pooling, frame jobs, retries and restoration. Give each stock plate a single driver. Multiple drivers in the same addon need disjoint eligibility rules.

```ts
const driver = createNameplatesDriver({
    createSlot: createVisualSlot,
    readIdentity: readPlateIdentity,
    readVisualData: readPlateValue,
    bindVisual: applyPlateValue,
}, { poolSize: 24, visibleLimit: 20, attachesPerFrame: 3 });
```

Render `driver.slots` as a keyed list. Pass the root frame to `driver.bind(slot.index, frame)` and the visible surface to `driver.bindSurface(slot.index, frame)`. Bind the surface's `shown` to `slot.shown` and forward its show callback to `driver.presentSurface(slot)`. The stock plate stays visible until the view shows that surface, so a view that applies a burst of attachments over several frames keeps its slots. If the shown surface is still not visible, for example on a hidden carrier, the driver returns the slot after the next paint check. When the frame driver supplies a clock, as the default addon driver does, a surface the view does not show within five seconds also returns its slot, and the driver retries the plate later. An unreadable shown state counts as shown. Call `activate` from the module replacement's `disable` and `deactivate` from its `restore`. The driver clears the slot's owner and visibility on release. The slot's `release` callback clears its presentation data.

The default pool has 40 slots, with up to two attachments per frame and three immediate discovery checks before backoff. Fast and slow retries wait 0.25 and 1 second respectively. The fourth rejected attachment uses the slow timer. `defaultNameplatesDriverConfig` exposes these values. The pool bounds visibility, `visibleLimit` can set a lower ceiling, and `readVisibleLimit` can lower it further from live settings. Configuration is read at creation time.

Use `parkNameplateVisual(frame)` on a hidden visual before returning it to the pool. It clears points and returns the visual to its original parent. If the client rejects that operation, leave the slot unavailable until it can be parked safely.

`hookScript(frame, "OnHide", handler)` and `hookSecureMethod(frame, "SetAlpha", handler)` observe the game's own frames after their scripts run. On an edit box, `hookScript` also accepts its own scripts, such as `OnEditFocusGained` and `OnEnterPressed`. `hookSecureFunction("ActionButtonDown", handler)` observes a global function. They stop with the scope.

## Unit cast identity

`readUnitCast(unit)` includes the optional `castGUID` and `castBarID` values from the client. A normal cast can expose a GUID and a bar ID. A channel can expose its bar ID. A client can omit either value.

Use `reveal(cast.castGUID)` and `reveal(cast.castBarID)` before comparing identity with a spellcast event. Keep an existing newer cast when an older event carries a different readable identity. If the IDs are unavailable, refresh the current unit cast after the event. The duration and spell display values can still be passed to the native clock and painter.

## Tiled fills

`setTextureFill(texture, asset, tileX, tileY)` paints an existing texture, such as the fill of a JSX status bar, with repeat sampling on the tiled axes. Both axes default to clamped sampling. When swapping back from a tiled texture, pass the original asset and tile flags.

## Element nodes

`nodeRef={node => ...}` gives you a `KumiNode` after an element mounts: its size, position, focus, parent and children, and `query` with selectors. It becomes inert when the element is released.

## Special windows

`createSpecialWindowProxy(parent, prefix, scope)` lets your own window close with Escape, together with the game's windows.

## Element events

Elements also take `tooltip`, `onClickOutside` and `onDismiss`. For these, create an event coordinator with `createElementEventCoordinator` and pass it through the theme's `elementEvents`.

Native input cleanup can continue after the event coordinator closes. Kumi restores protected frame input through a live scope and waits until combat ends when needed.

## Scope objects

A scope creates its methods, such as `watch` or `onDispose`, the first time they are read, and each method stays bound to its scope. Pass them around detached as before. Do not copy a scope with object spread, which would miss the methods it has not created yet. Use `scopeWith(scope, overrides)` to make a scope object with some members replaced.

A scope keeps what it owns in one list: computed values, effects, `onDispose` callbacks and the scopes `fork()` creates, in the order they were added. Disposing a scope first stops its values and effects, then runs the callbacks and disposes the child scopes in that order. A child disposed first leaves its parent's list. Each `onDispose` call adds an entry, so a function registered twice runs twice.

## Native property bindings

`bindValue(scope, value, apply, equals?, validate?, target?)` writes a static value once or keeps a reactive one applied. Pass the native object as `target` and `apply` receives it as its second argument, so one shared function serves every element and no closure is created per binding:

```ts
function applyAlpha(this: void, alpha: number, region: Texture) {
    region.SetAlpha(alpha);
}

bindValue(scope, opacity, applyAlpha, undefined, undefined, texture);
```

## Memory diagnostics

In development builds, `setMountProfiler({ count, record })` receives every mounted element's kind, class and the heap growth of its own mount, without its children. A frame driver's `measure(label, run)` wraps view mounts and native replacement adapters. Together they show which views and which element classes allocate the most. Both cost heap reads per element, so install them only while measuring.

`tests/lua/reactive-bench.ts` mounts 150 action-button-shaped elements on WoW mocks and prints retained memory, mount garbage and the frames each update needs. Run it before and after a change to the reactive core or the view.

## Scheduling

`useFrameJob(run, { lane, label })` creates a reusable job that shares the frame budget. Register it during setup. See [frame jobs](runtime-performance.md) for a complete example. `scope.nextTick(job)` runs after pending reactive work. `scope.report(result)` reports a failed `Result` through the runtime on the next tick and does nothing for a success or `undefined`: write `scope.report(installed)` where you would write `if (!installed.ok) scope.nextTick(() => installed)`. A scope that is disposed before the tick drops the failure, as `nextTick` does.

Reactive updates share one frame job, the reactive flush. It runs queued effects in order, including effects that earlier effects queue. The flush checks the remaining frame budget and yields pending effects to the next frame once it exhausts that budget. Defaults are 4 ms outside combat and 2 ms in combat. An effect runs to completion once it starts. An effect that keeps requeueing itself through other effects stops after 100 returns and reports "Reactive updates did not settle". Queueing allocates nothing, and neither does the frame job that runs the flush: it keeps its queue entry between frames, and the frame scheduler restarts its driver with the same step after an idle period. The addon's frame driver keeps its `OnUpdate` handler for half a second after the last job, so updates a few frames apart, as in combat, reuse one running driver. A custom driver opts in with `keepAliveMs`; an idle step only reads the clock. `scope.nextTick(job)` runs after the effects queued before it, and after the effects they queue.

`createFramePass(job, tasks)` cuts a long pass into tasks that run across frames. A frame job that runs for several milliseconds, such as one that paints many native windows, makes one long frame. The pass runs its tasks in order while the frame has budget and gives the frame back otherwise. It always runs at least one task, so it moves on in a frame with no budget left, and it reports the last failure of the pass when it ends. `pass.request()` says that the work changed: while a pass runs, one more pass follows it, so a request in the middle is not lost and cannot keep a pass from finishing.

```ts
const job = useFrameJob(() => pass.run(), { lane: "normal", label: "Paint windows" });
const pass = createFramePass(job, windows.map(window => () => paint(window)));
function request() {
    pass.request();
    job.schedule();
}
```

`createThrottle(scope, seconds, job)` runs `job` at most once per interval, for client events that arrive faster than a display needs to repaint. The first request runs the job after the current reactive work and opens the interval. Requests made before that run starts share it, so a burst of events in one frame costs one run. Requests during the interval queue one run when the interval ends. The queued job runs after pending reactive work. `cancel()` drops a pending run, and disposing the scope cancels the throttle. Call it in a store or component setup with the current scope:

```ts
const refresh = createThrottle(scope, 0.5, readSummaries);
useEvent("DAMAGE_METER_COMBAT_SESSION_UPDATED", refresh.request);
```

`frameLimits` on `startAddon` sets the budget inherited by module views. `maxJobs` counts scheduled jobs, including layout, staged mounts and the reactive flush. The flush starts by checking after four tasks and adjusts the interval between one and 16 tasks based on the time the latest group took.

```ts
startAddon(AppModule, { frameLimits: { maxJobs: 16, budgetMs: 4 } });
```

Development builds can pass `diagnostics.eventTiming` to `startAddon` to measure deliveries on the default native dispatcher. Set `events` to the event names to observe. Return a timestamp from `begin(event)`, then record it in `end(event, startedAt)`. Clear `begin` to pause measurements. The hooks receive the event name and timing. The dispatcher isolates hook failures from the handlers and applies timing in place without forwarding another copy of the arguments.

A driver's optional `measure(label, run)` wraps the same spans, for example to sample memory around each view mount. The frame driver's optional `onJob` observer also receives time spent mounting module views and applying native replacement adapters. Module IDs and manifest positions identify these spans. View refresh jobs report the same module and view identifiers. These measurements may be nested inside event or frame job timings.

## Replacing subscriptions

Use `useActivity` when a setting determines which events a view needs. Kumi runs setup immediately, releases the old subscriptions before applying a new key and stops watching when the view closes.

```ts
import { useActivity, useFrameJob } from "@kumi/core";
import { useEvent } from "@kumi/wow";

export function useCatalog(source: () => "items" | "spells", refresh: () => void) {
    return useActivity(source, kind => {
        const job = useFrameJob(refresh, { label: "Refresh catalog" });
        if (kind === "items") useEvent("BAG_UPDATE_DELAYED", job.schedule);
        else useEvent("SPELLS_CHANGED", job.schedule);
        job.schedule();
    });
}
```

The returned result contains a stop function for early release. If a native adapter installs several hooks and one can fail, use `installSubscriptions(owner, setup)`. Return the first failure from setup to roll back the group. On success the result contains a release function. For a manually replaceable resource, `startActivity(owner, setup)` returns the setup value and its disposer together. The callback receives the child lifetime. Hooks created in that callback inherit the same lifetime.
