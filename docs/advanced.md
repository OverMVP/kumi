# Advanced

Most addons need only modules, stores, components, views and the window. This page lists the lower-level tools behind them, for the cases that need more control. Each function has documentation comments in the SDK source.

## Mount a view yourself

```ts
import { mountNative, mountProtectedView } from "@kumi/wow";
```

- `mountNative(parent, runtime, render, options)` mounts a TSX tree into a frame. Module views and the window use it.
- `mountProtectedView(runtime, scope, render, options)` mounts a tree that may contain secure buttons, and holds changes back during combat.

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
| `secureActionPaging(header, options)` | Page an action bar. |
| `secureOverrideBindings(owner, clicks)` | Bind keys to buttons. |
| `secureSnippet(body, options)` | A restricted Lua snippet, compiled at build time. |

Each returns a `Result` with `dispose()`.

## Protected layout

`createProtectedLayoutUpdate(update, { scope })` runs a change to protected frames now, or after combat if combat is on.

## Native hooks

`hookScript(frame, "OnHide", handler)` and `hookSecureMethod(frame, "SetAlpha", handler)` observe the game's own frames after their scripts run. They stop with the scope.

## Element nodes

`nodeRef={node => ...}` gives you a `KumiNode` after an element mounts: its size, position, focus, parent and children, and `query` with selectors. It becomes inert when the element is released.

## Special windows

`createSpecialWindowProxy(parent, prefix, scope)` lets your own window close with Escape, together with the game's windows.

## Element events

Elements also take `tooltip`, `onClickOutside` and `onDismiss`. For these, create an event coordinator with `createElementEventCoordinator` and pass it through the theme's `elementEvents`.

## Scheduling

`scope.frameJobs.queue(key, job, { lane, label })` runs work in the frame budget, spread over frames. `scope.nextTick(job)` runs a job after the current frame.
