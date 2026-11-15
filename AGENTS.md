# Working on kumi

- Keep the core in `src/`. It owns TSX, state, scheduling, themes, and route matching. It has no game, DOM, or addon dependencies.
- Keep computed evaluation lazy. Report re-entry with the dependency chain and keep failed dependency reads eligible for invalidation. Keep unrelated jobs running when a job fails.
- Schedule reactive bindings and native jobs on the same frame budget. Use stable job keys and yield long operations at explicit boundaries.
- Bind layout and opacity at the region level. The host handles class styling. Compose transition opacity with the bound base opacity.
- Use `Result` for public operations that can fail. Keep exception syntax out of `src/` and `wow/`. Adapt native exceptions through `wow/protect.ts`.
- Put typed native calls and frame wrappers in `wow/`. The core stays platform independent. Share contracts with browser mocks through type imports.
- Import native frame, region, and animation types from `@kumi/wow`. Use `canAccessRegion` and `setFrameEventListening` when working with Blizzard-owned frame subscriptions. Keep template-specific properties in the addon.
- Keep the backdrop mixin methods on `BackdropFrame`. The literal `"BackdropTemplate"` overload preserves the original frame kind.
- Keep tooltip ownership and optional item ID methods in the native GameTooltip type. Preserve secret text in its `SetText` signature.
- Use the typed legacy group size and inventory calls in `wow/native.ts`. Reveal both optional durability values before arithmetic. Equipped item textures can be file IDs or paths, and may be unavailable or restricted.
- Pass restricted numeric values directly to native status bar setters. Read them through `reveal` before arithmetic or comparisons, including values in `OnValueChanged`.
- Keep line visibility and legacy PlayerModel methods in the native frame wrappers where the generated interfaces omit them.
- Use the typed `luaString` adapter for Lua pattern iteration and native byte ranges.
- Define known CVars with typed codecs. Use explicit raw access for the client's dynamic console catalog. Keep the codecs platform independent and return native write failures as `Result`.
- The WoW CVar schema covers colorblind mode, the simulator filter and its numeric strength.
- Put extraction and declaration generation in the Rust CLI under `builder/`. Treat Blizzard documentation as data. Emit declarations under `build/types` or `.kumi/types` and keep Cargo output under `build/rust`. Leave extracted client files, generated output, binaries, and local paths out of commits.
- Discover `page.tsx` and `layout.tsx` in the CLI and emit the route registry under `build/routes` or `.kumi/routes`. Keep the renderer and application routes outside the builder.
- Process local image imports at build time. Preserve ready-made WoW TGA bytes and normalize other textures in the Rust builder. The host packages the per-bundle manifest. The Vite adapter caches PNGs for TGA sources.
- Use the shared `renderRoute` to apply nested layouts in WoW and browser hosts. Keep route scope ownership in the host.
- Declare feature dependencies in `<feature>.module.ts` with `imports`, `providers`, and `exports`. Keep host input bindings and the container in the application.
- Keep the experimental compiler frontend and Rust lowering backend separate. Reject unsupported TypeScript at its source position, and publish Lua only after typecheck and successful lowering.
- Preserve Lua calling conventions, multiple returns, nilable fields, and secret value boundaries. Generated frame methods use `this: object` so narrower typed wrappers can call them with Lua `self`. Global and namespace functions use `this: void`. Add declarations missing from the client export in `wow/native.ts` and leave generated types untouched.
- Name components in PascalCase and feature folders in kebab-case. Keep app integrations, settings pages, and app-specific packaging outside this repository.
- Put reusable host-independent widgets in `ui/` and the animation entry point in `motion/`. Both depend on the core. Keep project-specific page composition in the addon. `tsconfig.app.json` and `viteProjectAliases` map `@/` to the application's `src/`.
- Keep native form controls driven by their bound values. User interaction calls `onChange`. The caller writes to a ref or store, and the host updates the mounted control only. Dispose native handlers with the view scope.
- Reconcile `For` rows by stable keys in the core and mount them through the host. Update retained item and index refs. Validate keys before changing mounted rows. Child scopes release their host regions on removal or parent disposal.
- Keep pure color operations in `utils/colors.ts`, which has no dependency on the runtime. `ui/colors.ts` re-exports those utilities. Keep client calls and native value handling in `wow/`. Palette roles and game-specific presets belong to the consuming addon.
- Bind text color and font size on the text region. Validate plain hex colors before applying them. A native host may resolve font size to a font object to apply its own font and accessibility rules.
- Keep portable formatting and value helpers in `utils/`. They work without a host, DOM, or UI runtime. Put game-localized formatting and restricted value reads in the host adapter.
- Keep the `@kumi/utils` entry point as named exports. Put text, number, and formatting implementations in `utils/text.ts`, `utils/number.ts`, and `utils/format.ts`. Use platform-compatible string operations and document rounding and separators explicitly.
- Keep the [getting started guide](docs/getting-started.md), [router guide](docs/routing.md), [component examples](docs/components.md), and [API reference](docs/api.md) in sync with public exports and host contracts. Examples should use the API present on the same branch.
- Run the relevant typecheck and linters. Verify generator changes against a complete Blizzard documentation export. Open a browser or the game only if the maintainer asks.
- Start work from `develop` and target it with development pull requests. Build a release on `release/<version>` from `develop`, merge it into `main`, then merge `main` back into `develop`.
- Update this file in every change. Keep the current implementation summary and relevant constraints accurate. Use the commit format in [CONTRIBUTING.md](CONTRIBUTING.md).

Current implementation: scoped WoW events, typed frame creation, and client-derived API types target Retail 12.1.5.70783. Frame wrappers include typed alpha, scale, and translation animations, font and texture regions, and numeric texture file IDs. The WoW adapter can look up a registered slash command by alias. The CLI compares signatures with `wow-api --diff`. Host applications supply the event transport and their build hooks.

`Image` accepts PNG, JPEG, WebP, and TGA imports. The native descriptor includes dimensions and coordinates for padded textures. The Vite adapter supplies browser-readable URLs.

Image dimensions accept bindings. Preserve the intrinsic aspect ratio when one dimension is omitted. The WoW host can apply texture-specific styling through the native image hook.

Native WoW JSX supports frame, text, image, button, editbox, checkbox, range, and listbox nodes with reactive bindings. `@kumi/ui` exposes the last three controls as `Switch`, `Slider`, and `Select`. `createForm` owns field state and accepts a synchronous validator. The core exposes `Result`, `pipe`, and explicit computed failures. Layouts receive `context` and `children`. The CLI discovers route groups and generates imports at build time.

Use `FC`, `PropsWithChildren`, and `UINode` for typed component composition. `Box` and `Slot` describe layout and named widget positions. The WoW host supplies widget factories and receives frame handles through `mountNative`.

The `@kumi/ui` source package exposes native component nodes and the automatic JavaScript JSX runtime. Lua builds use classic JSX with TypeScriptToLua. The `@kumi/motion` source package exposes transitions and timing.

The WoW adapter includes typed legacy group, quest, loot, role check, and cinematic functions where client-generated declarations omit them. Use `isSecret` when a missing value has a different meaning from a restricted one. `reveal` accepts optional native values.

`rawField` reads string or numeric Lua keys without invoking a metatable. Use `setRawField` for writes
that must bypass the metatable, and pass `undefined` to clear a key.

Applications own their page composition and preview widgets. Build them from native primitives and keep their slots, state, and appearance in the application. Use `luaString.format` for WoW display strings that need Lua's numeric formatting.

Classic and automatic JSX support `box`, `text`, `button`, `h1` through `h6`, and `Fragment`. The renderer maps them to host regions. `style` accepts portable dimensions, opacity, and text size. Keep tag layout and heading defaults general. Preserve explicit JSX keys on element nodes for renderers that reconcile children.

Field requirements may compare another field with an explicit `equals` value. Typed controls check that the value belongs to that field. Pass secret text directly to a FontString without using it in formatting, comparisons, or keys.

Use the typed anchor and texture-coordinate APIs to capture and restore native regions.

`kumi-pack compile` emits standalone Lua 5.1 modules using the TypeScript checker and the Rust backend. The Result module is the first supported target. `Protect` is injected by each host, and WoW uses a `pcall` adapter.

`createModuleContainer` resolves typed imports lazily and caches public exports by module ID. Missing inputs, dependency cycles, and protected factory failures return a `Result`. Setup and routes read services through `ModuleContext`.

Frame wrappers expose typed `GetScript` for saving native handlers. Adapters that restore subscriptions on Blizzard-owned frames can use `FrameEventRegistration` with `FrameMap`.
Button and status bar texture getters return `Texture | undefined`. Use `asTexture` to narrow a region returned by `GetRegions` after checking native access.

Frame and texture animation groups share typed Alpha, Rotation, Scale, and Translation animation methods.

GameTooltip wrappers expose native ownership and optional text colors while preserving the generated secret-value types.

The WoW adapter declares legacy macro-book calls and slot constants omitted by the client export. Use `macroBook` to read slots and apply out-of-combat writes as Results. Keep addon macro templates and slot-selection policies in the host project.

The WoW adapter creates native aura containers with ordered flow groups, fixed slots, harmful-aura candidate filters, and native sorting. Hosts can register one group or initial slot at a time with the frame budget. A deferred container stays hidden until registration completes and applies the latest pending activation. A fixed slot can share the container's unit and lifecycle or run in a container with no flow groups. The host can perform the activation reread through its diagnostics. Style each aura button only in the initialization callback. Blizzard owns aura data and container dimensions. Keep appearance and unit selection in the application.

Aura groups and slots accept registered WoW template names. `cellWidth` and `cellHeight` default to `size` and define the native cell dimensions. `lineSpacing` and `rowGap` default to `gap` and map to the native line and vertical element spacing. Observe reused frames through `onReusedFrame` without restyling the protected aura button.

Native aura container groups choose sort methods through the Blizzard `AuraContainerSortMethod` table. `Default` falls back to `UnitFrameDebuff` when the client omits the default. `initialUnit` optionally seeds the hidden native display before registration and defaults to `"none"`.

Use `rebind(unit, filters)` after groups are registered to update filters while the display is hidden. Pass unique registered group keys with plain filter strings, and omit groups that should retain their settings. The client validates filter strings and candidate tables separately. Reuse immutable candidate tables for reference-based deduplication and omit a candidate table to clear it. Rejected updates retain the last accepted value and retry on a later rebind. `onGroupChanged` observes accepted changes. Clients without the string setter skip both filter updates. A rebind still cycles through `"none"` and the requested unit, enables and shows the frame, and queues one next-frame visibility refresh. Use `disable()` to hide the display and cancel its pending visibility refresh. Rebind returns a failure while the display is building or after retirement.

Bind native dispel textures with `bindAuraDispelTexture`. Keep restricted aura type and visibility in the client. Use `configureAuraMouse` so clicks pass through after tooltip configuration.
