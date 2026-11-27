# Load-on-demand modules

Declare a lazy module when WoW should load a feature only on the first request. The main addon and the lazy addon use the same Kumi runtime, DI container, and native module identities.

## Declare the module

Add `build.lazyModules` to `kumi.config.ts`. Each key is the ID passed to the loader. Point it at a named `@Module` export under `src`.

```ts
import type { KumiConfig } from "@overmvp/kumi/config";

export default {
    build: { lazyModules: { settings: { module: "src/modules/settings/settings.module.ts", export: "SettingsModule" } } },
} satisfies KumiConfig;
```

## Share a store through DI

Provide the store instance in a common module and inject that instance into both consumers. The provider uses the common module's scope so its store survives loading or closing a settings view.

```ts
// src/modules/profile/model/profile.store.ts
import { serviceToken } from "@kumi/core";
import { defineStore, ref } from "@kumi/state";

export const useProfile = defineStore("profile", () => {
    const count = ref(3);
    return { count, increment: () => { count.value += 1; } };
});

export type Profile = ReturnType<typeof useProfile>;
export const ProfileStore = serviceToken<Profile>("profile/store");
```

```ts
// src/modules/profile/profile.module.ts
import { Module, ModuleType, moduleScope, type RuntimeScope } from "@kumi/core";
import { ProfileStore, useProfile } from "./model/profile.store";

function provideProfile(this: void, scope: RuntimeScope) {
    return useProfile(scope);
}

const metadata = {
    id: "profile",
    providers: [{ provide: ProfileStore, inject: [moduleScope], useFactory: provideProfile }],
    exports: { profile: ProfileStore },
} as const;

@Module(metadata)
export class ProfileModule extends ModuleType<typeof metadata> {}
```

```ts
// src/modules/settings/services/settings.service.ts
import { Inject, Injectable } from "@kumi/core";
import { ProfileStore, type Profile } from "../../profile/model/profile.store";

@Injectable()
export class SettingsService {
    constructor(@Inject(ProfileStore) readonly profile: Profile) {}
}
```

```ts
// src/modules/settings/settings.module.ts
import { Module, ModuleType } from "@kumi/core";
import { ProfileStore } from "../profile/model/profile.store";
import { ProfileModule } from "../profile/profile.module";
import { SettingsService } from "./services/settings.service";

const metadata = {
    id: "settings",
    imports: [ProfileModule],
    providers: [SettingsService],
    exports: { settings: SettingsService },
} as const;

@Module(metadata)
export class SettingsModule extends ModuleType<typeof metadata> {}
```

`ProfileModule` exposes the shared provider. Import `ProfileStore` in the settings module so the compiler can reference the `@Inject` token when it generates the provider metadata.

## Load the feature

Pass `prepareLazyModules` to `startAddon` so services can inject `addonLazyModules`. Use an `import type` in the main addon for the deferred module's exports. An eager dependency on a registered lazy module fails the build.

```ts
// src/app/main.ts
import { Inject, Injectable, Module, ModuleType } from "@kumi/core";
import { startAddon } from "@kumi/wow";
import { addonLazyModules, prepareLazyModules, type LazyModules } from "@overmvp/kumi/wow/lazy-modules";
import { ProfileStore, type Profile } from "../modules/profile/model/profile.store";
import { ProfileModule } from "../modules/profile/profile.module";
import type { SettingsModule } from "../modules/settings/settings.module";

@Injectable()
class HostService {
    readonly settings;
    constructor(
        @Inject(ProfileStore) readonly profile: Profile,
        @Inject(addonLazyModules) lazy: LazyModules,
    ) {
        this.settings = lazy.get<typeof SettingsModule>("settings");
    }
}
const metadata = { id: "host", imports: [ProfileModule], providers: [HostService], exports: { host: HostService } } as const;

@Module(metadata)
class App extends ModuleType<typeof metadata> {}

export const addon = startAddon(App, { prepare: prepareLazyModules });
```

Call `host.settings.load()` from an action such as a settings button. It returns a `Result` with the module's public services. Repeated calls return the same services. Use `status` and `error` as reactive UI bindings. A failure before registration can be retried after combat or after enabling the addon. If module activation fails, the module can retry activation without loading the Lua twice.

```ts
const loaded = host.settings.load();
if (loaded.ok) loaded.value.settings.profile.increment();
```

`npm run build` generates the primary addon, shared Lua definitions, and one additional addon per declaration. Each additional TOC contains `LoadOnDemand: 1`, the primary addon dependency, and the same interface version. `kumi link` discovers these addon folders from the build. Projects with no lazy modules keep their ordinary single-addon build.
