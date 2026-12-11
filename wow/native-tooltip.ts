import { ok } from "../src/result";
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

/** Opt-in adapter for the client GameTooltip, released only while it belongs to its anchor. */
export function createNativeTooltipPort(this: void): ElementTooltipPort {
    return {
        open(anchor, tooltip, scope) {
            const native = api.GameTooltip as (NonNullable<typeof api.GameTooltip> & Pick<Frame, "ClearAllPoints" | "SetPoint">) | undefined;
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
                const rendered = scope.watchEffect(() => {
                    const content = typeof tooltip.content === "function" ? tooltip.content() : tooltip.content;
                    if (content === undefined || content === "") { hide(); return; }
                    const position = tooltip.position;
                    native!.SetOwner(anchor, position === "CURSOR" ? "ANCHOR_CURSOR" : position === undefined ? "ANCHOR_RIGHT" : "ANCHOR_NONE");
                    if (content !== undefined && typeof content !== "string" && "kind" in content) {
                        if (content.kind === "spell") native!.SetSpellByID(content.id);
                        else {
                            const link = content.link;
                            const linked = link !== undefined && link !== "" && typeof native!.SetHyperlink === "function"
                                ? protect(() => native!.SetHyperlink?.(link)) : undefined;
                            if (linked?.ok !== true || linked.value === false) native!.SetItemByID(content.id);
                        }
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
