# Secure builders

The `@kumi/wow` builders install restricted handlers and temporary registrations on native frames. Call them from a component setup or pass a `RuntimeScope` as `scope`. Setup and updates require a readable, inactive combat lockdown. Submit those calls through `createProtectedLayoutUpdate` when the desired settings can change in combat.

| Builder | Native controls and operations |
| --- | --- |
| `secureToggle(button, popup, options)` | Toggle a protected popup. Pass a named protected `catcher` to enable Escape dismissal. Set `escapeCloses` to control whether the catcher is used. |
| `secureKeyPress(button, options)` | Register both click phases, translate `Keybind` to `LeftButton`, and use the configured `keyDown` flag for that alias. Mouse clicks use release. Pass the prior `clicks` registration when it differs from `AnyUp`. Change the flag through `update(keyDown)`. |
| `secureFlyout(button, options)` | Use a protected popup, a named protected catcher, and up to twelve prepared slot buttons. Pass `{ kind: "spell", id }` or `{ kind: "action", id }` entries. Triggers sharing a popup must use the same catcher and slots. Use `update(actions, side)` to change the content and anchor side. Pass `keyPress` to compose phase filtering with the flyout click and `setKeyDown(keyDown)` to change its flag. |
| `secureClickPassthrough(button, options)` | Forward a native click once. Supply `closeAfter` to hide a protected frame after its original handler runs. |
| `stateDriver(frame, state, macroCondition, options)` | Register a client macro condition for visibility or a named state. Replace it through `update(macroCondition)`. |
| `secureTargetVisibility(controller, target, options)` | Show or hide a referenced native frame through a Kumi-created `SecureHandlerStateTemplate` controller. Pass the initial `shown` value, then call `setShown(shown)` to change it. |
| `secureActionPaging(header, options)` | Use a `SecureHandlerStateTemplate` header and an ordered list of direct protected child buttons. Their position in the list determines the index used for paging. Pass `slotsPerPage` and `macroCondition`. Replace the condition through `update(macroCondition)`. |
| `secureOverrideBindings(owner, clicks, options)` | Bind keys to named buttons. Reserve the owner's override bindings for this installation. Supply `mouseButton: "Keybind"` for a key press builder. Replace the list through `update(clicks)`. |

Create click triggers with an explicitly protected template such as `SecureActionButtonTemplate`. Flyout popups can use `SecureHandlerBaseTemplate` and catchers can use `SecureHandlerClickTemplate`. To close an open flyout on combat entry, use a `SecureHandlerStateTemplate` popup and pass `closeOnCombat: true` to each trigger sharing it. Secure clicks may reopen it during combat. The flyout builders manage references, Escape overrides and slot click handlers. The caller prepares the native buttons, art and slot anchors.

The default flyout attributes are `metflyout-count`, `metflyout-spell<N>`, `metflyout-action<N>` and `metflyout-side`. Omit `actions` to leave those attributes as they are during setup. Passing an empty list sets the count to zero. Override the names through `attributes` if your consumer owns different names. Override `metKeyDown` through the key press options' `attribute`.

Every installation returns a `Result` with an idempotent `dispose()`. Repeating an installation with the same scope and inputs returns its existing handle. Keep each state driver, click wrapper and override owner under a single installation. If a view scope can close before its protected frames, pass the module's runtime scope as `cleanupScope`. Disposal during lockdown queues only native cleanup on that frame budget. A client wrapper installed above Kumi's wrapper retains its position and Kumi disables its own restricted body when it releases the installation.

Import `secureTargetVisibility` from `@kumi/wow/secure-target-visibility`, mapped to `wow/secure-target-visibility.ts` in the addon's TypeScript configuration. It accepts a readable native target, including a frame without explicit protection. Use a separate controller with a dedicated `vis` driver. Requests made in combat coalesce to the last requested value and run after lockdown. Returning to the same driver state leaves a target Blizzard has shown in place until the state changes. Disposal restores the target's initial visibility and releases the driver and reference while preserving the target's current parent and anchors.

A builder used by a single bundle should have a dedicated import path. Keep it out of the general WoW barrel so unrelated bundles do not load it.

## Compiled snippets

Use a direct `secureSnippet` call from `@kumi/wow` when a builder needs application-specific behavior. The compiler lowers the arrow body to restricted Lua and the call returns an opaque descriptor. Its parameters use `SecureFrameHandle`, which exposes the restricted client operations. Declare frame references inline in the marker call and look them up by literal name on `control`.

```ts
const close = secureSnippet((_self, control) => {
    const popup = control.GetFrameRef("popup");
    if (popup !== undefined) popup.Hide();
}, { event: "OnLeave", refs: { popup } });
const installed = wrapSecureSnippet(button, header, close, { scope });
```

Use `wrapSecureSnippet(frame, control, snippet, options)` for `OnClick`, `OnEnter`, `OnLeave`, `OnShow` and `OnHide`. The default event is `OnClick`. An `OnClick` body can return `false` to suppress the native handler, a string to replace the button name, or a tuple such as `[undefined, true]` to send a second result to an `after` snippet with event `PostClick`. The client fires that post body when the click proceeds and the message is non-nil.

Use `secureStateSnippet(frame, state, macroCondition, snippet, options)` with event `state` and a `SecureHandlerStateTemplate` frame. For visibility conditions use `stateDriver`. Use `secureChildUpdateSnippet(child, control, scriptId, snippet, options)` with event `childUpdate` for direct protected children of the control. All three installers share references with the same label and target on a control until the last installation is released. The caller owns any extra state the body changes, such as temporary bindings created through its handler.

An addon can also own and configure its own secure buttons directly. The [quick-bar HUD](../templates/addon/src/modules/quick-bar/api/hud.ts) sets a spell, item, or toy action and guards changes to its attributes and layout.
