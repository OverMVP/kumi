# Working on this addon

This addon is written with Kumi: TypeScript and TSX compiled to Lua 5.1 for World of Warcraft. Follow these rules; `npm run check` enforces most of them.

## Structure

- `src/app`: startup (`main.ts`), the root module (`app.module.ts`), the theme, the window layout and the window's pages in `routes/`. Pages are thin and render widgets.
- `src/modules/<feature>`: one folder per feature.
  - `<feature>.module.ts`: the `@Module` manifest and the feature's public API. Other features import only this file.
  - `api/`: one small function per WoW call, plain values in and out. The only place that uses `api`, `readableApi` or game globals.
  - `services/`: `@Injectable` classes with the logic. They call `api/`.
  - `model/`: use a hook to capture a service during module UI setup. Use a registered store for shared state. Call `inject` during setup and use the captured service in handlers.
  - `ui/`: components. `widgets/`: screens built from components (HUD views, page contents).
- `src/shared`: reusable code that knows nothing about the addon's features: `ui/` controls, `styles/` tokens, `lib/` helpers, `api/` art and fonts.

Dependencies go one way: `ui/widgets → model → services → api → @kumi/wow`.

## Code

- Use `formatCount` from `@kumi/utils` for integer counters. Keep translated nouns in the addon and reuse the word forms across updates.
- Follow the [Lua performance rules](config/eslint/README.md). Mark frequent helpers with `/** @hot */` for allocation warnings. Reserve `/** @noalloc */` for functions that must pass local allocation checks. Keep necessary snapshots independent and callbacks stable.
- Create recurring frame jobs once per scope. Use immutable bag deltas, scoped hooks and independent skin passes. Keep manual per-character archive writes on a separate storage key from store persistence.

- Components are PascalCase functions with one typed, read-only props object and an optional `ref` forwarded with `nodeRef`. Pass changing data as bindings (refs, computed values, `storeToRefs` fields); do not read `.value` once at setup.
- Cut a frame job that can run for several milliseconds into tasks with `createFramePass`, so it yields to the frame budget.
- Lists in JSX: `{items.value.map(item => <Row key={item.id} ... />)}` over a ref, so the list updates.
- Use named `computed` values for projections and `watch` for actions on change. Set up subscriptions in a component, a store or an owned render callback. Reuse existing bindings in deferred jobs.
- A ref compares by identity, so a source that rebuilds an array or a record on every change notifies its readers each time, and a keyed row whose root holds a `ref` or `nodeRef` mounts again. Give such a source a content comparison: `deepRef`, `structuralEquals`, or `computed(read, { equals })` from `@kumi/state` and `@kumi/wow`. Pass a ref or computed directly to binding props. Keep native frames and regions in `ref` or `shallowRef`. Read no ref while a component is set up inside a keyed `.map`: tell a ref from other values with `isRef`, not `"value" in x`.
- Stores: `ref` for state, `readonly(ref)` for state only actions change, `computed` for derived state, functions for actions. Save fields with `persist: { pick: [...] }`. Change several saved fields with `batch`. Calls to the same store factory share an instance in the addon.
- A store used by several features lives in the feature that owns its data. Other features import that feature's module.
- Import adjacent styles directly, for example `./Loot.module.css`. Define shared CSS variables in `src/shared/styles/tokens.css` and reference them with `var(--…)`.
- Compose focused JSX components and use their CSS modules for flow, alignment, spacing, and visual sizing. Use CSS variables for settings-driven dimensions and CSS insets for overlays within an owned container. Use `-kumi-anchor: top-right -8px 6px` for a parent-relative point. CSS Y grows downwards. Bind configurable points and offsets through CSS variables. Use `anchor` for native frame relationships, secure input geometry, and placement driven by the client.
- Use `Result` for fallible operations and forward a failed one with `scope.report(result)`. Avoid `throw`.
- WoW events: `useEvent` in stores and components, `@OnEvent` in services. Timers: `useNow`. Combat: `useCombat`. Slash commands: `useSlashCommand`.
- Kumi's compiler: no regular expressions, no circular imports, destructure WoW multiple results in one statement, and write explicit conditions (`count > 0`), because `0` and `""` are true in Lua.

## Checks

Run `npm run format` for Prettier formatting of TS/TSX, CSS/SCSS, JSON and tooling. `npm run format:check` checks without writing, and `npm run check` includes that gate alongside types and semantic ESLint rules. Generated files and design/docs follow `.prettierignore`. Keep the formatter version pinned and the shared four-space, 120-column, double-quote, LF configuration. Run `npm run build -- --target forever` when a build is requested. Kumi reports failures with their source location when available.

## Skills

Step-by-step guides for common tasks are in `.agents/skills/`: a new feature, a store, UI, a plugin, a WoW call, and fixing a failed build. `kumi-review` is a strict review of a change before it merges: run `/kumi-review`, or `/kumi-review session` for a dedicated reviewer. It reports a finding only with a realistic trigger: it tries to refute each candidate first and drops failures that only generated, property-test style inputs reach. `kumi init` links `.claude/skills` to the same folder for Claude Code; the link stays out of git. In a fresh clone, recreate it with `New-Item -ItemType Junction -Path .claude\skills -Target .agents\skills` (PowerShell) or `ln -s ../.agents/skills .claude/skills`.
