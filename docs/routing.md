# File-based routing

Add a `page.tsx` to the route directory to create a route. A `layout.tsx` wraps its descendants.

```text
routes/
  layout.tsx
  (settings)/
    layout.tsx
    leader-tools/
      page.tsx
    profiles/
      page.tsx
```

The paths are `/leader-tools` and `/profiles`. Each route gets the root layout and the settings group layout. Duplicate paths are rejected when building the registry.

## Page and layout

```tsx
// routes/(settings)/leader-tools/page.tsx
import * as UI from "@kumi/core"
import type { RouteContext } from "@kumi/core"

export interface Services {
    group: { isLeader: () => boolean }
}

export default function Page({ services, t }: RouteContext<Services>) {
    const subtitle = services.group.isLeader() ? t("Manage the group") : t("Group settings")
    return <UI.SettingsPage.Root title={t("Leader tools")} subtitle={subtitle} />
}
```

```tsx
// routes/(settings)/layout.tsx
import * as UI from "@kumi/core"
import type { Services } from "./leader-tools/page"

export default function Layout({ children }: UI.RouteLayoutProps<UI.RouteContext<Services>>) {
    return (
        <UI.Transition duration={0.18} enter="fade-in" exit="fade-out" enterOffset={4}
            timing={progress => 1 - (1 - progress) ** 3}>
            {children}
        </UI.Transition>
    )
}
```

`RouteContext` carries the active path, a scope for subscriptions, typed services, navigation, and the host's translation function. Its `services` field follows `ModuleContext<Services>`, so the host can supply the public exports of a module. A layout receives `{ context, children }`. The same `Transition` can wrap one native widget anywhere in a mounted WoW tree. A native widget starts its exit transition when its `shown` binding becomes false. [Module dependencies](modules.md)

## Discover routes

Run `kumi-pack routes` to discover `routes/**/page.tsx` and `routes/**/layout.tsx`. It writes a manifest to `build/routes/index.ts`. Use `--routes-dir app/routes` for a different workspace-relative route directory, `--dev` for `.kumi/routes/index.ts`, and `--check` to verify that an existing manifest is current. The same `--routes-dir` option can be supplied to a full build to regenerate the manifest before compiling modules.

```ts
import { collectRoutes, type RouteContext, type UIElement } from "@kumi/core"
import { pages, layouts } from "./build/routes"
import type { Services } from "./routes/(settings)/leader-tools/page"

const registry = collectRoutes({ pages, layouts })

export function resolvePage(context: RouteContext<Services>): UIElement | undefined {
    if (!registry.ok) return undefined
    const route = registry.value.get(context.path)
    if (!route) return undefined
    return route.layouts.reduceRight((children, layout) => layout({ context, children }), route.page.default(context))
}
```

In a Vite preview, use `import.meta.glob` to discover pages and layouts when Vite bundles the host. The ZenKit preview already uses this path and picks up new route files automatically. The host creates a runtime scope on entry and disposes it on departure. Duplicate public paths, including collisions between groups, return a failure from `collectRoutes`. The router supports static paths, groups, and nested layouts.

[Route types and matching](../src/router.ts) · [UI elements](../src/elements.ts) · [Scoped runtime](../src/runtime.ts)
