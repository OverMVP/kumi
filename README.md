![Kumi — World of Warcraft Addon SDK. TypeScript to Lua 5.1](docs/assets/kumi-prompt.gif)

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

You can develop addons on **Windows** or **macOS**. Install **Node.js 24+** and **Rust with Cargo**. In the terminal you use for builds, set `KUMI_WOW_DOCS` to your client's [Blizzard API documentation export](docs/getting-started.md#what-you-need). Kumi uses it to generate types for functions and events.

This branch contains the **1.0 development candidate**. Start in the repository root, choose the block for your shell and adjust the example path.

**Windows · PowerShell**

```powershell
$env:KUMI_WOW_DOCS = "D:/WoW/BlizzardInterfaceCode"
$archive = (Resolve-Path (npm pack --silent)).Path
```

**macOS · zsh or Bash**

```sh
export KUMI_WOW_DOCS="$HOME/WoW/BlizzardInterfaceCode"
archive="$PWD/$(npm pack --silent)"
```

In the same terminal, create the addon next to the SDK checkout and install the archive you just built. All remaining commands work in PowerShell, zsh and Bash.

```sh
node scripts/kumi-cli.mjs init ../MyAddon
cd ../MyAddon
npm pkg set "devDependencies.@overmvp/kumi=file:$archive"
npm install
```

<details>
<summary>Start with the published npm version</summary>

Use these commands instead of packing the checkout. The [published version](https://www.npmjs.com/package/@overmvp/kumi) may have a different starter or API. Keep the same `KUMI_WOW_DOCS` setting.

```sh
npx --yes @overmvp/kumi init MyAddon
cd MyAddon
npm install
```

</details>

From the addon directory, check the project and build for your client. Use `--target retail` for Retail or `--target forever` for Forever.

```sh
npm run check
npm run build -- --target forever
```

Link the build once to your client's existing `Interface/AddOns` directory. Adjust the installation path and use `_retail_` for Retail.

| Platform | Example command for Forever |
| --- | --- |
| Windows | `npm run link -- "D:/Games/World of Warcraft/_forever_/Interface/AddOns"` |
| macOS | `npm run link -- "/Applications/World of Warcraft/_forever_/Interface/AddOns"` |

Start WoW, enable **MyAddon** and enter `/myaddon` to open the starter window. After editing a file, rebuild and run `/reload` in the game.

## Target health HUD

Add a small target display to the starter in three steps. The module registers a single component from `ui/`. The component reads unit data and its CSS module controls layout.

### 1. Register a view

Start with a label that stays visible even when you have no target. Create the following three files.

**`src/modules/target/ui/TargetHud.module.css`**

```css
.hud {
    width: 240px;
    height: 32px;
}
```

**`src/modules/target/ui/TargetHud.tsx`**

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

**`src/modules/target/target.module.ts`**

```ts
import { Module, ModuleType } from "@kumi/core";
import { TargetHud } from "./ui/TargetHud";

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

Import the new module in the [starter's root module](templates/addon/src/app/app.module.ts).

**`src/app/app.module.ts`**

```diff
 import { GreetingModule } from "../modules/greeting/greeting.module";
+import { TargetModule } from "../modules/target/target.module";
```

Add it to the same module's `imports` array.

**`src/app/app.module.ts`**

```diff
-    imports: [GreetingModule],
+    imports: [GreetingModule, TargetModule],
```

Rebuild and reload. Kumi centers the view on the screen by default.

### 2. Bind the target

Replace the static label with a percentage that follows the current target.

**`src/modules/target/ui/TargetHud.tsx`**

```tsx
import { UnitHealthText, useUnit } from "kumi/ui";
import styles from "./TargetHud.module.css";

export function TargetHud() {
    const target = useUnit("target");

    return (
        <div className={styles.hud} shown={target.visible}>
            <UnitHealthText unit={target} format="percent" />
        </div>
    );
}
```

- **Visibility.** `useUnit("target")` tracks the selected unit. Clearing the target sets `target.visible` to false and hides the entire view.
- **Health.** [`UnitHealthText`](docs/wow-api.md#headless-unit-health) uses the client's percentage formatting. Addon Lua can display restricted combat values without performing arithmetic on them.

### 3. Add a health bar

Replace the styles. [`-kumi-anchor`](docs/styling.md#anchoring-a-hud) places the HUD 120 units below the screen center. The label reserves 48 pixels so switching between 9% and 100% leaves the bar the same width. The [starter theme](templates/addon/src/shared/styles/tokens.css) supplies both color tokens.

**`src/modules/target/ui/TargetHud.module.css`**

```css
.hud {
    -kumi-anchor: center 0 120px;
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

Update the component to render the bar and label together. Both use the same unit model and share its event subscriptions.

**`src/modules/target/ui/TargetHud.tsx`**

```tsx
import { UnitHealth, UnitHealthText, useUnit } from "kumi/ui";
import styles from "./TargetHud.module.css";

export function TargetHud() {
    const target = useUnit("target");

    return (
        <div className={styles.hud} shown={target.visible}>
            <UnitHealth className={styles.bar} unit={target} smooth />
            <UnitHealthText className={styles.label} unit={target} format="percent" />
        </div>
    );
}
```

Run `npm run check`, rebuild and reload. Select a wounded unit, switch to a full-health unit and clear the target. The bar and percentage should follow the same unit, then disappear together.

## SDK reference

[Choose an SDK module](docs/reference.md) or run `npm run docs:api` in the SDK checkout to generate a searchable reference with signatures, examples and Lua scenarios.

[Build one addon in nine chapters](docs/course.md) from a checkbox and settings grid to a target, a nameplate, party and raid frames, and a plugin. Each chapter builds as a complete project.

| Task | Guides and examples |
| --- | --- |
| Set up an addon | [First launch](docs/getting-started.md) · [Project structure](docs/project-structure.md) · [Configuration](docs/configuration.md) · [Starter source](templates/addon/src/) |
| Build a control | [JSX components](docs/components.md) · [Headless checkbox](docs/components.md#style-a-headless-checkbox) · [Keyed lists](docs/components.md#lists) · [Button example](templates/addon/src/shared/ui/Button.tsx) |
| Style and animate a view | [Settings page](docs/styling.md) · [Flexbox](docs/styling.md#flex-and-spacing) · [Grid](docs/styling.md#grid-layout) · [Images and masks](docs/styling.md#gradients-and-image-masks) · [Animation](docs/animation.md) |
| Share and save state | [Reactive JSX](docs/reactivity-and-hooks.md#bindings-in-jsx) · [Shared counter](docs/stores.md) · [Saving across reloads](docs/stores.md#save-state-between-sessions) · [SavedVariables example](examples/archive.ts) |
| Validate settings | [Store-backed forms](docs/forms.md) · [Submit on Save](docs/forms.md#save-only-on-submit) · [Validation API](validate/index.ts) · [Starter settings](templates/addon/src/modules/greeting/widgets/GreetingSettings.tsx) |
| Navigate settings | [File-based routing](docs/windows-and-pages.md) · [Search](docs/search.md) · [Minimap button](docs/minimap.md) |
| Organize features | [Modules and services](docs/modules-and-services.md) · [Optional plugins](docs/plugins.md) |
| Build a combat HUD | [Target health](examples/UnitHealth.tsx) · [Minimap](docs/minimap.md) · [Auras and actions](docs/wow-api.md#secure-buttons) · [Native ownership](docs/advanced.md) |
| Control frame cost | [Allocation best practices](docs/best-practices.md) · [Scheduling](docs/runtime-performance.md) · [Profiler](docs/devtools.md) · [Allocation checks](docs/rules.md#lua-allocation-diagnostics) |

Kumi resolves static structure at build time. Repeated views such as raid frames can share a layout plan while each instance owns its native regions, bindings and cleanup. See [compiler design](docs/compiler.md) and [ownership rules](docs/rules.md#static-structure-and-ownership).

[MIT license](LICENSE) · [Contributing](CONTRIBUTING.md)
