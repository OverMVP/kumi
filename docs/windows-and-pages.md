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
import { RouterView } from "@kumi/router";
import { useWindow } from "@kumi/wow";

export function AppWindow() {
    const window = useWindow();
    const { pages, path } = storeToRefs(window);
    return (
        <div className={styles.window}>
            <div className={styles.tabs}>
                {pages.value.map(page => (
                    <Button key={page.path} label={page.title} checked={computed(() => path.value === page.path)}
                        onClick={() => { window.navigate(page.path); }} />
                ))}
            </div>
            <RouterView className={styles.page} />
        </div>
    );
}
```

`RouterView` keeps visited pages mounted and hidden, so a page keeps its state when you switch away and back.

## Open the window

```ts
const window = useWindow();
window.open();             // the last page, or the start page
window.open("/settings");
window.toggle();
window.close();
window.navigate("/home");
```

`window.isOpen`, `window.path` and `window.pages` are reactive.

## Page activation

A page stays mounted while hidden. Work that should run only while the page is visible goes in `onActivated`:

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
