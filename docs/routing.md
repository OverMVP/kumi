
# Routing views

Use the router when several screens share one mounted editor or window. A route receives its path, scoped services, a navigation function, and a translation function when the host uses `RouteContext`.

## Start with a small registry

Kumi Demo discovers its two [route pages](../templates/addon/src/modules/quick-bar/views/) at build time and uses the generated registry in [its editor service](../templates/addon/src/modules/quick-bar/services/mount-quick-bar-editor.tsx). Use `createRouter` from `@kumi/router` to define a small registry by hand.

```ts
import { createRouter } from "@kumi/router"
import { actionsPage, appearancePage } from "./pages"

const routes = createRouter({
  pages: {
    "./actions/page.tsx": { default: actionsPage },
    "./appearance/page.tsx": { default: appearancePage },
  },
  layouts: {},
  paths: ["/actions", "/appearance"] as const,
})
```

Check the returned `Result` before using `routes.value.render(path, context)`. Use a view scope to own the mounted controls and a separate activity scope for work that should pause when the user leaves the page. Kumi Demo creates each route the first time it is opened and reuses its native controls on later visits.

Views that need the current route or a navigation action can call `useNavigation<RoutePath>()` from `@kumi/router`. The host supplies the state with `withNavigation` during view setup. The hook returns a `Result` and the successful value contains a reactive `path` and typed `navigate`. Each editor supplies its own state.

## Page and layout

For file-based routes add `page.tsx` to each directory, and `layout.tsx` where descendants should share a shell. The build drops parenthesized group names from the public URL.

```text
src/routes/
  layout.tsx
  (settings)/
    layout.tsx
    actions/page.tsx
    appearance/page.tsx
```

These files create `/actions` and `/appearance`. Both get the shared shell and the settings layout. Add `Appearance.module.scss` next to the appearance page.

```scss
.preview { display: flex; flex-direction: column; gap: 8px; }
```

```tsx
// src/routes/(settings)/appearance/page.tsx
import type { RouteContext } from "@kumi/router"
import styles from "@kumi/styles/routes/(settings)/appearance/Appearance"

type Services = { bar: { name(this: void): string } }

export default function Appearance({ services, t }: RouteContext<Services>) {
  return (
    <div className={styles.preview}>
      <h2>{t("Appearance")}</h2>
      <span>{services.bar.name()}</span>
    </div>
  )
}
```

```tsx
// src/routes/(settings)/layout.tsx
import { Transition } from "@kumi/core"
import type { RouteLayoutProps } from "@kumi/router"

export default function SettingsLayout({ children }: RouteLayoutProps<unknown>) {
  return (
    <Transition duration={0.18} enter="fade-in" exit="fade-out">
      {children}
    </Transition>
  )
}
```

A layout receives `{ context, children }`. The router renders the page, then applies the layouts from the nearest directory to the root. Give each page the services exposed by its [module](modules.md).

## Discover routes

From the generated project, run:

```sh
npm exec -- kumi pack routes --routes-dir src/routes
```

The route generation command accepts a workspace-relative `--routes-dir` and defaults to `routes/`. The native addon's app route integration looks under `src/app/routes`. Kumi Demo sets its route directory explicitly because it keeps its two pages inside the Quick Bar feature.

The generated `build/routes/index.ts` exports the initialized router, and `build/routes/paths.ts` exports `RoutePath`. Kumi Demo already runs this command for its feature `views/` during `npm run check` and `npm run build`. Import `RoutePath` as a type in route modules. Call `router.value.has(path)` before using a string received from outside the application. Use `--dev` for `.kumi/routes` or `--check` to verify the generated registry.

If a feature needs its own Lua file or on-demand loading, configure [bundle placement](shared-lua-runtime.md) in addition to routes.
