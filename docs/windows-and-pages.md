# Windows and pages

An addon has one main window with pages, like a small web app. Its pages are files in `src/app/routes`.

## Pages are files

```text
src/app/routes/
└── (window)/
    ├── home/page.tsx       → /home
    ├── settings/page.tsx   → /settings
    └── plugins/page.tsx    → /plugins
```

A folder name in parentheses groups pages without adding to the path. Each `page.tsx` exports the page component as default, and may export its tab `title` and `order`:

```tsx
import { GreetingSettings } from "../../../../modules/greeting/widgets/GreetingSettings";

export const title = "Settings";
export const order = 10;

export default function SettingsPage() {
    return <GreetingSettings />;
}
```

Keep pages thin: render a widget from a feature.

## Declare the window

The app module declares the window once:

```ts
import { router } from "@kumi/routes";

const metadata = {
    id: "app",
    imports: [GreetingModule],
    window: { routes: router, layout: AppWindow, width: 460, height: 360, start: "/home" },
    providers: [],
    exports: {},
} as const;
```

`@kumi/routes` is generated from your page files by `npm run check` and `npm run build`.

## The layout

The layout is the window's frame. Put `<RouterView />` where the active page goes:

```tsx
import { Link, RouterView } from "@kumi/router";
import { useWindow } from "@kumi/wow";

export function AppWindow() {
    const window = useWindow();
    const { pages } = storeToRefs(window);
    return (
        <div className={styles.window}>
            <div className={styles.tabs}>
                {pages.value.map(page => (
                    <Link key={page.path} to={page.path} className={styles.tab}>
                        <span value={page.title} />
                    </Link>
                ))}
            </div>
            <RouterView className={styles.page} />
        </div>
    );
}
```

`RouterView` keeps visited pages mounted and hidden, so a page keeps its state when you switch away and back.

Tabs with the same `order` keep their declaration order. File routes come first in generated order, followed by module pages in registration order. An omitted `order` counts as zero.

File routes and active modules share one set of paths. A duplicate path fails registration. Removing a module page frees its path, disposes its cached view and cancels any pending reveal. If it was the current page, the window uses the configured start page when available, then the first file route or remaining module page. A custom `RouterHost` can choose the next path with `fallback()`.

`Link` navigates within the window and sets `:checked` when its destination exactly matches the current path. A fixed class with a `:checked` rule keeps the same native button as the route changes. A callback can select a different class for the active route, including a different layout.

```tsx
<Link to="/settings" className={isActive => isActive ? [styles.tab, styles.selected] : styles.tab}>
    <span value="Settings" />
</Link>
```

## Open the window

```ts
const window = useWindow();
window.open();             // the last page, or the start page
window.open("/settings");
window.toggle();
window.close();
window.navigate("/home");
```

`window.isOpen`, `window.isOpening`, `window.path` and `window.pages` are reactive.

### Stage the first opening

Set `mount: "staged"` on the module's `window` to prepare an unprotected settings tree across frames:

```ts
window: { routes: router, layout: AppWindow, width: 460, height: 360, mount: "staged" },
```

The first call to `open()` acknowledges the request. `isOpening` is true until the selected page and the first layout are ready. Render a loader in a separate module view and use `isOpen` when another view needs to wait for settings to appear. Closing during a cold open discards the hidden attempt. Retargeting the opening to another page starts with the new route. After the first successful open, the window and visited pages remain cached.

Native child mounting and whole layout groups share the frame budget. JSX setup, an individual native control, a keyed list reconciliation, and a single layout group each complete within one scheduler step. Children of a default JSX `scrollview` also share the frame budget. The first routed page's native tree participates in staging. Page activation can run while the first page is being prepared, before it becomes visible. Keep activation work scoped so cancelling the opening releases it. Secure controls, borrowed slots, portals and host-provided button or scroll frames require the default mount mode.

### Stage page transitions with Suspense

Keep the window shell outside the boundary and wrap its unprotected routed content. The render slot gives `RouterView` access to its boundary during setup. The fallback sits in a flex column that fills the page area and lays out before it becomes visible. Use `flex-grow: 1` on the fallback root to fill that column.

```tsx
import { RouterView, Suspense } from "@kumi/router";

<div className={styles.content}>
    <Suspense minLoadingTime={800} fallback={<PageLoading />}>
        {() => <RouterView className={styles.page} />}
    </Suspense>
</div>
```

On the first visit to a page, the fallback stays visible for at least `minLoadingTime` milliseconds and until the page has its native frames and first layout. The minimum defaults to zero. Cached pages reuse their controls and open immediately. The window's first opening keeps its own mount mode and loader. A new route, a closed window, or a configured combat suspension discards unfinished work. For staged navigation, `onActivated` runs when the requested page is ready to reveal.

### Suspend the window during combat

Set `suspendInCombat: true` on `window` to hide the settings window as combat starts. Kumi cancels a staged opening and retries it after combat. An already mounted window returns to the same page with the mounted tree intact. Calls to open or navigate during combat leave the window and current route alone. An explicit close cancels the pending return.

## Page activation

A page stays mounted while hidden. Use `onActivated` for work that follows its active lifetime. The scope closes when another page takes over or the window closes. Reopening a cached page starts a new activity scope. The first staged page can prepare its activity before the window is visible.

```ts
import { onActivated } from "@kumi/router";

export default function SearchPage() {
    onActivated(scope => {
        // Runs each time the page is shown. The scope closes when the user leaves.
    });
    return <SearchResults />;
}
```

## Pages from modules

A module can add pages, for example a plugin:

```ts
const metadata = {
    id: "playtime",
    pages: [{ path: "/playtime", title: "Playtime", component: PlaytimePage, order: 20 }],
    providers: [],
    exports: {},
} as const;
```

The page and its tab appear when the module starts and disappear when it stops.

## Views on screen

Panels that stay on screen, outside the window, are module `views`:

```ts
const metadata = { id: "greeting", views: [GreetingHud], providers: [], exports: {} } as const;
```

Kumi mounts each view when the module starts. Views may contain secure buttons; Kumi waits for the end of combat before it changes them.
