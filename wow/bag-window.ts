import { ownedArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { canAccessRegion, isCombatLocked, readFrameShown } from "./frame-access";
import { createFrame, type Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, isSecret, reveal } from "./native";
import { hookSecureFunction } from "./native-hooks";
import { protect } from "./protect";
import { finishProtectedRestore } from "./protected-layout";

type BagCommand = (this: void) => void;
type BagCommandAllowed = (this: void) => boolean;

interface StockBagFrame {
    readonly frame: Frame;
    readonly parent: Frame;
}

export interface BagWindowLease {
    /** Restore the original parents. False means to retry after combat. */
    restore(this: void): Result<boolean>;
}

const bagCommands = [
    "OpenBag", "CloseBag", "OpenBackpack", "CloseBackpack",
    "OpenAllBags", "CloseAllBags", "ToggleAllBags", "ToggleBackpack", "ToggleBag",
] as const;

function command(this: void, name: string) {
    return reveal(rawField<BagCommand>(api, name));
}

/** Route window commands through Blizzard so key bindings, merchants and Escape share its open state. */
export function setStockBagsOpen(this: void, open: boolean): Result<void> {
    const handler = command(open ? "OpenAllBags" : "CloseAllBags");
    if (handler === undefined) return fail("The client's bag window commands are unavailable");
    return protect(handler);
}

/** Park the stock windows while preserving their local IsShown state and native commands. */
export function attachStockBagWindow(this: void, scope: RuntimeScope,
    changed: (this: void, shown: boolean) => void): Result<BagWindowLease | undefined> {
    if (isCombatLocked()) return ok(undefined);
    const root = reveal(rawField<Frame>(api, "ContainerFrameContainer"));
    if (!canAccessRegion(root)) return fail("The client's bag container is unavailable");
    const originalRoot: Frame = root;
    const screen = api.UIParent as Frame;
    const frames = ownedArray<StockBagFrame>();
    function collect(name: string) {
        const frame = reveal(rawField<Frame>(api, name));
        if (!canAccessRegion(frame)) return;
        const parent = frame.GetParent();
        if (isSecret(parent)) return;
        if (parent === originalRoot) frames.push({ frame, parent: originalRoot });
        else if (parent === screen) frames.push({ frame, parent: screen });
    }

    collect("ContainerFrameCombinedBags");
    for (let index = 1; index <= 16; index += 1) collect("ContainerFrame" + String(index));
    if (frames.length === 0) return fail("No stock bag windows could be reached");

    const parked = createFrame("Frame", undefined, root);
    parked.SetAllPoints(root);
    parked.Hide();
    const stops = ownedArray<() => void>();
    let active = true;
    let unbind: (() => void) | undefined;
    let queued = false;
    let previous: boolean | undefined;
    let lastToggle: boolean | undefined;

    function anyBagShown(this: void): boolean {
        for (const { frame } of frames) {
            if (readFrameShown(frame) === true) return true;
        }
        return false;
    }

    function read(this: void) {
        if (!active) return;
        const shown = anyBagShown();
        lastToggle = undefined;
        if (shown === previous) return;
        previous = shown;
        changed(shown);
    }

    function schedule(this: void) {
        if (queued || !active) return;
        queued = true;
        scope.nextTick(() => {
            queued = false;
            read();
        }, "Next tick / bag window");
    }

    function toggle(this: void) {
        // Both bindings toggle the one visible inventory. Blizzard may leave a
        // standalone bag open, or open the rest when only the backpack was shown.
        if (!active) return;
        const shown = anyBagShown();
        lastToggle = handleToggle(shown);
        schedule();
    }

    function handleToggle(this: void, shown: boolean): boolean {
        if ((lastToggle ?? previous) !== true || !shown) return shown;
        const allowed = reveal(rawField<BagCommandAllowed>(api, "ContainerFrame_AllowedToOpenBags"));
        if (allowed !== undefined && reveal(allowed()) !== true) return shown;
        const closed = setStockBagsOpen(false);
        if (!closed.ok) scope.nextTick(() => closed);
        return anyBagShown();
    }

    function restore(this: void): Result<boolean> {
        if (isCombatLocked()) return ok(false);
        const result = protect(() => {
            for (const { frame, parent } of frames) {
                if (reveal(frame.GetParent()) === parked) frame.SetParent(parent);
            }
        });
        if (!result.ok) return result;
        active = false;
        unbind?.();
        unbind = undefined;
        for (const stop of stops) stop();
        return ok(true);
    }

    for (const name of bagCommands) {
        const listener = name === "ToggleBackpack" || name === "ToggleAllBags" ? toggle : schedule;
        const hook = hookSecureFunction(name, listener, scope);
        if (hook.ok) stops.push(hook.value);
        else if (name === "OpenAllBags" || name === "CloseAllBags") {
            restore();
            return hook;
        }
    }
    const result = protect(() => {
        for (const { frame } of frames) frame.SetParent(parked);
    });
    if (!result.ok) {
        restore();
        return result;
    }
    schedule();
    const lifetime = scope.onDispose(() => finishProtectedRestore(restore));
    if (!lifetime.ok) {
        finishProtectedRestore(restore);
        return lifetime;
    }
    unbind = lifetime.value;
    return ok({ restore });
}
