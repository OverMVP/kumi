# Start a World of Warcraft addon

Use Kumi's compiler to build TypeScript and TSX into a Lua 5.1 addon for WoW Retail. The starter includes a TOC, a reactive TSX counter, generated API type support, and ESLint.

## Build the starter

Install Node.js 24 or newer and Rust with Cargo. Set `KUMI_WOW_DOCS` to a complete Blizzard UI documentation export for the targeted Retail client. Use that client's interface number in the addon's TOC when it differs from the starter's.

```sh
npx @overmvp/kumi init MyAddon
cd MyAddon
npm install
npm run check
npm run build
```

`npm run check` generates missing API declarations, typechecks the addon, and runs ESLint. `npm run build` uses the project's TypeScript configuration and compiles `src/app/main.tsx` with Kumi. The output is `build/addons/MyAddon/` with `MyAddon.toc` and `MyAddon.lua`.

## Link the addon

On Windows, link the built addon into an existing AddOns directory.

```powershell
npm run link -- "D:/Games/World of Warcraft/_retail_/Interface/AddOns"
```

The command creates a directory junction for the addon and leaves existing physical folders alone. Add `--dry-run` to see the planned link. To use the addon without a junction, copy its output folder into AddOns.

## Next steps

- [Kumi by example](examples.md) covers feature structure, styled TSX, reactivity, modules, services, and native API recipes.

- [Compiler](compiler.md) covers standalone chunks, WoW entry points, linking, and supported TypeScript.
- [Components and forms](components.md) covers native controls, reactive bindings, and validation.
- [Routing](routing.md) and [module dependencies](modules.md) cover larger projects.
- [TypeScriptToLua compatibility](legacy-tstl.md) covers existing TSTL integrations and comparison fixtures.
