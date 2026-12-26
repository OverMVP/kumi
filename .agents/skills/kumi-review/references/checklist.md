# Review checklist

Each check has an ID for the report. "Case" points to [cases.md](cases.md). A check marked **lint** is enforced by the Kumi ESLint preset. Run the linter and report its errors as a red gate instead of finding them by hand.

## A. Gates and process

- **A1 Gates.** `check`, `build` and tests ran and are green, with numbers. An addon `check` does not compile Lua; only `build` does. (Case C-04)
- **A2 Git.** Follow the project's contribution rules. Keep generated builds, installed dependencies, credentials and game files out of the diff.
- **A3 Tests.** Changed behavior has a fixture: `tests/lua` in the SDK, Lua mocks in an addon. The runner actually picks the fixture up. No test is weakened or removed without saying so.
- **A4 Docs.**
  - SDK: a new mechanic is documented in `docs/`, and `CHANGELOG.md` has an `Unreleased` entry.
  - Addon: feature docs are updated. `AGENTS.md` and the skill guides change when the way contributors build changes.
- **A5 Cross-repo order.** An addon change that needs unreleased SDK API names the SDK branch. The SDK merges and releases first.

## B. SDK boundary

**B1 (lint)** The preset already enforces:
- WoW access imports (`api`, `readableApi`, `reveal`, `rawField`, `isSecret`, `savedVariablesStorage`, `createFrame`) only in `api/`;
- no game globals outside the SDK;
- no `CreateFrame`, `CreateTexture`, `SetTexture`, `SetAttribute`, `SetVertexColor`, `SetPoint`, `SetScript`, `SetAllPoints`, `HookScript`, `IsProtected`, `InCombatLockdown`, `hooksecurefunc` or `issecretvalue` in any layer, `api/` included;
- no `rawField` lookups of those globals.

**B2** Lint cannot see the following. Read for them:

- **Re-implemented SDK logic** in the project, in its own words. Check [the SDK map](sdk-map.md) for:
  - combat or protection checks;
  - secret probing;
  - anchor capture and restore loops;
  - pixel math;
  - size watchers;
  - tickers, event frames, SavedVariables tables, cvars, class colors, number formats, cooldown math.
  
  Hand-written copies drift apart: 29 lockdown checks used three different comparisons. (Case C-17)
- **Reaching into SDK-owned regions.** `GetRegions` or `GetChildren` on a frame the SDK created, to retint, hide or move its textures. Ask for an SDK option instead. (Case C-10)
- **Local WoW types.** Local declarations of functions that the generated declarations or `@kumi/wow` already type. Missing reusable signatures go to the SDK's `wow/native.ts`.
- **Blizzard script globals** (`FCF_*`, `ChatFrame_*`, `*_OnClick`, `ChatFrameUtil`). Each one:
  - gets one adapter in the feature's `api/`, with the Blizzard source file named in a comment;
  - checks that the global exists before calling it;
  - falls back to the legacy name when Blizzard moved it.
  
  The same global looked up in several files is a finding. (Case C-08)
- **Helpers worth sharing.** A helper that two features use, or that a fresh project would also need, is an SDK candidate. Report it under "Moves to the SDK" with a proposed signature.
- **The project's own shared helpers**, such as `src/shared/api`. Prefer them over a new local copy.
- **In SDK reviews:**
  - Portable code stays out of `wow/`. WoW calls, secret values and protected writes stay in `wow/`.
  - A new public API is focused, exported from the index with a doc comment, documented, tested and in the changelog.
  - The starter uses public APIs only.

## C. Layers and modules (addon)

- **C1 Layers.**
  - `api` → `services` → `model` → `ui`. ESLint checks the imports.
  - `api/` takes and returns plain values. Skip adapters that only forward a public SDK operation. Keep native access, secret handling and restoration in adapters. Services decide eligibility (including combat policy) and return typed failures. Presentation hooks localize messages. Check that failed reads cannot silently substitute a default before a write. (Case C-11)
- **C2 Module APIs.** Other features are used through `<feature>.module.ts` only.
- **C3 State placement.** UI-local state stays in the component: hover, focus, an open menu. (Case C-12)
- **C4 One source.** Each constant, default size and SavedVariables name lives in one place. (Case C-13)
- **C5 Shared code.** `shared/` does not import features or `app/`.

- **C6 Placement.** Scan each affected module for useX functions and arrow declarations outside hooks/ (including stores and JSX). Keep defineStore factories in stores. Check type files and types/ for runtime code. Put shared paths, limits, presets and palettes in <module>.constants.ts or an independent domain constants file. Keep private implementation details local.
- **C7 Names.** Check boolean variables and reactive hook results for predicate names such as isEmpty, hasTarget and canEdit. Preserve serialized keys and external contracts.
- **C8 Reuse.** Look for repeated calculations and formatting in JSX and bindings. Check SDK utilities first, then shared/lib and feature lib/. Compare rounding, bounds, zero totals and units before merging helpers.

- **C9 Manifests and dependencies.** Check nested domain folders using the same layer rules. Keep module declarations and public re-exports in manifests. Move store bodies to model/ and feature startup and restore code to lifecycle/. Check that shared services have a single owning provider and importing consumers use DI. Distinguish service exports from TypeScript re-exports of stores.

## D. WoW API correctness

- **D1 Secret values.**
  - Every read that can be secret goes through `reveal`, `readableApi` or `isSecret`. The generated declarations mark them "Can return secret values".
  - Never compare, compute with, concatenate, measure with `#`, use as a table key or test for truth a value that can be secret.
  - Pass opaque values to native sinks through SDK wrappers such as `statusBarValue` and `nativeRef`.
- **D2 Combat lockdown.**
  - Every write to a frame that can be protected uses `canWriteRegion`, or is deferred to `PLAYER_REGEN_ENABLED` and checked again when it runs. This covers borrowed Blizzard frames, secure templates and their anchors and parents.
  - Restore paths need the same guard. (Case C-09)
  - Treat an unreadable lockdown as locked.
- **D3 Taint.**
  - Addon code does not call Blizzard handlers or legacy update functions that expect Blizzard's own execution or a hardware event, and does not forward events to Blizzard handlers.
  - Sending chat respects `C_ChatInfo.InChatMessagingLockdown` and the `addonChatRestrictionsForced` cvar. Slash commands go through Blizzard's own Enter handling. (Case C-14)
  - Writing fields of Blizzard tables or frames needs a restore path.
- **D4 Restricted calls.** The declarations mark some functions "Restricted by the WoW client". Call them only on addon-owned frames or outside combat, and check what the target is.
- **D5 Events.**
  - Subscriptions are scoped: `useEvent`, `@OnEvent`, or `createEvents` with a scope.
  - Secure-only events are never registered. A forbidden registration can fire even when Lua catches the error. (Case C-20)
  - Restore keeps unit filters. Registrations the client restricts stay in place.
  - `UnregisterAllEvents` only on an audited build with a complete snapshot.
  - Payloads can be secret.
- **D6 Hooks.**
  - `HookScript` and `hooksecurefunc` cannot be removed. Use the SDK helpers with the owning scope.
  - One hook per frame: keep a watched set. A hook added on every layout pass is a leak. (Case C-05)
- **D7 Optional APIs.**
  - Guard functions a client may lack (`api.C_X?.F`).
  - Use the current namespace with a legacy fallback. For example, `GetCVarBool` is `C_CVar.GetCVarBool`. (Case C-15)
- **D8 Multiple results and anchors.**
  - Destructure multiple results in one statement.
  - `GetPoint` can return secrets. When `captureNativeAnchors` returns `undefined`, leave the frame alone instead of using a fallback anchor. (Case C-07)
- **D9 Saved data.**
  - Per-character and account data go to the right table, named once.
  - Writes return a `Result`, and a failure is handled.
  - Settings saved by older releases are normalized on read. (Case C-13)

## E. Takeover and restore

- **E1 Capture what you change.** Capture every property you change and restore each one: anchors, size, font, clamp insets, frame level, mouse state, alpha, visibility, parent and scripts. (Case C-19)
- **E2 Skip what you cannot capture.** Do not take over a frame whose state you cannot read. (Case C-07)
- **E3 Restore paths.**
  - Restore runs on disable, on dispose, on logout and after a partial failure.
  - It is idempotent and waits for combat to end.
  - It keeps the takeover's order where it matters.
  - A failed restore keeps its snapshot. (Case C-21)
- **E4 Replacements.** `replaces` adapters:
  - `disable` hides the frame and unregisters its readable events;
  - `restore` brings back visibility and subscriptions, unit filters included;
  - shared Blizzard drivers stay registered;
  - a frame whose parent appears only at show time is silenced instead of reparented. (Case C-22)
- **E5 Frames that leave.** Frames that left the owner, such as undocked windows, are released without being moved. (Case C-16)
- **E6 Persisted native changes.** Save the original value before the first change, so that a reload or crash still restores it. (Case C-16)

## F. Kumi compiler and Lua 5.1

- **F1 Unsupported constructs.** No RegExp, circular imports, `throw` (use `Result`) or global `Boolean()` calls.
- **F2 Arrays.**
  - Loop over owned collections, and copy arrays that come from Lua tables.
  - Never put `undefined` in an array: it makes a Lua hole. Use `false` or a sentinel. (Case C-06)
- **F3 Conditions.** Write explicit conditions such as `count > 0` and `text !== ""`, because `0` and `""` are true in Lua.
- **F4 Limits.**
  - A function captures at most 60 upvalues, counting its nested closures, and has at most 200 locals.
  - Split large factories into module-level functions or files. (Case C-04)
- **F5 `this: void`.** Callbacks passed to native code or stored declare `this: void`.
- **F6 Shadowing.** An inner function must not shadow an import of the same name. (Case C-18)
- **F7 Use before definition.** A function declaration passed during setup before it is defined is wrapped in a lambda.

## G. Reactivity and lifetimes

- **G1 JSX.**
  - Pass existing refs to bindings. Name projections before JSX. Create `computed` and `watch` in setup or an owned render callback. Check deferred mounts for missing scopes.
  - Key rows by a stable ID.
  - `kumi check` reports `KUMI001`.
- **G2 Computed values in a store.** A `computed` exposes the plain value via `.value`. Keep expected failures in the return type of the operation. Read computed fields directly. Check that handlers preserve diagnostic errors and that recovery keeps observing dependencies. Store fields are unwrapped. (Case C-03)
- **G3 Comparisons.** Use `watch(..., { equals })` for structural values, so that unrelated changes do no heavy work. (Case C-02)
- **G4 Scopes.**
  - Every hook, timer, event and watcher belongs to a scope.
  - A ref callback disposes the previous attachment.
  - Nothing survives a remount. (Case C-23)
- **G5 Hot paths.** No tables or closures created on every update. Prefer maps and named functions to per-call closures.
  - Check direct vararg forwarding, recurring frame jobs, listener disposal and stable keyed rows. Trace one real event to a write. Distinguish intentional new snapshots from repeated copies on unchanged input.
  - Validate `@hot` and `@noalloc` findings against generated Lua. Local diagnostics cannot cover the body of a callee. Check bag locks and unavailable slots, sparse save keys, changed native anchors and deferred skin passes when relevant.
- **G6 Copying a scope.** Use `scopeWith(scope, overrides)`, never an object spread.
- **G7 Stores.**
  - Saved fields are listed in `persist.pick`.
  - Several saved writes go in one `batch`.
  - Profile-scoped writes keep the profile they started with. (Case C-24)
  - No feedback loop between a watcher and the state it writes. (Case C-25)
- **G8 List sources.**
  - A reactive keyed `.map` reads a source that keeps its previous array while the content is the same: `deepRef`, `structuralEquals`, `computed(read, { equals })`, or a primitive key derived first. A source rebuilt on every change runs the map again, and a row whose root holds a `ref` or `nodeRef` mounts again each time. (Case C-36)
  - A component built inside the map reads no ref while it is set up. `"value" in x`, `x.value !== undefined` and `Array.isArray(x)` are not safe tests on a ref: the first two run its getter and subscribe the whole map, and the last answers true for a ref in Lua. Use `isRef`. (Case C-36)

## H. UI, styles and text

- **H1 Colors.** Use the project's theme tokens for themeable colors. In the starter, see `src/shared/styles/tokens.css`. Check the token generator if the project uses one. (Case C-01)
- **H2 Shared components.** Use a shared component instead of a second copy. (Case C-10)
- **H3 Controls.** Player-facing text is in English. Feature code uses the shared controls (`Text`, `Button`, `Image`) and `div` for layout.
- **H4 Fallbacks.** CSS custom property fallbacks follow the project's convention.
- **H5 Text quality.** Check spelling and encoding in strings and docs. (Case C-26)

## I. The review itself

- **I1 Verify capabilities.** Open the source before stating what a helper can do. (Case C-27)
- **I2 Build, not only check.** A green `check` does not mean a green build. (Case C-04)
- **I3 Concurrent sessions.** Before reviewing uncommitted work, find out whether another agent is editing the same repository. When in doubt, review the committed state.
- **I4 No false positives.** Each finding survived a refutation pass: the guards in callers and callees, the types, the helper's own checks and the tests were read, and the report names the trigger and how often it happens. A claim that a build or a test settles was run. (Case C-35)
- **I5 Real use over generated inputs.** Drop a failure that only an input from a property-based test reaches: `NaN`, negative counts, values outside the documented range, arbitrary Unicode where the source is a fixed table or client data, event orders the client never sends. Keep a rare trigger with a severe result, such as old SavedVariables shapes, secret or `nil` client data, combat starting during a deferred write, or a reload in the middle of work. List the dropped candidates under "Dropped". (Case C-35)
