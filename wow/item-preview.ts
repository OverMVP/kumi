import { api, isSecret, reveal } from "./native";
import { protect } from "./protect";
import { readNativeSkinRegion } from "./native-window-skin";
import { canAccessRegion, readFrameVisible } from "./frame-access";

/** Open the dressing room for an appearance or exact link. Supply an item ID only if a base item is a valid fallback. */
export function previewItemAppearance(this: void, id?: number, link?: string, visual?: string) {
    if (isSecret(id) || isSecret(link) || isSecret(visual)) return false;
    const attempt = protect(() => {
        if (visual !== undefined && visual !== "" && api.ExtractHyperlinkString && api.DressUpTransmogLink) {
            const [, , raw] = api.ExtractHyperlinkString(visual);
            const value = reveal(raw);
            if (value !== undefined && value !== "") return reveal(api.DressUpTransmogLink(value)) !== false;
        }
        let source = link === "" ? undefined : link;
        if (source === undefined && id !== undefined && api.C_Item?.GetItemInfo) {
            const [, base] = api.C_Item.GetItemInfo(id);
            source = reveal(base);
        }
        const show = api.DressUpLink ?? api.DressUpItemLink;
        if (!show || (id === undefined && source === undefined)) return false;
        return reveal(show(source ?? "item:" + String(id))) !== false;
    });
    return attempt.ok && attempt.value;
}

/** Whether the native dressing room is currently visible. */
export function dressingRoomVisible() {
    const read = protect(() => {
        const frame = readNativeSkinRegion("Frame", "DressUpFrame");
        return canAccessRegion(frame) && readFrameVisible(frame);
    });
    return read.ok && read.value === true;
}
