# Open settings from the minimap

Add a gear to the rim of the minimap. Left-click toggles Settings, right-click opens Plugins and dragging saves the new direction. This follows the Kumi Forever launcher pattern with the starter's own [Glyph](../templates/addon/src/shared/ui/Glyph.tsx) and [window](windows-and-pages.md).

## JSX button

Create two files beside the existing window layout. The outer button owns the click area. The icon stays smaller and centered.

**`src/app/layout/Launcher.module.css`**

```css
.launcher {
    width: 32px;
    height: 32px;
    border-radius: 6px;
    background-color: var(--color-panel);
    border: 1px solid var(--color-line);
}

.launcher:hover {
    border-color: var(--color-gold);
}

.icon {
    -kumi-anchor: center;
    width: 18px;
    height: 18px;
    color: var(--color-gold);
}
```

**`src/app/layout/Launcher.tsx`**

```tsx
import { useWindow } from "@kumi/wow";
import { Minimap } from "kumi/ui";
import { Glyph } from "../../shared/ui/Glyph";
import styles from "./Launcher.module.css";

export function Launcher() {
    const window = useWindow();
    return (
        <Minimap.Button
            className={styles.launcher}
            draggable
            persistKey="launcher"
            ariaLabel="Addon settings"
            tooltip={{ content: "Left-click for Settings\nRight-click for Plugins" }}
            onClick={() => {
                window.toggle("/settings");
            }}
            onRightClick={() => {
                window.open("/plugins");
            }}
        >
            <Glyph name="Gear" className={styles.icon} />
        </Minimap.Button>
    );
}
```

Return `Minimap.Button` at the root of its own view. Kumi looks up the live minimap, mounts one native button under it and sets its position on the rim. Nesting the launcher inside a page would give it the wrong lifetime and parent. The two lines of tooltip text share one string.

## Register the view

Apply both changes to the existing root. If you have other views, append this entry to their array.

**`src/app/app.module.ts`**

```diff
 import { AppWindow } from "./layout/AppWindow";
+import { Launcher } from "./layout/Launcher";
```

**`src/app/app.module.ts`**

```diff
     stores: [useCommands],
+    views: [{ component: Launcher, strata: "HIGH" }],
```

Rebuild and reload. With the window closed, left-click the gear. Settings should open. Right-click it while Settings is visible. The same window should switch to Plugins. Left-click twice to return to Settings and close it. Drag the button, then reload to check its position in the client.

## Position and ownership

| Option | Effect |
| --- | --- |
| `direction` | Initial vector from the center. The default is `{ x: -1, y: -1 }`. Choose a nonzero vector. |
| `square` | Project onto a square rim. Omit it for a round map. |
| `inset` | Move the button in from the rim. Map resizes also update a fixed button. |
| `draggable` | Allow left-button dragging. Without persistence, position lasts for the current mount. |
| `persistKey` | Store the direction on drop in the account database. This example uses `minimap-launcher.direction`. Give each launcher its own key. |
| `ref` | Publish the button to an addon dock. While a different frame parents the button, Kumi leaves its anchors alone. |

If a map replacement moves the button to a rail, check both placement modes after a resize. The dock owns placement while the button is docked. Release it back to the minimap before resuming rim placement.

Continue with [a protected action and player debuffs](wow-api.md#secure-buttons).
