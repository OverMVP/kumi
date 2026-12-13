---
name: kumi-sdk-wow-adapter
description: Add or change a WoW-facing API in the Kumi SDK - a readable operation, a hook, a store or helper in wow/, exported from @kumi/wow. Use when the SDK lacks a game capability an addon needs.
---

# Add a WoW capability

## Repeated native work

- Prefer shared scoped hooks and stable protected call targets for frequent updates. Test disposal during dispatch and rebinding the same native frame. Stop a cast clock for reuse and dispose a manually owned clock on release.
- For bags, retain one immutable snapshot per container. Check slot identity, unavailable data, locks and quest changes. Read cooldowns independently. Preserve raw SavedVariables keys using Lua pairs and test sparse numeric keys beside string metadata.
- For window skins, separate appearance, content and layout. Revalidate live geometry before skipping placement. Test a moved native anchor and a combat-deferred reflow. Use the same color parser for CSS and utility colors.
- See `docs/runtime-performance.md` for contracts and `npm run test:performance` for regressions.

## Implementation

1. Decide the layer. Code that calls the game, reads secret values or writes protected frames goes in `wow/`. Portable logic goes in `src/`, `state/` or `router/`.
2. Check the client API in `build/types/wow-api.d.ts`. Optional functions (`api.C_X?.F`) may be missing on some clients; guard them.
3. Read results through `reveal` and return plain values. A result that can be secret returns `undefined` when hidden. Keep `0` and `false`.
   Before writing to a Blizzard frame, check `canWriteRegion(frame)`, or `isUnprotectedRegion(frame)` when only protection matters. Do not repeat the combat and protection checks by hand.
4. Bind lifetimes to a scope: hooks use `currentScope()` and clean up in `onDispose`. Stores use `defineStore` with an `kumi/...` ID.
5. Export it from `wow/index.ts` with a short documentation comment.
6. Write it in the compiler's subset. Iterate owned collections; cast metadata arrays to `OwnedReadonlyArray`; no RegExp; no circular imports (`start-addon.ts` must not be imported by modules it imports).
7. Add a Lua fixture under `tests/lua` with mocks for the game calls (kumi-sdk-test skill).
8. Document it in `docs/` and use it in the starter if it replaces hand-written code there.

Keep per-element and per-update costs low: bind values with `bindValue` (it registers through `scope.bindEffect` and keeps its state in a tuple), avoid closures and tables created on every update, and do not copy a scope with object spread (`scopeWith`). Check memory with `tests/lua/reactive-bench.ts` when the adapter runs per region.
