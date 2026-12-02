# Advanced

Most addons need only modules, stores, components, views and the window. This page lists the lower-level tools behind them, for the cases that need more control. Each function has documentation comments in the SDK source.

## Mount a view yourself

```ts
import { mountNative, mountProtectedView } from "@kumi/wow";
```

- `mountNative(parent, runtime, render, options)` mounts a TSX tree into a frame. Module views and the window use it.
- `mountProtectedView(runtime, scope, render, options)` mounts a tree that may contain secure buttons, and holds changes back during combat. Pass `combatUpdates: true` for an unprotected visual tree. Its updates can run after mount, with secure JSX and native slots rejected.

Prefer module `views` and the `window`: they mount, theme and dispose for you.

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

## Native hooks

Use `attachNameplateVisual(frame, unit, carrier)` to parent a mounted `nativeRelativeLayout` root to the carrier the client currently reports for that unit. An addon can then set its own anchor with `anchorNativeRegion` without measuring the native carrier. Reparenting preserves the levels of readable, unprotected descendants and leaves inaccessible descendants to the client. Use `isNameplateVisualAvailable(frame)` to check a pooled visual after an attachment failure. Keep the stock layer available until attachment and replacement paint both succeed.

`hookScript(frame, "OnHide", handler)` and `hookSecureMethod(frame, "SetAlpha", handler)` observe the game's own frames after their scripts run. `hookSecureFunction("ActionButtonDown", handler)` observes a global function. They stop with the scope.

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

## Scheduling

`scope.frameJobs.queue(key, job, { lane, label })` runs work in the frame budget, spread over frames. `scope.nextTick(job)` runs a job after the current frame.

Reactive updates run as frame jobs too. By default a frame runs at most 6 jobs within 4 ms, or 2 ms in combat. Pass `frameLimits` to `startAddon` to change this. Views that modules mount inherit the limits. Raise `maxJobs` when a view updates many small bindings together, such as a grid of buttons. The time budgets still bound each frame:

```ts
startAddon(AppModule, { frameLimits: { maxJobs: 256 } });
```

Development builds can pass `eventTiming` to `startAddon` to measure deliveries on the default native dispatcher. Set `events` to the event names to observe. Return a timestamp from `begin(event)`, then record it in `end(event, startedAt)`. Clear `begin` to pause measurements. The hooks receive the event name and timing. The dispatcher isolates hook failures from the handlers and applies timing in place without forwarding another copy of the arguments.

The frame driver's optional `onJob` observer also receives time spent mounting module views and applying native replacement adapters. Module IDs and manifest positions identify these spans. View refresh jobs report the same module and view identifiers. These measurements may be nested inside event or frame job timings.
