# Getting started

Build **MyAddon**, open its settings in WoW and change the message on its HUD. The starter includes a working plugin, so you can also check how Kumi packages optional features.

## What you need

- Node.js 24 or newer with npm.
- Rust with Cargo. The first check can take longer because Cargo builds the compiler.
- An API documentation export from the WoW client you develop for. Look for `Blizzard_APIDocumentationGenerated.toc`. Kumi reads the generated Lua files alongside it to type game functions and events.

Set `KUMI_WOW_DOCS` in the terminal you use for the build. Point it at the directory containing the TOC or the export root that contains `Interface/AddOns/Blizzard_APIDocumentationGenerated/`. Adjust the example path. The setting lasts for this terminal session.

**Windows · PowerShell**

```powershell
$env:KUMI_WOW_DOCS = "D:/WoW/BlizzardInterfaceCode"
```

**macOS · zsh or Bash**

```sh
export KUMI_WOW_DOCS="$HOME/WoW/BlizzardInterfaceCode"
```

## Create the project

Choose one source for the SDK and the project template.

- **Local 1.0 candidate.** Follow the [quick start](../README.md#quick-start) through `npm install`. The archive contains the SDK and compiler for this documentation. Continue below from the new addon directory.
- **Published package.** In the parent directory of the new project, run the following commands. The published package can differ from this checkout.

```sh
npx --yes @overmvp/kumi init MyAddon
cd MyAddon
npm install
```

Choose a new directory name that starts with a letter. The starter derives the addon folder, SavedVariables name and slash command from it. This guide uses `MyAddon`, `MyAddonDB` and `/myaddon`.

## Check, build and run

Run `npm run check` from the directory containing `kumi.config.ts`. It generates the declarations for WoW, styles, routes and plugins before checking the source. Pick a column and keep using the same build command after every edit.

| | Forever | Retail |
| --- | --- | --- |
| Build | `npm run build -- --target forever` | `npm run build -- --target retail` |
| Client folder | `_forever_` | `_retail_` |

Look for `build/addons/MyAddon/MyAddon.toc` and `build/addons/MyAddon_playtime/MyAddon_playtime.toc`. Kumi writes both clients to the same output directory. The last build determines what a linked client loads.

### Link the build

Use your existing `Interface/AddOns` directory. These examples target Forever. For Retail change the client folder to `_retail_`.

**Windows · PowerShell**

```powershell
npm run link -- "D:/Games/World of Warcraft/_forever_/Interface/AddOns"
```

**macOS · zsh or Bash**

```sh
npm run link -- "/Applications/World of Warcraft/_forever_/Interface/AddOns"
```

Add `--dry-run` at the end to preview the links. Run the real command once for these two folders. Rebuilds update their contents in place. Run the link command again if you add or remove a plugin.

### Verify the addon

1. Start WoW and enable **MyAddon**. On a fresh profile the greeting panel appears when you enter the world.
2. Enter `/myaddon` to open **Home**. Press **Wave** when your character can emote. Both the HUD and Home should show the same count.
3. Close the window and enter `/myaddon settings`. Check that the HUD is visible and the greeting style is **Friendly**.

## Make your first change

Replace the existing `OPENERS` declaration. Only the friendly greeting changes.

**`src/modules/greeting/services/greeting.service.ts`**

```ts
const OPENERS: Record<GreetingStyle, string> = {
    friendly: "Hey there",
    formal: "Good day",
    pirate: "Ahoy",
};
```

Run `npm run check`, repeat the build command for your client and enter `/reload` in WoW. The message should begin with **Hey there**. The wave count survives the reload because the greeting store saves it.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Cargo cannot find the API export | Locate the generated TOC and check the environment variable in the terminal running npm. |
| The addon list shows an outdated addon | Verify the last build target and the [interface number](configuration.md#client-and-build-mode). |
| The link command reports an existing addon | Check the destination. Kumi leaves unrelated files and links intact. |
| The original greeting is still visible | Check the selected style, confirm the build succeeded and verify the link points to this project. |

Continue with [Project structure](project-structure.md) to trace a click from the button to both copies of the greeting. For a second feature, follow the [target health HUD](../README.md#target-health-hud).
