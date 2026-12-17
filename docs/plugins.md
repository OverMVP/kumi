# Optional features with plugins

The starter's **Playtime** plugin adds two things to the greeting addon. A tab reports session time and a small clock appears in the HUD footer. Disabling the plugin and reloading removes both without requiring a condition in the greeting feature.

## Declare a plugin

Open [kumi.config.ts](../templates/addon/kumi.config.ts). Each key under `plugins` is a stable ID. The starter uses `playtime`.

| Option | Effect |
| --- | --- |
| `module` | The module entry. Its directory belongs to this plugin. |
| `title`, `notes` | Metadata shown in the addon list and available through `usePlugins()`. |
| `load` | `"startup"` loads enabled code on login. `"demand"` waits for an explicit load request. |
| `enabled` | Set to `false` to start disabled on a fresh install. |
| `pluginState` | Top-level option. Defaults to `"account"`. Use `"character"` to save the choice for the current character. |

The plugin entry already exists in the starter.

**`src/modules/playtime/playtime.module.ts`**

```ts
import { Module, ModuleType } from "@kumi/core";
import { usePlaytimeStore } from "./model/playtime.store";
import { PlaytimeService } from "./services/playtime.service";
import { PlaytimeBadge } from "./ui/PlaytimeBadge";
import { PlaytimePage } from "./widgets/PlaytimePage";

// A plugin: kumi.config.ts lists this module under plugins, so it builds as its own addon.
@Module({
    id: "playtime",
    providers: [PlaytimeService],
    stores: [usePlaytimeStore],
    extensions: { "hud.footer": PlaytimeBadge },
    pages: [{ path: "/playtime", title: "Playtime", component: PlaytimePage, order: 20 }],
    exports: {},
})
export class PlaytimeModule extends ModuleType {}
```

The [greeting HUD](../templates/addon/src/modules/greeting/widgets/GreetingHud.tsx) reserves an `Extensions` slot named `hud.footer`. The plugin supplies `PlaytimeBadge` for that name. Both the badge and the page read the plugin's store. They share one clock.

## What the build produces

For an addon named MyAddon, install the two sibling directories from `build/addons/`. The `MyAddon_playtime` manifest names `MyAddon` as its dependency and group. A demand plugin also declares `LoadOnDemand: 1`. The host supplies the shared SDK.

The host can import a plugin's types through `import type`. Keep runtime imports out of the plugin directory. A plugin can depend on core features. Move logic needed by two plugins into a core module instead of importing one plugin from another.

## The plugin list

[PluginsPage](../templates/addon/src/app/routes/%28window%29/plugins/page.tsx) reads `list` and `reloadRequired` through `storeToRefs`. Each row has an ID, title, notes, addon name, load policy, enabled flag, status and optional error. The enabled flag records the saved choice. Status describes this session.

1. Open **Plugins**. Disable Playtime. The tab remains available and **Reload UI** appears.
2. Enable it again before reloading. The button should disappear when no other changes require a reload.
3. Disable it again and reload. The plugin is **Off**. Its tab and footer clock should disappear.
4. Re-enable and reload. Expect a single tab and one clock. Open it again after changing pages to check the session timer continues.

Check the result of `setEnabled(id, enabled)` in a custom manager. A client that cannot write the addon list returns a failure. Offer `reload()` only as an explicit user action.

## Load a demand plugin

For an optional page that can wait, set its load policy to `"demand"`. Put the launch button in an always-available module. Capture `usePlugins()` in setup and call `plugins.load("playtime")` on demand. On success, navigate to `/playtime`. The result contains the module's exported services, an empty object in this example. Kumi generates plugin IDs and service types during check and build.

A second load of a running plugin returns its existing services. A disabled plugin, a startup plugin awaiting reload or an unloaded plugin requested during combat returns a failure. Display the reason and allow a fresh request after combat. No retry is queued. A plugin that fails during initialization reports `"error"` and leaves the rest of the addon available.

A waiting demand plugin needs no reload just to enable it. Once its code is running, unloading it still requires a reload.
