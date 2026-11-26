# Scoped native hooks

Use `hookScript` and `hookSecureMethod` from `@kumi/wow` to observe native calls after the original script or method runs. Both return `Result<Cancel>`. A successful result contains a cancellation function, and disposing the owner scope also removes the listener.

```ts
import type { RuntimeScope } from "@kumi/core"
import { hookScript, hookSecureMethod, type Frame } from "@kumi/wow"

export function watchAnchor(anchor: Frame, owner: RuntimeScope, hideTooltip: (this: void) => void) {
    return hookScript(anchor, "OnHide", hideTooltip, owner)
}

export function watchAlpha(frame: Frame, owner: RuntimeScope, update: (this: void, alpha: number) => void) {
    return hookSecureMethod(frame, "SetAlpha", (_self, alpha) => update(alpha), owner)
}
```

In synchronous component setup, omit the owner to use `currentScope()`. Capture that scope during setup if you will install a hook from a click or another later callback. Registration requires an active owner. Callbacks have `this: void` and receive the native frame first, followed by the script or method arguments. The first script map covers common frame scripts such as `OnShow`, `OnHide`, `OnEnter`, and `OnLeave`. Secure method hooks accept frame receiver methods called with Lua's `:` convention. For overloaded methods, TypeScript infers the callback arguments from the last signature. At runtime the hook forwards the original argument tuple.

Kumi installs one dispatcher per frame and script or method. The frame's native hook keeps the dispatcher alive. Kumi indexes frames with weak keys and dispatchers with weak values. A listener that captures its frame can still be collected when the frame and scope become unreachable. Cancellation releases the listener and leaves the dispatcher ready for the next mount. Listeners run in registration order. Removing one before its turn skips it, and adding one starts delivery on the next event. Kumi reports listener errors to WoW and continues dispatching. The original method's return values are preserved.

`OnShow` and `OnHide` come from native events. Read `reveal(frame.IsVisible())` for the initial state. If a tooltip also needs cleanup at scope disposal, register its idempotent release with `owner.onDispose`.

A first install on a protected frame during combat returns a failure. Retry out of combat. A listener can join an existing dispatcher during combat when the frame is accessible. Inaccessible or unreadable native state can prevent registration, and an install with uncertain results leaves that hook unavailable. Apply the client's visibility and protection rules to any work the listener does. Secret arguments are passed through unchanged.

Use [scoped events](../wow/events.ts) for game events and `SetScript` for a script slot your own frame exclusively owns.

Register scripts directly during setup for a new control you own. Use a scoped post-hook when observing a control owned by WoW or another feature. [Element events](element-events.md)
