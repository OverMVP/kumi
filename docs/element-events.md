# Native element events

Frames, images, text, status bars and buttons accept `onClick`, `onPointerEnter` and `onPointerLeave`. A click carries its native mouse button plus the Shift, Ctrl and Alt state. Button callbacks with zero arguments remain valid. A button keeps its native click registration, so the host's template determines which buttons deliver its `OnClick`. Frames also accept `onShow` and `onHide` for effective visibility changes.

The renderer subscribes to mouse motion when the element has pointer callbacks or a tooltip. It enables click handling for native click callbacks. `propagateClicks` controls whether that click reaches a lower frame. Interactive images and font strings use a dedicated input frame anchored to the visual region. Passive regions retain their normal allocation.

## Outside presses and Escape

Create one `createElementEventCoordinator` with the application's host-lifetime scope, shared WoW events and a `createSpecialWindowProxy`. Pass the same coordinator to every native mount through `elementEvents.coordinator`, including roots from separately compiled bundles.

`onClickOutside` is an independent callback for visible elements. One shared `GLOBAL_MOUSE_DOWN` subscription observes any supported mouse button, including the right press that starts camera movement. The element and visible frames or refs passed in `inside` count as inside. Pass the opener or a separately mounted child where appropriate. An unreadable hit skips the callback.

`onDismiss` uses the visible layer stack. A `transient` layer defaults to dismissal on outside press and Escape. A `window` layer defaults to Escape and stays open on all mouse presses. `dismissOn` can opt out of either eligible signal. An outside press walks transient layers from the top until it reaches an inside or unreadable hit. Escape asks the top eligible layer to close. The callback changes the owner's visibility state.

## Tooltip port

Pass the host's `ElementTooltipPort` through `elementEvents.tooltip`. The JSX `tooltip` binding describes content, placement and delay. Its content can be text, a list of lines, an item or spell request, or a reader returning one of these values. The port opens the request for the anchor and owner scope and returns its cancellation callback. Pointer leave, hiding the anchor and scope disposal cancel that request.

Native callbacks stop when the scope closes. Protected scripts are reconciled outside combat. Cleanup can outlive the view and restores the script only while the renderer still owns that slot.
