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
import { createElement } from "@kumi/core"
import type { RouteContext } from "@kumi/router"

export interface Services {
    group: { isLeader: () => boolean }
}

export default function Page({ services, t }: RouteContext<Services>) {
    const subtitle = services.group.isLeader() ? t("Manage the group") : t("Group settings")
    return <box width={240} height={68}>
        <h2 anchor={{ point: "TOP", y: -8 }}>{t("Leader tools")}</h2>
        <text anchor={{ point: "BOTTOM", y: 8 }}>{subtitle}</text>
    </box>
}
```

```tsx
// routes/(settings)/layout.tsx
import { createElement, Transition } from "@kumi/core"
import type { RouteContext, RouteLayoutProps } from "@kumi/router"
import type { Services } from "./leader-tools/page"

export default function Layout({ children }: RouteLayoutProps<RouteContext<Services>>) {
    return (
        <Transition duration={0.18} enter="fade-in" exit="fade-out" enterOffset={4}
            timing={progress => 1 - (1 - progress) ** 3}>
            {children}
        </Transition>
    )
}
```

`RouteContext` carries the active path, a scope for subscriptions, typed services, navigation, and the host's translation function. Its `services` field follows `ModuleContext<Services>`, so the host can supply the public exports of a module. A layout receives `{ context, children }`. The same `Transition` can wrap one native widget anywhere in a mounted WoW tree. A native widget starts its exit transition when its `shown` binding becomes false. [Module dependencies](modules.md)

## Discover routes

Run `kumi-pack routes` to discover `routes/**/page.tsx` and `routes/**/layout.tsx`. It writes the initialized router to `build/routes/index.ts` and the `RoutePath` type to `build/routes/paths.ts`. Use `--routes-dir app/routes` for a different workspace-relative route directory, `--dev` for `.kumi/routes/index.ts`, and `--check` to verify that an existing manifest is current. The same `--routes-dir` option can be supplied to a full build to regenerate the manifest before compiling modules.

```ts
import { router, type RoutePath } from "./build/routes"
import type { RouteContext } from "@kumi/router"
import type { Services } from "./routes/(settings)/leader-tools/page"

export function resolvePage(context: RouteContext<Services, RoutePath>) {
    if (!router.ok) return router
    return router.value.render(context.path, context)
}
```

Use `RouteContext<Services, RoutePath>` in pages and layouts to type `navigate` and the active path. Use a type-only import from `build/routes/paths` in route files. `router.value.has(path)` narrows a string from a URL or a slash command to a valid route. The host supplies context and disposes the scope when it unmounts the page. Rendering evaluates the page once and applies layouts from the nearest layout to the root.

A host that discovers files itself can pass `pages` and `layouts` to `createRouter` from `@kumi/router`. Pass a literal `paths` tuple to restrict navigation at compile time. The same API works in Lua and in the browser. The router supports static paths, groups, and nested layouts.

[Route types and matching](../router/index.ts) · [UI elements](../src/elements.ts) · [Scoped runtime](../src/runtime.ts)
