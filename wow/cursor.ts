import { fail, type Result } from "../src/result";
import { canWriteRegion, readFrameScale } from "./frame-access";
import type { Frame } from "./frames";
import { api, reveal, type LuaMultiReturn } from "./native";
import { anchorNativeRegion } from "./native-placement";
import { protect } from "./protect";

declare const $multi: (<const Values extends unknown[]>(this: void, ...values: Values) => LuaMultiReturn<Values>) & {
    readonly __tstlExtension: "MultiFunction";
};

/** Read the cursor's first result when the client exposes it. */
export function readCursorKind(this: void): string | undefined {
    const read = api.GetCursorInfo;
    if (read === undefined) return undefined;
    return reveal(read()[0]);
}

/** Attach a passive, caller-owned frame to the mouse. Release it when the indicator is no longer needed. */
export function followCursor(this: void, frame: Frame, offsetX: number, offsetY: number): Result<(this: void) => void> {
    if (!canWriteRegion(frame) || frame.GetScript("OnUpdate") !== undefined) return fail("Cursor indicator requires an available frame");
    return protect(() => {
        const root = api.UIParent as Frame;
        const clamped = reveal(frame.IsClampedToScreen());
        let lastX: number | undefined;
        let lastY: number | undefined;
        function position(this: void) {
            const scale = readFrameScale(frame);
            const [rawX, rawY] = api.GetCursorPosition();
            const x = reveal(rawX);
            const y = reveal(rawY);
            if (scale === undefined || scale <= 0 || x === undefined || y === undefined) return;
            const left = x / scale + offsetX;
            const top = y / scale + offsetY;
            if (left === lastX && top === lastY) return;
            lastX = left;
            lastY = top;
            anchorNativeRegion(frame, "TOPLEFT", root, "BOTTOMLEFT", left, top);
        }
        frame.ClearAllPoints();
        frame.SetClampedToScreen(true);
        position();
        frame.SetScript("OnUpdate", position);
        return () => {
            if (!canWriteRegion(frame) || frame.GetScript("OnUpdate") !== position) return;
            frame.SetScript("OnUpdate", undefined);
            if (clamped !== undefined) frame.SetClampedToScreen(clamped);
        };
    });
}

/** A spell, bag item, or collected toy carried by the WoW cursor. */
export type CursorAction = { readonly kind: "spell" | "item" | "toy"; readonly id: number };

function readCursorActionParts(this: void): LuaMultiReturn<[] | [kind: CursorAction["kind"], id: number]> {
    const read = api.GetCursorInfo;
    if (read === undefined) return $multi();
    // WoW returns the spellbook index first and the spell ID last.
    const [rawKind, first, , spell] = read();
    const kind = reveal(rawKind);
    if (kind !== "spell" && kind !== "item" && kind !== "toy") return $multi();
    let rawId = first;
    if (kind === "spell") rawId = spell;
    const id = reveal(rawId);
    if (typeof id !== "number" || !(id > 0 && id <= 2147483647 && Math.floor(id) === id)) return $multi();
    return $multi(kind, id);
}

/** Check whether the cursor carries an assignable action without resolving toy ownership. */
export function hasCursorAction(this: void): boolean {
    return readCursorActionParts()[0] !== undefined;
}

/** Read an action suitable for assignment to a secure action slot. */
export function readCursorAction(this: void): CursorAction | undefined {
    const [kind, id] = readCursorActionParts();
    if (kind === undefined) return undefined;
    if (kind === "item") {
        const ownsToy = api.PlayerHasToy;
        if (ownsToy !== undefined && reveal(ownsToy(id)) === true) return { kind: "toy", id };
    }
    return { kind, id };
}
