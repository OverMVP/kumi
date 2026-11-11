# File-based routing

`collectRoutes` pairs pages with the layouts above them. Pass paths relative to a common route directory and use forward slashes.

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

export default function Layout(_context: UI.RouteContext<Services>, page: UI.UIElement) {
    return <UI.Transition duration={0.18} enterOffset={4}>{page}</UI.Transition>
}
```

`RouteContext` carries the active path, a scope for subscriptions, typed services, navigation, and the host's translation function. The host interprets `Transition` and applies the appropriate animation for its renderer.

## Register and render

```ts
import { collectRoutes, type RouteContext, type UIElement } from "@kumi/core"
import LeaderTools, { type Services } from "./routes/(settings)/leader-tools/page"
import SettingsLayout from "./routes/(settings)/layout"

const routes = collectRoutes({
    pages: { "./(settings)/leader-tools/page.tsx": LeaderTools },
    layouts: { "./(settings)/layout.tsx": SettingsLayout },
})

export function resolvePage(context: RouteContext<Services>): UIElement | undefined {
    const route = routes.get(context.path)
    if (!route) return undefined
    return route.layouts.reduceRight((page, layout) => layout(context, page), route.page(context))
}
```

The host creates a runtime scope when opening a route and disposes it on departure. In a Vite preview, use `import.meta.glob` to gather page and layout modules, strip the route directory prefix from the resulting keys, and call `collectRoutes`. In WoW, use a static registry or build-time discovery. URLs, browser history, screen mounting, and state persistence belong to the host. The current router supports static paths, groups, and nested layouts.

## Mount routes in a host

Given the `resolvePage` function above, this host replaces the active view after resolving a path. Its renderer returns a cleanup function.

```ts
import { createRuntime, type Clock, type RouteContext, type UIElement } from "@kumi/core"
import type { Services } from "./routes/(settings)/leader-tools/page"
import { resolvePage } from "./routes"

type Mount = (page: UIElement, context: RouteContext<Services>) => () => void

export function createNavigation(clock: Clock, services: Services, t: RouteContext<Services>["t"], mount: Mount) {
    const runtime = createRuntime(clock)
    let dispose = () => {}

    function navigate(path: string) {
        const scope = runtime.scope()
        const context = { path, scope, services, navigate, t }
        try {
            const page = resolvePage(context)
            if (!page) {
                scope.dispose()
                return
            }
            dispose()
            scope.onDispose(mount(page, context))
            dispose = scope.dispose
        } catch (error) {
            scope.dispose()
            throw error
        }
    }

    return { navigate, close: () => dispose() }
}
```

Call `navigate("/leader-tools")` to open the first page. Connect sidebar selection and any host link to `navigate`. Call `close()` when the settings window is destroyed. If page state should survive navigation, keep it in the host's store and use the route scope for subscriptions.

[Route types and matching](../src/router.ts) · [UI elements](../src/elements.ts) · [Scoped runtime](../src/runtime.ts)
