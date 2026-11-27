# State and persistence

Use `ref` for local state. A composable can create a fresh ref for each mounted view and return actions for the component to call. Use the view's scope for computed values and effects that need cleanup.

For state shared within a feature, create a store in the module's `providers`. The container initializes it once. Expose only the fields and actions that another module needs through `exports`.

```ts
import { Module, ModuleType, moduleInput, serviceToken } from "@kumi/core"
import { createStateStore, type StoreStorage } from "@kumi/state"

interface Preferences {
    showHints: boolean
    scale: number
}

const defaults: Preferences = { showHints: true, scale: 100 }
export const PreferencesStorage = moduleInput<StoreStorage<Preferences>>("example/preferences/storage")

function openPreferences(this: void, storage: StoreStorage<Preferences>) {
    return createStateStore(defaults, storage)
}

const PreferencesStore = serviceToken<ReturnType<typeof openPreferences>>("example/preferences")
const metadata = {
    id: "example/preferences",
    providers: [{ provide: PreferencesStore, inject: [PreferencesStorage], useFactory: openPreferences }],
    exports: { preferences: PreferencesStore },
} as const

@Module(metadata)
export class PreferencesModule extends ModuleType<typeof metadata> {}
```

- `field(key)` returns a read-only ref for one field. Pass the ref directly to JSX. Effects subscribe to the fields they read.
- `set(key, value)` and `patch(values)` return a `Result`. A failed storage write leaves the previous in-memory values intact. Successful patches publish all changed fields through the existing scheduler.
- `reset()` restores the defaults. `snapshot()` returns a shallow copy. Treat nested values as immutable and replace the field to notify observers.
- For existing addon profiles, use `createStore(read)` to expose read-only refs and call `sync()` after external writes. The host continues to own profile switching and saves.

## SavedVariables in WoW

Declare a global in the addon's `.toc`. Use `SavedVariables` for account data or `SavedVariablesPerCharacter` for character data.

```toc
## SavedVariables: ExamplePreferences
```

Bind the storage input and resolve the feature after your addon's `ADDON_LOADED` event. The storage adapter only reads and writes the named record inside the global.

```ts
import { savedVariablesStorage } from "@kumi/wow"

// Inside the Example addon's ADDON_LOADED callback.
modules.bind(PreferencesStorage, savedVariablesStorage({
    global: "ExamplePreferences",
    key: "preferences",
    defaults,
    isReady: () => true,
}))
const preferences = modules.resolve(PreferencesModule)
```

The WoW adapter accepts flat string, finite number, and boolean fields. Missing fields use defaults. Host-specific codecs for larger data can implement `StoreStorage`. Writes update the SavedVariables table synchronously, and the game serializes it during a normal logout, exit, or UI reload. Use a different record key for each independent store.

[Module dependencies](modules.md) · [State API](api.md)

Follow the [demo store](../templates/addon/src/modules/quick-bar/model/quick-bar.store.ts) for ten saved slots with stable typed IDs and a separate appearance snapshot. The application decides which fields to expose to its editor.
