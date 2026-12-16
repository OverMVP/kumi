# Project structure

Open the starter and press **Wave** on the HUD. If the Home page is open, its counter changes too. This guide follows the files behind that interaction.

## Start the addon

The [entry file](../templates/addon/src/app/main.ts) connects the root module and the theme. Kumi owns startup, event dispatch and view cleanup. The starter already contains this call. Adding a feature takes one import in the root module, with no second startup call.

**`src/app/main.ts`**

```ts
import { startAddon } from "@kumi/wow";
import { AppModule } from "./app.module";
import { theme } from "./theme";

export const addon = startAddon(AppModule, { theme });
```

[AppModule](../templates/addon/src/app/app.module.ts) imports the greeting feature and registers the settings window and slash commands. The [Home route](../templates/addon/src/app/routes/%28window%29/home/page.tsx) renders the feature's overview. The HUD belongs to the feature itself, so closing the window leaves the HUD active.

## Follow a click

All paths in this table start at `src/modules/greeting/`.

| File | Responsibility |
| --- | --- |
| [widgets/GreetingHud.tsx](../templates/addon/src/modules/greeting/widgets/GreetingHud.tsx) | Connect the Wave button to `greeting.wave`. Own dragging and the settings shortcut. |
| [model/greeting.store.ts](../templates/addon/src/modules/greeting/model/greeting.store.ts) | Call the service. On success increment `waves`. If the emote fails, show a notice and keep the count. |
| [services/greeting.service.ts](../templates/addon/src/modules/greeting/services/greeting.service.ts) | Choose the emote and compose the greeting from the style, player and wave count. |
| [api/player.api.ts](../templates/addon/src/modules/greeting/api/player.api.ts) | Translate the request into a WoW call. |
| [ui/GreetingCard.tsx](../templates/addon/src/modules/greeting/ui/GreetingCard.tsx) | Display the message, balance and notice. Replay the fade when the count changes. |
| [widgets/GreetingOverview.tsx](../templates/addon/src/modules/greeting/widgets/GreetingOverview.tsx) | Use the same store and card on Home. |

The two cards share one computed message and one animation description. Each card owns its text region and playback. See [allocation best practices](best-practices.md#share-descriptions-keep-playback-local) for the reasoning.

## Decide where code belongs

| If you are adding… | Start here |
| --- | --- |
| A small target display | `src/modules/target/ui/TargetHud.tsx` and `TargetHud.module.css`. Register the component in `target.module.ts`. |
| A complete panel composed from smaller controls | `widgets/` in the owning feature. A single component can live in `ui/` for its entire life. |
| A control used across features | `src/shared/ui/`. Give it typed props and a local stylesheet. [Button.tsx](../templates/addon/src/shared/ui/Button.tsx) is an example. |
| A formatting function without game state | `src/shared/lib/`, as in [format.ts](../templates/addon/src/shared/lib/format.ts). |
| Theme values shared by stylesheets | [src/shared/styles/tokens.css](../templates/addon/src/shared/styles/tokens.css). |
| A settings page | `src/app/routes/(window)/<page>/page.tsx`. Compose the public feature components here. |
| An optional feature | Give it a module directory and a [plugin entry](plugins.md) in `kumi.config.ts`. Playtime contributes a page and a footer extension. |

Create directories when they have a purpose. The [target HUD](../README.md#target-health-hud) needs only a module, a component and a stylesheet. It reads a unit through `kumi/ui`. A custom game query can introduce an `api/` adapter and a service later.

## Share a feature across modules

The [greeting module](../templates/addon/src/modules/greeting/greeting.module.ts) has two different kinds of exports.

- **TypeScript exports** give callers a stable import path for the store and widgets. A route imports `GreetingOverview` from `greeting.module.ts`.
- **Module metadata** registers providers, stores and views. Its `exports` field exposes the service to modules that list `GreetingModule` in their `imports`.

## Where do shared stores go?

A timer and a loot summary can share the current dungeon run. Put the store in the session feature, register it in `SessionModule` and re-export the store factory from `session.module.ts`. Both consumers import that module. Keep each widget's hover state and native refs local.

For the next step, read [modules and services](modules-and-services.md), [stores](stores.md) or the [project rules](rules.md).
