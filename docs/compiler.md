
# Kumi Lua 5.1 compiler

Kumi uses the TypeScript checker to resolve types, imports, and JSX. The Rust backend emits and links Lua 5.1. The [npm starter](getting-started.md) runs this pipeline when you call `npm run build`.

## Compile an entry

In a generated project, run `npm run prepare:types` first. The following command compiles the addon's entry directly.

```sh
npm exec -- kumi pack compile src/app/main.tsx --tsconfig tsconfig.json --addon-entry --compile-output build/addons/MyAddon/MyAddon.lua
```

The project's `npm run build` also copies the TOC. A plain `compile` returns the entry's exports from one Lua chunk; `--addon-entry` passes the WoW arguments `(addonName, addonTable)` into the bundle. Without an explicit output filename, the compiler writes to `build/compiler`. `--dev` uses `.kumi/compiler`; `--check` compares the generated output with the existing file.

## Use automatic JSX

The starter sets `jsx: "react-jsx"` and `jsxImportSource: "@kumi/core"`. It maps `@kumi/core/jsx-runtime` to the SDK's `src/jsx-runtime.ts`. Import your components and hooks as usual. The native compiler supplies Kumi's element and fragment factories. Classic JSX with explicit factories remains supported for projects using that configuration. [Styled component](examples.md#create-a-reactive-ui-component)

## Work with Lua values

- `null` and `undefined` lower to Lua `nil`. Test for an absent value explicitly when `false`, zero, or an empty string is meaningful.
- Declare a host function that has no Lua receiver with `this: void`. Declare a native frame method with `this: object` and call it on the frame.
- Use `LuaMultiReturn` for several Lua return values. Destructure them directly to preserve their positions, including `nil` holes. Use a scalar return type for an ordinary TypeScript value.
- Use `LuaIterable<T, S>` when a Lua iterator returns an iterator function, a state table of type `S`, and an initial key. `LuaIterable<T>` describes a single iterator closure. Include `builder/native-lua.d.ts` in your project to use the native table and iterator types.
- Use Kumi's WoW adapter for native value and protection boundaries. Pass opaque values straight to an allowed native setter. Use `reveal` before reading, testing, or formatting a value that the client may restrict.

```ts
import { api, reveal } from "@kumi/wow"

export function itemCooldown(itemId: number) {
  const [start, duration, enabled] = api.C_Container.GetItemCooldown(itemId)
  const when = reveal(start)
  const length = reveal(duration)
  if (reveal(enabled) === 1 && when !== undefined && length !== undefined) {
    return { start: when, duration: length }
  }
  return undefined
}
```

## Understand diagnostics

The compiler resolves the reachable module graph before writing Lua. Unsupported syntax or an unresolved runtime binding produces a diagnostic with a TypeScript file and position. Runtime import cycles and unsupported live exports also fail the build. Break a cycle by moving shared types or contracts to a dependency both modules can import.

Native arrays, collections, and table operations have different representation limits. Use a dense array for indexed sequences. Use the supplied Lua table types for raw nilable storage. Use a method's actual declaration to determine its receiver and return shape.

## Build a package with several chunks

Use the [bundle guide](shared-lua-runtime.md) for plugin placement, shared module factories, and native load order. For importing images, see the [asset build recipe](assets.md#build-native-image-assets).
