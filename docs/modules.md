# Module dependencies

Use `defineModule` in an entry point to supply the services a module needs and list the values it exposes. The `exports` callback runs once per call to `defineModule` and receives the declared imports as `context.services`. TypeScript infers both the service names and the public export types.

```ts
import { defineModule } from "@kumi/core"

const clock = defineModule({
    imports: { now: () => 120 },
    exports: ({ services }) => ({ now: services.now }),
})

const pullTimer = defineModule({
    imports: { now: clock.exports.now, duration: 10 },
    exports: ({ services }) => ({
        endsAt: () => services.now() + services.duration,
    }),
})

pullTimer.exports.endsAt() // 130
```

Create provider modules before consumers. Each consumer selects the exported services it needs and gets its own typed context. Host applications can pass a WoW adapter in game and a mock in the browser. `RouteContext<Services>` includes the same `ModuleContext<Services>`, so route pages also read their dependencies through `context.services`.

`defineModule` handles composition. Pass a runtime scope as a service when a module owns subscriptions, timers, or cleanup, and let the host dispose the scope at the end of its lifetime. Build manifests determine which Lua bundle contains the module. [Routing](routing.md)
