# Plugins

A plugin is a part of your addon that players can turn on or off. Kumi builds each plugin as its own small addon, grouped under the main one in the game's addon list. Turning a plugin off asks for a `/reload`, and after it the plugin's code does not load at all.

## Declare a plugin

```ts
// kumi.config.ts
export default {
    addon: { name: "MyAddon", title: "My Addon", savedVariables: "MyAddonDB" },
    plugins: {
        playtime: {
            module: "src/modules/playtime/playtime.module.ts",
            title: "Playtime",
            notes: "Shows how long you have played this session",
        },
        history: {
            module: "src/modules/history/history.module.ts",
            title: "History",
            load: "demand",
        },
    },
    pluginState: "character",
} satisfies KumiConfig;
```

| Field | Meaning |
| --- | --- |
| `module` | The plugin's module file. Its folder belongs to the plugin. |
| `title`, `notes` | Shown in the addon list and in `usePlugins()`. |
| `load` | `"startup"` (default): loads with the addon while enabled. `"demand"`: loads the first time you call `load()`. |
| `enabled` | `false` to start turned off on a new install. |
| `pluginState` | `"account"` (default) or `"character"`: whether turning a plugin on or off applies to every character or only the current one. |

The plugin's module is a normal module. It can import core modules, add pages, views and extensions, and own stores.

## What the build produces

```text
build/addons/
├── MyAddon/                 the main addon
├── MyAddon_playtime/        ## Dependencies: MyAddon  ## Group: MyAddon
└── MyAddon_history/         the same, plus ## LoadOnDemand: 1
```

All parts share one Kumi runtime, one set of services and one instance of every store.

## The plugin list

`usePlugins()` lists the plugins and changes them:

```tsx
const plugins = usePlugins();
const { list, reloadRequired } = storeToRefs(plugins);

{list.value.map(plugin => (
    <Toggle key={plugin.id} label={plugin.title} value={ref(plugin.enabled)}
        onChange={enabled => { plugins.setEnabled(plugin.id, enabled); }} />
))}
<Button label="Reload UI" shown={reloadRequired} onClick={plugins.reload} />
```

Each entry has `id`, `title`, `notes`, `load`, `enabled` and `status`: `"off"`, `"waiting"`, `"loading"`, `"ready"` or `"error"` with `error`. A new project has this page at `src/app/routes/(window)/plugins/page.tsx`.

## Load a demand plugin

```ts
const loaded = usePlugins().load("history");
if (loaded.ok) loaded.value.history.open();
```

`load` returns the plugin module's exported services. A second call returns the same services. It waits for the end of combat, and a turned-off plugin explains that it is off. Plugin IDs and their services are typed from `kumi.config.ts`.

## Rules

- The main addon must not import files from a plugin's folder. Use `import type` for its types, or move shared code into a core module. The build stops with the file's name if it finds such an import.
- A plugin can import core modules, but not another plugin.
- A failing plugin does not stop the addon. Its status becomes `"error"` with the reason.
