# Start a World of Warcraft addon

Use Kumi's compiler to build TypeScript and TSX into a Lua 5.1 addon for WoW Retail. The default `init` creates Kumi Demo, an action bar with saved slots for items, toys, and spells. The project includes SCSS, automatic JSX, generated WoW API types, and ESLint.

The [Quick Bar tutorial](../templates/addon/README.md) walks through the 0.2.0 starter from scaffolding to installation, including the [local archive path](../templates/addon/README.md#try-the-starter-from-a-local-sdk-archive).

## Build the starter

Use Kumi 0.2.0 or a newer release that ships this template. If the registry has an earlier release, follow the local archive steps linked above.

Install Node.js 24 or newer and Rust with Cargo. Point `KUMI_WOW_DOCS` to a complete Blizzard UI documentation export for the Retail client you target.

```powershell
$env:KUMI_WOW_DOCS = "D:/WoW/BlizzardInterfaceCode"
npm view @overmvp/kumi version
npx @overmvp/kumi init MyAddon
cd MyAddon
npm install
npm run check
npm run build
```

`npm install` installs the SDK version pinned by the starter. `npm run check` generates missing API declarations and typed styles, typechecks the addon, and runs ESLint. `npm run build` compiles `src/app/main.ts` to `build/addons/MyAddon/MyAddon.lua` and stages `MyAddon.toc` and the generated `Art/` textures in the same folder. Update the TOC's interface number when targeting a different client.

## Put the build in AddOns

Use `npm run build -- --target forever` for the Forever client. The build writes `Interface: 16001` to the output TOC. Use `--target retail` or the default command for Retail. To set the number directly, run `npm run build -- --toc 16001`.

Copy `build/addons/MyAddon` into `_retail_/Interface/AddOns`. On Windows you can create a junction so WoW uses the output folder directly.

```powershell
npm run link -- "D:/Games/World of Warcraft/_retail_/Interface/AddOns"
```

Add `--dry-run` to see the link first. Existing physical addon folders are protected from replacement.

## Explore the demo

Drop a bag item, a collected toy, or a learned spell straight onto the bar. Open the gear to search by name or ID and adjust appearance. The appearance controls apply their changes immediately outside combat. The generated project's README walks through decorator-based modules and services, the feature slices, shared UI, store, SCSS, and protected HUD.

## Next steps

- [Kumi by example](examples.md) walks through an SCSS component, a decorated service, and native API recipes.
- [Compiler](compiler.md) covers standalone chunks, WoW entry points, linking, and supported TypeScript.
- [Components and forms](components.md) covers native controls, reactive bindings, and validation.
- [Routing](routing.md) and [module dependencies](modules.md) cover larger projects.
- [TypeScriptToLua compatibility](legacy-tstl.md) covers existing TSTL integrations and comparison fixtures.
