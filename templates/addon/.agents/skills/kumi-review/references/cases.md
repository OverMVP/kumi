# Cases

These examples come from SDK and addon reviews. Check that the same conditions exist in the code under review before reporting a finding.

| ID | Area | What happened | Rule now | Check |
| --- | --- | --- | --- | --- |
| C-01 | Styles | The chat HUD and its CSS held about twenty inline hex colors. | Themeable colors come from the project's theme tokens. | H1 |
| C-02 | Reactivity | Every settings change, including each key typed in the chat filter, laid Blizzard's chat frames out again. | Watch only the slice of settings the native layout uses, with an `equals` comparator. | G3 |
| C-03 | Stores | A projection still checked `.value.ok` after the switch to plain computed reads. | Read `.value` for a formula, `.result` for a checked read. Use `computedResult` for a getter returning a `Result`. | G2 |
| C-04 | Compiler | One factory with many nested helpers captured 62 upvalues. `kumi check` was green and the build failed with "captures more than 60 upvalues". | Run the build in every review. Split factories into module-level functions or files. | F4, A1, I2 |
| C-05 | Hooks | Edit box focus hooks were installed without a scope. | `hookScript(frame, script, handler, scope)`, once per frame, with a watched set. | D6 |
| C-06 | Lua arrays | A tab caption list could hold `undefined`, which is a hole in a Lua array. | Use `false` for an empty slot. | F2 |
| C-07 | Native placement | When a frame's anchors were secret, geometry saving fell back to a default anchor. The frame moved and could not be restored. | Take over only frames whose anchors `captureNativeAnchors` can read. | D8, E2 |
| C-08 | Blizzard globals | `ChatFrameUtil` was looked up in four files, each with its own legacy fallback. | One adapter file per feature for Blizzard globals, with source references. | B2 |
| C-09 | Combat | Showing Blizzard's chat tool buttons again wrote to protected buttons without a combat check. | Restore paths use `canWriteRegion` too. Keep the entry and retry after combat. | D2 |
| C-10 | SDK boundary | Two features had their own copy of a rounded window surface. The copy changed the alpha of the SDK pixel panel's textures by walking `GetRegions` and draw layers. | Add an SDK option (`borderOpacity`) and share one component (`PixelWindowSurface`). | B2, H2 |
| C-11 | Layers | The api layer computed the tab view model (accent and whisper colors) and the private message alert state. | `api/` reports native facts. Services and stores decide the presentation. | C1 |
| C-12 | State | The hovered tab lived in the feature's global store. | UI-local state stays in the component. | C3 |
| C-13 | Constants and saved data | The default size 456×194 appeared three times and the SavedVariables table name three times. Profile reads patched old saves with `?? 0`. | One constant per value. Normalize saved settings once when reading. | C4, D9 |
| C-14 | Taint | Sending chat from the addon. | The addon forwards only readable text, outside chat lockdown and `addonChatRestrictionsForced`. Slash commands and restricted messages go through Blizzard's own Enter handling in the focused input. | D3 |
| C-15 | Optional API | `api.GetCVarBool` did not type-check because the function lives in `C_CVar`. | Use the current namespace (`api.C_CVar?.GetCVarBool`), guarded. | D7 |
| C-16 | Restore | Chat colors and borrowed windows. | Save each original color per character before the first change, so a reload or crash still restores it. Release windows that left the dock without moving them. | E5, E6 |
| C-17 | SDK boundary | 29 hand-written lockdown checks in 23 files used `=== false`, `!== false` and `=== true`, so an unreadable state counted as locked in some places and free in others. | `isCombatLocked()` and `canWriteRegion()`. ESLint now reports `InCombatLockdown` and `IsProtected`. | B1, B2 |
| C-18 | Compiler and TypeScript | An inner function had the same name as an imported helper and shadowed it. | Give inner functions distinct names. | F6 |
| C-19 | Takeover | The stock action bar stayed shown at zero alpha, and its buttons still showed tooltips and cast on click. | Turn the mouse off on hidden frames and their buttons while replaced, and restore it with the frame. | E1 |
| C-20 | Events | Registering secure-only events. The client can raise an addon-forbidden action even when Lua catches the error. | The SDK preflights secure-only events. Keep `UNIT_PING_PIN_*` for secure UI. | D5 |
| C-21 | Restore | A failed action bar restore lost its snapshot. | A failed restore keeps its snapshot for the next attempt. | E3 |
| C-22 | Takeover | `ExtraActionBarFrame` has no parent until its container shows it, so reparenting it at takeover failed. | Silence the frame instead: zero alpha, mouse off, an answer to every `Show`, and a full restore. | E4 |
| C-23 | Lifetimes | Cooldown Manager HUD and search resources outlived their owner. | Bind resources to the owner's scope. | G4 |
| C-24 | Stores | Cooldown Manager editor writes could land in another profile. | A write keeps the profile it started with. | G7 |
| C-25 | Reactivity | HUD widget registration fed back into itself. | A watcher must not write the state it reads, directly or through a registry. | G7 |
| C-26 | Text | A settings description read "Blizzard?s". A Russian paragraph in a README was committed as question marks by a write that lost the encoding. | Check spelling and encoding in strings and docs. | H5 |
| C-27 | Review | A review stated that the SDK `hookScript` accepted edit box focus scripts. It did not, and the SDK needed an overload. | Read the helper's source before stating what it can do. | I1 |
| C-28 | Events | Blizzard registrations restricted by the client must not be removed in bulk. | Leave restricted registrations in place and remove the captured ones one at a time. | D5, E4 |
| C-29 | SDK protection | A layout ancestor's protection was treated as the write target. (SDK 68323b5) | Check the protection of the frame being written, not of its ancestors. | D2 |
| C-30 | SDK boundary | Cooldown secret checks lived outside the SDK. (SDK 6ef44f2) Protected action bar geometry moved into the SDK. (SDK 9159e1d) | Secret handling and protected geometry belong in `wow/`. | B2 |
| C-31 | Compiler | Global `Boolean()` calls do not behave as in JavaScript in Lua. (SDK 1e3b584) | The builder rejects them. Write explicit comparisons. | F1, F3 |
| C-32 | Events | Specialization refreshes registered native events outside the module scope. | Queue the work in the module scope, so the native dispatcher can register the events. | D5 |
| C-33 | Nameplates | Reparenting into a restricted nameplate. (SDK 672da8d) | Guard reparenting and keep the stock layer until attachment and paint both succeed. | D4 |
| C-34 | Nameplates, deferred views | A burst of attachments exhausted both first-paint checks before the budgeted HUD flush applied `slot.shown`. Healthy plates were released and stayed stock until they left and re-entered the viewport. (SDK `604cf70`, `d36fcfc`) | Treat a bound surface with readable `IsShown() == false` as waiting for the view. Keep the stock layer visible until the replacement confirms visibility. Start the paint checks after the view shows the surface, and use the scheduler clock to bound the view wait when available. Test a delayed view, a hidden carrier, and expiry separately. | E4, G1 |
| C-35 | Review | A report assumed a state that the caller already guarded against. | Trace the input to its producer. Check guards and client behavior before reporting a defect. Keep rare failures with serious consequences. | I4, I5 |
| C-36 | Lists, mounting | The Damage Meter window sat in a keyed `.map`. Its `Select` header tested its `items` with `"value" in props.items`, which Lua runs as an index that calls the ref's getter, so building the panel subscribed the whole map to the list of combat segments. Every change of that list, a new fight at combat entry or a reset, ran the map again, and a row whose root holds a `nodeRef` mounts again: the whole window and its rows were created again in one 34–68 ms job. A trace showed it as `panel mounted` marks. A first fix that compared the map's source by content was not enough. An `Array.isArray` test, tried next, answers true for a ref in Lua. | Read no ref while a component is set up inside a keyed `.map`. Tell a ref from other values with `isRef`. Keep the map's source stable with `deepRef`, `structuralEquals` or `computed(read, { equals })`. Keep native objects in `ref` or `shallowRef`. | G8 |

Add a row for every new failure shape a review finds, with the project and commit when there is one.
