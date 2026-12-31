![Kumi - World of Warcraft Addon SDK. TypeScript to Lua 5.1](docs/assets/kumi-prompt.gif)

[![CI](https://github.com/OverMVP/kumi/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/OverMVP/kumi/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40overmvp%2Fkumi?color=36bca2)](https://www.npmjs.com/package/@overmvp/kumi)
[![License](https://img.shields.io/badge/license-MIT-465c76)](LICENSE)

**Build World of Warcraft addons with TypeScript, TSX and CSS.** Kumi compiles your code to optimized Lua 5.1 for Retail and Forever. Reactive bindings update native UI properties in place.

[Build your first addon](#quick-start) · [Explore the SDK](#sdk-reference) · [AI skills](#build-with-your-ai-assistant) · [Discussions](https://github.com/OverMVP/kumi/discussions)

## Why Kumi?

Write your UI as components, share state between windows and ship new features as plugins. Kumi gives you typed WoW APIs, [reactive bindings](docs/reactivity-and-hooks.md) and a [frame scheduler](src/frame-scheduler.ts) from your first build.

### A button that counts clicks

Create `src/modules/greeting/ui/Counter.tsx` in the starter.

```tsx
import { computed, ref } from "@kumi/state";
import { Button } from "../../../shared/ui/Button";

export function Counter() {
    const count = ref(0);
    const label = computed(() => "Clicks: " + count.value);

    function increment() {
        count.value++;
    }

    return <Button label={label} onClick={increment} />;
}
```

Import `Counter` from `../ui/Counter` and place `<Counter />` next to `<GreetingCard />` on [Home](templates/addon/src/modules/greeting/widgets/GreetingOverview.tsx). Each button starts at zero when mounted. Click it and only its label changes.

- Use `ref` for state and read or write it through `.value`.
- Use `computed` for a value that depends on other state. Pass the ref directly to a binding such as `label={label}`.
- Use `watch` when a change should run an action. The [greeting card](templates/addon/src/modules/greeting/ui/GreetingCard.tsx) watches the wave count to replay its fade. The [counter example](examples/Counter.tsx) reacts when a limit is reached.

Handle expected refusals with a typed `Either` or `Result`. Use [onErrorCaptured](docs/reactivity-and-hooks.md#expected-failures-and-unexpected-errors) to observe unexpected failures in a view or store.

Create bindings during component or store setup. A [hook](docs/reactivity-and-hooks.md) called from setup shares its lifetime.

### One wallet across your UI

The starter already formats the balance. To display it elsewhere, reuse its binding and the existing greeting styles.

```tsx
import { storeToRefs } from "@kumi/state";
import styles from "@kumi/styles/modules/greeting/ui/Greeting";
import { useGreetingStore } from "../model/greeting.store";

export function Wallet() {
    const { money } = storeToRefs(useGreetingStore());
    return <span className={styles.money} value={money} />;
}
```

Save this component as `src/modules/greeting/ui/Wallet.tsx` and use it in another greeting view. Loot some gold while Home is closed. When you open it, both balances agree. The [starter store](templates/addon/src/modules/greeting/model/greeting.store.ts) handles `PLAYER_MONEY` once for both views.

### Show casts above enemies

**1. Set up the pool.** Create the [nameplate driver](docs/advanced.md#pooled-nameplate-driver) once in your store. Your adapter supplies each slot with health, identity, cast and aura data. Call `driver.activate()` when the module takes over and `driver.deactivate()` when it restores the stock plates.

```ts
const driver = createNameplatesDriver(adapter, {
    poolSize: 40,
    attachesPerFrame: 2,
});
```

**2. Compose one plate.** Choose the parts you want and style them in a CSS module. Remove `Nameplates.Cast` to hide the cast bar.

```tsx
<Nameplates.Root driver={driver}>
    <Nameplates.Plate className={styles.plate}>
        <Nameplates.Health className={styles.health} />
        <Nameplates.Name className={styles.name} />
        <Nameplates.Cast className={styles.cast} />
        <Nameplates.Auras className={styles.auras} />
    </Nameplates.Plate>
</Nameplates.Root>
```

When eight enemies appear together, the frame scheduler can attach two plates per frame. Each stock plate stays visible until its replacement appears. A health change updates the bar in place. When an enemy leaves, the driver returns its slot to the pool.

**Kumi Forever** uses the same components with custom renderers for its health, cast and aura displays. Its nameplates share one [aura preparation group](docs/wow-api.md#preparing-many-aura-lists) to spread native button setup across frames. The [party frame example](examples/PartyAuras.tsx) shows how two aura profiles can share a budget.

### Extend a HUD with a plugin

The [starter HUD](templates/addon/src/modules/greeting/widgets/GreetingHud.tsx) exposes `<Extensions name="hud.footer" />`. The [Playtime plugin](templates/addon/src/modules/playtime/playtime.module.ts) uses it to add a session timer. Disable the plugin and the timer disappears.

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

The commands below install the latest published SDK. For unreleased changes in `develop`, [build from a local checkout](CONTRIBUTING.md#try-a-local-sdk-build). The project pins the exact version that created it. The first check builds the compiler with Cargo.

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

### Compress large textures

Add `textureCompression: ["src/art/**/*.png"]` to the top level of `kumi.config.ts` to compress matching PNG imports in both dev and release builds. Patterns use forward slashes relative to the project root. For images with up to 256 distinct RGB colors, Forever keeps lossless TGA to preserve transparent effects. Retail can use indexed BLP2 with a separate alpha plane. For larger palettes it uses BC1 for opaque images and BC3 for images with transparency. It keeps the original resolution, power-of-two padding and animation grid.

Block compression is lossy. Use it for artwork and flipbooks, and keep masks, text and pixel art outside the selected paths. Images under 65,536 pixels and unselected imports retain their usual format. Omit the option to disable compression.

## Build with your AI assistant

The starter includes [seven skills](templates/addon/.agents/skills/), [AGENTS.md](templates/addon/AGENTS.md) and [CLAUDE.md](templates/addon/CLAUDE.md). They cover features, UI, state, plugins, WoW API calls, debugging and code review.

Try this request in the demo project.

> Add a "Show wallet" checkbox to the greeting settings. Hide the money on the floating HUD only. Keep the balance visible on Home and remember my choice across reloads. Show me how to verify the change.

The [UI skill](templates/addon/.agents/skills/kumi-ui/SKILL.md) explains how to compose controls. The [store skill](templates/addon/.agents/skills/kumi-store/SKILL.md) covers persistence. Use the [review checklist](templates/addon/.agents/skills/kumi-review/references/checklist.md) to check the lifetime of the new bindings.

## Target health HUD

Add a small target display to the starter in three steps. The module registers a single component from `ui/`. The component reads unit data and its CSS module controls layout.

<details>
<summary>Build the target HUD step by step</summary>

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
import { Module } from "@kumi/core";
import { TargetHud } from "./ui/TargetHud";

@Module({
    id: "target",
    // This view only paints its own unprotected text and health bar.
    views: [{ component: TargetHud, combatUpdates: true }],
})
export class TargetModule {}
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
import { UnitHealthText, useUnit } from "@kumi/ui";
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
import { UnitHealth, UnitHealthText, useUnit } from "@kumi/ui";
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

</details>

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
