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
import { Inject, Injectable, moduleScope, type RuntimeScope } from "@kumi/core";
import { moduleEvents, type EventApi } from "@kumi/wow";

@Injectable()
export class CombatLog {
    constructor(
        @Inject(moduleEvents) private readonly events: EventApi,
        @Inject(moduleScope) private readonly scope: RuntimeScope,
    ) {}
}
```

## A module

```ts
import { Module, ModuleType } from "@kumi/core";

const metadata = {
    id: "greeting",
    imports: [],                       // modules this one needs
    providers: [GreetingService],      // services it creates
    stores: [useGreetingStore],        // stores it owns
    views: [GreetingHud],              // components shown on screen while it runs
    exports: { greeting: GreetingService },
} as const;

@Module(metadata)
export class GreetingModule extends ModuleType<typeof metadata> {}
```

| Field | Meaning |
| --- | --- |
| `id` | A unique name. Two modules with the same ID are an error. |
| `imports` | Modules to start first. Their exported services become available to this module. |
| `providers` | Services and other values this module creates. |
| `stores` | Stores this module owns. They open when the module starts and can `inject` its services. See [Stores](stores.md). |
| `views` | Components Kumi shows on screen while the module runs, such as a HUD panel. |
| `window` | The addon window. Only the app module declares it. See [Windows and pages](windows-and-pages.md). |
| `pages` | Pages this module adds to the window. |
| `extensions` | Components this module adds to an extension point, such as a panel footer. |
| `exports` | Services other modules may use. |

Kumi starts modules in import order when the player logs in, and stops them when the addon stops.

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
