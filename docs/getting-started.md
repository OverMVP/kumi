# Getting started

This guide takes you from an empty folder to an addon running in the game.

## What you need

- **Node.js 24** or newer.
- **Rust with Cargo.** Kumi builds its compiler the first time you build.
- **The WoW API documentation export.** Kumi reads Blizzard's API documentation to type every WoW function and event. Set `KUMI_WOW_DOCS` to the folder in the terminal you build from:

```powershell
$env:KUMI_WOW_DOCS = "D:/WoW/BlizzardInterfaceCode"
```

## Create the project

```powershell
npx --yes @overmvp/kumi init MyAddon
cd MyAddon
npm install
```

`init` creates a complete small addon. It has a panel on screen, a window with three pages, settings that are saved, a slash command and one plugin. Read its code next to these guides; every guide points at the file that shows its topic.

## Check, build and run

```powershell
npm run check                      # types, styles and the project's rules
npm run build -- --target forever  # or --target retail
npm run link -- "D:/Games/World of Warcraft/_forever_/Interface/AddOns"
```

- `check` generates the WoW types, typed style classes and page routes, then runs TypeScript, reactive JSX checks, Prettier's read-only formatting check and semantic ESLint rules.
- `format` runs the pinned Prettier over source and tooling, including TS/TSX, CSS/SCSS and JSON. `format:check` verifies formatting without writing. Run these commands from the addon root; `.prettierignore` keeps generated output and design/docs out of the pass.
- `build` compiles everything to Lua into `build/addons`. Each plugin gets its own folder next to the main addon.
- `link` puts links to those folders into your AddOns folder, once. After that every build is live: run `npm run build` and type `/reload` in the game.

In the game, type `/myaddon`. The window opens on the Home page. The panel on screen can be dragged by its grip.

## Make your first change

Open `src/modules/greeting/services/greeting.service.ts` and change a greeting:

```ts
const OPENERS: Record<GreetingStyle, string> = {
    friendly: "Hey there",
    formal: "Good day",
    pirate: "Ahoy",
};
```

Build and `/reload`. The panel shows the new text.

## Next

Read [Project structure](project-structure.md) to see where each piece of the addon lives.
