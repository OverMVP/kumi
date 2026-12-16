# Modules and services

A **module** describes one feature: what it provides, what it needs, what it shows and what it shares. A **service** is a class with the feature's logic. Kumi creates services for you and passes each one what it needs. This is called dependency injection.

## A service

```ts
import { Injectable } from "@kumi/core";
import { readMoney, readPlayerName } from "../api/player.api";

@Injectable()
export class GreetingService {
    player() {
        return { name: readPlayerName() ?? "adventurer" };
    }

    money() {
        return readMoney();
    }
}
```

A service is plain logic. It calls the feature's `api/` functions for WoW data and never touches stores or UI.

A service can ask for other services in its constructor:

```ts
@Injectable()
export class LootService {
    constructor(private readonly prices: PriceService) {}
}
```

When the dependency is a token instead of a class, name it with `@Inject`:

```ts
import { Inject, Injectable, moduleScope, type Lifetime } from "@kumi/core";
import { moduleEvents, type EventApi } from "@kumi/wow";

@Injectable()
export class CombatLog {
    constructor(
        @Inject(moduleEvents) private readonly events: EventApi,
        @Inject(moduleScope) private readonly scope: Lifetime,
    ) {}
}
```

## A module

```ts
import { Module, ModuleType, type ModuleMetadata } from "@kumi/core";

const metadata = {
    id: "greeting",
    imports: [],                       // modules this one needs
    providers: [GreetingService],      // services it creates
    stores: [useGreetingStore],        // stores it owns
    views: [GreetingHud],              // components shown on screen while it runs
    exports: { greeting: GreetingService },
} as const satisfies ModuleMetadata;

@Module(metadata)
export class GreetingModule extends ModuleType<typeof metadata> {}
```

`ModuleMetadata` requires `id`, `providers` and `exports`. Use `providers: []` and `exports: {}` when they are empty. All other fields are optional. Give modules that export services a named manifest so `ModuleType<typeof metadata>` exposes their types.

For a module with no exported services, pass the object directly to the decorator:

```ts
import { Module, ModuleType } from "@kumi/core";

@Module({
    id: "greetingHud",
    providers: [],
    views: [GreetingHud],
    exports: {},
})
export class GreetingHudModule extends ModuleType {}
```

| Field | Meaning |
| --- | --- |
| `id` | A unique name. Two modules with the same ID are an error. |
| `imports` | Modules to start first. Their exported services become available to this module. |
| `providers` | Services and other values this module creates. |
| `stores` | Stores this module owns. They open when the module starts and can `inject` its services. See [Stores](stores.md). |
| `views` | Components Kumi shows on screen while the module runs, such as a HUD panel. |
| `replaces` | Adapters for Blizzard frames displaced by these views. Requires at least one view. |
| `window` | The addon window. Only the app module declares it. See [Windows and pages](windows-and-pages.md). |
| `pages` | Pages this module adds to the window. |
| `extensions` | Components this module adds to an extension point, such as a panel footer. |
| `exports` | Services other modules may use. |

Kumi starts modules in import order when the player logs in, and stops them when the addon stops.

## Updating a visual HUD during combat

```ts
const metadata = {
    id: "cast-bar-hud",
    providers: [],
    views: [{ component: CastBarHud, strata: "LOW", combatUpdates: true }],
    exports: {},
} as const;
```

Use `combatUpdates: true` on a view that only updates its own unprotected visuals, such as a cast bar's visibility, text, textures and progress. Kumi rejects secure JSX, native slots, portals and host-supplied frame factories in that subtree. Before running update jobs in combat it checks that the mounted root still has a readable, unprotected state.

Mounting, disposal and the `replaces` callbacks wait until combat ends. Leave secure controls and borrowed native frames under the default protected lifecycle. Code in refs and callbacks must follow the same limits.

## Replacing a Blizzard frame

Declare the replacement in the same module as its view. Export named callbacks from the feature's WoW adapter.

```ts
const metadata = {
    id: "player-frame",
    providers: [],
    exports: {},
    views: [PlayerFrameHud],
    replaces: [{ disable: disableBlizzardPlayerFrame, restore: restoreBlizzardPlayerFrame }],
} as const;
```

Kumi mounts the declared views before calling `disable`. For `feature: true` modules, this starts when the feature is enabled. On unload or failed takeover, Kumi calls `restore` in reverse order for every attempted adapter, then disposes the views. These operations wait until combat ends when needed. Stopping a pending mount leaves the Blizzard frame untouched. If a restore fails, Kumi reports the failure, retains the current views and retries the failed adapters before the next takeover by that module.

In `disable`, capture the original visibility and subscriptions for the particular frame, including every unit filter, then hide it and unregister all its events. In `restore`, use that snapshot directly. Restoration may run after the feature's services and subscriptions have stopped. It must be safe after a partial disable or a prior failed restore. A target-specific Blizzard reset can restore subscriptions where the client provides one. Both callbacks are synchronous and can return `Result<void>` to report a failure.

Each Blizzard frame must have one replacement owner. Assign shared event drivers to the module that takes over their full responsibility.

## Lifecycle

A service can run code when its module starts or stops:

```ts
@Injectable()
export class Announcer {
    onModuleInit() { /* the module started */ }
    onModuleDestroy() { /* the module stopped */ }
}
```

## Reacting to WoW events in a service

```ts
import { OnEvent } from "@kumi/wow";

@Injectable()
export class ZoneWatcher {
    @OnEvent("ZONE_CHANGED_NEW_AREA")
    zoneChanged() { /* ... */ }
}
```

Kumi subscribes while the module runs and unsubscribes when it stops. In stores and components, use the `useEvent` hook instead. See [Reactivity and hooks](reactivity-and-hooks.md).

## Values that are not classes

Use `serviceToken` and a provider object for a value created by a function:

```ts
export const Clock = serviceToken<{ now(this: void): number }>("my-addon/clock");

function createClock(this: void) {
    return { now: () => readGameTime() };
}

const metadata = {
    id: "clock",
    providers: [{ provide: Clock, inject: [], useFactory: createClock }],
    exports: { clock: Clock },
} as const;
```

## Starting the addon

```ts
// src/app/main.ts
import { startAddon } from "@kumi/wow";
import { AppModule } from "./app.module";
import { theme } from "./theme";

export const addon = startAddon(AppModule, { theme });
```

The root module imports the features. Plugins are not imported: Kumi starts them itself. See [Plugins](plugins.md).
Kumi owns the runtime, frame driver and module container. Check the returned result for startup errors. On success, `addon.value.activation.value` holds the root module result once activation finishes.

- Use `prepare(context)` for theme setup or early event subscriptions. It runs before the first module view mounts.
- Use `onReady(context, phase)` to resolve features after the root module starts. The phase is `"login"` for normal login or `"immediate"` for an addon loaded after login.
- The context provides `features.resolve`, `features.setFeatureEnabled`, `events` and an addon-owned `scope`. The latter is a child lifetime. Use a component or module lifetime for work that should stop sooner.

When a selection changes the required event subscriptions, call `startActivity(owner, setup)` from `@kumi/core`. Hooks called by setup belong to a child lifetime. Save the activity on success and call its `dispose()` before replacing it. The parent releases remaining subscriptions on teardown. A thrown setup error releases partial subscriptions immediately.
