# Getting started

This guide takes you from an empty folder to an addon running in the game.

## What you need

- **Node.js 24** or newer.
- **Rust with Cargo.** Kumi builds its compiler the first time you build.
- **The WoW API documentation export.** Kumi reads Blizzard's API documentation to generate types for functions and events.

Set `KUMI_WOW_DOCS` in the terminal you build from. Replace the example path with the folder containing your export. Set it again in each new terminal session or add it to your shell profile.

**Windows · PowerShell**

```powershell
$env:KUMI_WOW_DOCS = "D:/WoW/BlizzardInterfaceCode"
```

**macOS · zsh or Bash**

```sh
export KUMI_WOW_DOCS="$HOME/WoW/BlizzardInterfaceCode"
```

## Create the project

For the local 1.0 development candidate, follow the [README quick start](../README.md#quick-start). To use the published version, run the following commands on either platform.

```sh
npx --yes @overmvp/kumi init MyAddon
cd MyAddon
npm install
```

`init` creates a complete small addon. It has a panel on screen, a window with three pages, settings that are saved, a slash command and one plugin. Read its code next to these guides; every guide points at the file that shows its topic.

## Check, build and run

Build for the client you use. Replace `forever` with `retail` for Retail and use the matching `_retail_` folder when linking.

```sh
npm run check
npm run build -- --target forever
```

Link the build to your existing `Interface/AddOns` folder. Choose one command and adjust the installation path.

**Windows · PowerShell**

```powershell
npm run link -- "D:/Games/World of Warcraft/_forever_/Interface/AddOns"
```

**macOS · zsh or Bash**

```sh
npm run link -- "/Applications/World of Warcraft/_forever_/Interface/AddOns"
```

- `check` generates the WoW types, typed style classes and page routes, then runs TypeScript, reactive JSX checks, Prettier's read-only formatting check and semantic ESLint rules.
- `format` runs the pinned Prettier over source and tooling, including TS/TSX, CSS/SCSS and JSON. `format:check` verifies formatting without writing. Run these commands from the addon root; `.prettierignore` keeps generated output and design/docs out of the pass.
- `build` compiles everything to Lua into `build/addons`. Each plugin gets its own folder next to the main addon.
- `link` puts links to those folders into your AddOns folder, once. After that every build is live: run `npm run build` and type `/reload` in the game.

In the game, type `/myaddon`. The window opens on the Home page. The panel on screen can be dragged by its grip.

## Make your first change

Change the friendly greeting from `Hi` to `Hey there` in the existing `OPENERS` object.

**`src/modules/greeting/services/greeting.service.ts`**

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
