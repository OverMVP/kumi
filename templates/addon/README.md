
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

Open **Edit** beside the bar. Drop an item from your bags, a toy from the Toy Box, or a learned spell from the spellbook onto a numbered slot. You can also select a slot and enter an action ID. **Appearance** controls slot count (1–10), icon size, opacity, orientation, position, and reduced motion. Save outside combat. Reducing the slot count hides extra slots and retains their stored actions.

The addon's TOC declares `__ADDON_DB__` as its SavedVariables table. WoW restores it on login and writes it during normal logout or UI reload.

## Follow one click through the source

| File | What to look for |
| --- | --- |
| [src/app/main.tsx](src/app/main.tsx) | `startAddon` creates the shared runtime and resolves the root module after login. |
| [src/bar/bar.module.ts](src/bar/bar.module.ts) | `defineModule` declares a provider and injects its runtime, events, and scope. |
| [src/bar/editor.tsx](src/bar/editor.tsx) | Typed routes open the action picker and appearance form. The selected slot drives the preview label and image. |
| [src/bar/state.ts](src/bar/state.ts) | The typed store saves stable action IDs and appearance. Form submission persists a patch and asks the HUD to reconcile. |
| [src/bar/actions.ts](src/bar/actions.ts) | Read and validate cursor payloads, icons, descriptions, and cooldowns through the WoW adapter. |
| [src/bar/hud.ts](src/bar/hud.ts) | Prepare ten protected buttons once. Reconcile shown slots and secure attributes outside combat. Scoped game events refresh icons and cooldowns. |
| [src/bar/bar.scss](src/bar/bar.scss) | Sass controls the editor's spacing, typography, and colors. |
| [scripts/build.mjs](scripts/build.mjs) | Sass and Kumi turn the stylesheet into typed classes. Kumi compiles TSX and TypeScript to Lua 5.1 and assembles the TOC. |

The editor uses automatic JSX. Import the components and hooks you use; Kumi supplies the JSX factory at compile time. The editor uses stylesheet classes for layout. The HUD uses native anchors for its protected buttons.

The addon's preview uses `Image` and an animation ref. A scope-owned binding updates the texture after a slot changes, and reduced motion applies to the assignment animation.

For a new addon, replace the feature module and its call from the app entry, and set your own TOC metadata. Keep the build, lint, and TypeScript configuration as a starting point.
