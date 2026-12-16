# Minimap launchers

## JSX button

Return `Minimap.Button` as the root of a module view. Kumi resolves the live minimap at mount time, creates one native button under it and positions it on the rim. Register the view alongside the other views in your module. The artwork and both actions belong to your addon.

```tsx
import { Module, ModuleType } from "@kumi/core";
import { Minimap } from "kumi/ui";
import { useWindow } from "@kumi/wow";
import { Image, logo, useHudEditor } from "./shared";

function Launcher() {
    const settings = useWindow();
    const editor = useHudEditor();
    return (
        <Minimap.Button
            width={32} height={32}
            draggable persistKey="launcher"
            tooltip={{ content: ["Left-click for Settings", "Right-click for HUD Layout"] }}
            onClick={settings.toggle}
            onRightClick={editor.open}
        >
            <Image src={logo} />
        </Minimap.Button>
    );
}

@Module({
    id: "launcher",
    providers: [],
    exports: {},
    views: [{ component: Launcher, strata: "HIGH" }],
})
export class LauncherModule extends ModuleType {}
```

Use a separate view for each launcher. Nesting a launcher inside another control or layout is unsupported. You can apply a CSS module with `className` and use `ref` to publish the button to a custom dock. While another frame parents the button, Kumi leaves its anchors alone.

The default direction is `{ x: -1, y: -1 }`. Set `direction` to choose another initial position, `square` for a square map and `inset` for the distance from the edge. Fixed buttons also follow map resizes. Add `draggable` to enable left-button dragging. Add a unique `persistKey` to save the direction on drop using the addon's account SavedVariables store, under `minimap-<key>.direction`. Without a key, moving the button only changes the current mount.

## Binding an existing native button

Use `readMinimap()` from `@kumi/wow` to locate the accessible map. Mount a launcher under the map and bind the actual button once its native ref is available. The launcher must use the map's coordinate scale.

```ts
const binding = bindMinimapButton(scope, button, {
    direction: settings.direction,
    inset: 2,
    place: next => { anchor.value = next; },
    save: settings.saveDirection,
});
if (!binding.ok) scope.report(binding);
```

Bind the launcher’s anchor to the ref updated by `place`. Store a nonzero direction, for example `{ x: -1, y: -1 }`. The binding tracks changes to the map size and saves only when the left drag ends. Pass `square: true` for square maps. Use `enabled` to gate dragging while another layout owns the button.

Use an addon-owned button with free drag and update scripts. Call the returned cleanup before replacing the native button. The scope also releases the binding on disposal. For custom input, `minimapOffset(x, y, width, height, inset, square)` projects a direction onto the rim and returns a center anchor.
