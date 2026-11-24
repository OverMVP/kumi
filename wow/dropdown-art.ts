import type { Failure } from "../src/result";
import { ok } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { FontString, FrameMap, Texture } from "./frames";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { hookSecureMethod } from "./native-hooks";

type PaintText = (this: void) => Failure | undefined;

/** Leave Blizzard's label and menu in place while suppressing the stock decoration. */
export function prepareDropdownArt(this: void, dropdown: FrameMap["DropdownButton"], scope: RuntimeScope) {
    let caption = reveal(rawField<FontString>(dropdown, "Text"));
    const stock: Texture[] = [];
    for (const raw of [...dropdown.GetRegions()]) {
        const region = reveal(raw) as FontString | Texture | undefined;
        if (region === undefined) continue;
        const kind = reveal(region.GetObjectType());
        if (kind === "FontString") caption ??= region as FontString;
        else if (kind === "Texture") stock.push(region as Texture);
    }

    function suppressStock() {
        for (const region of stock) if (reveal(region.GetAlpha()) !== 0) region.SetAlpha(0);
    }
    let repaint: PaintText | undefined;
    suppressStock();
    const native = dropdown as FrameMap["DropdownButton"] & { OnButtonStateChanged?(this: object): void };
    if (typeof reveal(native.OnButtonStateChanged) === "function") {
        // The template reassigns the arrow atlas and label tint on native input and enable state changes.
        const hooked = hookSecureMethod(native, "OnButtonStateChanged", () => {
            suppressStock();
            const failure = repaint?.();
            if (failure !== undefined) api.geterrorhandler()(failure.reason);
        }, scope);
        if (!hooked.ok) return hooked;
    }
    return ok({ caption, onTextPaint: (update: PaintText) => { repaint = update; } });
}
