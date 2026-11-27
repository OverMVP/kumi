# Protected layout

Use `createProtectedLayoutUpdate` from `@kumi/wow` when an update needs to change protected frame geometry, visibility, or attributes. Call it in component setup or pass the `RuntimeScope` that owns the layout. For a feature that closes during combat, keep its deferred cleanup scope alive until the protected write succeeds. For a declarative HUD, see [the Quick Bar](../templates/addon/src/modules/quick-bar/ui/hud/QuickBarHud.tsx).

```ts
import { createProtectedLayoutUpdate } from "@kumi/wow"

const layout = createProtectedLayoutUpdate(() => {
    panel.SetSize(width.value, height.value)
    panel.SetShown(enabled.value)
}, { scope, label: "Panel layout" })

if (layout.ok) {
    const result = layout.value.request()
    if (!result.ok) report(result.reason)
}
```

Read current settings inside the callback. Outside lockdown a request commits immediately and supersedes queued work. Requests made in combat coalesce until `PLAYER_REGEN_ENABLED` releases them on the owning runtime's normal frame lane. If lockdown resumes before the job runs, it waits again. The callback runs only when the client returns a readable false for lockdown. Requests made from inside the current commit coalesce onto a later frame turn.

Set `prewarm: true` when setting up the layout before combat to allocate the shared event frame ahead of time. It only registers for the combat-end event when there is deferred work.

Disposing the owner removes its deferred work. Immediate failures are returned to the caller. Deferred failures go through the runtime error handler, and the next request can retry. Keep secure clicks and other hardware-driven actions on their native paths. The helper is for reconciling layout state.

## Secure action bars

Use `mountProtectedView` for the whole protected subtree. Inside component setup, `useActionBarLayout` accepts reactive count, slot size, orientation, position and pixel size. Supply the pixel-size binding from the protected view's render callback so display changes update the whole bar. Pass the returned `bar`, `tray`, `start`, `end` and `slot(index)` props to JSX. Slot indexes are zero-based. Keep the keys stable across count, orientation and scale changes. Put the gap, padding and control size in SCSS, and pass their compiled values to the layout helper.
