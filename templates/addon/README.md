# __ADDON_NAME__ · Build the Kumi Demo quick bar

Build a World of Warcraft bar for Forever or Retail. It starts with six slots and supports one to ten. Drag in a bag item, a collected toy, or a learned spell such as a Mythic+ dungeon portal. Build the starter first, then follow one assignment and one settings change through the source.

## 1. Create the project with npx

Install Node.js 24 or newer and Rust with Cargo. Get a complete Blizzard UI documentation export for the API your addon uses. In PowerShell, point `KUMI_WOW_DOCS` to that export in the same terminal you use to build.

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
npm run build -- --target forever
```

`init` creates the project folder, pins the SDK in `package.json`, and writes a matching TOC and SavedVariables name. `check` generates any missing WoW declarations and the typed style classes, then runs TypeScript and ESLint. `build` runs Kumi's compiler on `src/app/main.ts` and stages the Lua 5.1 bundle, TOC, and textures together.

## 2. Load it in WoW

`npm run build` defaults to Retail and uses the interface number from the source TOC. Select the client explicitly when needed.

```powershell
npm run build -- --target retail
npm run build -- --target forever
npm run build -- --toc 16001
```

The Forever target writes `## Interface: 16001` to the built TOC. An explicit `--toc` number takes priority over either target. Both options leave the source TOC in place. Build with one target at a time per project. Use `_forever_/Interface/AddOns` in the link command when testing on Forever.

The build produces this folder. Keep the whole addon folder together so the Lua can find its textures.

```text
build/addons/__ADDON_NAME__/
├── __ADDON_NAME__.toc
├── __ADDON_NAME__.lua
├── Assets/Art/
│   ├── Search.tga
│   └── …
└── KumiGenerated/Assets/     Converted image imports
```

For a development install on Windows, create a junction in your client’s `Interface/AddOns` directory. Subsequent builds update the linked addon. For a standalone install, copy the built folder into the same directory. The link command checks for a built folder with a matching TOC and refuses to replace an existing addon folder.

```powershell
$addons = "D:/Games/World of Warcraft/_retail_/Interface/AddOns"
npm run link -- "$addons" --dry-run
npm run link -- "$addons"
```

Enable the addon in WoW and log in. Outside combat, drag an action onto the bar or open the gear, select a slot, and search by name or ID. Switching between **Bags**, **Spells**, and **Toys** clears the search. Toy names follow the client's Toy Box filters. The ID of an owned toy also works. In **Appearance**, change the slot count and drag the grip to move the bar. Rebuild and use `/reload` to see code or style changes. If you copied the addon, copy the new build before reloading.

## 3. Lay out the app and feature module

```text
src/
├── app/
│   ├── main.ts                  Startup and login lifecycle
│   ├── app.module.ts            Root module, imports QuickBarModule
│   └── routes/(settings)/
│       ├── main/page.tsx         /main → ActionsPage
│       └── appearance/page.tsx   /appearance → AppearancePage
├── modules/quick-bar/
│   ├── quick-bar.module.ts      Feature dependencies and public service
│   ├── domain/                  Action IDs, slot rules, and appearance limits
│   ├── model/                   Persisted setup store and catalog search
│   ├── services/                Feature activation, HUD mount, and editor navigation
│   ├── api/                     Thin WoW catalog, persistence and host adapters
│   ├── ui/                      Feature components and SCSS
│   └── widgets/
│       ├── actions/ActionsPage.tsx
│       └── appearance/AppearancePage.tsx
└── shared/
    ├── ui/                      Button, Glyph, SearchField, and Toggle
    ├── api/                     Shared WoW art and error adapters
    └── styles/                  Sass design tokens
```

[The entry point](src/app/main.ts) calls `startAddon(AppModule)`. The runtime activates the [app module](src/app/app.module.ts) after login. The app module imports the feature. A larger addon can add more modules at this boundary.

[QuickBarModule](src/modules/quick-bar/quick-bar.module.ts) registers a decorated service and a named provider for the setup-store factory. The provider passes plain defaults to the persistence adapter. `ModuleType` derives the public service types from the metadata.

```ts
const metadata = {
    id: "kumi/demo/quick-bar",
    providers: [
        { provide: QuickBarStore, inject: [], useFactory: createQuickBarStoreFactory },
        QuickBarService,
    ],
    exports: { quickBar: QuickBarService },
} as const;

@Module(metadata)
export class QuickBarModule extends ModuleType<typeof metadata> {}
```

## 4. Inject a service and mount the feature

[QuickBarService](src/modules/quick-bar/services/quick-bar.service.ts) opens the setup store under its injected scope and mounts the editor and HUD. Both receive the same instance. The store owns slot validation, assignment, cursor drops, and settings writes. Its actions consume the feature's WoW adapters.

```ts
@Injectable()
export class QuickBarService {
    constructor(
        @Inject(addonRuntime) private readonly runtime: Runtime,
        @Inject(moduleEvents) private readonly events: EventApi,
        @Inject(moduleScope) private readonly scope: RuntimeScope,
        @Inject(QuickBarStore) private readonly useStore: BarStoreFactory,
    ) {}
    // onModuleInit opens the editor and requests the protected HUD mount.
}
```

In this provider `@Inject` names the runtime, event API, scope, and store factory tokens explicitly. A decorated service class can also infer the token for a concrete constructor parameter imported as a value. Add a new service by decorating its class with `@Injectable()` and listing it in the module's `providers`. Use the injected scope for subscriptions and cleanup. Bring the constructor's tokens into scope in the module that provides the class so the compiler can resolve them. The starter enables TypeScript's `experimentalDecorators`. Kumi compiles the declarations and constructor bindings as part of the native build.

## 5. Compose shared controls and feature SCSS

[The editor shell](src/modules/quick-bar/widgets/EditorLayout.tsx) supplies the close callback and the context-specific style to [Button](src/shared/ui/Button.tsx). [Glyph](src/shared/ui/Glyph.tsx) renders a reusable texture. TSX uses Kumi's automatic JSX configuration.

```tsx
<Button className={styles.close} accessibleLabel="Close" onClick={props.close}>
    <Glyph name="Close" size={17} />
</Button>
```

[QuickBar.module.scss](src/modules/quick-bar/ui/QuickBar.module.scss) defines the editor layout, slot styles, and close button variant. Shared controls use [Controls.module.scss](src/shared/ui/Controls.module.scss). Both import [shared Sass tokens](src/shared/styles/_tokens.scss).

```scss
.close {
    width: 26px;
    height: 26px;
    background-color: $header;
    border-radius: 4px;
}

.close:hover {
    background-color: $raised;
}
```

Kumi makes every `.module.scss` under `src/` available under `@kumi/styles`. For example, import `QuickBar.module.scss` from `@kumi/styles/modules/quick-bar/ui/QuickBar`. Edit the hover color and rebuild to see it in the client. The header uses a solid fill and a border radius from SCSS. The editor uses a uniform one-pixel border. Kumi selects native sliced textures when the artwork, geometry and client support them, then updates colors on the existing regions.

### Adapt the layout

The editor fills its host up to the preferred width in `QuickBar.module.scss`. Slot buttons wrap as the editor narrows. To share a breakpoint between Sass and the native view, add it to [the breakpoint tokens](src/shared/styles/breakpoints.tokens.scss), then use the Sass variable in a media query. The build supplies the same values to `mountNative`. This example changes padding when the editor fits into a smaller space.

```scss
@media (max-width: breakpoints.$compact) {
    .body { padding: 12px 10px 0; }
}
```

Media rules use plain local classes. The compiler reports unsupported queries and unknown breakpoints with their stylesheet location.

### Package textures

[Glyph](src/shared/ui/Glyph.tsx) imports [the close icon PNG](src/shared/assets/close.png) and passes the image to JSX. To add your own image, put the file in `src/shared/assets`, import it relative to its component, and use it as the `src` of an `<image>`. The native compiler converts it to a WoW texture in `KumiGenerated/Assets` during `npm run build`.

```tsx
import closeIcon from "../assets/close.png";

<image src={closeIcon} width={17} height={17} />;
```

The demo includes ready-to-use artwork in `Assets/Art/`. Kumi ships `Assets/` along with the addon. [ActionIcon](src/modules/quick-bar/ui/ActionIcon.tsx) shows the other common case, a texture that comes from the game as a FileID.

## 6. Bind the form to saved state

[The setup store](src/modules/quick-bar/model/quick-bar.store.ts) uses `defineStore("quick-bar", setup, { persist: { pick: ["state"], storage } })`. The setup function holds the persisted snapshot in one `ref` and exposes computed fields such as `store.count`. A `watch` keeps the transient selected slot inside the visible range. The HUD uses `storeToRefs(store)` to pass reactive fields to JSX. The named module provider supplies the storage adapter. Opening the store under the module scope restores saved state before the editor or HUD reads it. [Slot rules](src/modules/quick-bar/domain/slots.ts) handle visible slot selection and the saved action format. [Appearance rules](src/modules/quick-bar/domain/appearance.ts) provide the defaults and ranges used by the store and the form. Both operate on plain values.

[The storage adapter](src/modules/quick-bar/api/storage.ts) keeps the flat `bar` record in the `__ADDON_DB__` table named by [the TOC](__ADDON_NAME__.toc). A command that changes several fields, such as a drag that saves both coordinates, replaces the state once. The reactive snapshot changes only after storage accepts the write.

[The appearance page](src/modules/quick-bar/widgets/appearance/AppearancePage.tsx) reads the setup store through `useForm` and passes its guarded action as `commit`. The [appearance fields](src/modules/quick-bar/ui/appearance/AppearanceFields.tsx) read the controller from the nearest `Form`. Spread `register(name)` into the controlled component. [RangeSlider](src/modules/quick-bar/ui/appearance/RangeSlider.tsx) takes the reactive value and the change handler as props. Labels and ranges come from [the appearance configuration](src/modules/quick-bar/model/appearance-controls.ts).

```tsx
const form = useForm<Appearance>({
    defaultValues: DEFAULT_APPEARANCE,
    values: props.store,
    commit: props.store.updateAppearance,
});

<Form form={form}>{() => <AppearanceFields disabled={props.locked} />}</Form>
```

The controller validates edits and sends each change to `store.updateAppearance`. The HUD follows the saved state. A range input saves each valid change and marks the field touched at the end of the pointer adjustment. A lower slot count hides extra slots and preserves their saved actions. **Reset** resets appearance and keeps assignments. WoW writes SavedVariables to disk on a normal logout or UI reload.

For an input whose props match the registered field, spread the binding. The search box receives the reactive value, change and blur handlers, and focus ref together. Its `onEdit` callback schedules the catalog lookup after the form receives the text.

```tsx
const searchForm = useForm({ defaultValues: { query: "" } });
const query = searchForm.register("query");

<SearchField {...query} label="Action name or ID" placeholder="Search by name or ID" onEdit={queueSearch} />
```

Use `<Form form={form}>` to share a controller with nested components. `useFormContext<State>()` returns a `Result` containing that controller. Use `useFormField` when a custom control also needs reactive `error`, `dirty`, or `touched` state. Pass the controller explicitly as the second argument, or read the field through the nearest `Form` when it is omitted.

## 7. Route between Actions and Appearance

The file router reads `src/app/routes` and generates `build/routes/index.ts` and `build/routes/paths.ts`. A group such as `(settings)` organizes files without adding a URL segment. [The main route](src/app/routes/%28settings%29/main/page.tsx) maps to `/main` and renders the feature's `ActionsPage`.

```tsx
export default function renderActions(this: void, props: EditorContext) {
    return <ActionsPage {...props} />;
}
```

[The editor service](src/modules/quick-bar/services/mount-quick-bar-editor.tsx) uses the generated router and `RoutePath`. The layout reads the active path and calls `navigate` through `useNavigation<RoutePath>()`. To add a screen, add a `page.tsx` under `src/app/routes` and render the feature screen from the feature's `widgets/` directory, run `npm run check` to regenerate the paths, and add its navigation button in `EditorLayout`.

The editor mounts its layout once and renders each route on its first visit with the shared store. The layout maps the visited pages to JSX and uses the route path as each page's key. Each visit opens an activity scope. Leaving Actions cancels outstanding search work and releases catalog subscriptions. Returning reuses the controls with a cleared search. Clicking the active tab preserves the current search. The [Actions editor](src/modules/quick-bar/widgets/actions/use-action-editor.ts) uses a local ref for the active Bags, Spells or Toys source. The page composes `SlotPicker`, `ActionSearch` and `SearchResults` inside the shared editor layout. Switching source clears the search and cancels its pending job while preserving the selected slot. [The model search](src/modules/quick-bar/model/search.ts) matches readable entries from the [catalog adapter](src/modules/quick-bar/api/search.ts). The slot picker has stable `key` props and renders only the current count. A slot button opts into `directKeyedLayout` so it participates directly in the CSS flow of the picker row.

## 8. Follow a drop into a secure slot

[The JSX HUD](src/modules/quick-bar/ui/hud/QuickBarHud.tsx) composes ten keyed [action slots](src/modules/quick-bar/ui/hud/HudActionSlot.tsx), two controls, and a tray. Each slot binds its visibility to the configured count. A drop calls the same store that handles **Assign** in the editor. The store validates the payload, saves the new slot, and clears the cursor on success. Declare FileID art with `<texture>`, countdowns with `<cooldown>`, and secure activation with a button's `secureAction` binding. [The host adapter](src/modules/quick-bar/api/hud.ts) exposes the SDK's protected mount. The renderer owns native button identity, writes and combat deferral. `useActionBarLayout` binds the HUD to the saved count, size, orientation and position. It reads spacing from the compiled SCSS and snaps geometry using the current UI scale. `deferContentUntilShown` keeps each native slot ready and mounts its icon, cooldown and CSS paint on first show.

```tsx
<button
    {...layout.slot(slot)}
    unstyled
    className={styles.hudSlot}
    secureAction={action}
    onReceiveDrag={receive}
    deferContentUntilShown
>
    <ActionIcon size={layout.iconSize} read={readIcon} />
    <cooldown anchor={COOLDOWN_ANCHOR} width={layout.cellSize} height={layout.cellSize} value={timing} />
</button>
```

To test the whole path, drop a learned spell on a slot, switch to a vertical bar, and run `/reload`. The spell and the layout should both return. Then open the editor and clear the slot through **Actions**.

[Project conventions](AGENTS.md) record the slice boundaries and decorator conventions. `npm run check` enforces import direction, decorator-based modules, and the WoW boundary. Use `@kumi/wow` for native access inside `api/`.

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
npm run build -- --target forever
```

The generated project uses the same SDK archive for scaffolding and compilation. Pick up at [Load it in WoW](#2-load-it-in-wow).
