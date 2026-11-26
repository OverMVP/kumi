import { ok, type Result, type RuntimeScope } from "@kumi/core";
import { api, createFrame, physicalPixel, reveal, snapPixel, type EventApi, type Frame } from "@kumi/wow";

export function createEditorHost(scope: RuntimeScope, events: EventApi, width: number, height: number): Result<Frame> {
    const parent = api.UIParent as Frame;
    const host = createFrame("Frame", undefined, parent);
    host.SetFrameStrata("DIALOG");
    host.SetClampedToScreen(true);
    host.SetSize(width, height);
    function placeHost() {
        const pixel = physicalPixel(host);
        const screenWidth = reveal(parent.GetWidth());
        const screenHeight = reveal(parent.GetHeight());
        host.ClearAllPoints();
        if (screenWidth === undefined || screenHeight === undefined) host.SetPoint("CENTER", parent, "CENTER", 0, 70);
        else host.SetPoint("BOTTOMLEFT", parent, "BOTTOMLEFT", snapPixel((screenWidth - width) / 2, pixel),
            snapPixel((screenHeight - height) / 2 + 70, pixel));
    }
    placeHost();
    const zoom = events.on(scope, "UI_SCALE_CHANGED", placeHost);
    if (!zoom.ok) return zoom;
    const screen = events.on(scope, "DISPLAY_SIZE_CHANGED", placeHost);
    if (!screen.ok) return screen;
    host.Hide();
    return ok(host);
}
