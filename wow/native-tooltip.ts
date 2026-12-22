import { ok } from "../src/result";
import type { ReadonlyRef } from "../src/reactivity";
import { readCssColor } from "./css-color";
import type { TooltipLine } from "../src/elements";
import type { OwnedReadonlyArray } from "../src/owned-collections";
import type { Cancel } from "../src/scheduler";
import { clock } from "./clock";
import { anchorNativeRegion } from "./native-placement";
import type { Frame } from "./frames";
import type { ElementTooltipPort } from "./element-events";
import { api } from "./native";
import { protect } from "./protect";

const origins = { TOP: "BOTTOM", BOTTOM: "TOP", LEFT: "RIGHT", RIGHT: "LEFT", CENTER: "CENTER",
    TOPLEFT: "BOTTOMLEFT", TOPRIGHT: "BOTTOMRIGHT", BOTTOMLEFT: "TOPLEFT", BOTTOMRIGHT: "TOPRIGHT" } as const;

type TextColors = { readonly title: ReadonlyRef<string>; readonly body: ReadonlyRef<string> };
type NativeLines = NonNullable<typeof api.GameTooltip> & Pick<Frame, "ClearAllPoints" | "SetPoint"> & {
    SetText(this: object, text: string, r: number, g: number, b: number, alpha: number, wrap: boolean): void;
    AddLine(this: object, text: string, r: number, g: number, b: number, wrap: boolean): void;
};

function setLines(native: NativeLines, content: string | readonly TooltipLine[], colors: TextColors) {
    const title = readCssColor(colors.title.value);
    if (typeof content === "string" && !content.includes("\n")) {
        if (title) native.SetText(content, title[0], title[1], title[2], 1, true);
        else native.SetText(content);
        return true;
    }
    const lines = (typeof content === "string" ? content.split("\n") : content) as OwnedReadonlyArray<TooltipLine>;
    const body = readCssColor(colors.body.value);
    let started = false;
    for (const line of lines) {
        const value = typeof line === "string" ? line : line.text ?? "";
        const custom = typeof line !== "string" && line.color !== undefined ? readCssColor(line.color) : undefined;
        if (!started) {
            if (value === "") continue;
            const rgb = custom ?? title;
            if (rgb) native.SetText(value, rgb[0], rgb[1], rgb[2], 1, true);
            else native.SetText(value);
            started = true;
        } else {
            const rgb = custom ?? body;
            native.AddLine(value === "" ? " " : value, rgb?.[0] ?? 1, rgb?.[1] ?? 1, rgb?.[2] ?? 1, true);
        }
    }
    return started;
}

/** Opt-in adapter for the client GameTooltip, released only while it belongs to its anchor.
 * Per-item compare flags take precedence over the optional reactive comparison policy. */
export function createNativeTooltipPort(this: void, colors?: TextColors, compareItems?: ReadonlyRef<boolean>): ElementTooltipPort {
    return {
        open(anchor, tooltip, scope) {
            const native = api.GameTooltip as NativeLines | undefined;
            if (native === undefined) return ok(() => {});
            let active = true;
            let pending: Cancel | undefined;
            let stop: Cancel | undefined;
            function hide() {
                if (native?.GetOwner?.() === anchor) native.Hide();
            }
            function cancel() {
                if (!active) return;
                active = false;
                pending?.();
                pending = undefined;
                stop?.();
                stop = undefined;
                hide();
            }
            function begin() {
                if (!active || !scope.isActive()) return ok(undefined);
                let displayed = false;
                const rendered = scope.watchEffect(() => {
                    // A modifier change must not take ownership back from another visible tooltip.
                    if (displayed && native!.GetOwner && native!.GetOwner() !== anchor) return;
                    const content = typeof tooltip.content === "function" ? tooltip.content() : tooltip.content;
                    if (content === undefined || content === "") { displayed = false; hide(); return; }
                    const position = tooltip.position;
                    const compare = typeof content !== "string" && "kind" in content && content.kind === "item"
                        ? content.compare ?? compareItems?.value : undefined;
                    // Releasing Shift must also close any existing shopping tooltips.
                    if (compare !== undefined) hide();
                    native!.SetOwner(anchor, position === "CURSOR" ? "ANCHOR_CURSOR" : position === undefined ? "ANCHOR_RIGHT" : "ANCHOR_NONE");
                    if (content !== undefined && typeof content !== "string" && "kind" in content) {
                        if (content.kind === "spell") native!.SetSpellByID(content.id);
                        else {
                            if (compare !== undefined) protect(() => api.GameTooltip_SuppressAutomaticCompareItem?.(native!));
                            const link = content.link;
                            const linked = link !== undefined && link !== "" && typeof native!.SetHyperlink === "function"
                                ? protect(() => native!.SetHyperlink?.(link)) : undefined;
                            if (linked?.ok !== true || linked.value === false) {
                                const level = content.itemLevel;
                                const keyed = level !== undefined && typeof native!.SetItemKey === "function"
                                    ? protect(() => native!.SetItemKey?.(content.id, level, content.itemSuffix ?? 0, content.requiredLevel))
                                    : undefined;
                                if (keyed?.ok !== true || keyed.value === false) native!.SetItemByID(content.id);
                            }
                        }
                    } else if (colors) {
                        if (!setLines(native!, content, colors)) { hide(); return; }
                    } else {
                        const text = typeof content === "string" ? content
                            : (content as OwnedReadonlyArray<TooltipLine>).map(line => typeof line === "string" ? line : line.text ?? "").join("\n");
                        if (text === "") { hide(); return; }
                        native!.SetText(text);
                    }
                    if (position !== undefined && position !== "CURSOR") {
                        native!.ClearAllPoints();
                        anchorNativeRegion(native!, origins[position.point], anchor, position.point, position.x ?? 0, position.y ?? 0);
                    }
                    native!.Show();
                    displayed = true;
                    if (compare === true && native!.GetOwner?.() === anchor) protect(() => api.GameTooltip_ShowCompareItem?.(native!));
                });
                if (!rendered.ok) return rendered;
                stop = rendered.value;
                return ok(undefined);
            }
            const cleanup = scope.onDispose(cancel);
            if (!cleanup.ok) return cleanup;
            const delay = tooltip.delaySeconds ?? 0;
            const started = delay > 0 ? protect(() => { pending = clock(delay, () => { pending = undefined; scope.report(begin()); }); }) : begin();
            if (!started.ok) { cleanup.value(); cancel(); return started; }
            return ok(() => { cleanup.value(); cancel(); });
        },
    };
}
