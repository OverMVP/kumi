# Scoped special windows

Create one `createSpecialWindowProxy(parent, namePrefix, ownerScope?)` per window manager. Use an addon-specific prefix. A global window manager can pass `undefined` to create the proxy without a parent. If the proxy should follow a window hierarchy, use a stable, unprotected parent owned by the addon. The proxy uses the current reactive scope when created during setup. Pass an explicit manager scope when creating it elsewhere.

```ts
import { createSpecialWindowProxy } from "@kumi/wow";

const created = createSpecialWindowProxy(modalLayer, "MyAddonModal", managerScope);
if (!created.ok) return created;
const proxy = created.value;

function syncCloseHandler() {
    const top = stack.top();
    return proxy.setCloseHandler(top?.escapeEnabled ? () => dismiss(top) : undefined);
}
```

The manager calls `syncCloseHandler` when its stack changes. The first native clock boundary registers the proxy name in `UISpecialFrames` and arms the most recent handler. Cancelling or disposing the scope before that boundary prevents registration. The actual window roots can use ordinary native mounts.

When WoW hides the armed proxy, it captures and clears the selected handler, then invokes it synchronously. A handler can change the stack and select the next close action. Rearming waits until the next native clock boundary, so a nested native pass sees a hidden proxy. Inherited parent visibility changes leave the action armed. Unreadable visibility never delivers a close. Calling `setCloseHandler()` clears the action and hides the proxy without invoking it.

The Retail `CloseSpecialWindows` implementation traverses the live `UISpecialFrames` table with `pairs` and hides every shown frame it encounters. Escape and other client operations can reach this path. Other addons' windows participate in the same pass. [Retail CloseSpecialWindows and callers](https://github.com/Gethe/wow-ui-source/blob/297d7aa/Interface/AddOns/Blizzard_UIParentPanelManager/Shared/UIParentPanelManager.lua#L1078)

Both `cancel()` and scope disposal immediately clear the callback and stop pending arming. They leave the native frame hidden until UI reload and defer removal of its row beyond the current native traversal. Cleanup preserves the order and density of a dense list for readers using sequential iteration. For an already sparse list with the registration outside a dense sequence, it clears only the owned slot. Table and global identity checks keep replacement registrations intact.

Construction, arming and cancellation return `Result`. An operation that fails while arming retires the handle and attempts to clean it up. Deferred and callback errors go to WoW's error handler. The Lua fixture covers the live traversal and scoped lifecycle with mocked native APIs. Combat, taint and the client ordering of Escape relative to editing and focus require in-client validation.

Use one [native element event coordinator](element-events.md) when independent mounts share the same Escape stack.
