# Module dependencies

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

The build manifest determines which addon bundle owns a module. When a host uses multiple bundles, bind that bundle's inputs after its dependencies load. A shared container can reuse a resolved module across bundles when they use the same declaration ID.
