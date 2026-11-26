# Native element events

Frames, images, text, status bars and buttons accept `onClick`, `onPointerEnter` and `onPointerLeave`. A click carries its native mouse button plus the Shift, Ctrl and Alt state. Button callbacks with zero arguments remain valid. A button keeps its native click registration, so the host's template determines which buttons deliver its `OnClick`. Other targets require a matching press on the same input frame and a release over that frame. A drag or hiding the frame clears the outstanding press. Frames also accept `onShow` and `onHide` for effective visibility changes.

The renderer subscribes to mouse motion when the element has pointer callbacks or a tooltip. It enables click handling for native click callbacks. `propagateClicks` controls whether that click reaches a lower frame. Interactive images and font strings use a dedicated input frame anchored to the visual region. Passive regions retain their normal allocation.

## Outside presses and Escape

Create one `createElementEventCoordinator` with the application's host-lifetime scope, shared WoW events and a `createSpecialWindowProxy`. Pass the same coordinator to every native mount through `elementEvents.coordinator`, including roots from separately compiled bundles.

`onClickOutside` is an independent callback for visible elements. One shared `GLOBAL_MOUSE_DOWN` subscription observes any supported mouse button, including the right press that starts camera movement. The element and visible frames or refs passed in `inside` count as inside. Pass the opener or a separately mounted child where appropriate. An unreadable hit skips the callback.

WoW events have no bubbling or `stopPropagation`. Use `inside` to extend one layer's inside area and `ignoreOutside` on shared UI to suppress outside dispatch for all layers on a visible or unreadable hit.

`onDismiss` uses the visible layer stack. A `transient` layer defaults to dismissal on outside press and Escape. A `window` layer defaults to Escape and stays open on all mouse presses. `dismissOn` can opt out of either eligible signal. An outside press walks transient layers from the top until it reaches an inside hit, an unreadable hit or a layer that opted out of outside dismissal. Escape asks the top eligible layer to close. The callback changes the owner's visibility state.

Use `onDismiss` and `onClickOutside` only for insecure UI. Protected popups use `secureFlyout` or `secureToggle` for dismissal.

## Tooltip port

Pass the host's `ElementTooltipPort` through `elementEvents.tooltip`. The JSX `tooltip` binding describes content, placement and delay. Its content can be text, a list of lines, an item or spell request, or a reader returning one of these values. The port opens the request for the anchor and owner scope and returns its cancellation callback. Pointer leave, hiding the anchor and scope disposal cancel that request.

Native callbacks stop when the scope closes. Protected frames and foreign scripts use scoped native post-hooks, keeping the original action in its native path. Kumi uses `SetScript` only on an unprotected frame it created with a free script slot. Protected installation and input flag restoration run outside combat. Cleanup can outlive the view and clears an owned script only while it still matches the binding.

For a tooltip on an owned secure slot, keep that integration on the native button. The [demo HUD](../templates/addon/src/modules/quick-bar/api/hud.ts) shows this boundary.
