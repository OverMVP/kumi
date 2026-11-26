
# TypeScriptToLua compatibility checks

The SDK's shipped compiler and default npm template use the native Kumi pipeline. The source checkout retains TypeScriptToLua to run the compatibility and Lua fixture suite. This note is for maintainers comparing the two paths.

```sh
npm run check:starter -- --docs "/path/to/BlizzardInterfaceCode"
npm run test:lua -- --require-lua tests/lua/form-writes.ts
```

The compatibility starter uses `tsconfig.starter.json`, classic JSX factories, and the TOC in `examples/starter`. It can check the source tree against an existing vendored checkout with `KUMI_PARITY_PEER`. A standalone checkout without a peer skips parity.

Legacy host packagers can run `builder/jsx-lists.mjs`, `builder/module-declarations.mjs`, and `builder/lua-assets.mjs` with their TypeScriptToLua pipeline. For older packages that share `lualib_bundle`, place `KumiGenerated/SharedRuntime.lua` first among generated core files. Consumers must match its schema, compiler version, Lua target and manifest hash. The shared factory may use only its own lexical bindings and portable globals. Rebuild it with its consumers. The [native bundle contract](../shared-lua-runtime.md) describes the shipped compiler's separate module linker.

The compatibility configuration is a test reference. Follow the [native starter](../getting-started.md) for normal addon development.
