
# __ADDON_NAME__ · Kumi Demo

A World of Warcraft Retail action bar with six slots by default. Pin a bag item, a collected toy, or a learned spell such as a Mythic+ dungeon portal.

## Build and try it

Install Node.js 24 or newer and Rust with Cargo. Point `KUMI_WOW_DOCS` to a complete Blizzard UI documentation export for the targeted Retail client.

```sh
npm install
npm run check
npm run build
```

Copy `build/addons/__ADDON_NAME__` to `_retail_/Interface/AddOns`, or link it on Windows:

```powershell
npm run link -- "D:/Games/World of Warcraft/_retail_/Interface/AddOns"
```

Drag an item from your bags, a collected toy from the Toy Box, or a learned spell from the spellbook directly onto the bar. The target lights up when it can accept the action. Open the gear to find actions by name or ID, select a slot, and assign or clear it. Retail's current Toy Box filters apply to name results in the Toys tab; you can always enter the ID of an owned toy.

**Appearance** changes slot count (1–10), icon size, opacity, orientation, and reduced motion immediately. Drag the grip at the end of the bar to move it. **Reset** resets appearance and keeps actions. Reducing slot count hides the extra slots and retains their actions. Edit secure slots and move the bar outside combat.

The addon's TOC declares `__ADDON_DB__` as its SavedVariables table. WoW restores it on login and writes it during normal logout or UI reload.

## Follow one click through the source

| File | What to look for |
| --- | --- |
| [src/app/main.tsx](src/app/main.tsx) | `startAddon` creates the shared runtime and resolves the root module after login. |
| [src/bar/bar.module.ts](src/bar/bar.module.ts) | `defineModule` declares a provider and injects its runtime, events, and scope. |
| [src/bar/editor.tsx](src/bar/editor.tsx) | Typed routes open the action picker and appearance form. The selected slot determines where the editor assigns actions. |
| [src/bar/state.ts](src/bar/state.ts) | The typed store saves stable action IDs and appearance. Appearance edits persist a patch and ask the HUD to reconcile. |
| [src/bar/commands.ts](src/bar/commands.ts) | The editor and HUD share guarded commands for assigning, dropping, and changing appearance. |
| [src/bar/search.ts](src/bar/search.ts) | Search bags, the Toy Box, the spellbook, and learned flyout spells. |
| [src/bar/controls.tsx](src/bar/controls.tsx) | Reusable Kumi buttons and animated action icons. |
| [src/bar/actions.ts](src/bar/actions.ts) | Read and validate cursor payloads, icons, descriptions, and cooldowns through the WoW adapter. |
| [src/bar/hud.ts](src/bar/hud.ts) | Prepare ten protected buttons once. Reconcile shown slots and secure attributes outside combat. Scoped game events refresh icons and cooldowns. |
| [src/bar/bar.scss](src/bar/bar.scss) | Sass controls the editor's spacing, typography, and colors. |
| [src/bar/art.ts](src/bar/art.ts) | The editor and HUD share native texture paths, rounded art, and a font setup that uses the requested glyph size. |
| [scripts/art.mjs](scripts/art.mjs) | The build writes the addon's antialiased TGA icons and corners to `Art/`. |
| [scripts/build.mjs](scripts/build.mjs) | Sass and Kumi turn the stylesheet into typed classes. Kumi compiles TSX and TypeScript to Lua 5.1 and assembles the TOC. |

The editor uses automatic JSX. Import the components and hooks you use; Kumi supplies the JSX factory at compile time. The editor uses stylesheet classes for layout. The HUD uses native anchors for its protected buttons.

The addon's preview uses `Image` and an animation ref. A scope-owned binding updates the texture after a slot changes, and reduced motion applies to the assignment animation.

For a new addon, replace the feature module and its call from the app entry, and set your own TOC metadata. Keep the build, lint, and TypeScript configuration as a starting point.
