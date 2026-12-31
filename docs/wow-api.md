# Building a combat HUD

Start with the [target bar](../README.md#target-health-hud) and [launcher](minimap.md). This guide adds a protected [action button and player debuffs](#secure-buttons). Use the [unit bindings](#unit-presentation-adapters) when multiple controls share a target. Consult [native adapters](#native-adapters) when a Blizzard surface already exists.

## Read client data

Some clients expose quest items and achievement criteria through legacy globals. Check `api.GetQuestLogSpecialItemInfo` before calling it with a **quest log index** obtained from `C_QuestLog.GetLogIndexForQuestID`. The first four returns are the item link, texture, count and whether to show the item after completion. For achievements use the optional `api.GetAchievementInfo`, `api.GetAchievementNumCriteria` and `api.GetAchievementCriteriaInfo` with an achievement ID and one-based criteria indices. Destructure the multiple returns before calling `reveal` on individual fields. Re-read indices when the log changes.

On Forever, `api.C_SkillInfo?.GetSkillLineInfoByID(id)` exposes the trained rank, temporary points and modifier. Read these fields with `reveal`. A missing skill line or unreadable rank leaves the requirement check undecided. See the [Forever skill API](https://wowaddons.gg/forever-api/C_SkillInfo).

Forever can also expose `api.RegionalUniqueNamesEnabled?.()` and `api.Enum?.GameRule`. Check the optional `PvPRuleset`, `RPRuleset` and `HardcoreRuleset` keys before calling `api.C_GameRules?.IsGameRuleActive?.(key)`. Use `reveal` on each result. A missing key or hidden result leaves the rule unknown. A readable `false` means the rule is inactive.

Keep game calls in the feature's `api/` folder. This is the file included with the starter. It chooses the available emote function and returns plain data to the service.

**`src/modules/greeting/api/player.api.ts`**

```ts
import { api, readableApi, reveal } from "@kumi/wow";

// The api/ layer is the only place that calls WoW. Each function returns plain values.

/** The player's name. Undefined while the client keeps it hidden. */
export function readPlayerName(): string | undefined {
    const [name] = readableApi.UnitName("player");
    return name;
}

export function readPlayerLevel(): number {
    return api.UnitLevel("player");
}

/** The player's money in copper. */
export function readMoney(): number {
    return api.GetMoney();
}

/** Play an emote such as "WAVE", like typing /wave. False when the game does not allow it right now. */
export function performEmote(emote: string): boolean {
    const perform = api.C_ChatInfo?.PerformEmote;
    if (typeof perform === "function") return reveal(perform(emote)) === true;
    // Clients without C_ChatInfo.PerformEmote still have the older global.
    const legacy = (api as { DoEmote?: (this: void, token: string) => void }).DoEmote;
    if (typeof legacy !== "function") return false;
    legacy(emote);
    return true;
}
```

### Chat access

Call `isChatMessagingLocked()` before reading chat-backed results. It checks the current lockdown and client restrictions for chat, encounters, challenges and PvP matches. Where available, it also detects restrictions while they are activating. Continue to check each native value with `reveal` or `revealTable`.

Pass both arguments of `ADDON_RESTRICTION_STATE_CHANGED` to `chatRestrictionChange(type, state)`. A `block` result means the client is restricting access and cached names should be hidden right away, even if the current getters still report normal access. A `recheck` result means one restriction is ending. Check `isChatMessagingLocked()` on the next frame before reading again because other restrictions can overlap. Unrelated events return `undefined`.

Call `isAddonChatRestricted()` again in an addon send handler. It also checks `addonChatRestrictionsForced`. If the result is true, leave any message in the input for the player. Neither helper sends, queues or retries a message.

```ts
import { isAddonChatRestricted, isChatMessagingLocked } from "@kumi/wow";

export function canReadListing() {
    return !isChatMessagingLocked();
}
export function canSendWhisper() {
    return !isAddonChatRestricted();
}
```

### Group finder on Forever

On Interface 16001, enumerate category IDs with `api.C_LFGList.GetAvailableCategories?.()` and fetch a category's activities with `GetAvailableActivities?.(categoryID)`. The client may return no activities before `LFG_LIST_AVAILABILITY_UPDATE`. Check for both methods and keep the catalog separate from the current search. A category-wide search passes all eligible activity IDs in the seventh argument. Use a player click to start it.

```ts
import { api, revealTable, reveal } from "@kumi/wow";

function tankCount(resultID: number) {
    const counts = revealTable(api.C_LFGList.GetSearchResultMemberCounts?.(resultID));
    return reveal(counts?.TANK);
}
```

Read `GetFilteredSearchResults` after `LFG_LIST_SEARCH_RESULTS_RECEIVED` and handle `LFG_LIST_SEARCH_FAILED`. Another finder shares the result set. Validate the listing again before contacting its leader. Role counts and names from `GetSearchResultEncounterInfo` may be unavailable or restricted. Guard the tables and their fields separately. `GetAvailableLanguageSearchFilter` lists the supported locales and `GetDefaultLanguageSearchFilter` supplies the required ones. Pass an undefined language filter to keep the client default.

## `api` and `readableApi`

- `api` is the game's global environment with full types for every function, event and enum from the API export. `api.GetMoney()`, `api.C_Container.GetContainerNumSlots(0)`.
- To compare plain data by content, use `structuralEquals` or `deepRef` from `@kumi/wow`: they count a secret value as changed and never walk a native frame. See [reactive sources](reactivity-and-hooks.md#shared-sources).
- `readableApi` covers functions whose results the game can hide. In recent clients some values are **secret**: your addon may pass them to the game, but not read or compare them. `readableApi.UnitName("player")` gives the name, or `undefined` while it is hidden, instead of a secret value that would raise an error when used.

Prefer `readableApi` when it has the function. Use the result as a normal value.

The optional `api.UnitHasIncomingResurrection` signature covers clients that expose this legacy global. Use `reveal(api.UnitHasIncomingResurrection?.(unit))` to distinguish a readable status from an unavailable one. The chat window functions `api.ChangeChatColor?.(chatType, r, g, b)` and `api.SetChatWindowShown?.(id, shown)` are optional in the same way.

## Multiple results

Destructure multiple return values at the call site. The starter takes the first return of `readableApi.UnitName("player")`. When the realm matters, capture both values with `const [name, realm] = readableApi.UnitName("target")` and handle missing results before formatting.

## Events

To refresh the same data in response to several events, pass the names and a callback to `useEvents` during setup.

```ts
import { useEvents } from "@kumi/wow";

useEvents(["UI_SCALE_CHANGED", "DISPLAY_SIZE_CHANGED"], refreshLayout);
```

This callback runs without arguments for each delivery. A repeated name in the list registers once. An optional third argument applies the same event options to every name. The group follows its owner's lifetime and releases earlier subscriptions if registration fails. Use `useEvent` for a typed event payload or `tryUseEvent` for an event the client may reject. For one refresh per frame, pass a shared frame job's `schedule` method.

Subscribe with `useEvent` during store or component setup, or use an `@OnEvent` method on a service. See the [greeting store](../templates/addon/src/modules/greeting/model/greeting.store.ts) for player level and money updates. Declaring a subscription in a render callback can create a second listener each time the callback runs.

When replacing a native visual, capture its subscriptions with `captureFrameEvents(frame, supportedFrameEvents(events))`. The snapshot retains both unit filters. Keep the snapshot through the takeover, remove its registrations with `removeCapturedFrameEvents`, and pass it to `restoreFrameEvents` when releasing the frame. Only apply the snapshot to its original owner. If `captureReadableFrameEvents` reports `complete: false`, keep unknown registrations in place.

Use `indexFrameEvents(frames, events)` to narrow a large event catalog for several frames captured in the same pass. Read the filters with the capture helpers immediately after indexing. Use the original event list if the client cannot provide the index.

## Secure buttons

Build a small player panel beneath the [target HUD](../README.md#target-health-hud). It shows the icon and cooldown of action slot 1, plus a switch for up to three harmful effects on the player. Add the [minimap launcher](minimap.md) first so the registration diff matches.

### Place a protected action

A protected button cannot participate in ordinary Flex or Grid placement. Reserve its space with a fixed anchor. The icon and cooldown cover the same region. The toggle and aura list use CSS placement.

**`src/app/layout/CombatPanel.module.css`**

```css
.panel {
    -kumi-anchor: center 0 174px;
    width: 208px;
    height: 44px;
    background-color: var(--color-panel);
}

.slot {
    width: 32px;
    height: 32px;
    background-color: var(--color-control);
}

.cover {
    position: absolute;
    inset: 0;
}

.toggle {
    -kumi-anchor: left 46px 0;
    width: 80px;
    height: 26px;
    background-color: var(--color-control);
}

.toggle:checked {
    background-color: var(--color-selected);
}

.auras {
    -kumi-anchor: left 134px 0;
    width: 64px;
    height: 20px;
}
```

The following component uses the starter's automatic JSX runtime. The [repository version](../examples/CombatParts.tsx) imports the SDK's JSX factory for standalone compilation.

**`src/app/layout/CombatParts.tsx`**

```tsx
import { type StyleClass } from "@kumi/core";
import { ref } from "@kumi/state";
import { ActionButton, Aura, Switch, useActionButtons, useUnitAuras } from "kumi/ui";

interface CombatProps {
    readonly styles: Record<"panel" | "slot" | "cover" | "toggle" | "auras", StyleClass>;
}

export function CombatParts({ styles }: CombatProps) {
    const buttons = useActionButtons();
    const action = buttons.useSlot(() => 1);
    const enabled = ref(true);
    const debuffs = useUnitAuras("player", {
        filter: "HARMFUL",
        limit: 3,
        size: 20,
        gap: 2,
        enabled: () => enabled.value,
        render: (aura) => <Aura.Icon aura={aura} className={styles.cover} />,
    });
    return (
        <div className={styles.panel}>
            <ActionButton.Root slot={1} anchor={{ point: "LEFT", x: 6 }} className={styles.slot}>
                <ActionButton.Icon action={action} className={styles.cover} />
                <ActionButton.Cooldown action={action} className={styles.cover} />
            </ActionButton.Root>
            <Switch.Root
                className={styles.toggle}
                checked={enabled}
                onChange={(value) => {
                    enabled.value = value;
                }}
            >
                <span value="Debuffs" />
            </Switch.Root>
            <Aura.List source={debuffs} className={styles.auras} />
        </div>
    );
}
```

The same slot number drives both the secure action and the visible state. Preparing visual state alone does not configure a secure click. Keep the action and its icon in sync when extending this to paged bars. The aura list owns the three positions. Turn off **Debuffs** to disable its source.

**`src/app/layout/CombatPanel.tsx`**

```tsx
import { CombatParts } from "./CombatParts";
import styles from "./CombatPanel.module.css";

export function CombatPanel() {
    return <CombatParts styles={styles} />;
}
```

Add this panel to the root's existing views. Keep the default protected lifecycle for this view. The separate target HUD can continue to use `combatUpdates: true`.

**`src/app/app.module.ts`**

```diff
+import { CombatPanel } from "./layout/CombatPanel";
 import { Launcher } from "./layout/Launcher";
```

**`src/app/app.module.ts`**

```diff
-    views: [{ component: Launcher, strata: "HIGH" }],
+    views: [{ component: Launcher, strata: "HIGH" }, CombatPanel],
```

Build and reload out of combat. Use a known, safe action in slot 1. Confirm that the panel shows its icon, its cooldown follows the stock slot and both buttons trigger the same action on a physical click. Toggle the display while the player has a debuff. Client checks for secure input and restricted auras still require a real character.

### Other secure actions

`secureAction` takes `{ kind: "item" | "spell" | "toy", id }`, or a binding of one. Put such buttons in a module view: Kumi mounts views as protected views and delays changes during combat until combat ends. Use `readCooldownTiming(kind, id)` and `<cooldown value={timing} />` for the cooldown swipe. A binding whose timing is `undefined` clears the swipe and stays subscribed.

Use `secureMacro` on a button for text that must run from its hardware click, such as an item followed by the inventory slot it targets. Macro changes wait for the end of combat. A `cooldown` can take a `swipeTexture` for a custom dial, with CSS `color` as its tint.

`<button secureUnit="target" secureUnitMenu />` targets an existing unit on left click and opens the client's unit menu on a hardware right click. Kumi configures the native `togglemenu` action outside combat at mount. The client chooses the menu and applies its restrictions to menu actions such as Set Focus. Omit `secureUnitMenu` for a button that only targets. Put the button in a protected view and keep combat-updating visuals in a separate view. A button accepts one of `secureUnit`, `secureAction`, `secureActionSlot`, `secureClickTarget` or `secureMacro`. The visibility driver owns the `shown` state of a secure unit button.

Add `secureUnitPing` to a secure unit button to let the client's native ping binding target the unit under the pointer. The client handles the hardware input and the ping type. Incoming `UNIT_PING_PIN_ADDED` and `UNIT_PING_PIN_REMOVED` notifications are reserved for Blizzard's secure UI.

The generated subscription types omit events declared exclusively in secure UI. Kumi rejects known secure-only registrations before calling the client. Use `tryUseEvent` for optional addon events when a failed registration should be returned as a `Result`.

`setTextureAtlas(texture, name)` paints an existing texture through the native atlas API. Pass no name to clear it. The function returns whether the operation completed. `setTextureFile(texture, id)` paints a numeric file ID through the native texture sink and can forward an opaque ID without reading it. `physicalPixelScale()` supplies the screen-unit scale of one display pixel when the native metric is readable.

### Action bar buttons

`<button secureActionSlot={slot} />` uses an action bar slot, as the client's action buttons do. Kumi sets the `action` type with the self, focus and mouseover cast checks. A slot of `undefined` clears the action type, so the button does nothing. Clicks act on release, so pressing to drag never casts. `typerelease` is set but stays inert without a `pressAndHoldAction`. Dragging picks up the action outside combat and honours the Lock Action Bars setting with its pickup modifier. Dropping an action places it. Hovering shows the action tooltip and keeps it current. On clients that expose the action kind to restricted handlers, Kumi routes right-clicks on inventory items and clicks on saved transmog outfits through their native secure actions. The handler reads the current slot after paging.

Put the buttons in a `secureStateHandler` frame and page them with `secureActionPaging(header, { buttons, slotsPerPage, macroCondition, onPage })`. The driver sets each button's slot to its position plus the page offset, also in combat, and the button's tooltip and pickup follow it. A paged button needs a valid slot when it mounts and keeps that binding while paged; a change made meanwhile applies when the paging is released. `onPage` reports the selected page so a separate unprotected view can paint the same slots.

Keep icons, cooldowns and text in a `combatUpdates: true` view on the same geometry. For a cooldown the client may report as secret, box the client's duration object with `cooldownDuration` and pass it to `<cooldown value={duration} countdown />`. Publish a new box on each client event; the element compares boxes by identity, so each event allocates one small box per changed button. `edge` and `swipe={false}` draw an edge-only recharge timer.

Use `deferMount` on an out-of-flow cooldown under an accessible, unprotected frame in a view with automatic bindings when it has no native ref. The timing binding creates the frame on the first usable value. Later timing changes clear or update the same native frame.

`<button secureClickTarget="PetActionButton1" />` forwards each click, with its mouse button, to another secure button, such as a hidden Blizzard pet or stance button. Right clicks keep their meaning there, for example pet autocast. The target must exist when the button mounts.

Give a button a `name` when a key must click it: a Lua identifier that no other global uses. Two live buttons must not share a name: the client points the name at the newer one. Bind it with `secureOverrideBindings` and the `"Keybind"` mouse button, and add `secureKeyPress(button, { keyDown, clicks: ["AnyUp"] })` to act on key press while mouse clicks keep acting on release. An action bar can also leave the player's keys on the client's own commands such as `ACTIONBUTTON1`: they press Blizzard's hidden button for the same slot with Blizzard's paging, so a custom `macroCondition` can make the key and the shown slot differ. Use `hookSecureFunction("ActionButtonDown", handler)` to observe those handlers after they run, for example to flash the matching button. One native hook serves every listener and each listener stops with its scope.

Use `secureCommandShortcut("INTERACTTARGET", { scope })` for one temporary game command. On success, call `result.value.update("G")` from outside combat. The native key press runs the command. No saved binding changes. The secure state driver releases the key on combat entry. Call `update()` on pause, then reapply the key outside combat only while the feature remains active. Disposal clears the private owner.

Use `secureWindowShortcut({ scope })` for a temporary key that presses a button in a native window. Outside combat, call `shortcut.update({ key: "ALT-ENTER", window, button })` after the active window has laid out its button. Call `shortcut.update()` when the window closes. The protected click checks the button's parent chain, and the combat driver releases its key immediately on entering combat. Choose a visible target again before restoring the shortcut after combat.

`useKeyCapture(onKey, options)` returns a ref for a full-screen frame that receives every key, mouse button 3–5 and wheel step as a binding chord such as `SHIFT-F`, `ALT-BUTTON4` or `MOUSEWHEELUP`. Mouse buttons need mouse input on that frame. Captured keys do not reach the game while the frame is shown and `enabled` holds. Escape arrives as `ESCAPE` and bypasses the shared dismissal stack. Write a chord with `SetBinding` and keep it with `SaveBindings(GetCurrentBindingSet())`; both are blocked in combat. Combat releases the keyboard and calls `onCombat`, and the capture resumes afterwards while the frame stays shown.

## Combat

During combat the game blocks changes to protected frames. `useCombat()` tells you when combat is on, so you can disable buttons. Loading a new [demand plugin](plugins.md#load-a-demand-plugin) during combat returns a failure. The caller decides when to retry.

Before an adapter moves, resizes, shows or hides a borrowed Blizzard frame, check `canWriteRegion(frame)`. It is true outside combat lockdown and for an accessible unprotected frame during combat. `isUnprotectedRegion(frame)` answers only the protection part, for example to decide whether an opted-in visual can keep updating in combat. Both treat forbidden frames and unreadable protection as not writable. `isProtectedRegion(frame)` is true only when the client confirms the frame protected, for code that looks for secure frames.

An adapter that must not run in combat, with no frame to check, asks `isCombatLocked()`. It counts an unreadable lockdown state as locked. Stores and components use `useCombat()`. The ESLint preset reports `InCombatLockdown`, `IsProtected`, `HookScript`, `SetAllPoints`, `hooksecurefunc` and `issecretvalue` in addon code, the `api/` layer included, and names the helper to use.

Set one anchor with `anchorNativeRegion(region, point, target, relative, x, y)`, or make a region cover another with `fillNativeRegion(region, target)`. Save a borrowed frame's anchors with `captureNativeAnchors(frame)` before you move it, and put them back with `restoreNativeAnchors(frame, anchors)`. The capture returns `undefined` when an anchor cannot be read. Leave such a frame where the client put it, because the adapter could not restore it.

## Assets and fonts

The starter uses `createLocaleFont` from `@kumi/wow`. Compiled CSS supplies `border-radius` textures automatically. Use `createRoundedTextures` and `AppTheme.rounded` to override the default resolver with custom artwork.

A `<texture>` shows one cell of a sprite sheet through `texCoords`: the left, right, top and bottom of the part to draw, in the order of the native `SetTexCoord`. Pass a binding and the texture moves to another cell with one native write, with no new texture and no animation group. An imported PNG is padded to a power of two, and its `uMax` and `vMax` say how much of the padded texture the picture fills, so scale the cells by them.

A texture can also be drawn additively with `blendMode="ADD"` and turned with `rotation`, a binding in radians, for glows and flying shots.

Use `rounded.bindStatusBarFill(bar, fill, { preserveTexture: true })` with an existing rounded texture resolver to round the bar bounds while keeping its custom fill texture. Set the radius to zero to detach the mask. Exact radius art can come from `resolveBorderFill`.

`renderUnitHealthTextSlot(fontString, unit, mode)` renders one native amount or percentage label on a caller-owned font string. This lets a layout place the two labels independently.

Use `secureStateHandler` on a JSX frame to host a callback installed through `secureStateSnippet`.

## Unit presentation adapters

`readUnitRange(unit)` returns the client's `within` and `checked` values as `UnitRange`. They may be restricted. Pass them to `drawUnitRangeAlpha(frame, range, outOfRangeAlpha = 0.6)` instead of branching on opaque values in addon Lua. Readable unchecked range uses full alpha. The native boolean/curve sinks handle restricted range; clients without those sinks fall back to full alpha. The addon owns the frame and the selected opacity.

`readRaidMarker(unit)`, `hasRaidMarker(index)` and `paintRaidMarker(texture, index)` support readable and restricted raid marker indices. Set the texture to `raidMarkerTexture` when mounting it. The painter passes the index to the native sprite-sheet setter and hides missing or failed markers; it does not calculate secret texture coordinates in Lua.

`readUnitThreatDetails(enemy, unit = "player")` returns readable `status`, `tanking`, `raw`, `scaled` and `lead`, or `undefined` when no details are available. Percentages are finite non-negative numbers without display rounding. The lead is queried only while tanking; status can fall back to `UnitThreatSituation`. Hidden fields stay absent. Choose the percentage, rounding, tone and labels in the addon.

`renderUnitHealthTextSlot(text, unit, "percent")` is also suitable for raid percentage labels. Its native formatter accepts restricted health values and clears failed output.

`SecureGroupHeader.visitButtons(visit)` returns `Result<void>` and visits every prepared input button, including hidden slots. Unlike `units()`, it does not filter visibility or require a current unit token. It performs no protected writes and stops visiting after retirement. The callback owns any combat/taint policy for its writes. The header's prepared capacity stays private.

### Headless unit health

The addon template maps `kumi/ui` and `@kumi/ui` to the same entry point. In an existing project, add either alias to `compilerOptions.paths` alongside `@kumi/wow`, pointing to `./node_modules/@overmvp/kumi/ui/index.ts`.

Party and raid tokens follow `GROUP_ROSTER_UPDATE`. A slot with the same readable GUID keeps its interpolation. A replacement gets a fresh reading even when the group size is unchanged. For a live example, see [party frames](course.md#6-party-frames).

[TargetReadout and CustomHealth](../examples/UnitHealth.tsx) show the same contract at two levels. Supply the `hud`, `bar` and `label` classes from the README to the readout. The vertical variant accepts a separate tall bar class. Each variant forwards the reset key so a target change snaps to the new reading instead of interpolating between two different units.

Call `useUnit` once during component or store setup. Share it with the bar and its labels. `useUnitHealth(unit)` returns the same source with a narrower type. `useUnitHealth("player")` starts a new standalone source on each call. There is no global token cache. Disposing the owning scope removes its event handlers.

- `revision` changes on an owner refresh or removal. `resetKey` also changes when the range needs a snap. `restoreHealthRange()` forces the range to be written again after a loading screen.
- An amount label reuses the bar's current reading. Percent labels use the native formatter and support `percentFormat`. A failed write is reported to the owning runtime. The label attempts to clear stale text and retries on the next reading. Use `enabled={() => !showThreat.value}` to clear a slot and suspend its health dependencies. Use `shown` to control visibility independently. Opaque HP and maximum values can go directly to the native bar. Avoid arithmetic on them.
- Owner events cover target, focus, pet and boss1 through boss5. For relative frames pass `{ pollParent: "target" }` to `useUnit("targettarget", ...)` and call `unit.poll(now, parentVisible)` on your existing clock. This mode skips direct health subscriptions. For tokens managed by your own roster, call `refresh()` on reassignment.
- Use `{ active: false }` for a frame that starts disabled. Call `setActive(true)` when the slot is ready. Optional `onBind`, `onClear`, `onPoll` and `onHealthChanged` callbacks let a store keep its own identity, power and prediction data in sync. Initial binding is synchronous when active.

### Power, name, portrait and raid marker

Each part in `kumi/ui` accepts the same model returned by `useUnit`. Requesting a part for the first time installs its data source on the model's scope. A second label or marker shares that source. Unmounting a child view releases its native bindings. The subscriptions live until the model's scope is disposed.

| Component | Native element | Lower-level API |
| --- | --- | --- |
| `UnitPower` | StatusBar | `useUnitPower(unit)` exposes `power`, `maxPower`, `hasPower`, `powerType` and `resetKey` |
| `UnitPowerText` | FontString | The optional formatter receives readable numbers. Missing or restricted amounts clear the label. An `enabled` getter can suspend updates. |
| `UnitName` | FontString | `useUnitName(unit)` returns a ref with the name and optional full name. Set `surname` to a boolean or getter. Native text accepts restricted names. |
| `UnitPortrait` | Texture | `useUnitPortrait(unit)` returns the portrait revision. Use `redrawKey={() => artwork.value}` to repaint after an artwork change. |
| `UnitRaidMarker` | Texture | `useUnitRaidMarker(unit)` returns a potentially restricted cell index. Pass it to `paintRaidMarker` for direct rendering. Use an `enabled` getter to switch positions. |

Use the native resource bindings directly with `<statusbar min={0} value={resource.power} max={resource.maxPower} resetKey={resource.resetKey} />` when you need custom composition. The bar forwards opaque numbers to native setters. Use `hasPower` for layout, since the absence of a resource uses a safe range of 0 to 1.

With `pollParent`, call `poll(now, parentVisible)` using the game's time in seconds. Power and health update on each poll. A change of owner refreshes all attached parts. For a stable owner, `detailInterval` controls the slower name, portrait and marker refresh and defaults to one second. The third argument to `onPoll` tells an addon when that refresh is due. Explicit raid marker events remain immediate.

### Headless cast bars

`useCastBar` takes a unit token, an existing `useUnit` model or a shared cast source. Each part renders one native region. The caller owns the layout, visibility, colors and artwork.

Use one binding per view and at most one of each part. For two views of the same unit, call `useUnitCastBar(unit, { enabled, feedbackSeconds })` once and pass the source to each `useCastBar(source, { showTime, translate, onPaint })`. The two visibility options are reactive getters. A preview can supply a `display` ref and optional `expire(completed)` callback. For a minimal view, place just `Progress` on an existing frame.

- `Progress` drives the native duration timer. Channels drain and empowered spells fill through their hold time. Without a native duration, readable start and end times drive the bar's own `OnUpdate`. Hiding or detaching the bar stops these updates. `Time` shares this clock and refreshes at 0.1 second intervals while visible. Detaching `Progress` clears the time label. Reattaching it resumes the current reading. Omit `Time` or return false from `showTime` to skip recurring text work.
- `Result` shows interrupted progress. Without it, `Progress` holds the result itself. Use `beforePaint(next)` to change the fill color for `next?.kind === "result"` and stop an old fade before the next timer starts. A standalone `Result` can display a readable fraction. Restricted timing requires a mounted `Progress` to copy a native snapshot. Set `feedbackSeconds` to zero to clear immediately.
- `Name` displays the spell or translated interruption text. `Icon` forwards the spell texture. `Latency` uses the player's world latency and reverses with the timer direction. Use `cast.latencyFraction` to hide the band when unavailable.
- `cast.display.value` is absent, timed or an interruption result. A timed presentation exposes its tone and optional `nativeLock`. Keep restricted values in native sinks. `onPaint` reports a visible bar with usable timing or a result, and receives no display when the bar cannot present it.

For pooled nameplates, create one `createUnitCastController(scope, readUnit)` per reusable slot and install `useUnitCastEvents(selectController)` once on the pool via `@kumi/wow`. Pass the pool’s active scope explicitly when creating slots from a later event. During setup, `undefined` inherits the current scope. Creating a controller without a live owner fails immediately. Call `retarget(stockCastShown)` after binding and `clear()` on release. Check `nativeFallback` after the deferred retry when deciding whether to leave a stock cast visible. Pass the controller directly to `useCastBar` to reuse its subscriptions.

### Unit indicators

For a fixed party member in setup, bind range to the existing visual and prediction to the health track and fill.

The clip must cover the health fill. Set your own geometry. The prediction adapter owns four native bars including overflow. Use `useHealthPrediction({ revision, rangeKey, draw })` with an existing update queue. An undefined revision value clears stale data and defers the initial allocation. Pass a range ref to `useRangeAlpha` to skip event registration. `useUnitThreat("target")` exposes status, tanking and percent independently. For pooled actors use `threatPercent(details, true)` to allow a raw or scaled fallback when lead is unavailable.

### Aura processing

Use `createAuraContainer(parent, { ...options, processAura: true })` for Blizzard classification metadata before candidate selection. Call `setProcessingPolicy(enabled)` before rebinding when switching modes. Clients without the policy API keep ordinary group filters. Classification alone does not reproduce CompactUnitFrame rendering.

### Aura lists

Use one source per host in setup. The client owns incremental updates, sorting and secret aura values. Artwork mounts once per native button. Include an icon and add optional Stacks, Duration, Cooldown or DispelBorder regions in your own composition.

The [player panel](#secure-buttons) binds `Aura.List` to a single source. Use `filter: "HARMFUL"` for debuffs. The player token determines the recipient. Adding a caster filter restricts who applied the effect.

For recycled tokens, supply a getter and an owner revision. For multiple groups, pass stable keys, immutable rules, layout and placement to `useAuraList`. Change filterRevision on filter or processing changes, sortRevision on sort changes. Keep limits and line breaks stable between changes. The host owns the scale relative to baseSize.

For a pool of identical lists, keep each list bound to its original host for its lifetime. Supply `destination()` to move the prepared native container to the current visual host. The destination owns the anchor, scale and opacity. Return undefined to suspend presentation. Disable the lease with `enabled()` when its unit leaves. A move disables the container before reparenting, checks frame access and refreshes the new unit. A locked move waits for combat to end.

- `onPrepared()` signals completed native registration, including idle warmup. Use `onReady(display)` to hand off visibility from the stock UI. Reset pool readiness on `onRelease()`.
- `groupKeys()` can select an immutable key array when capabilities change. Reuse its identity. A different array retires the previous registration when unlocked. Use plan rules for temporary visibility changes.
- Use a [preparation group](#preparing-many-aura-lists) to spread construction across frames. An existing custom `scheduleInitialization(step, live, optionalWork)` takes precedence for that list. Its third getter identifies subsequent group registrations.

### Preparing many aura lists

Call `useAuraPreparation` from `@kumi/wow` once in a store or parent setup that outlives its rows. Pass that same group to one or more profiles from `kumi/ui`, as in the [party frame example](../examples/PartyAuras.tsx). A standalone list can take `preparation` directly. Lists without a group or custom scheduler still initialize synchronously when unlocked.

```ts
import { useAuraPreparation } from "@kumi/wow";
import { useAuraList, useAuraListProfile } from "kumi/ui";

// Parent setup. Both layouts spend the same budget.
const preparation = useAuraPreparation({ label: "Party auras" });
const buffs = useAuraListProfile({ ...buffOptions, preparation });
const debuffs = useAuraListProfile({ ...debuffOptions, preparation });

// Row setup. Each profile supplies its own button template.
const unit = () => member.present.value ? member.token : undefined;
const enabled = () => unit() !== undefined;
const prepareEmptySlot = () => member.token === "party1";
const helpful = useAuraList({ profile: buffs, unit, enabled, prepareEmptySlot });
const harmful = useAuraList({ profile: debuffs, unit, enabled, prepareEmptySlot });
```

Bind each list to its own host. When the unit is absent, `prepareEmptySlot` allows dormant buttons to be created without reading a unit's auras. Live primary groups normally go first, followed by additional live groups and then spare slots. Use `prioritizeLive: false` for one ordered scan of a large roster. The default `limit` is one distinct list per scheduler pass. The frame deadline can end a pass earlier. A single native registration runs to completion, including all button initializers requested by the client.

Kumi pauses construction in combat. Use a reactive `enabled` getter on the preparation group to pause the whole pool during transitions. Both gates reopen automatically. A list can still reuse a prepared container in combat. Unbinding a host drops its pending steps. Disposing the group owner cancels the remaining work. For a pool that can use spare startup passes, set `warmup: true`. Read `preparation.pending()` in diagnostics to count unfinished lists.

### Sharing aura profiles

Create a profile once in the parent HUD scope. Each row has its own native host and owner revision. The profile shares layout, placement, filtering and the initializer across all members with the same rules.

`available` determines which groups must be prepared before combat. If omitted, all keys are prepared unless a custom `groupKeys` getter selects a subset. Enabling a previously unavailable group replaces the registration when unlocked. Prepared keys remain available in their original order for the lifetime of the profile. Use each rule's `enabled` flag to switch groups during combat. Set both flags consistently when changing modes.

The optional `template(button, key)` initializes one native button. Pass an instance-specific `initialize` instead when artwork needs member-local state. Keep member units, eligibility that varies by member, refs, native handles and ownership outside the shared computations. Use separate profiles for distinct sets of filters.

### Native aura animation

Prepare the spec once with `prepareAuraAnimation` and pass the result as `shownAnimation` on `Aura.DispelBorder`. The client owns playback while the effect is visible.

Each button owns its own native animation group. The client starts playback when it displays the aura. The SDK skips registration if reduced motion is enabled at initialization or the client lacks the binding. The authored texture remains visible, so choose art that also works at rest.

### Native JSX and repeated mounts

Use self-closing tags with named imports from `kumi/ui`. Import aliases work. For example, `<UnitPower unit={member} />` lets the compiler pass fresh properties directly to the SDK. It applies the same optimization to `UnitName`, `UnitPortrait`, `UnitRaidMarker`, `UnitHealth` and the parts of `Aura`, including `Aura.List` and `Aura.DispelBorder`.

The compiler checks symbol identity and the JSX factory. Spread attributes, explicit keys, children and custom factories keep normal JSX behavior. Function calls still accept borrowed properties. Getters remain lazy and refs belong to the receiving view. No wrapper frame is added.

Share the artwork definition across a profile. Each physical button still needs its own regions. Compare the output with [the native leaf fixture](../tests/lua/native-leaves.tsx) before optimizing a repeated render.

### Action buttons

Create one dispatcher and one key cache per group of bars during setup. In each button scope bind the visible slot. The optional second getter puts a hidden button to sleep. The owner releases its range checks on disposal.

Set your own sizes, position, tint and typography. Bind usability to `action.usable.value`, `action.noResource.value` and `action.inRange.value`. Recharge remains eligible when the client restricts charge data. The slot binding writes outside combat. Secure paging still belongs to the bar owner. A key caption only displays the binding.

### Secure interactions

Use a single native button as the input surface. Menu and ping are opt-in. The action variant accepts one action, macro or named click target.

For an existing frame and protected controller, install compiled callbacks together with `wrapSecureSnippets(frame, control, [enter, leave, hide], { scope })`. Each callback uses `secureSnippet` with its event. A collision rolls back the group. Use `secureAttributes(frame, [{ name: "shift-type1", value: "spell" }, { name: "shift-spell1", value: 123 }], { scope })` for temporary attributes. Check both results and dispose the handles on replacement. Installation requires unlocked access. Disposal can wait for combat to end and preserves later edits to the attributes. Use `secureOverrideBindings` for ordinary key routing.

## Nameplate replacement

When a HUD takes over a complete plate, pass the supported client event names as `stockEventCatalog` on the `createNameplatesDriver` adapter. The driver snapshots registrations before clearing the Blizzard UnitFrame and cast bar. It keeps target events and restores native aura events while either replacement list is unavailable. Omit the catalog for selective suppression of health and identity events.

Use a catalog that covers the client build. Filtering with `supportedFrameEvents` drops unsupported names but cannot discover new ones. The first claim of each physical frame scans the catalog. Later claims check registrations found on that frame and conditional unit and player events. On reuse, the driver restores missing global registrations and leaves the new owner's unit filters alone.

See [the plate lifecycle](advanced.md#pooled-nameplate-driver) for ordering and cleanup.

## Native adapters

The sections below cover integrations where the client owns the data or the control. Keep the setup and cleanup with one adapter. Prefer the headless parts above for new views. For a method that takes an owner, use the lifetime provided by the surrounding integration.

## Native aura displays

Create an aura display with `createAuraContainer` when the client provides `CustomAuraContainerTemplate`. Give it a plain JSX host and declarative filter strings such as `HELPFUL` and `HARMFUL|PLAYER`. The native container owns aura subscriptions and button layout. Use `setGroupEnabled` for group visibility and `setPlacement` for changes to the authored anchor and growth directions outside combat.

Set `forceNewLine` on a group to start its visible auras on a fresh row or column. An empty group leaves no extra space. `setFlowLayout` accepts `groupNewLines` to update those breaks outside combat.

Use `setGroupSort(key, sort)` outside combat to change the native ordering of a registered group. `ImportantOnly` sorts Blizzard-marked important effects first and keeps other matching effects in the group.

Use `candidateFilters.nameplateShowAll` to match the native flag that promotes effects to the nameplate crowd-control lane. Set it to `false` to keep those effects out of a separate debuff list.

Use `bindAuraDispelTexture` with `PreserveAsset` to tint your own artwork by dispel type. Supply `fallbackTint` to restore a tint if registration fails after touching the texture.

Use `setFlowLayout` outside combat to retune native row width, icon and row gaps, and the maximum number of buttons per group. `groupLimits` can override that maximum for individual registered keys. It updates existing groups and leaves button sizes intact. If the JSX host scales icons, pass the gaps and width in the host's local units. For an important harmful aura display, `isPriorityAura` and `nameplateShowPersonal` are separate native candidate fields.

Use `setFlowWidth(width)` on a mounted grouped display when a visual obstacle changes the space available for its line. Pass a positive finite width in local units. The method calls the client's flow width setter and returns a `Result`. Keep the last applied placement if the client rejects the write in combat. Apply changes to group limits, gaps and row breaks through `setFlowLayout` outside combat.

Declare an explicitly sized nested `<div nativeAuraFollower>` for a render-only region that must follow the bottom-left edge of a native aura container. After the JSX ref and native flow are ready, call `anchorAuraFollower` outside combat with the authored margin and fallback anchor. The result indicates `native` or `fallback` placement. The client resolves the restricted aura height internally. Keep geometry observers and protected inputs outside this frame, and use an ordinary parent for its authored layout.

To keep the visual below a second edge, put it on a plain, unprotected 1 × 1 child of the follower. Call `setAuraFollowerCeiling` on that child with the distance from the screen top to the highest permitted child top, in the child's own scaled units. The native clamp can move the child below this ceiling while its existing anchor follows the auras. Pass `undefined` when the obstacle disappears or the child is released.

### Mounting artwork on native aura buttons

For a stack-driven aura, set `applications: { minApplications: 0, maxApplications: 5 }` on the layout and pass `regions.applications` to the ref of a passive JSX status bar initialized with the same range and a value of zero. The client owns subsequent fill changes. Prepare the slot outside combat. A missing bar or unsupported client returns a failure. The range describes fill, so the bar stays full above its maximum. Pass `count: { minimum: 4 }` to suppress the number below four stacks. The label stays blank if the client cannot install the formatter. Use `showSingle: true` to include one stack when there is no higher minimum.

Call `mountAuraButton(button, size, render)` inside each group's `initializeFrame`. In the JSX returned by `render`, pass `regions.icon` to a texture ref and `regions.count` and `regions.duration` to text refs. Use static styles and sizes. Kumi closes the JSX bindings before attaching the regions to Blizzard's live aura display.

Pass `{ width, height, icon: false }` in place of `size` to mount custom artwork with the native stack and countdown labels. Set `count: false` or `duration: false` when the authored layout omits that label. Set `duration: { format: "abbreviated" }` to configure the native formatter during the initial bind.

For an exact `createAuraSlot` bound to a mutable unit token such as `target`, pass `clearBeforeRebind: true`. The client clears the current assignment before rebinding and when `disable()` runs. Prepare the slot outside combat. Call `activate(unit)` on owner changes, even when the token value stays the same, and `disable()` when the unit disappears. Hide the owned host if the client declines activation. The client decides which exact filters are permitted for the bound unit. [Forever filter rules](https://github.com/Gethe/wow-ui-source/blob/forever/Interface/AddOns/Blizzard_AuraContainer/Blizzard_AuraContainerUtil.lua#L46-L100)

Anchor the slot button to the addon-owned host inside `initializeFrame`. The native container owns aura assignment and can resize during its flow layout. Return a failed `Result` from the initializer if artwork or placement fails.

For a fixed unit such as `player`, mount the visible host first and pass `initialUnit` to `createAuraSlot`. Kumi loads the native aura-container addon, declares the slot, binds the unit and requests a refresh. For pooled or hidden hosts, leave `initialUnit` unset and activate the slot when the host is ready.

For a duration swipe, render a `<cooldown ref={regions.cooldown} swipeTexture={swipe} reverse />`. Blizzard drives it from the active aura's duration. An absolute, pointer-passive JSX container with a higher `z-index` can keep the duration and count text above the swipe.

A static CSS `mask-image` on an aura button's texture stays attached with the native-owned texture when the initialization scope closes.

For an image or texture whose shape changes, bind `maskPath` to an asset path. It overrides CSS `mask-image`. The same mask is repainted when the path changes. Use `maskRef` to share that exact mask with a second layer. The ref receives `undefined` at cleanup. A native-owned texture keeps the last applied mask when the binding ends.

Use `bindAuraDurationText(button, text, { format: "abbreviated" })` to let the client show whole seconds up to 59, then round up to whole minutes, hours, or days with `M`, `H`, or `D`. For example, 2:59 displays as `3M` and 0:59 displays as `59`. The same format works with `setAuraCountdownFormat` on cooldowns and leaves aura timing with the client.

## Performance, map art and item previews

Register `usePerformanceSource` in the root module’s `stores`. Each consumer supplies a visibility predicate. Visible consumers share a sample per metric per second. Disabled or unavailable readings return `undefined`. Latency uses the world connection and falls back to home.

```ts
const fps = useFps(() => panel.visible)
const ping = useMs(() => panel.visible)
```

`readMapArtLayer(mapID, index, maxTiles)` returns layer dimensions, tile dimensions and texture IDs in display order. It defaults to layer 1 and 64 tiles. Missing, incomplete or oversized layers return `undefined`.

Use `previewItemAppearance(itemID, link, appearanceLink)` on a user click. It prefers the appearance, then the exact link, then the base item. Omit the ID to disable the base fallback. The return value indicates whether the request succeeded. Use `dressingRoomVisible()` to check the native window.

For an embedded player preview, call `createDressingScene(parent)` when the user requests it. Use an unprotected addon-owned parent. Creation and attachment check the host and scene, including during combat. Check the returned `Result<DressingScene>` before showing the preview. If the scene cannot be created, the regular `previewItemAppearance` path remains available.

- Pass an immutable array of `DressingPiece` entries to `apply`. Use a link with an optional exact appearance and hand, or a `hideSlot` entry. An empty array restores the player's own look. The scene only changes its preview actor.
- Check the returned `DressingOutcome`. On `pending`, wait for item data before retrying the latest request. A rejected or wrong-race item leaves the last accepted preview in place.
- On clients that support overlapping models, the preview can share the screen with the character sheet.
- Pass an optional `DressingFraming` to `createDressingScene(parent, framing)`. Use `fullLengthScale` to leave space around the actor while keeping the whole viewport available, and `lift` to align the feet. Use `onZoom` for the target of wheel, button and focus changes. It receives 0 at full length and 1 at maximum zoom. During the transition, `scene.readZoomProgress()` reports the fraction of camera travel rendered so far. It returns `undefined` when the camera snaps, is hidden or lacks interpolation data.
- The model supports native drag and wheel input. `zoom(steps)` moves the wheel programmatically. `focus(height)` targets a position between the feet and the head. Call `focus()` for the default camera.
- Use `attach(parent)` to move a live scene to another host. Call `hide()` when closing, then `attach` and `apply` when reopening. Call `dispose()` on owner cleanup. Keep the scene handle and native frames out of saved state.

## Money display

Use `splitMoney(copper)` from the SDK’s `utils/index.ts` to round once and read unsigned gold, silver and copper with a separate `negative` flag. For example, `splitMoney(-10203)` returns one gold, two silver and three copper with `negative` set. Choose separators, padding and icons in the addon.

## Inventory container reads

`readBagItemLocation(bagID, slot)` reads a transient native location with a readable stack GUID. Compare the GUID again just before using a location. Moving or replacing a stack invalidates a prior selection.

`readBagContainer(bagID)` returns the readable dimensions and a dense slot array. Each slot distinguishes an empty slot, a readable item and an unavailable slot. A readable item has `startsQuest: true` only when the client identifies it as offering a quest that the current character has not accepted. An opaque item remains unavailable, so it cannot be selected as a destination for an item move. Use `readBagSlot(bagID, slotID)` to revalidate the live data before handling an item. Callers track which bank session and containers are available to read.

Use `readInboxSales()` with an open mailbox on `MAIL_SHOW` and `MAIL_INBOX_UPDATE`. It returns readable seller invoices with attached funds in loaded mail only. Check the result before updating your state. Each row has an item name, quantity, total bid, fee, deposit, payout and remaining days. The client exposes no stable identifier in these fields. Handle repeat observations and recording dates in the addon. This call does not request mail or take gold.

Use `readAuctionPricePreview(itemIDOrKey, limit)` for the first visible prices while more search results arrive. It inspects at most `limit` native rows and excludes owned supply. Preview rows contain no auction ID or authorization flag. They may be incomplete even when empty. Keep them out of persistent price history and purchase decisions.

Use `readAuctionBuyouts(itemID)` after a commodity search update, or pass the item key from an item search update. This reads the client's current results without requesting anything. An incomplete result yields `undefined` and an empty complete result yields an empty array. Check the result before using prices. Rows provide copper per unit, unit counts and the number of offers reported at a level. The latter is a measure of available supply and does not identify distinct sellers across levels.

Read `readLootWindowItems()` synchronously on `LOOT_READY` or `LOOT_OPENED`, before auto-loot clears the window. Each item includes its slot, item ID, link, quantity and optional name. A single readable source provides `source`. The `ambiguous` flag marks multiple or hidden sources. Missing source information alone leaves `source` undefined. Capture is read-only. Confirm actual receipt separately before updating a player's totals.

Use `readLootReceipt(message, lineId, senderGuid)` in `CHAT_MSG_LOOT` with the first, eleventh and twelfth event arguments. It recognizes localized self-loot and pushed item messages, returning the item ID, quantity, optional name and optional line ID. A message from another player or with no matching personal format yields `undefined`. Match the item to an open slot and consume its remaining quantity in your addon's session model.

Use `readEquippedBagIds()` for the equipped containers and `readKeyringBagId()` for the optional keyring. `readCharacterBankBagIds()` returns personal bank indices only when the current interaction allows the bank to be read. Use `readBagItemDetails()` for cached metadata including optional numeric quality, and request uncached records with `requestBagItemDetails()` before observing `ITEM_DATA_LOAD_RESULT`. Cache these lookups at the inventory model, rather than doing them from a per-frame UI binding.

`createBagSlotInputPool(owner)` keeps one Blizzard item button per physical slot. Prepare capacity with `warm()` outside combat, then `place()` a native hitbox over its JSX host. A prepared button can move during combat when the client reports both the button and its host unprotected. `warm(bagID, size, budget)` can limit the number of new buttons in one frame. `capacity(bagID)` reports how many slots are ready. The template owns normal and modified clicks, drag and drop, and tooltips. Its parent keeps the native art transparent. Pass false for the `actions` argument to disable native clicks while keeping mouse motion. A successful result with false means the caller needs to retry once the slot or layout is available. Keep the visual slot geometry stable during combat, and release borrowed JSX anchors with `hide()` or `clear()`.

Use `createBagSlotInputPool(parent, onHover, { onPreview })` to offer a custom fitting room. The callback receives the live bag ID and slot on the player's dress-up left click. Read the current item before accepting. Only returning `true` consumes the request. The callback can run in combat. Decline if the fitting room is unavailable. A declined or failed callback returns to the template, as do empty slots, cursor payloads, and other modifiers. Only buttons created by that pool opt in.

`attachStockBagWindow(scope, onOpenChanged)` parks Blizzard's combined and individual bag windows outside combat. Their local visibility continues to drive the stock commands and key bindings. Observe the settled state in the callback and use `setStockBagsOpen(open)` to run a stock command. The returned lease restores the original parents on disable. Retry restoration after combat if it returns false.

`attachStockCharacterBank(scope, onStockClose)` parks the stock bank while closed. It defers when the bank is visible, since the stock hide script ends the interaction. The active bank can be viewed and written according to `canViewCharacterBank()` and `canUseCharacterBank()`. Use `closeCharacterBank()` to end the interaction.

`requestPhysicalBagSort("bags" | "bank")` checks the cursor, combat and slot locks before asking Blizzard to organize the chosen storage. Track the operation with bag updates. For vendor actions, get a current quote with `readBagVendorOffer()` or collect eligible junk with `readJunkVendorOffers()`. `sellBagVendorOffer()` checks the merchant and revalidates the quoted item before sending one action. `readBagVendorSoldCount()` reports how much of the original stack cleared. `readBagSlotCooldown(bag, slot)` returns a readable active cooldown for the physical slot. `BagItemSlot.questItem` marks any slot with a quest border, and `startsQuest` marks a quest that can still be accepted. `showBagSellCursor(bag, slot)` enables the stock sale cursor on the merchant's selling tab when the cursor is empty. Call `resetBagSellCursor()` when the slot loses hover. `followCursor(frame, offsetX, offsetY)` positions a caller-owned indicator beside the mouse while its frame is visible. Call the returned cleanup before releasing the frame.

Pass an optional `(bag, slot, hovered) => void` callback to `createBagSlotInputPool(parent, onHover?)` to observe the physical slot under the pointer. The pool also reports a leave when a hovered button is hidden, moved or disabled.

Pass `true` as the third argument to `rebind(unit, filters, true)` when an appearance or visibility rule depends on an exact native filter. Kumi hides the display and returns a failure when the client rejects a requested filter or its candidate options. Retry with the intended filters when native updates are available.

`readEquippedItemLevel(unit, slot)` reads the effective level from the equipped item link. `readPlayerEquippedItemLevel()` and `readInspectEquippedItemLevel(unit)` read Blizzard's equipped averages. The reads return `undefined` when the client cannot supply a public level. Read inspect data for the unit whose native inspection is open and refresh after `INSPECT_READY` or item data events.

## Color Picker

Use `openColorPicker({ value, onChange, commitOnClose: true })` when accepting a color would recreate a native display. Kumi commits the last swatch on ordinary close. Cancel or opening another picker discards the pending color. `onPreview` can paint a temporary sample and receives the original color when the pending color is discarded. Without `commitOnClose`, Kumi debounces swatch changes and sends the accepted color when the picker closes.

## Native flyouts, panels, and popover placement

Use `bindNativeSpellFlyout(scope, { direction, offset, crossAxisSize, onShow, onHide })` with owned action-slot buttons. It connects them to the shared client popup. Style the visible slots exposed to `onShow` and release any temporary art in `onHide`. The result can contain no controller on a client without the supported native popup.

Use `attachPixelPanel(frame, resolveCorner?)` for a native panel with a one-device-pixel outline. Apply the local dimensions, fill and border RGB, optional radius, and opacity. Use `topFill: { height, color, opacity }` to paint a separate header including its rounded corners. Omitting its opacity inherits the body opacity. The two fills meet at a pixel-snapped seam without overlapping. `borderOpacity` sets the outline's opacity separately and defaults to `opacity`. For a `#rrggbbaa` design token, `hexToRGBA` from `@kumi/utils` returns its color and alpha, so the outline can use the token's own alpha. Rounded corners use atlas assets supplied by the caller. Dispose it when the frame is released.

`readNativeSkinRegion(kind, path, root?)` resolves a known native global or parent-key path and checks its native type. Use `createNativeWindowSkin(scope, resolveCorner?)` to apply a pixel panel, mute a confirmed decoration, or style a label. The `button` method is for a stock text button with a decorative normal texture. Its hitbox, input and native click scripts stay in place. Keep the same surface object across geometry refreshes to reuse its paint.

Use `skin.text(label, { height: 13 })` for a fixed font height in UI units. It takes precedence over `scale`. Omit `font` to keep the original face and `color` to preserve the client's semantic colors. The skin restores its own changes on release.

When scanning a borrowed frame's textures, use `isNativeSkinTexture(host, texture)` to skip Kumi's retained panel, glyph and button artwork. Pass the direct owner, including the button itself for button textures. The check works across skin leases. Keep native content icons and masks separately. Layout flags such as `ignoreInLayout` can also occur on Blizzard art.

### Window positioning and text

`skin.place` can lease a frame's local scale alongside its geometry. Pass the imported `ImageAsset` to `skin.iconButton` when the glyph uses a bundled image so the sampled region follows its texture coordinates.

Set `singleLine: true` in `skin.text(label, style)` for a FontString with a bounded width. The native widget handles truncation and keeps the full value available through `GetText()`. The skin restores the wrapping settings it still owns.

Use `skin.editBoxInsets(field, left, right)` to adjust a borrowed edit box's horizontal text padding. The skin preserves native vertical insets and restores each horizontal side it still owns. A separate placeholder FontString can be aligned with `skin.place`.

Use `borderEdge: "bottom"` for a square surface with a one-pixel divider along its bottom edge. `readEquippedItemQuality(unit, slot)` reads the accessible equipped item's quality. It returns `0` for poor quality and `undefined` when the slot is empty or the quality is unavailable.

`skin.htmlText(html, color)` recolors the readable paragraph and heading roles of a native SimpleHTML frame. The document's fonts, content and hyperlink behavior stay native. Check the result before fading a stock document background, so a client with unreadable text colors keeps its existing contrast.

### Textures and tabs

Use `visitNativeTextureLayers(frame, ["BACKGROUND"], visit)` for known templates with anonymous decorations. It visits only that frame's textures on the requested draw layers. `skin.tint(texture, color, true)` applies a vertex tint and fully desaturates it when the client exposes a readable desaturation amount. It restores both properties if the skin still owns them.

`skin.tint(texture, factors, "multiply")` applies per-channel factors to the native vertex color. It retains alpha and desaturation, uses the original color when repainting, and picks up a new baseline when the client changes the tint.

`visitNativeTextureFile(frame, path, visit, true)` includes textures owned by immediate child frames. Omit the final argument to match only the given frame. It matches the confirmed file path and skips atlases, so it can shade column header chrome without affecting a separate sort arrow.

`visitNativeFontStrings(frame, visit)` yields the frame's direct FontStrings, including anonymous regions. A false result means some regions were unreadable. Use `inspectNativeRegionChildOf(label, frame)` to check the current owner of shared text and `readNativeTextColor(label)` to read its RGBA ink. An unreadable parent returns `undefined`. `visitNativeFramePool(pool, visit, true)` reports whether it could visit every active entry. The optional `inlineBlack` RGB on a text style replaces opaque black color tags in FontStrings. The skin restores the original string if the native label still holds its painted value.

`shadeNativeTabSystem(frame, skin, normal, active)` recolors the stock faces and selected underline of native pooled tabs. Use it with `observeNativeTabSystem` to repaint newly realized tabs. The native icons, labels, anchors and selection remain in place.

`shadeNativePanelTabs(frame, names, skin, normal, active)` tints the authored faces of named legacy tabs, including tabs exposed as globals. It checks direct parentage before tinting and leaves visibility to Blizzard.

`shadeNativeCheckTabs(root, names, skin, normal, active, hovered)` applies a palette to named native check-button tabs. It keeps the original icons, icon overlays and masks, and follows checked state through the existing textures.

Use a separate skin with `createNativeWindowSkin(scope, undefined, { restoreDocumentTogether: true })` for text and decorative paper that need to stay readable together. Its restore checks all document colors and paper paint before writing. `inspectNativeSkinRegion` distinguishes a missing optional role from a secret or inaccessible native region when applying a coordinated skin.

### Panel leases

`skin.place(frame, { anchors })` replaces a frame's anchor set and restores the original set when the skin releases it. Use this for sizes driven by two anchors and pass either `anchor` or `anchors`. `skin.caption(frame, value, style)` draws reusable, centered text with no hit area. `readNativeModeTabs(strip)` reads visible mode tabs in stock order, with their localized labels and current selection. `paintNativeModeTab(tab, skin, styles)` paints the label and selected face on the original tab.

Use `skin.place(frame, { width, height, managedPanel: true })` for a native window registered with Blizzard's UIPanel manager. The skin asks Blizzard to update the placement of visible panels after changing or restoring the width. During combat it defers the width change until the caller can retry.

Use `managedPanel: "deferReflow"` when a writable window can resize independently during combat. Call `place` again on `PLAYER_REGEN_ENABLED` for visible panels or on the next open for a closed panel. Repeated width changes share one pending update of neighbouring panels. Protected frames still wait for combat to end.

Use `skin.place(frame, { existingAnchor })` to replace one existing anchor by point name when Blizzard still updates the other points. The skin restores its point only if it still owns that point. An existing-point lease and a full anchor-set lease cannot be combined on the same region.

`createNativeAlertContainerAnchor(scope, container)` gives an accessible Blizzard alert container a movable base anchor while preserving its queue and layout rules. Once the carrier has a position, call `set(carrier)`. The carrier can move without calling `set` again. Call `set()` to restore the prior base or let the owning scope dispose it. A successful result with false means the operation could not take ownership now. Retry after combat or when the anchor is available.

### Native buttons and collections

Use the headless `Toolbar.Root`, `Toolbar.Group` and `Toolbar.Item` from `kumi/ui` to lay out a strip along either axis. Give each part `vertical`, `length` along the strip and `thickness` across it. Supply the matching row or column direction, gaps and skin in CSS. An item produces an unstyled button and can serve as the passive view of a native control.

`measureToolbar` takes the usable length after outer padding, preferred item size, item count, nonempty group count, per-item gap, group gap, total padding per group and total optional label width. It returns the occupied length, square item size and whether labels need to collapse. Measure on changes to the contents or available space. Keep the last applied geometry during combat when a group contains native controls.

```tsx
import { Toolbar } from "kumi/ui";
import { MicroMenu } from "@kumi/wow";

function SocialShortcut() {
    return (
        <Toolbar.Root vertical={false} length={110} thickness={40}>
            <Toolbar.Group vertical={false} length={110} thickness={40}>
                <MicroMenu.Social view={({ disabled }) => (
                    <Toolbar.Item vertical={false} length={100} thickness={32} disabled={disabled}>
                        <span value="Friends" />
                    </Toolbar.Item>
                )} />
            </Toolbar.Group>
        </Toolbar.Root>
    );
}
```

Use `<MicroMenu.Social slot={{ width: 28, height: 28 }} />` to fit the stock artwork and hit target into a fixed layout cell. Without a slot or custom view the widget measures the original button. A custom view owns its layout.

`GameMenuFrame`, `MicroMenu`, and `BagsBar` expose their native buttons as JSX components. Use the components in any Kumi layout. Each group also provides a `Root` that accepts the same layout props as a `div`. Import individual buttons such as `GameMenuShop`, `MicroMenuCharacter`, or `BagsBackpack` when you only need one.

Return a `<button>` from the view to supply the layout and artwork. The native button retains its click, drag, tooltip, and client-controlled availability. CSS `:hover`, `:active`, `:disabled`, and `:checked` follow the native button. A button without a `view` uses its native size and artwork. Pass `placement="native"` to fit the artwork to a button already positioned by the client. A component with no available native button stays hidden. To compose another native button, pass a `source` to `NativeButton` with methods to read and, where needed, observe the client control.

During a combat reload, `MicroMenu` and `BagsBar` check each rail independently. If the host or any visible button is protected, placement waits for combat to end. Custom layouts still wait for combat to end.

`visitGameMenuButtons(frame, visit)` reads the active Blizzard button pool on the Game Menu. `observeGameMenuLayout(frame, scope, refresh)` invalidates borrowed styling after native setup, layout and gamepad focus changes. `createGameMenuButtonPaint(scope, refresh)` skins the normal, pressed and disabled three-slice faces through a reversible `NativeWindowSkin`. `readGameMenuButtonHeight(frame)` and `readGameMenuFooterClearance(frame)` give a separate shortcut the stock height and room for the visible gamepad legend. `closeGameMenu(frame)` runs Blizzard's Return to Game handler when the menu is writable and reports whether the visible menu closed. The fallback for clients without that handler uses panel dismissal outside combat only.

When a modifier changes the annotation, call `refreshBagItemTooltip()` from the scoped modifier listener. The client rebuilds the visible bag tooltip and reruns the providers. The call skips hidden, forbidden, processing and non-bag tooltips. Check the returned Result before using its boolean.

Use `observeItemTooltipRows(scope, frame, prepare)` for a native tooltip skin. Blizzard has populated this frame's item lines, including any Kumi price rows, when `prepare` runs. Apply fonts to newly allocated labels here so the first measurement uses the right font. Let the client call `Show`. The observer checks writability, releases the frame on disposal, and returns `ok(false)` when the client has no item processor. Keep the usual resize hook for other tooltip types.

`observeBagItemTooltip(scope, lines)` appends local inventory details to writable item tooltips, including during combat. The provider receives `(itemId, stackCount?)`. The count is for the hovered bag slot and is omitted for links, hidden values or a slot that now holds another item. It skips inaccessible item IDs and protected tooltips during lockdown.

`readStockButtonRail("micro" | "bags")` snapshots the stock host, direction and visible controls for a custom rail. During Blizzard Edit Mode it returns no rail so the caller can release its geometry. Use `observeStockButtonRail` to refresh on Blizzard layout and state writes and when Edit Mode opens or closes. `fitStockBagRailArt` sizes the existing bag icon and faces through a geometry lease. `isStockRailButtonSelected` reads the stock pushed state for the micro menu. Call `relayoutStockButtonRail` after restoring the native geometry, with your own observer suspended.

To select one sprite in `NativeWindowSkin.iconButton`, pass `glyph.texCoords` as normalized left, right, top and bottom bounds. For example, `[0.25, 0.5, 0, 0.25]` selects the second column of the first row in a 4 × 4 atlas. Kumi accounts for padding in the imported PNG.

`visitNativeScrollRows(frame, visit)` visits realized visible ScrollBox rows. Pass `true` as the third argument to check completeness. A false result means the view or one of its rows could not be inspected. `visitNativePageRows(frame, visit)` also visits the headers on the current page of a PagedContentFrame. Pair them with `observeNativeScrollRows` and `observeNativePageRows` to queue a scoped decoration refresh after the client initializes new rows or changes pages. `paintNativeMinimalScrollbar(frame, skin, track, thumb)` tints the named track, thumb and stepper art. `skin.tint(texture, rgb)` keeps native vertex alpha and restores RGB if it still owns the color.

`paintNativeTabSystem(frame, skin, styles)` styles realized modern TabSystem buttons using native selection. `paintNativePanelTabs(frame, names, skin, styles)` supports named legacy panel tabs. Pair them with `observeNativeTabSystem` or `observeNativePanelTabs` to refresh on selection changes. `paintNativeSideTabs(strip, skin, styles)` tints the existing background and highlight textures in a stock side-tab strip. Use `centerLabelVertically: true` to clear the vertical offset of a label anchored center-to-center on its tab. The skin restores its original position when released.

`observeNativeMenuFrames(scope, shown, hidden)` follows the visible menu proxies through Blizzard's event registry. Queue decoration after these notifications and release it when the proxy is hidden. `visitNativeMenuBackdrops(frame, visit)` visits the stock backdrop atlases attached to a proxy. `observeNativeKeyring(scope, refresh)` follows native keyring open and close commands, and `readNativeKeyring()` returns the currently visible keyring without moving it.

`visitNativeChatBubbles(visit)`, `visitNativeLootToasts(visit)` and `visitNativeHudWidgetBars(visit)` provide access to visible native instances. Call them on lifecycle events and scope paint to the active frame. `observeNativeLootToasts(scope, refresh)` reports native toast layout changes. `attachStockBagBar(scope, fill, border, alpha?)` accepts optional background and border opacity.

The skin tracks which values it changed and restores them while they still match its paint. `restore()` yields `ok(false)` if protected writes, unreadable properties or a rejected native write still need attention. Retry when the client makes the region accessible or the data readable again. Disposing the scope requests the same restore and will retry on the shared end-of-combat signal when needed.

Use `createFrameTicker(frame, scope, tick)` when an owned frame needs the client's elapsed time on every visible frame. Set it active only during the effect. It releases its script on scope disposal and refuses to replace a different frame script.

Use `readPopoverPlacement(trigger, { contentHeight, contentWidth, borderHeight, gap, screenMargin })` to size a popup with a preferred width that defaults to its trigger and flip it within the screen and its nearest scroll viewport. The returned anchor is relative to the trigger. `readScrollViewportSpace` gives the available vertical space in the control's units. `watchScrollRange` tracks content fit, releases the wheel when it fits, and clamps a stale offset after a resize. Its optional reactive callback can also disable wheel input.

## Native input and tooltip composition

`skin.editBox(field, { normal, focused?, text, hint, replaceRim? })` composes the skin's panel, text and fade operations. It paints the focused surface when appropriate, styles optional `Instructions` and fades `Left`, `Mid`, `Middle`, `Right` plus optional `NineSlice` art. Palette and focus-observation policy remain with the caller. It preserves edit box scripts and text insets. `ok(false)` means paint could not be completed now; retry through the owner's existing protected refresh. Partial paint is tracked by the same skin and restored by `restore()` / scope disposal.

`createNativeTooltipPort()` is opt-in. Assign its result to `theme.elementEvents.tooltip` or supply another `ElementTooltipPort`. It supports text, lines, items and spells. For items the port tries `link` first. Supplying `itemLevel` enables `SetItemKey` with optional `itemSuffix` and `requiredLevel`. The item ID is the fallback when the client cannot display the variant. Pass `{ title, body }` with reactive CSS color refs to style the first line and the remaining lines of text. Individual lines can supply their own `color`. Items and spells keep their native colors. Per-line presentation classes remain a custom-port concern. Content getters are reactive. `delaySeconds` defers opening and cancellation releases both the timer and the watcher. `position: "CURSOR"` follows the cursor. An `Anchor` attaches at the requested edge with `x`/`y` offsets. The default is the native right anchor. Cleanup hides GameTooltip only while it is still owned by that element.

### Frame pools

Register one entry per stable visual. Mounted, idle entries form a FIFO queue by default. Pass `"recent"` as the second argument to reuse the last released visual first. The nameplate driver uses this policy to retain initialized aura groups. Both policies append newly mounted entries in registration order. A hidden or inaccessible carrier can be held back with `setReady(id, false)` while a release is pending. Re-enable it only after the native operation succeeds. Querying the next slot, acquiring and releasing use constant-time queue operations.

The pool keeps records and does not create, hide or reparent native frames. Reset presentation and return native frames before releasing their records. Clearing the pool invalidates earlier generations. The nameplate driver passes its lifetime as the second argument of `createSlot`. Pass the slot as the last argument to `bind` and `bindSurface` so delayed unmounts cannot clear a replacement.

Use `useFrameJob(prepareOne, { warmup: true, lane: "idle" })` for incremental preparation that can run during login or UI reload. Schedule the job once and return `true` while more steps remain. Each step must be safe to run on its own. Visible work takes priority and the scheduler checks the shared 500 ms deadline between steps. Combat skips the startup shortcut. Once normal gameplay resumes the job follows its usual lane and combat policy.

In a nested HUD view, `watch(read, paint, { label: "Portrait" })` and `watchEffect(sync, "Aura list")` expose subscriber timings in development traces. Use static labels. These measurements are part of the parent reactive flush and overlap its duration.

### Pooled health labels

`useHealthText` binds an existing text region to a pooled owner and reuses the health bar reading. Pass `token`, `mode`, `health`, `maxHealth` and optionally `revision` for same-token replacements. Attach the returned ref to a single text region. Percent mode uses the native percent formatter. Hidden and unassigned labels drop their meter dependencies.

### Form controls

`Slider.Root` edits a draft until pointer release, or forwards changes immediately with `live`. Supply `art={{thumbSize, render}}` for independent track, fill and thumb nodes. `Checkbox.Root` and `Switch.Root` take a controlled `checked` ref and `onChange`. Use `Checkbox.Indicator`, `Switch.Thumb` or custom children. `useRadioGroup(value, change)` gives each `RadioGroup.Item` an `item={group.item(id)}` binding that also works with a custom button. `useCheckbox` exposes the controlled toggle for custom buttons.

### Select, menu, popover and tooltip

`usePopover` provides a stable anchor ref, optional opening guard, automatic dismissal on disable and explicit show, toggle and close operations. Connect `Popover.Trigger` and `Popover.Content` with the same state or pass `bind`, `toggle` and `open` to custom buttons. Use `useSelect` with `Select.Item`, `useDropdownMenu` with `DropdownMenu.Item`, and `Tooltip.Trigger` with a click-through `Tooltip.Content`. The trigger is inside the dismissal boundary by default.

### Scrolling and carousels

`useKeyedRows(rows, key)` keeps the list stable while key order is unchanged. Read updated values with `read(id)` from the row binding.

`useRollingRows` accepts the same options as `useVirtualList` and recycles physical slots as rows leave the overscan window. Position each row with `top(slot)` and bind its data with `at(slot)`.

`useVirtualList` exposes a bounded set of stable row slots for fixed-height content. Bind `height`, `spacer`, `onScroll` and `at(slot)` to `VirtualList.Viewport`, `Content`, `Spacer` and your own rows. `useScrollArea` measures an existing slot and content. `useCarousel` separates browsing from selection and supports either axis through your layout. Attach `bind` to `Carousel.Root` for the wheel or call `move` directly.

### Tabs and dialogs

`useTabs` pairs each trigger with a controlled panel and skips repeated selections. `useCollapsible` controls independent sections and `useAccordion` controls a single selection. Pass `useDialog(open, onClose)` to `Dialog.Root` and `Dialog.Close`. Supply `shown` while animating the exit. Escape requires a close handler and outside clicks require opt-in.

### Movement and resizing

`useMove`, `useDragDrop` and `useResize` separate a preview from the final write. Supply a projection of the total pointer delta relative to the initial position. Bind `move`, `drop` and `cancel` to a custom button or use `Draggable.Handle` or `Resizable.Handle`. Call `interrupt` when the backing profile or list changes. The bottom-right grip uses `constrainDimension` with inclusive bounds.

### Reactive meter readings

`createMeterSource` separates availability, amount, range and tint without replacing the reading on a value change. `reading.value` stays live until `clear`. Read the fields inside a binding or an effect. Call `set` for initial and range updates and `setValue` for frequent samples. Pass wrapped native values through unchanged.

## Attaching to a recycled native host

Call `const attach = useAttachedView(render, options)` from `@kumi/wow` during setup. When a Blizzard window appears, call `attach(parent)` and check its result before positioning the returned frame. Reopening the same parent reuses the attachment. A different parent releases the old view first. Closing the owner also releases the attachment.

For existing native hosts, `createTextureLayer` creates a region once, `tintTexture` repaints it and `setMaskPath` uses transparent black outside the mask. `readTextureMask` reads an existing native mask by index. `matchesNativeAnchor` checks a single anchor without allocating a snapshot and returns false for restricted coordinates.

For secure adapters, `createSecureClickProxy(parent, name)` creates a handler and named click target. `createUnitMenuFallback(owner, name)` installs a permanent right-click fallback on an owned unit button while preserving explicit click bindings. Allocate once per owner, outside combat. Both functions require a unique frame name and return a result that must be checked before use.

The optional `inboxIndex` on a seller invoice refers to its current position in this specific read. After mail is collected the indices can change. Keep the index for a pending action only and reconcile the invoice amounts after the server reply.

### Namespaced post-hooks and exact buyouts

`hookSecureNamespace(api.C_AuctionHouse, "SendSearchQuery", onSearch)` listens after a namespaced function call. Install it inside an active scope. The callback receives the original arguments without a receiver. It returns a cancellation handle in a Result. Disposal unsubscribes the listener without overwriting the native function. Check availability first and treat event arguments as potentially restricted values.

Item search groups individual auctions at the same price. In `readAuctionBuyouts` and `readAuctionPricePreview`, `quantity` is the available stock and `price` is the buyout for one item. For example, 283 items at 1,400 copper each yield `quantity: 283` and `price: 1400`. The complete row gives an `auctionID` and the exact `amount` of 1,400 copper to buy one. Only a commodity order accepts a quantity.

A row is `identified` only with readable ownership and matching variant data. Check a fresh result and the exact total before offering a player action. The reader sends no requests and performs no purchases.

### Forever talent groups

With older Retail exports, `api.C_SpecializationInfo.GetCombatConfigIDForSpecGroup`, `api.C_Traits.GetGroupDisplayInfoByTreeID` and `api.C_Traits.GetGroupCurrencyInfo` are optional. Match currency entries by `traitNodeGroupID` and order the displayed groups by `orderIndex`.

For unit tooltips, use `api.GameTooltip_SetDefaultAnchor` with the hovered frame and call `api.GameTooltip.SetUnit` with its current unit token. Check `GetOwner()` before hiding the tooltip.
