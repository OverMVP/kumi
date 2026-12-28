# Modules and services

The starter shows a greeting on **Home** and on the HUD. Both displays need the same player, message and wave count. Follow one click through the existing files, then use the same structure for another feature.

## A service

1. **Wave** in [GreetingHud.tsx](../templates/addon/src/modules/greeting/widgets/GreetingHud.tsx) calls `greeting.wave`.
2. The [store](../templates/addon/src/modules/greeting/model/greeting.store.ts) captures `inject(GreetingService)` during setup. Its action asks the service to perform the emote. A failed request sets the notice without incrementing the count.
3. [GreetingService](../templates/addon/src/modules/greeting/services/greeting.service.ts) calls [player.api.ts](../templates/addon/src/modules/greeting/api/player.api.ts) for game data. Its `message` method formats plain arguments and reads no UI state.
4. The store's computed message feeds both cards. Wave on the HUD, then open Home. Both messages should show the same count.

The [starter's ESLint rule](../templates/addon/config/eslint/architecture/module-boundaries.rule.ts) keeps runtime imports from a feature's `services/` out of its `ui/` and `widgets/`. A component can still use `import type { GreetingStyle } from "../services/greeting.service"`. For a pure formatter, export a function from a utility file and use it directly.

## Use a service in a model hook

The preview button can show a sample greeting without changing the saved style or the wave count. Capture the service once when the component calls the hook. The click handler can then ask for the current player without opening a store.

**`src/modules/greeting/model/useGreetingPreview.ts`**

```ts
import { inject } from "@kumi/state";
import { GreetingService } from "../services/greeting.service";

export function useGreetingPreview() {
    const greetings = inject(GreetingService);
    return () => greetings.message("pirate", greetings.player(), 0);
}
```

**`src/modules/greeting/ui/GreetingPreview.tsx`**

```tsx
import { ref } from "@kumi/state";
import { Button } from "../../../shared/ui/Button";
import { useGreetingPreview } from "../model/useGreetingPreview";

export function GreetingPreview() {
    const preview = useGreetingPreview();
    const label = ref("Preview greeting");
    function show() {
        label.value = preview();
    }
    return <Button label={label} onClick={show} />;
}
```

Render `<GreetingPreview />` in `GreetingOverview.tsx`. Home is a file route, so the module that owns the window must import `GreetingModule`, which exports `GreetingService`. The starter already does this.

Kumi resolves services from the module that declared a HUD view, module page or extension. File routes and the window layout use the window module. A hook can access that owner's providers and services exported by its imports. A component's directory has no effect on provider lookup.

Call the hook synchronously during setup. In later clicks, timers and events, use the captured operation. The starter checks direct `inject()` calls in `ui/` and `widgets/`. For shared state such as the wave count, keep using a [registered store](stores.md).

## A module

This is the original starter file. If you have already added a counter or Find, keep their registrations.

**`src/modules/greeting/greeting.module.ts`**

```ts
import { Module, ModuleType, type ModuleMetadata } from "@kumi/core";
import { useGreetingStore } from "./model/greeting.store";
import { GreetingService } from "./services/greeting.service";
import { GreetingHud } from "./widgets/GreetingHud";

// The module file is the feature's public API: what it provides, owns, shows and exports.
export { useGreetingStore } from "./model/greeting.store";
export { GreetingOverview } from "./widgets/GreetingOverview";
export { GreetingSettings } from "./widgets/GreetingSettings";

const metadata = {
    id: "greeting",
    providers: [GreetingService],
    stores: [useGreetingStore],
    views: [GreetingHud],
    exports: { greeting: GreetingService },
} as const satisfies ModuleMetadata;

@Module(metadata)
export class GreetingModule extends ModuleType<typeof metadata> {}
```

There are two export lists. TypeScript exports let a route import `GreetingSettings` through the module's public entry. The metadata's `exports` make a service available for injection by importing modules. `ModuleType<typeof metadata>` carries those service types to consumers. Both `providers` and `exports` are optional. Omit either when empty. A module that keeps its services private can be a plain class. Existing subclasses of `ModuleType` still work.

```ts
@Module({ id: "home" })
export class HomeModule {}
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

Import the provider's module wherever its services are required. Resolving the same dependency through multiple imports shares its active instance. Registering the provider class again in another module changes ownership. For example, when Home and the HUD share a wave count, both call the same store. Neither page has to construct a service.

## Lifecycle

Providers can request other services through constructor parameters. For values with no class identity, create a stable `serviceToken` once and use that same token in a factory provider and the consumer's `@Inject` decorator. Declare the factory's inputs in its `inject` list, in argument order.

| Work | Owner |
| --- | --- |
| Initialize a service or reject startup | `onModuleInit` can report a failed result. Clean up partial initialization in `onModuleDestroy`. |
| Listen for game events throughout the module's life | An `@OnEvent` method on an `@Injectable()` provider. Kumi releases subscriptions on teardown. |
| Update a store from game events | Call `useEvent` in setup as the greeting store does for money and player level. |
| Run only while a page is active | Register [page activation](windows-and-pages.md#page-activation) in the routed component. |

A second request for the same running module should preserve the store and its subscriptions. A second page owner claiming an existing path is an error. When debugging a duplicate update, first check whether both a service and a component subscribe to the same event.

## Updating a visual HUD during combat

The [target HUD](../README.md#target-health-hud) declares a visual view with `combatUpdates: true`.

Use `combatUpdates: true` on a view that only updates its own unprotected visuals, such as a cast bar's visibility, text, textures and progress. Kumi rejects secure JSX, native slots, portals and host-supplied frame factories in that subtree. Before running update jobs in combat it checks that the mounted root still has a readable, unprotected state.

Mounting, disposal and the `replaces` callbacks wait until combat ends. Leave secure controls and borrowed native frames under the default protected lifecycle. Code in refs and callbacks must follow the same limits.

## Replacing a Blizzard frame

Use one owner for each replacement. Keep the two callbacks, `disable` and `restore`, in the feature's adapter and list the pair in the same module's `replaces` as its view. Capture only the state the adapter changes. Restoring a native frame should reverse those changes even if the disable step failed halfway. Avoid calling an unrelated Blizzard refresh during restoration.

Kumi mounts the declared views before calling `disable`. For `feature: true` modules, this starts when the feature is enabled. On unload or failed takeover, Kumi calls `restore` in reverse order for every attempted adapter, then disposes the views. These operations wait until combat ends when needed. Stopping a pending mount leaves the Blizzard frame untouched. If a restore fails, Kumi reports the failure, retains the current views and retries the failed adapters before the next takeover by that module.

## Starting the addon

The starter already provides the entry point. Keep one call for the whole application.

**`src/app/main.ts`**

```ts
import { startAddon } from "@kumi/wow";
import { AppModule } from "./app.module";
import { theme } from "./theme";

export const addon = startAddon(AppModule, { theme });
```

The [root module](../templates/addon/src/app/app.module.ts) imports the greeting feature and declares the [settings window](windows-and-pages.md). [Plugins](plugins.md) start through the addon manifest. Importing them from the root would make an optional feature a required dependency.

`startAddon` reports startup failures through its result. On success, `addon.value.activation.value` holds the root module result once activation finishes. `prepare` runs before the first module view mounts. `onReady` runs after startup with the phase `"login"` or `"immediate"` when loaded after login. Keep page-specific work in the page so it can stop earlier.
