import type { Element, RuntimeScope } from "../src";
import type { Button } from "./frames";
import { api, reveal } from "./native";

export function bindButtonDrag(button: Button, scope: RuntimeScope,
    { onDrag, onDragEnd, onDragCancel }: Element<"button">["props"]) {
    if (!onDrag && !onDragEnd) return;
    let startY: number | undefined;

    function cursorY() {
        const [, rawY] = api.GetCursorPosition();
        const y = reveal(rawY);
        const scale = reveal(button.GetEffectiveScale());
        if (y !== undefined && scale !== undefined && scale > 0) return y / scale;
    }

    function stop() {
        if (startY === undefined) return false;
        startY = undefined;
        button.SetScript("OnUpdate", undefined);
        return true;
    }

    button.RegisterForDrag("LeftButton");
    button.SetScript("OnDragStart", () => {
        if (!scope.isActive() || !button.IsEnabled()) return;
        startY = cursorY();
        if (startY === undefined || !onDrag) return;
        button.SetScript("OnUpdate", () => {
            const y = cursorY();
            if (startY !== undefined && y !== undefined) onDrag(startY - y);
        });
    });
    button.SetScript("OnDragStop", () => {
        const from = startY;
        const y = cursorY();
        if (!stop()) return;
        if (from !== undefined && y !== undefined && scope.isActive()) onDragEnd?.(from - y);
        else onDragCancel?.();
    });
    const cancel = () => { if (stop()) onDragCancel?.(); };
    button.HookScript("OnHide", cancel);
    scope.onDispose(() => {
        cancel();
        button.SetScript("OnDragStart", undefined);
        button.SetScript("OnDragStop", undefined);
    });
}
