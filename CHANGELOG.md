# Changelog

## Unreleased — 0.1.0 candidate

Kumi provides a TypeScript and TSX runtime for World of Warcraft addons, a typed native adapter, and a Retail starter addon.

- **Reactive UI.** Scoped bindings, keyed JSX lists, form controls, state stores with host-owned persistence, and a shared frame budget for native and reactive jobs. [API reference](docs/api.md) · [Form and store values](docs/form-values.md)
- **Application structure.** Typed module imports, providers and exports, and generated file-based route registries. [Modules](docs/modules.md) · [Routes](docs/routing.md)
- **Native integration.** Scoped frame and method post-hooks, a scope-owned Escape proxy for window managers, and deferred layout reconciliation after combat lockdown. Hosts can provide native button art while Kumi applies JSX bindings. [Native hooks](docs/native-hooks.md) · [Special windows](docs/special-window.md) · [Protected layout](docs/protected-layout.md) · [Components](docs/components.md)
- **Animation and rendering.** Typed native animation refs and presets, frame-budgeted RGBA transitions, and rounded native texture assets. [Animation](docs/animation.md) · [Rounded assets](docs/assets.md#rounded-native-textures)
- **Build tools.** The Rust CLI generates WoW declarations from a Retail documentation export. Builder diagnostics cover eager reactive reads, Lua 5.1 loop captures, unsupported builtin use, and number or string truth tests. The portable starter check generates types, compiles the example addon, and requires Lua fixtures to pass. [Getting started](docs/getting-started.md) · [Reactive JSX](docs/reactive-jsx.md)

The fix for partial DI module initialization is pending. The final release commit requires the approved fix and passing Lua checks for it. The clean-checkout starter run is pending owner verification. Lua fixtures exercise framework behavior with simulated native APIs. Retail behavior involving combat, taint, and focus ordering is still unverified in the client. See the [release checklist](docs/releasing.md).
