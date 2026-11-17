# Secure builders

The `@kumi/wow` builders install restricted handlers and temporary registrations on native frames. Call them from a component setup or pass a `RuntimeScope` as `scope`. Setup and updates require a readable, inactive combat lockdown. Submit those calls through `createProtectedLayoutUpdate` when the desired settings can change in combat.

| Builder | Native controls and operations |
| --- | --- |
| `secureToggle(button, popup, options)` | Toggle a protected popup. Pass a named protected `catcher` to enable Escape dismissal. Set `escapeCloses` to control whether the catcher is used. |
| `secureKeyPress(button, options)` | Register both click phases, translate `Keybind` to `LeftButton`, and use the configured `keyDown` flag for that alias. Mouse clicks use release. Pass the prior `clicks` registration when it differs from `AnyUp`. Change the flag through `update(keyDown)`. |
| `secureFlyout(button, options)` | Use a protected popup, a named protected catcher, and up to twelve prepared slot buttons. Pass `{ kind: "spell", id }` or `{ kind: "action", id }` entries. Triggers sharing a popup must use the same catcher and slots. Use `update(actions, side)` to change the content and anchor side. Pass `keyPress` to compose phase filtering with the flyout click and `setKeyDown(keyDown)` to change its flag. |
| `secureClickPassthrough(button, options)` | Forward a native click once. Supply `closeAfter` to hide a protected frame after its original handler runs. |
| `stateDriver(frame, state, macroCondition, options)` | Register a client macro condition for visibility or a named state. Replace it through `update(macroCondition)`. |
| `secureActionPaging(header, options)` | Use a `SecureHandlerStateTemplate` header and an ordered list of direct protected child buttons. Their position in the list determines the index used for paging. Pass `slotsPerPage` and `macroCondition`. Replace the condition through `update(macroCondition)`. |
| `secureOverrideBindings(owner, clicks, options)` | Bind keys to named buttons. Reserve the owner's override bindings for this installation. Supply `mouseButton: "Keybind"` for a key press builder. Replace the list through `update(clicks)`. |

Create click triggers with an explicitly protected template such as `SecureActionButtonTemplate`. Flyout popups can use `SecureHandlerBaseTemplate` and catchers can use `SecureHandlerClickTemplate`. To close an open flyout on combat entry, use a `SecureHandlerStateTemplate` popup and pass `closeOnCombat: true` to each trigger sharing it. Secure clicks may reopen it during combat. The flyout builders manage references, Escape overrides and slot click handlers. The caller prepares the native buttons, art and slot anchors.

The default flyout attributes are `metflyout-count`, `metflyout-spell<N>`, `metflyout-action<N>` and `metflyout-side`. Omit `actions` to leave those attributes as they are during setup. Passing an empty list sets the count to zero. Override the names through `attributes` if your consumer owns different names. Override `metKeyDown` through the key press options' `attribute`.

Every installation returns a `Result` with an idempotent `dispose()`. Repeating an installation with the same scope and inputs returns its existing handle. Keep each state driver, click wrapper and override owner under a single installation. If a view scope can close before its protected frames, pass the module's runtime scope as `cleanupScope`. Disposal during lockdown queues only native cleanup on that frame budget. A client wrapper installed above Kumi's wrapper retains its position and Kumi disables its own restricted body when it releases the installation.
