# __ADDON_NAME__ · Build the Kumi Demo quick bar

Build a World of Warcraft Retail bar that starts with six slots. Drag in a bag item, a collected toy, or a learned spell such as a Mythic+ dungeon portal. Build the starter first, then follow one assignment and one settings change through the source.

## 1. Create the project with npx

Install Node.js 24 or newer and Rust with Cargo. Get a complete Blizzard UI documentation export for the Retail build you want to target. In PowerShell, point `KUMI_WOW_DOCS` to that export in the same terminal you use to build.

```powershell
node --version
cargo --version
$env:KUMI_WOW_DOCS = "D:/WoW/BlizzardInterfaceCode"
npm view @overmvp/kumi version
```

If you have the installed client and CASCConsole, you can leave `KUMI_WOW_DOCS` unset and supply the install directory through `KUMI_WOW_INSTALL` and the executable through `KUMI_WOW_EXTRACTOR`. Kumi uses them when it generates the API declarations.

Use Kumi 0.2.0 or a newer release that ships this Quick Bar starter. If your registry has an earlier release, follow [Try the starter from a local SDK archive](#try-the-starter-from-a-local-sdk-archive). If you are already in a project created by `init`, start with `npm install`.

```powershell
npx --yes @overmvp/kumi init __ADDON_NAME__
Set-Location __ADDON_NAME__
npm install
npm run check
npm run build
```

`init` creates the project folder, pins the SDK in `package.json`, and writes a matching TOC and SavedVariables name. `check` generates any missing WoW declarations and the typed style classes, then runs TypeScript and ESLint. `build` runs Kumi's compiler on `src/app/main.tsx` and stages the Lua 5.1 bundle, TOC, and textures together.

## 2. Load it in WoW

The build produces this folder. Keep the Lua file, TOC, and `Art/` together.

```text
build/addons/__ADDON_NAME__/
├── __ADDON_NAME__.toc
├── __ADDON_NAME__.lua
└── Art/
    ├── Search.tga
    └── …
```

Copy the addon folder into your game's `_retail_/Interface/AddOns` directory. For an edit and build loop on Windows, you can create a junction in an existing AddOns directory instead. The link command checks for a built folder with a matching TOC and refuses to replace an existing addon folder.

```powershell
$addons = "D:/Games/World of Warcraft/_retail_/Interface/AddOns"
npm run link -- "$addons" --dry-run
npm run link -- "$addons"
```

Enable the addon in WoW and log in. Outside combat, drag an action onto the bar or open the gear, select a slot, and search by name or ID. Switching between **Bags**, **Spells**, and **Toys** clears the search. Toy names follow the client's Toy Box filters. The ID of an owned toy also works. In **Appearance**, change the slot count and drag the grip to move the bar. Rebuild and use `/reload` to see code or style changes. If you copied the addon, copy the new build before reloading.

## 3. Start the addon and register a service

```text
src/
├── app/main.tsx        Addon entry and login lifecycle
└── bar/
    ├── bar.module.ts   Service and dependencies
    ├── editor.tsx      Views, routes, and forms
    ├── controls.tsx    Buttons, glyphs, and action icons
    ├── bar.scss        Layout and paint states
    ├── art.ts          Native texture paths and font setup
    ├── state.ts        Store, slot IDs, and appearance defaults
    ├── commands.ts     Shared edits and validation
    ├── actions.ts      WoW cursor, item, spell, and cooldown adapters
    ├── search.ts       Search the selected catalog
    └── hud.ts          Protected action buttons
scripts/
├── art.mjs             Generate TGA textures
└── build.mjs           Generate types and styles, compile, and stage
```

In [the entry point](src/app/main.tsx), `startAddon(BarModule)` supplies the runtime, events, and login lifecycle. In [the bar module](src/bar/bar.module.ts), a service token gives `activate` a typed place in the module. The `inject` array supplies its arguments in order.

```ts
const Bar = serviceToken<Result<BarService>>("kumi/demo/bar");
export const BarModule = defineModule({
    id: "kumi/demo",
    providers: [{ provide: Bar, inject: [addonRuntime, moduleEvents, moduleScope], useFactory: activate }],
    exports: { bar: Bar },
});
```

The factory opens the store and creates one set of `BarCommands` for both the editor and HUD. It schedules the initial secure HUD mount outside combat. To add a service of your own, declare its interface and token, register a factory, and list the dependencies the factory receives. Attach subscriptions to the injected scope so they are removed when the module closes.

## 4. Build a component and style it with SCSS

The editor uses automatic JSX. Import `Control` or `Glyph` from [the component file](src/bar/controls.tsx) and use them directly in TSX. This close button passes the click handler and a label for its icon-only control.

```tsx
<Control width={26} height={26} accessibleLabel="Close" onClick={context.close} classes={styles.close}>
    <Glyph name="Close" size={17} />
</Control>
```

`Control` renders an unstyled Kumi button with either a text child or custom content. [The stylesheet](src/bar/bar.scss) owns its color, corner radius, and hover state. For a first change, edit `$raised` or change the value in `.close:hover`, then rebuild and move the pointer over the close button in WoW.

```scss
.close {
    background-color: $header;
    border-radius: 4px;
}
.close:hover {
    background-color: $raised;
}
```

[The build script](scripts/build.mjs) compiles Sass and emits `build/bar.styles.ts`, which the editor imports as `styles`. The editor uses flex layout for its rows and columns. Use `:checked` and `:disabled` for paint driven by component state. The protected HUD uses native anchors for its action targets.

## 5. Package icons and add feedback

[The art generator](scripts/art.mjs) writes TGA textures to `Art/` during the build. [The art adapter](src/bar/art.ts) resolves their paths under `Interface\AddOns\__ADDON_NAME__\Art\`. `Glyph` passes one of those paths to Kumi's `<image>` component. To add a glyph, register its shape in `writeArt` and use the same name in `<Glyph name="…" />`.

```tsx
export function Glyph({ name, size, classes }: { name: string; size: number; classes?: ClassNames }) {
    return <image width={size} height={size} src={artwork(name)} className={classes ?? styles.glyph} nativePixelSnap={false} />;
}
```

Action icons use texture IDs from the WoW APIs. In `ActionIcon`, a scope-owned effect updates the existing image when the slot changes. `useAnimation(presets.popIn(), …)` attaches an animation to that image. The store's reduced-motion setting determines which motion mode the animation uses.

## 6. Save slots and apply form edits

[The store](src/bar/state.ts) loads defaults through `createStateStore` and `savedVariablesStorage`. The storage key is `bar`, under the `__ADDON_DB__` table named by [the TOC](__ADDON_NAME__.toc). A slot stores a stable value such as `item:6948`. Names, icons, and cooldowns come from the WoW APIs when needed. Use `store.field(slotKey)` to subscribe to one slot and `store.snapshot()` when a command needs the whole state.

The search query and selected result live in the current editor view. In [the appearance form](src/bar/editor.tsx), each field is initialized from saved state. The slider reads the field's ref and sends changes through the shared command. The demo uses this binding for the slot count.

```ts
const form = useForm({ defaultValues: readAppearance(context.store.snapshot()) });
const saved = ref("Changes saved");

function change(patch: Partial<Appearance>) {
    const applied = context.commands.appearance(patch);
    if (applied.ok) form.setValues(patch);
    saved.value = applied.ok ? "Changes saved" : applied.reason;
}

const slots = form.register("count");
```

```tsx
{setting("Slots", slots.value, 1, 10, "", count => change({ count }))}
```

`commands.appearance(patch)` validates and persists the new settings before synchronizing the HUD. The form updates its displayed value after the command succeeds. Lowering the slot count hides the extra slots and preserves their saved actions. **Reset** resets appearance and keeps assignments. WoW writes SavedVariables to disk on a normal logout or UI reload.

To try a different default, scaffold a second project and change `count` in its appearance defaults to `8` before its first build. An existing installation uses its saved count, which you can change from **Appearance**.

## 7. Route between Actions and Appearance

[The editor](src/bar/editor.tsx) maps route paths to TSX functions. This starter declares the route registry inline, so both page functions live in the same file.

```tsx
const pages = createRouter({
    pages: { "./actions/page.tsx": { default: actionsPage }, "./appearance/page.tsx": { default: appearancePage } },
    layouts: {},
    paths: ["/actions", "/appearance"] as const,
});
```

When a main tab changes, `navigate` disposes the previous native view, then calls `router.render` inside `mountNative` for the new path. Both pages receive the store and commands. The source tabs inside **Actions** use a ref for the active catalog. They clear the previous query and cancel its queued search while keeping the selected slot.

## 8. Follow a drop into a secure slot

[The HUD](src/bar/hud.ts) prepares ten secure action buttons and shows the configured number. A drop uses the same `BarCommands` as **Assign** in the editor. [The command](src/bar/commands.ts) validates the cursor payload, saves the new slot, refreshes the HUD, and clears the cursor after success. The HUD uses `createProtectedLayoutUpdate` to defer protected geometry and attribute writes while in combat. Cooldown and texture refreshes use scoped game events.

To test the whole path, drop a known spell on a slot, change the bar to vertical, and run `/reload`. The spell and the layout should both return. Then open the editor and clear the slot through **Actions**.

## Try the starter from a local SDK archive

Use these commands from a checkout of the Kumi SDK when the starter you want is ahead of npm. Pick a workspace where the `__ADDON_NAME__` subfolder is still available. Keep `KUMI_WOW_DOCS` set as in step 1.

```powershell
$workspace = "D:/Addons"
New-Item -ItemType Directory -Force $workspace | Out-Null
$packed = npm pack --json --pack-destination "$workspace" | ConvertFrom-Json
$sdk = Join-Path $workspace $packed[0].filename
Set-Location $workspace
npx --yes --package "$sdk" kumi init __ADDON_NAME__
Set-Location __ADDON_NAME__
npm install --save-dev "$sdk"
npm run check
npm run build
```

The generated project uses the same SDK archive for scaffolding and compilation. Pick up at [Load it in WoW](#2-load-it-in-wow).
