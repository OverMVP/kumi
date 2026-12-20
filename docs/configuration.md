# Configuration and CLI

The project root contains `kumi.config.ts`. Kumi reads it when checking the project and generating the addon's TOC files. Edit the source configuration to keep changes across builds.

## kumi.config.ts

This is the configuration generated for **MyAddon**. It uses the starter's existing files. Keep your own addon name and database name when adapting it.

**`kumi.config.ts`**

```ts
import type { KumiConfig } from "@overmvp/kumi/config";

export default {
    devEntry: "src/app/main.dev.ts",
    addon: {
        name: "MyAddon",
        title: "MyAddon",
        notes: "A Kumi addon",
        savedVariables: "MyAddonDB",
    },
    plugins: {
        playtime: {
            module: "src/modules/playtime/playtime.module.ts",
            title: "Playtime",
            notes: "Shows how long you have played this session",
        },
    },
} satisfies KumiConfig;
```

Only `addon.name` and `addon.title` are required for a minimal config. The starter also uses persistence and a plugin.

| Field | Effect |
| --- | --- |
| `addon.name` | Folder and TOC basename. Also prefixes plugin folders, such as `MyAddon_playtime`. |
| `addon.title`, `notes`, `author`, `version` | Metadata in the client’s addon list. |
| `addon.icon` | Path to an existing texture inside the project. |
| `addon.savedVariables` | Lua global for account-wide [store data](stores.md). Keep this name stable across upgrades. |
| `addon.savedVariablesPerCharacter` | A separate Lua global for character data. |
| `addon.optionalDependencies` | Other addon folder names to load first when available. |
| `plugins` | Maps lowercase IDs to [plugin modules](plugins.md). Give each module its own directory. |
| `pluginState` | Scope for plugin enablement. Defaults to `"account"`. Configure the character database before choosing `"character"`. |

See [KumiConfig](../config.ts) for the full type.

## Client and build mode

The default TOC interface is `120107` for Retail (12.1.7) and `16001` for Forever. When changing the API export, run `npx kumi pack wow-api` in the addon directory to refresh the cached declarations before checking the project.

**The defaults are Retail and release.** These choices are independent. For a Forever development build, run the following command from the addon directory.

```sh
npm run build -- --target forever --mode dev
```

For the interface number the CLI checks `--toc` first, then `addon.interface[client]`, then the [SDK default](../scripts/addon-build.mjs). An override changes the interface declared in the TOC. It cannot provide a missing game API.

### Development entry

- **Release.** Kumi starts at `src/app/main.ts`.
- **Development.** The starter's `devEntry` points to `src/app/main.dev.ts`. That file imports `./main` once. Import [profiling tools](devtools.md) only from the development side so the release entry cannot reach them.

Both modes and both clients write to `build/addons/`. Rebuild for the intended client before using a linked install.

## Commands

| Command | When to use it |
| --- | --- |
| `npm run check` | Generate project files and run TypeScript, reactive diagnostics, the configured formatting check and ESLint. |
| `npm run typecheck` | Generate project files and run TypeScript alone. |
| `npm run format:check` | Check formatting without writing. |
| `npm run format` | Apply the project's pinned Prettier, respecting `.prettierignore`. |
| `npm run check -- --fix` | Format the starter before running checks. |
| `npm run build -- --target retail` | Generate loadable addon folders for Retail. |
| `npm run link -- "<AddOns path>" --dry-run` | Inspect planned links and stale link removals. Omit `--dry-run` to apply the plan. |

[First launch](getting-started.md#link-the-build) includes paths for Windows and macOS. Kumi creates directory junctions on Windows and symbolic links on macOS. Cleanup only targets broken links back to a removed folder of this build.

## Environment

Use [`KUMI_WOW_DOCS`](getting-started.md#what-you-need) for an exported API. With a local client and a compatible CASC extractor you can instead set `KUMI_WOW_INSTALL` and `KUMI_WOW_EXTRACTOR`. The export takes precedence.

Kumi generates `build/types/wow-api.d.ts` **when the file is missing**. When switching exports, set the new path, remove just that generated declaration from the addon project and run `npm run check` again. Changing `--target` alone leaves existing declarations in place.

## Generated files

Keep `build/` out of source control.

| Directory | Contents |
| --- | --- |
| `build/types/` | Client API declarations |
| `build/styles/` and `build/style-types/` | Compiled style modules and declarations |
| `build/routes/` | Router generated from `src/app/routes/` |
| `build/kumi/` | Plugin entries, types and intermediate build files |
| `build/addons/` | Main addon and plugin folders, ready to link |
