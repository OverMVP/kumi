
# Build and load several addon bundles

An ordinary `kumi pack compile --addon-entry` writes one closed Lua chunk. Keep this for small addons like Kumi Demo. In a linked Quick Bar trial, moving the editor to a separate addon saved about 49 KB of startup Lua, added 174 KB of Lua to first open, and increased the full Lua package by about 10%. Quick Bar keeps one chunk and mounts its settings UI on demand. For larger optional features, give each chunk an entry and profile both startup and first use.

For the standard CLI, start with [Load-on-demand modules](load-on-demand.md). This page describes the linker and integration for custom host packagers.

## Choose placement

The host packager reads `build.imports` in [KumiConfig](../config.ts). Each entry names a bundle and uses `mode: "embedded"` or `mode: "plugin"`. An embedded entry goes into the main addon's TOC. An external plugin has its own addon directory and TOC. The host owns the final files, dependencies, and activation, while the feature still declares its own [module services](modules.md).

For an addon loaded on demand, use a separate plugin TOC with `## LoadOnDemand: 1` and the required core dependency. The host calls `C_AddOns.LoadAddOn` when opening the feature and checks whether loading succeeded before asking its services to initialize. Embedding a file in the main TOC loads that file when the main addon loads. [Blizzard TOC example](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_ClickBindingUI/Blizzard_ClickBindingUI.toc)

## Link shared modules

1. Compile each native package entry with the same `--addon-link <build-stamp>`, `--addon-fragments`, and an explicit `--compile-output <fragment>`.
2. Call `linkAddonPackage(entries, output)` from [the package linker](../builder/link-addon-package.mjs). Each entry has a `fragment` path and a final `lua` path. `output` names the Lua file containing the shared definitions.
3. Put that shared file in the core TOC before its consumers. External plugins require the core to load first. Use the same built set of definitions and chunks in the final package.

The shared file defines factories. A chunk initializes only the modules it needs, in import order, and each shared module keeps one export identity within the same linked addon runtime. A mismatched build stamp or missing definition file stops the consumer before its initializers. Rebuild the full linked set when changing the SDK or compiler. A failed initialization clears its registry entry so it can be retried.

KumiUI's native build uses `--addon-plugin external` or `--addon-plugin embeddable` for its plugin ABI. Those modes expect the core addon table and platform conventions supplied by that host.
