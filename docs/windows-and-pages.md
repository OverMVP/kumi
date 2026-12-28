# Windows and pages

Run `/myaddon settings` in the starter. The command store opens the settings route, the window layout renders a tab for it and the page renders the greeting editor. This guide follows the files already created by `kumi init`. The [Find page](search.md) adds a second way to reach the same controls.

## Pages are files

**`src/app/routes/`**

```text
src/app/routes/
└── (window)/
    ├── home/page.tsx       → /home
    ├── settings/page.tsx   → /settings
    └── plugins/page.tsx    → /plugins
```

Parentheses group the routes without adding a URL segment. The default export is the component. `title` and `order` control the tab. Keep feature code behind the module's public entry.

**`src/app/routes/(window)/settings/page.tsx`**

```tsx
import { GreetingSettings } from "../../../../modules/greeting/greeting.module";

export const title = "Settings";
export const order = 10;

export default function SettingsPage() {
    return <GreetingSettings />;
}
```

## Declare the window

**`src/app/app.module.ts`**

```ts
import { Module } from "@kumi/core";
import { router } from "@kumi/routes";
import { GreetingModule } from "../modules/greeting/greeting.module";
import { useCommands } from "./commands.store";
import { AppWindow } from "./layout/AppWindow";

// The root module: the core features, the addon window and app-wide stores.
@Module({
    id: "app",
    imports: [GreetingModule],
    stores: [useCommands],
    window: { routes: router, layout: AppWindow, width: 460, height: 360, start: "/home" },
})
export class AppModule {}
```

This is the unmodified root. Keep any additional imports from the [target HUD](../README.md#target-health-hud). `npm run check` and `npm run build` regenerate `@kumi/routes` from the route files. The window owns the initial placement and dimensions. Match its size to the shell in [AppWindow.module.css](../templates/addon/src/app/layout/AppWindow.module.css).

## The layout

[AppWindow.tsx](../templates/addon/src/app/layout/AppWindow.tsx) reads `pages` and `path` with `storeToRefs(useWindow())`. It keys each tab by path and binds its checked state to the active route. The content area contains one `RouterView`. Adding a module page updates the list without editing the layout.

Tabs with the same `order` keep their declaration order. File routes come first in generated order, followed by module pages in registration order. An omitted `order` counts as zero.

File routes and active modules share one set of paths. A duplicate path fails registration. Removing a module page frees its path, disposes its cached view and cancels any pending reveal. If it was the current page, the window uses the configured start page when available, then the first file route or remaining module page. A custom `RouterHost` can choose the next path with `fallback()`.

`Link` navigates within the window and sets `:checked` when its destination exactly matches the current path. A fixed class with a `:checked` rule keeps the same native button as the route changes. A callback can select a different class for the active route, including a different layout.

## Open the window

| Call on `useWindow()` | Effect |
| --- | --- |
| `open()` | Open the last page, initially the configured start page. |
| `open("/settings")` | Request a specific page. |
| `navigate("/home")` | Switch pages inside the window. Check the returned result before assuming the route exists. |
| `toggle("/settings")` | Close if Settings is already requested, otherwise open it. |
| `close()` | Hide the window or cancel a pending open. |

The [command store](../templates/addon/src/app/commands.store.ts) uses `toggle`. Try the settings command twice. The second invocation closes the window. With it closed, open the plain slash command. Expect the last page and its current state.

## Page activation

A cached page keeps its local refs. Switching tabs should preserve a draft, but background work should usually stop. Register `onActivated` from `@kumi/router` during page setup for a subscription that should live only through the current visit. Register `onDeactivated` for an explicit reset such as clearing the search input. Both hooks require a routed page context. Reopening starts a new visit even when the page reuses its native controls.

### Stage the first opening

Add `mount: "staged"` to the window declaration for a large unprotected tree. Observe `isOpening` for a separate loader and `isOpen` for the actual window.

The first call to `open()` acknowledges the request. `isOpening` is true until the selected page and the first layout are ready. Render a loader in a separate module view and use `isOpen` when another view needs to wait for settings to appear. Closing during a cold open discards the hidden attempt. Retargeting the opening to another page starts with the new route. After the first successful open, the window and visited pages remain cached.

Native child mounting and whole layout groups share the frame budget. JSX setup, an individual native control, a keyed list reconciliation, and a single layout group each complete within one scheduler step. Children of a default JSX `scrollview` also share the frame budget. The first routed page's native tree participates in staging. Page activation can run while the first page is being prepared, before it becomes visible. Keep activation work scoped so cancelling the opening releases it. Secure controls, borrowed slots, portals and host-provided button or scroll frames require the default mount mode.

### Stage page transitions with Suspense

Wrap the `RouterView` in a `Suspense` boundary from `@kumi/router`. Pass the router as a render callback. Keep the tabs outside so users can change their minds while a page loads. Give the fallback root `flex-grow: 1` to fill the page column.

On the first visit to a page, the fallback stays visible for at least `minLoadingTime` milliseconds and until the page has its native frames and first layout. The minimum defaults to zero. Cached pages reuse their controls and open immediately. The window's first opening keeps its own mount mode and loader. A new route, a closed window, or a configured combat suspension discards unfinished work. For staged navigation, `onActivated` runs when the requested page is ready to reveal.

### Suspend the window during combat

Set `suspendInCombat: true` on `window` to hide the settings window as combat starts. Kumi cancels a staged opening and retries it after combat. An already mounted window returns to the same page with the mounted tree intact. Calls to open or navigate during combat leave the window and current route alone. An explicit close cancels the pending return.

## Pages from modules

The [Playtime plugin](plugins.md) registers `/playtime` through its module's `pages` array. Use this form when the page should have the same lifetime as an optional feature. Use a file route for a page the shell always owns.

## Views on screen

A module's `views` stay independent of the window. Closing Home leaves the greeting HUD visible. A protected view can require a delay until combat ends. See [visual updates in combat](modules-and-services.md#updating-a-visual-hud-during-combat).

## Typed navigation

The starter registers the generated `RoutePath` union from `@kumi/routes/paths` in [routes.d.ts](../templates/addon/src/app/routes.d.ts). Run `kumi check` after adding or moving pages. TypeScript checks window paths, navigation, links and the initial page. Add module pages such as `/playtime` to the registry alongside file routes. Existing projects can copy the declaration and remove or replace the starter plugin entry. Without a registry, paths remain strings.
