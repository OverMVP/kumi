---
name: kumi-plugin
description: Add a plugin to a Kumi addon - an optional part that players turn on or off, built as its own addon - or load a part on demand. Use when a feature should be optional, separately toggleable, or loaded only when opened.
---

# Add a plugin

1. Write the plugin as a normal feature module under `src/modules/<id>/` (kumi-feature skill). It may import core modules, but core code must not import its files.
2. Add it to `kumi.config.ts`:

   ```ts
   plugins: {
       loot: {
           module: "src/modules/loot/loot.module.ts",
           title: "Loot",
           notes: "Counts gold and items",
           load: "startup",      // or "demand" to load on first use
       },
   },
   pluginState: "character",     // or "account"
   ```

3. Do not add the module to `app.module.ts` imports. Kumi starts startup plugins itself.
4. Contribute UI from the plugin's module: `views` for HUD panels, `pages` for window pages, `extensions` for slots such as `"hud.footer"`.
5. For a demand plugin, load it from a store action or a button:

   ```ts
   const loaded = usePlugins().load("loot");
   if (loaded.ok) { /* loaded.value has the module's exports */ }
   ```

6. Run `npm run check` (generates the typed plugin list) and `npm run build -- --target forever`. The build creates `build/addons/<Addon>_<id>/`. Run `npm run link -- <AddOns>` again once so the new folder is linked.

The Plugins page (`src/app/routes/(window)/plugins/page.tsx`) lists plugins with `usePlugins()`. Turning one off asks for a reload.

If the build says a file "belongs to plugin X, but <Addon> imports it": core code imports a file from the plugin's folder. Use `import type`, or move the shared code into a core module.
