# Modules and services

A module declares which services it creates, which dependencies it imports, and which services other modules can use. Start with [a decorated service and module](examples.md#create-a-service-and-resolve-its-module). In a standalone addon, `startAddon` creates the runtime and resolves the root module after login.

## The @Module decorator

`@Module` declares a module at build time. Put its metadata in a `const` so the class can infer its public services from the same object.

```ts
import { Module, ModuleType, createModuleContainer, serviceToken } from "@kumi/core"

const Clock = serviceToken<{ now(this: void): number }>("clock")
const systemClock = { now: () => 120 }
const metadata = {
    id: "example/clock",
    imports: [],
    providers: [{ provide: Clock, useValue: systemClock }],
    exports: { clock: Clock },
} as const

@Module(metadata)
export class ClockModule extends ModuleType<typeof metadata> {}

const modules = createModuleContainer()
const result = modules.resolve(ClockModule)
if (result.ok) result.value.clock.now()
```

The declaration class is empty. Its providers own the implementation. A decorator accepts an inline object or a top-level const object. Use named functions and classes for provider implementations. Metadata accepts literals and references; calls, spreads, and computed properties produce source diagnostics in the build.

Kumi lowers supported decorators during the native build and emits the same descriptor as an explicit declaration. A custom build host can call `transformModuleDeclarations` from `builder/module-declarations.mjs`. Unsupported decorators produce a diagnostic.

## Constructor injection and event handlers

Use an ordinary value import for a class inferred from a constructor parameter. Register the class in the module or import a module that exports its token. Supply `@Inject(token)` for interfaces, type-only bindings, generic or abstract types, unions, and optional or defaulted parameters. The compiler lowers the provider to an explicit constructor and token list. Set `experimentalDecorators: true` for parameter decorators and leave `emitDecoratorMetadata` disabled.

```ts
import { Inject, Injectable, moduleScope, type RuntimeScope } from "@kumi/core"
import { OnEvent, type WoWEventMap } from "@kumi/wow"
import { AuraState } from "./aura-state"

@Injectable()
export class AuraListener {
    constructor(
        private readonly state: AuraState,
        @Inject(moduleScope) private readonly scope: RuntimeScope,
    ) {}

    @OnEvent("UNIT_AURA", { units: ["player"] })
    update(...payload: WoWEventMap["UNIT_AURA"]) {
        this.state.update(this.scope, ...payload)
    }
}
```

Add `AuraListener` to the `providers` list of a module declared with `@Module`. The build uses the original TypeScript Program and validates its compiled provider descriptor. Custom compiler hosts pass it as the program option to transformModuleDeclarations. Keep relative constructor tokens in scope in the module declaration. Existing browser @Module support can still use the syntax-only transform. There is one class instance per module. Public `onModuleInit` runs before subscriptions become active and can return a synchronous `Result<void>`. `onModuleDestroy` is an explicit scope cleanup. An initialization or registration failure disposes that attempt's scope. Declare the lifecycle methods on the decorated class.

Bind `moduleEvents` to one `createEventDispatcher()` instance in the WoW application. The dispatcher registers the first listener for an event, releases the last, and shares unit-filtered native frames by normalized groups of up to two units. `@OnEvent` handlers receive the generated WoW payload types, including restricted values where the native documentation marks them. The compiled wrapper keeps the method receiver. When registering methods manually, wrap the call in an arrow to preserve its receiver.

### Features with an enable setting

Add `feature: true` to a module declaration and call `modules.setFeatureEnabled(Module, enabled)` from the host's feature toggle. A disabled feature keeps the same module instance and services for settings and previews. Each enable opens a fresh child scope. Explicit `onEnable(scope: RuntimeScope): Result<void> | void` runs before generated event subscriptions. Attach per-enable work to that scope, or clear it in `onDisable()`. Disabling closes the subscriptions and calls cleanup. Initialization or registration failure closes the attempt and allows a retry.

One switch owns a module's feature scope. Split independently toggleable features into separate modules. The container releases the feature before invoking the module's `onModuleDestroy`; module-scoped resources can finish protected cleanup after the feature is off.

## Module declarations

The explicit descriptors in this section are supported for existing hosts. Use `@Module` in the generated starter.

Use `imports` for direct module dependencies and `providers` for local services. A provider can supply a value, call a factory, or instantiate a class. The export map names the tokens that consumers can inject.

```ts
const Clock = serviceToken<{ now(this: void): number }>("clock")

const ClockModule = defineModule({
    id: "example/clock",
    imports: [],
    providers: [{ provide: Clock, useValue: { now: () => 120 } }],
    exports: { clock: Clock },
})

class TimerService {
    constructor(private readonly clock: { now(this: void): number }) {}
    endsAt(duration: number) { return this.clock.now() + duration }
}

const Timer = serviceToken<TimerService>("timer")
const TimerModule = defineModule({
    id: "example/timer",
    imports: [ClockModule],
    providers: [{ provide: Timer, inject: [Clock], useClass: TimerService }],
    exports: { timer: Timer },
})
```

A class with no required constructor parameters can be registered directly. The class serves as its token in `inject` and `exports`.

```ts
class ClockService {
    now() { return 120 }
}

class Countdown {
    constructor(private readonly clock: ClockService) {}
    endsAt(duration: number) { return this.clock.now() + duration }
}

const metadata = {
    id: "example/countdown",
    providers: [
        ClockService,
        { provide: Countdown, inject: [ClockService], useClass: Countdown },
    ],
    exports: { countdown: Countdown },
} as const

@Module(metadata)
export class CountdownModule extends ModuleType<typeof metadata> {}
```

TypeScript checks the constructor arguments and infers `Countdown` as the type of the public `countdown` service. Use a named token for an interface or an interchangeable implementation.

A factory uses `{ provide: Timer, inject: [Clock], useFactory: createTimer }`. Type the factory parameters or constructor. Kumi checks them against the tokens in `inject` and checks the returned service against `provide`. Importing a module exposes only its named exports to the importing module. Re-export a token explicitly when another module needs to inject it.

## Inputs from the host

Use a module input in `inject` for an environment-specific dependency. The container supplies it from the application entry point. Module imports remain an array of module declarations.

```ts
const Storage = moduleInput<{ read(this: void, key: string): string | undefined }>("example/settings/storage")
const Settings = serviceToken<{ color(this: void): string }>("settings")

const SettingsModule = defineModule({
    id: "example/settings",
    imports: [],
    providers: [{
        provide: Settings,
        inject: [Storage],
        useFactory: (storage: { read(this: void, key: string): string | undefined }) => ({
            color: () => storage.read("color") ?? "blue",
        }),
    }],
    exports: { settings: Settings },
})

const modules = createModuleContainer()
modules.bind(Storage, { read: key => key === "color" ? "red" : undefined })
const settings = modules.resolve(SettingsModule)
```

An unbound input returns a failure with the module path. A consuming module sees the resulting service through its public token. A host input used in `inject` cannot be directly exported.

## Service providers

A module lists its external module dependencies in `imports`. Inside `providers`, it creates its own
services with `provide`. The `exports` object maps public names to local service tokens. A module can
inject its own private services without exporting them. Only the names in `exports` are available in a
consumer's `context.services`.

```ts
// clock/clock.module.ts
import { defineModule, provide, serviceToken } from "@kumi/core"

const Source = serviceToken<{ now(): number }>("clock source")
const Clock = serviceToken<{ seconds(): number }>("clock")

export function createClockModule(now: () => number) {
    return defineModule({
        id: "example/clock",
        imports: () => ({}),
        providers: () => [
            provide(Source, { useValue: { now } }),
            provide(Clock, {
                inject: [Source],
                useFactory: source => ({ seconds: () => source.now() }),
            }),
        ],
        exports: { clock: Clock },
    })
}
```

```ts
// pull-timer/pull-timer.module.ts
import { defineModule, provide, serviceToken } from "@kumi/core"
import type { createClockModule } from "../clock/clock.module"

const Timer = serviceToken<{ endsAt(duration: number): number }>("pull timer")

export function createPullTimerModule(clock: ReturnType<typeof createClockModule>) {
    return defineModule({
        id: "example/pull-timer",
        imports: () => ({ time: clock }),
        providers: ({ services }) => [
            provide(Timer, {
                inject: [],
                useFactory: () => ({ endsAt: duration => services.time.clock.seconds() + duration }),
            }),
        ],
        exports: { timer: Timer },
    })
}
```

Create the configured declarations at the application entry point and resolve the consuming module.
The container instantiates each module once, shares its exports across consumers, and reports duplicate
providers, missing tokens, and dependency cycles as failures. Local tokens are scoped to their module.
For a re-export, expose the imported service explicitly as a local provider with `useValue`.

## Provider lifetime

A host can let a module own resources during initialization. Create a parent runtime scope and pass a
fork function along with a protected boundary. Providers that need ownership inject `moduleScope`.

```ts
import { createModuleContainer, defineModule, moduleScope, provide, serviceToken } from "@kumi/core"
import type { Cancel, Protect, RuntimeScope } from "@kumi/core"

function setup(hostScope: RuntimeScope, protect: Protect, subscribe: (this: void) => Cancel) {
    const modules = createModuleContainer(protect, { forkScope: hostScope.fork })
    const Monitor = serviceToken<{ ready: boolean }>("monitor")
    const MonitorModule = defineModule({
        id: "example/monitor",
        imports: () => ({}),
        providers: () => [provide(Monitor, {
            inject: [moduleScope],
            useFactory: scope => {
                scope.onDispose(subscribe())
                return { ready: true }
            },
        })],
        exports: { monitor: Monitor },
    })
    return modules.resolve(MonitorModule)
}
```

The first injection in an attempt forks one scope shared by the module's providers. Unused modules and
providers that never request it need no scope. A request fails if the host supplies no active scope.
Register cleanup when the resource is acquired, including inside a factory which could fail before it
returns. The container disposes that attempt's scope if resolution returns a failure or the guard
catches a factory error. Cleanup runs in the runtime scope's registration order. A cleanup failure is
reported alongside the original resolution failure.

A successful module keeps its scope under the host parent. Imports resolve independently and keep their
cached exports and scopes if a consumer fails. Host inputs, `useValue` services and returned objects have
no inferred cleanup. The host should defer external publication until resolution succeeds. Callbacks
whose native registration has no remover must stop forwarding and release their captured state on
disposal.

The default `direct` boundary is for callbacks that report failures as values. Use a real host
`Protect`, such as the WoW adapter, for native exceptions. An error that escapes the boundary can
leave the active path and attempt resources in place. Retry returned failures through the same
container. Dispose the parent at the end of the host lifetime.

## Factory-style modules

Place a feature's declaration in `<feature>.module.ts`. The declaration names the imported modules and host inputs, builds local providers, and exposes a public API. The host creates the container and supplies environment-specific values.

```ts
// clock/clock.module.ts
import { defineModule, moduleInput } from "@kumi/core"

export const ClockInput = moduleInput<{ now(): number }>("example/clock/host")

export const ClockModule = defineModule({
    id: "example/clock",
    imports: () => ({ host: ClockInput }),
    providers: ({ services }) => ({
        now: () => services.host.now(),
        minute: () => Math.floor(services.host.now() / 60),
    }),
    exports: ({ now }) => ({ now }),
})
```

```ts
// pull-timer/pull-timer.module.ts
import { defineModule } from "@kumi/core"
import { ClockModule } from "../clock/clock.module"

export const PullTimerModule = defineModule({
    id: "example/pull-timer",
    imports: () => ({ clock: ClockModule }),
    providers: ({ services }) => ({
        endsAt: (duration: number) => services.clock.now() + duration,
    }),
    exports: ({ endsAt }) => ({ endsAt }),
})
```

```ts
// app.ts
import { createModuleContainer } from "@kumi/core"
import { ClockInput } from "./clock/clock.module"
import { PullTimerModule } from "./pull-timer/pull-timer.module"

const modules = createModuleContainer()
modules.bind(ClockInput, { now: () => 120 })

const timer = modules.resolve(PullTimerModule)
if (timer.ok) timer.value.endsAt(10) // 130
```

- `imports` is a function so dependencies are read during resolution. The keys become the names in `context.services`. A module sees only the exports of its direct imports. Use the second argument of `exports` to explicitly re-export an imported service.
- `providers` builds the local objects. `exports` selects their public fields. In the example, only `ClockModule` can read `minute`. A state store can live in a private provider, with selected refs and actions exposed through the module. [State and persistence](state.md)
- `resolve` creates a module the first time it is needed. Every consumer in the same container receives the same public object. Use unique, namespaced IDs for modules and inputs. Bind host values before resolving consumers.
- `resolve` returns a `Result` for missing inputs and cycles. The cycle error contains the dependency path. A host may supply `Protect` to convert native factory errors to `Result`. Failed resolutions can be retried.
- Keep subscriptions and timers under a host-owned runtime scope. Pass service functions and public types down into UI and gameplay code. Route pages use the same `ModuleContext` contract via `RouteContext`. [Routing](routing.md)

The default CLI can package [load-on-demand modules](load-on-demand.md) from kumi.config.ts. A lazy module uses the same DI container and can inject common providers.

The host packager can read `build.imports` from `kumi.config.ts` and choose where to place a module's files. Use `mode: "embedded"` for a bundle loaded by the main addon's TOC, or `mode: "plugin"` for a separate addon with its own TOC and player-controlled enable state. The module declaration and its DI exports stay the same.

```ts
import type { KumiConfig } from "@overmvp/kumi/config"

export default {
    build: {
        imports: [{ bundle: "pull-timer", mode: "plugin" }],
    },
} satisfies KumiConfig<"pull-timer">
```

The packager owns the placement rules and the WoW load order. In either mode, resolve the bundle's modules in the same container after its prerequisites load. The container caches successful resolutions by module ID.

When modules need separate Lua files, follow the [native bundle guide](shared-lua-runtime.md).
