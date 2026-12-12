# Minimap launchers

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
