import { readFontPath } from "./frame-access";
import type { FontString, FrameMap } from "./frames";
import { api } from "./native";

/** Apply a UI family while keeping Blizzard's existing glyph coverage in localized clients. */
export function createLocaleFont(this: void, family: string) {
    return (target: FontString | FrameMap["EditBox"], size: number) => {
        const previous = readFontPath(target);
        const locale = api.GetLocale();
        const path = locale === "ruRU" || locale === "koKR" || locale === "zhCN" || locale === "zhTW"
            ? previous ?? family : family;
        if (!target.SetFont(path, size, "") && previous !== undefined && path !== previous) target.SetFont(previous, size, "");
        target.SetShadowOffset(0, 0);
    };
}
