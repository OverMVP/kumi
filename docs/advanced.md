# Managing native HUD ownership

A target HUD follows one token. A nameplate also has to track the client frame currently displaying that token. When the client recycles a frame, two units can use the same frame at different times. Treat each assignment as a separate lifetime.

## Attach a component to an existing frame

Use module views for addon-owned HUD elements. For a client-provided parent, use [`useAttachedView`](wow-api.md#attaching-to-a-recycled-native-host) during setup. Bind the current owner, check the result, and release the old attachment when the frame changes. A hidden plate can become visible again with a different token.

| Situation | What to verify |
| --- | --- |
| First eligible plate | The replacement is visible before the stock layer is muted. |
| A second unit reuses the same carrier | Health snaps to the new range, the cast belongs to the new unit and old aura timers are gone. |
| A deferred callback arrives after reassignment | Its owner check fails without changing the new surface. |
| The carrier becomes inaccessible | Keep the stock display available. Retry only for the current assignment. |
| The module stops in combat | A pending restoration retains the information needed to restore the stock frame. |

Use the [target example](../examples/UnitHealth.tsx) for reset keys and the [combat panel](wow-api.md#secure-buttons) for the separation between protected input and paint.

## Protected layout

| Operation | During combat |
| --- | --- |
| Visibility, text, texture and progress on an owned, unprotected HUD | An already mounted view with `combatUpdates: true` can update its visuals. |
| Protected frame placement or visibility, secure attributes and override bindings | Use the protected API and wait for combat to end when required. |
| First mount after a reload | `combatMount: true` allows an owned visual tree to mount under an unprotected UIParent and includes combat updates. Keep protected controls out of the tree. Other views wait for combat to end. |
| View disposal, or taking over and restoring a Blizzard frame | Kumi waits for combat to end, including for visual views. |

When a protected native control uses an addon frame as an anchor target, retain that frame until native placement has been restored. Pass a restore callback to `finishProtectedRestore` and return `ok(false)` when restoration has to wait for combat to end. Dispose the anchor frame after successful restoration inside that callback.

## Secure builders

For protected UI beyond a single `secureAction` button, `@kumi/wow` has builders that install restricted handlers on native frames. Call them during setup, outside combat.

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

The return type determines cleanup. A compiled `secureSnippet` describes a handler. Installing a driver or click wrapper gives a result with an installation to dispose. A successful `createSecureGroupHeader` provides `units()`, `visitButtons`, `update` and `retire()`. Retire the header outside combat after the last use. Do not assume every builder returns a disposable installation.

## Native hooks

Use `attachNameplateVisual(frame, unit, carrier)` to parent a mounted `nativeRelativeLayout` root to the carrier the client currently reports for that unit. An addon can then set its own anchor with `anchorNativeRegion` without measuring the native carrier. Reparenting preserves the levels of readable, unprotected descendants and leaves inaccessible descendants to the client. Use `isNameplateVisualAvailable(frame)` to check a pooled visual after an attachment failure. Keep the stock layer available until attachment and replacement paint both succeed.

Use `nameplateHost(unit)` to read the current carrier and stock UnitFrame. A failed result with `excluded: true` identifies an ineligible plate. Other failures can be retried while the unit is still present. `nameplateOwnership(host)` returns `true` for a confirmed owner, `false` when it detects a change, and `undefined` when it cannot confirm the owner. `observeNameplateDriver` installs the available driver hooks for a runtime scope. Keep the public nameplate events as a fallback.

Use `attachNameplate(visual, host)` to center the visual on the carrier and use the stock health anchor when the carrier path is unavailable. Pass the successful attachment to `snapshotNameplate`. Call `suspendNameplate` after the addon surface appears, and use `muteNameplateLayer` as replacements for the aura, cast and control layers become ready. Use `nameplateTakeoverMatches` to decide whether a refreshed host still matches a takeover. On release, park the visual with `parkNameplateVisual` and restore the stock state with `restoreNameplate`. Keep the takeover until restoration succeeds.

### Pooled nameplate driver

Create a driver in a store or component setup. The adapter supplies the slot state, unit data and presentation. The SDK handles discovery, carrier ownership, pooling, frame jobs, retries and restoration. Give each stock plate a single driver. Multiple drivers in the same addon need disjoint eligibility rules.

Create the pool once with `createNameplatesDriver` from `@kumi/wow`. In the module's `replaces` entry, return `driver.activate()` from `disable` and `driver.deactivate()` from `restore`.

```ts
const driver = createNameplatesDriver(adapter, {
    poolSize: 40,
    attachesPerFrame: 2,
});
```

Pass that driver to the HUD. Import `Nameplates` from `@kumi/ui`. Size the plate and its parts in a CSS module.

```tsx
<Nameplates.Root driver={driver}>
    <Nameplates.Plate className={styles.plate}>
        <Nameplates.Health className={styles.health} />
        <Nameplates.Name className={styles.name} />
        <Nameplates.Cast className={styles.cast} />
        <Nameplates.Auras className={styles.auras} />
    </Nameplates.Plate>
</Nameplates.Root>
```

`Root` keys rows by slot index and binds each carrier and surface to its owner. `Plate` follows `slot.shown`. The built-in parts subscribe to the sources you supply in `adapter.createSlot`. Update them on bind and on relevant unit events. Clear presentation data in `slot.release` and dispose timers and listeners with the slot lifetime.

| Part | Slot fields |
| --- | --- |
| `Health` | `health` and `maxHealth` refs for native bar values. Change the numeric `revision` ref on reuse to reset smoothing. |
| `Name` | An `identity` ref containing `UnitNames` or `undefined`. The native text region receives the name directly. |
| `Cast` | A `cast` source implementing `CastSource` for the progress bar. |
| `Auras` | An `auras` source from `useUnitAuras` or `useAuraList`. Bind the unit and owner revision to the slot. |

Use `NameplatePartSources` from `@kumi/ui` to type these fields. For example, a health-only slot can extend `NameplatesDriverSlot<MyIdentity>` with `Pick<NameplatePartSources, "health" | "maxHealth" | "revision">`. JSX children cannot check the parent driver's slot type. A missing source reports a setup error and leaves that slot unbound.

For an existing design, pass a `render` function to `Plate`. Return one frame with its visibility bound to the slot. The SDK preserves its `ref` and `onShow`. A custom `Cast` or `Auras` renderer supplies its own bindings. Use `Custom` for other layers.

```tsx
<Nameplates.Root driver={driver}>
    <Nameplates.Plate render={(slot: MySlot, children) => (
        <div className={styles.plate} shown={slot.shown}>
            <MyHealth slot={slot} />
            {children}
        </div>
    )}>
        <Nameplates.Cast render={(slot: MySlot) => <MyCast slot={slot} />} />
    </Nameplates.Plate>
</Nameplates.Root>
```

For a manual [driver integration](../wow/nameplates-driver.ts), render `driver.slots` as a keyed list. Pass the carrier to `driver.bind(slot.index, frame, slot)` and the visible surface to `driver.bindSurface(slot.index, frame, slot)`. Pass the same owner when clearing either ref. Bind the surface's `shown` to `slot.shown` and forward its show callback to `driver.presentSurface(slot)`.

The stock plate stays visible until the view shows that surface, so a view that applies a burst of attachments over several frames keeps its slots. If the shown surface is still not visible, for example on a hidden carrier, the driver returns the slot after the next paint check. When the frame driver supplies a clock, as the default addon driver does, a surface the view does not show within five seconds also returns its slot, and the driver retries the plate later. An unreadable shown state counts as shown. The driver clears the slot's owner and visibility on release. The slot's `release` callback clears its presentation data.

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

Opaque window backgrounds can block clicks and hover independently. Use `<div propagateClicks={false} propagateMotion={false}>` on the visible surface to prevent the game from showing tooltips behind it. Leave both props unset on decorative layers. A hover handler can opt into forwarding motion with `propagateMotion={true}`. Dialog overlays and menu surfaces capture motion by default.

Native input cleanup can continue after the event coordinator closes. Kumi restores protected frame input through a live scope and waits until combat ends when needed.

## Scheduling

Coalesce repeated invalidations with a [frame job](runtime-performance.md#frame-jobs). Run active-page work through [page activation](windows-and-pages.md#page-activation). Reset presentation when the unit changes even if the frame itself stays mounted.

## Verification

Run the [SDK tests](../CONTRIBUTING.md) to check deterministic binding and cleanup. In the client, turn the camera to force a carrier out of range, retarget another unit while casting, then return to the first group. Repeat while entering combat. Verify that only one plate is visible per unit, no action fires on the wrong unit and leaving combat restores any deferred change. A Lua mock cannot establish client-side protection or input behavior.

## Item tooltip comparisons and prices

An item tooltip with `{ kind: "item", id: 13036, compare: false }` asks the client to suppress automatic equipment comparison. Bind `compare` to the comparison modifier to show the equipped item only while the key is held. To share a reactive default across all item tooltips, pass a boolean ref as the second argument of `createNativeTooltipPort(colors, compareItems)`. The explicit item flag takes priority. Omit both for normal client behavior.

Native bag inputs use Blizzard's own tooltip. Use `createBagSlotInputPool(parent, hover, { suppressAutomaticComparison: true })` to keep comparison on the client modifier for the placed buttons. The option uses the tooltip pre-call where available. Other owners and the global comparison setting remain untouched.

A provider registered with `observeBagItemTooltip` can return strings and pairs such as `{ left: "Market", right: price }`. The client aligns the second column with its other prices. Clients without `AddDoubleLine` receive a single line.
