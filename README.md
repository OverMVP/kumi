![Kumi — World of Warcraft Addon SDK. TypeScript to Lua 5.1](docs/assets/kumi-terminal.svg)

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#target-health-hud">Target health HUD</a> ·
  <a href="#sdk-reference">SDK reference</a> ·
  <a href="docs/sdk-1.md">Migration to 1.0</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

**Kumi is a TypeScript SDK for World of Warcraft addons.** Its [compiler](docs/compiler.md) turns TypeScript, JSX and CSS modules into Lua 5.1 for Retail and Forever. A [reactive graph](docs/reactivity-and-hooks.md) inspired by Alien Signals connects state to native WoW frames. When a unit loses health, Kumi updates the bound bar and text without running the component again.

The SDK includes a headless UI kit, a state manager, a file-based router, forms and schema validation. [Kumi’s ESLint rules](docs/rules.md) check module boundaries and flag allocations in frequently called code. The starter ships with instructions for [Codex](templates/addon/AGENTS.md) and [Claude Code](templates/addon/CLAUDE.md) plus [project skills](templates/addon/.agents/skills/) for building, debugging and reviewing addons.

## Quick start

Install **Node.js 24+** and **Rust with Cargo**. Set `KUMI_WOW_DOCS` to the [Blizzard API documentation export](docs/getting-started.md#what-you-need) for your client. Kumi uses it to generate types for functions and events.

This branch contains the **1.0 development candidate**. To follow the example with the same SDK, run these commands from the repository root in PowerShell.

```powershell
$env:KUMI_WOW_DOCS = "D:/WoW/BlizzardInterfaceCode"
$package = (Resolve-Path (npm pack --silent)).Path
node scripts/kumi-cli.mjs init ../MyAddon
Set-Location ../MyAddon
npm pkg set "devDependencies.@overmvp/kumi=file:$package"
npm install
```

<details>
<summary>Start with the published npm version</summary>

Use these commands instead of packing the checkout. The [published version](https://www.npmjs.com/package/@overmvp/kumi) may have a different starter or API. Keep the same `KUMI_WOW_DOCS` setting.

```powershell
npx --yes @overmvp/kumi init MyAddon
Set-Location MyAddon
npm install
```
</details>

From the addon directory, check the project, build it and link the output to the client once.

```powershell
npm run check
npm run build -- --target forever
npm run link -- "D:/Games/World of Warcraft/_forever_/Interface/AddOns"
```

For Retail, use `--target retail` and your `_retail_/Interface/AddOns` directory. Start WoW, enable **MyAddon** and enter `/myaddon` to open the starter window. After editing a file, rebuild and run `/reload` in the game.

## Target health HUD

Add a small target display to the starter in three steps. All new files live in `src/modules/target/`. The module registers the view, the widget reads unit data, and the CSS module controls its layout.

### 1. Register a view

Create **`widgets/TargetHud.module.css`** and **`widgets/TargetHud.tsx`**. Start with a label that stays visible even when you have no target.

```css
.hud {
    width: 240px;
    height: 32px;
}
```

```tsx
import styles from "./TargetHud.module.css";

export function TargetHud() {
    return (
        <div className={styles.hud}>
            <span>Target HUD</span>
        </div>
    );
}
```

Create **`target.module.ts`** alongside the `widgets` directory.

```ts
import { Module, ModuleType } from "@kumi/core";
import { TargetHud } from "./widgets/TargetHud";

@Module({
    id: "target",
    providers: [],
    // This view only paints its own unprotected text and health bar.
    views: [{ component: TargetHud, combatUpdates: true }],
    exports: {},
})
export class TargetModule extends ModuleType {}
```

`combatUpdates: true` lets an existing view update its own visuals in combat. Keep [protected input and borrowed frames](docs/modules-and-services.md#updating-a-visual-hud-during-combat) in a separate view.

Apply these changes to [`src/app/app.module.ts`](templates/addon/src/app/app.module.ts). Rebuild and reload. The label appears at the center of the screen.

```diff
 import { GreetingModule } from "../modules/greeting/greeting.module";
+import { TargetModule } from "../modules/target/target.module";
```

```diff
-    imports: [GreetingModule],
+    imports: [GreetingModule, TargetModule],
```

### 2. Bind the target

Replace **`widgets/TargetHud.tsx`** with the following code.

```tsx
import { UnitHealthText, useUnit } from "kumi/ui";
import styles from "./TargetHud.module.css";

export function TargetHud() {
    const target = useUnit("target");

    return (
        <div className={styles.hud} anchor={{ point: "CENTER", y: -120 }} shown={target.visible}>
            <UnitHealthText unit={target} format="percent" />
        </div>
    );
}
```

- **Placement.** The root view is anchored to `UIParent`. The two center points align, then `y: -120` moves the HUD down by 120 UI units. Use CSS for the layout inside that frame.
- **Visibility.** `useUnit("target")` tracks the selected unit. Clearing the target sets `target.visible` to false and hides the entire view.
- **Health.** [`UnitHealthText`](docs/wow-api.md#headless-unit-health) uses the client's percentage formatting. Addon Lua can display restricted combat values without performing arithmetic on them.

### 3. Add a health bar

Replace **`widgets/TargetHud.module.css`**. The label reserves 48 pixels so switching between 9% and 100% leaves the bar the same width. The [starter theme](templates/addon/src/shared/styles/tokens.css) supplies both color tokens.

```css
.hud {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 240px;
    height: 32px;
    padding: 8px;
    background-color: var(--color-panel);
    border-radius: 6px;
}

.bar {
    flex-grow: 1;
    height: 12px;
    color: #43d5bb;
}

.label {
    width: 48px;
    text-align: right;
    color: var(--color-text);
}
```

Replace **`widgets/TargetHud.tsx`**. Both components use the same unit model and share its event subscriptions.

```tsx
import { UnitHealth, UnitHealthText, useUnit } from "kumi/ui";
import styles from "./TargetHud.module.css";

export function TargetHud() {
    const target = useUnit("target");

    return (
        <div className={styles.hud} anchor={{ point: "CENTER", y: -120 }} shown={target.visible}>
            <UnitHealth className={styles.bar} unit={target} smooth />
            <UnitHealthText className={styles.label} unit={target} format="percent" />
        </div>
    );
}
```

Run `npm run check`, rebuild and reload. Select a wounded unit, switch to a full-health unit and clear the target. The bar and percentage should follow the same unit, then disappear together.

## SDK reference

| Task | Guides and examples |
| --- | --- |
| Set up an addon | [Project structure](docs/project-structure.md) · [Configuration](docs/configuration.md) · [Starter source](templates/addon/src/) |
| Build a control | [Headless UI kit](ui/index.ts) · [JSX components](docs/components.md) · [Button example](templates/addon/src/shared/ui/Button.tsx) |
| Style and animate a view | [Flexbox](docs/styling.md#flex-and-spacing) · [Grid](docs/styling.md#grid-layout) · [Images and masks](docs/styling.md#gradients-and-image-masks) · [Animation](docs/animation.md) |
| Share and save state | [Reactive JSX](docs/reactivity-and-hooks.md#bindings-in-jsx) · [Stores](docs/stores.md) · [SavedVariables example](examples/archive.ts) |
| Validate settings | [Forms](docs/forms.md) · [Validation API](validate/index.ts) · [Starter settings](templates/addon/src/modules/greeting/widgets/GreetingSettings.tsx) |
| Navigate settings | [File-based routing](docs/windows-and-pages.md) · [Search](docs/search.md) · [Minimap button](docs/minimap.md) |
| Organize features | [Modules and services](docs/modules-and-services.md) · [Optional plugins](docs/plugins.md) |
| Build a combat HUD | [Unit frames, auras and actions](examples/CombatParts.tsx) · [WoW API](docs/wow-api.md) |
| Control frame cost | [Scheduling](docs/runtime-performance.md) · [Profiler](docs/devtools.md) · [Allocation checks](docs/rules.md#lua-allocation-diagnostics) |

Kumi resolves static structure at build time. Repeated views such as raid frames can share a layout plan while each instance owns its native regions, bindings and cleanup. See [compiler design](docs/compiler.md) and [ownership rules](docs/rules.md#static-structure-and-ownership).

[MIT license](LICENSE) · [Contributing](CONTRIBUTING.md)
