![Kumi - World of Warcraft Addon SDK. TypeScript to Lua 5.1](docs/assets/kumi-prompt.gif)

[![CI](https://github.com/OverMVP/kumi/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/OverMVP/kumi/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40overmvp%2Fkumi?color=36bca2)](https://www.npmjs.com/package/@overmvp/kumi)
[![License](https://img.shields.io/badge/license-MIT-465c76)](LICENSE)

**Build World of Warcraft addons in TypeScript, TSX and CSS.** Kumi compiles your project to Lua 5.1 for Retail and Forever. Players install the resulting addon like any other WoW addon.

[Quick start](#quick-start) · [Target health HUD](#target-health-hud) · [AI skills](#build-with-your-ai-assistant) · [SDK reference](#sdk-reference) · [Discussions](https://github.com/OverMVP/kumi/discussions)

## Why Kumi?

Switch targets while a health bar is moving. The new target has the same HP as the previous one, but the bar is still catching up. The next frame should show the new target's health immediately.

In Lua, you can track the target change separately from the health update and reset the animation yourself. Kumi's [unit model](docs/wow-api.md#headless-unit-health) handles both events. You decide which parts to display.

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

Component setup runs once per mount. A hit updates the bound properties on native WoW frames. Clearing the target hides both regions. When the scope that owns the unit model closes, Kumi releases its event subscriptions.

Want a party monitor? [Reuse the component for each member](docs/course.md#6-party-frames). You can change the layout in CSS, save preferences in a [store](docs/stores.md) and check frequently called functions for [Lua allocations](docs/rules.md#lua-allocation-diagnostics).

## Quick start

You'll need **Node.js 24+ with npm**, **Rust with Cargo** and a [WoW API documentation export](docs/getting-started.md#what-you-need) for your client. Set the path in the terminal you'll use for the build.

**Windows PowerShell**

```powershell
$env:KUMI_WOW_DOCS = "D:/WoW/BlizzardInterfaceCode"
```

**macOS (zsh or Bash)**

```sh
export KUMI_WOW_DOCS="$HOME/WoW/BlizzardInterfaceCode"
```

Create the demo with the latest stable SDK. The project pins the exact version that created it. The first check builds the compiler with Cargo.

```sh
npx --yes @overmvp/kumi@latest init MyAddon
cd MyAddon
npm install
npm run check
```

Choose one build target. Both commands write to `build/addons/`.

| Client | Build | Link destination |
| --- | --- | --- |
| Retail | `npm run build -- --target retail` | `_retail_/Interface/AddOns` |
| Forever | `npm run build -- --target forever` | `_forever_/Interface/AddOns` |

Link the build once, using your client's existing directory. For example, on Windows with Retail you might run the following command.

```sh
npm run link -- "D:/Games/World of Warcraft/_retail_/Interface/AddOns"
```

[More link examples and troubleshooting](docs/getting-started.md#link-the-build)

Enable **MyAddon** in WoW and enter `/myaddon`. Press **Wave** while your character can emote. Watch the counter change in both the HUD and Home. Close Home, wave from the HUD and reopen Home. Both counts should agree.

[Make your first edit](docs/getting-started.md#make-your-first-change) · [Build from a checkout](CONTRIBUTING.md#try-a-local-sdk-build)

## Build with your AI assistant

The starter includes [seven skills](templates/addon/.agents/skills/), [AGENTS.md](templates/addon/AGENTS.md) and [CLAUDE.md](templates/addon/CLAUDE.md). They cover features, UI, state, plugins, WoW API calls, debugging and code review.

Try this request in the demo project.

> Add a "Show wallet" checkbox to the greeting settings. Hide the money on the floating HUD only. Keep the balance visible on Home and remember my choice across reloads. Show me how to verify the change.

The [UI skill](templates/addon/.agents/skills/kumi-ui/SKILL.md) explains how to compose controls. The [store skill](templates/addon/.agents/skills/kumi-store/SKILL.md) covers persistence. Use the [review checklist](templates/addon/.agents/skills/kumi-review/references/checklist.md) to check the lifetime of the new bindings.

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
