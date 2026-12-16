import type { RuntimeScope } from "../src";
import { fail, ok, type Result } from "../src/result";
import { canAccessRegion, canWriteRegion, readFrameScale } from "./frame-access";
import type { Button, Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { hookScript } from "./native-hooks";

export interface MinimapDirection {
    readonly x: number;
    readonly y: number;
}

/** The live minimap, including a minimap reparented by another addon. */
export function readMinimap(this: void): Frame | undefined {
    const frame = rawField<Frame>(api, "Minimap");
    return canAccessRegion(frame) ? frame : undefined;
}

/** Project a direction onto the rim in the minimap's own coordinates. */
export function minimapOffset(this: void, x: number, y: number, width: number, height: number, inset = 0, square = false) {
    const length = square ? Math.max(Math.abs(x), Math.abs(y)) : Math.sqrt(x * x + y * y);
    if (!(length > 0) || !Number.isFinite(length) || !(width > 0 && height > 0)) return;
    return { point: "CENTER" as const, x: x / length * Math.max(0, width / 2 - inset), y: y / length * Math.max(0, height / 2 - inset) };
}

export interface MinimapDragOptions {
    readonly direction: MinimapDirection;
    /** Set false to track the map's size without registering drag scripts. */
    readonly draggable?: boolean;
    readonly inset?: number;
    readonly square?: boolean;
    enabled?(this: void): boolean;
    place(this: void, anchor: { point: "CENTER"; x: number; y: number }): void;
    save(this: void, direction: MinimapDirection): void;
}

/** Bind an addon-owned button. Only sample the cursor during a drag and persist once on drop. */
export function bindMinimapButton(this: void, scope: RuntimeScope, button: Button, options: MinimapDragOptions): Result<() => void> {
    return bindMinimapButtonTo(scope, button, readMinimap(), options);
}

/** @internal Keep placement, cursor tracking and docking on the same parent throughout the mount. */
export function bindMinimapButtonTo(this: void, scope: RuntimeScope, button: Button, map: Frame | undefined,
    options: MinimapDragOptions): Result<() => void> {
    if (map === undefined || !canWriteRegion(button) || button.GetScript("OnUpdate") !== undefined ||
        button.GetScript("OnDragStart") !== undefined || button.GetScript("OnDragStop") !== undefined)
        return fail("Minimap drag requires an available button");
    let dx = options.direction.x;
    let dy = options.direction.y;
    let dragging = false;
    let disposed = false;
    function place(this: void) {
        const width = reveal(map?.GetWidth());
        const height = reveal(map?.GetHeight());
        if (width === undefined || height === undefined) return;
        const anchor = minimapOffset(dx, dy, width, height, options.inset, options.square);
        if (anchor !== undefined) options.place(anchor);
    }
    function sample(this: void) {
        if (!dragging || map === undefined || !scope.isActive() || options.enabled?.() === false) return;
        const scale = readFrameScale(map);
        const [cx, cy] = map.GetCenter();
        const [mx, my] = api.GetCursorPosition();
        const x = reveal(mx), y = reveal(my), centerX = reveal(cx), centerY = reveal(cy);
        if (scale === undefined || scale <= 0 || x === undefined || y === undefined || centerX === undefined || centerY === undefined) return;
        const nextX = x / scale - centerX, nextY = y / scale - centerY;
        if ((nextX === 0 && nextY === 0) || (nextX === dx && nextY === dy)) return;
        dx = nextX;
        dy = nextY;
        place();
    }
    function stop(this: void) {
        if (!dragging) return;
        dragging = false;
        if (button.GetScript("OnUpdate") === sample) button.SetScript("OnUpdate", undefined);
    }
    function start(this: void) {
        if (disposed || !scope.isActive() || options.enabled?.() === false || button.GetScript("OnUpdate") !== undefined) return;
        dragging = true;
        button.SetScript("OnUpdate", sample);
        sample();
    }
    function drop(this: void) {
        if (!dragging) return;
        sample();
        stop();
        if (scope.isActive() && options.enabled?.() !== false) options.save({ x: dx, y: dy });
    }
    const resize = hookScript(map, "OnSizeChanged", place, scope);
    if (!resize.ok) return resize;
    if (options.draggable === false) {
        place();
        return resize;
    }
    const hide = hookScript(button, "OnHide", stop, scope);
    if (!hide.ok) {
        resize.value();
        return hide;
    }
    function dispose(this: void) {
        if (disposed) return;
        disposed = true;
        stop();
        if (resize.ok) resize.value();
        if (hide.ok) hide.value();
        if (button.GetScript("OnDragStart") === start) button.SetScript("OnDragStart", undefined);
        if (button.GetScript("OnDragStop") === drop) button.SetScript("OnDragStop", undefined);
        button.RegisterForDrag();
    }
    const cleanup = scope.onDispose(dispose);
    if (!cleanup.ok) {
        dispose();
        return cleanup;
    }
    button.RegisterForDrag("LeftButton");
    button.SetScript("OnDragStart", start);
    button.SetScript("OnDragStop", drop);
    place();
    return ok(dispose);
}
