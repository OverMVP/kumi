import { ok } from "../src/result";
import { canWriteRegion } from "./frame-access";
import { maximumFrameLevel } from "./frame-layer";
import type { Button, Frame } from "./frames";
import { reveal } from "./native";
import { protect } from "./protect";

type Strata = Parameters<Frame["SetFrameStrata"]>[0];

interface Layer {
    readonly strata: Strata;
    readonly level: number;
}

function layer(frame: Frame): Layer | undefined {
    const strata = reveal(frame.GetFrameStrata());
    const level = reveal(frame.GetFrameLevel());
    if (strata !== undefined && level !== undefined && Number.isInteger(level)) return { strata, level };
}

/** Match the live hit target's layer to its destination and restore its previous layer on release. */
export function createNativeButtonLayer(this: void, button: Button) {
    let original: Layer | undefined;
    let applied: Layer | undefined;

    function fit(this: void, destination: Frame) {
        return protect(() => {
            if (!canWriteRegion(button) || !canWriteRegion(destination)) return false;
            const current = layer(button);
            const target = layer(destination);
            if (current === undefined || target === undefined) return false;
            const desired = { strata: target.strata, level: Math.min(maximumFrameLevel, target.level + 1) };
            const previous = original;
            original = {
                strata: current.strata === applied?.strata && previous !== undefined ? previous.strata : current.strata,
                level: current.level === applied?.level && previous !== undefined ? previous.level : current.level,
            };
            applied = desired;
            if (current.strata !== desired.strata) button.SetFrameStrata(desired.strata);
            if (current.level !== desired.level) button.SetFrameLevel(desired.level);
            return true;
        });
    }

    function restore(this: void) {
        const stock = original;
        const last = applied;
        if (stock === undefined || last === undefined) return ok(true);
        return protect(() => {
            if (!canWriteRegion(button)) return false;
            const current = layer(button);
            if (current === undefined) return false;
            if (current.strata === last.strata && current.strata !== stock.strata) button.SetFrameStrata(stock.strata);
            if (current.level === last.level && current.level !== stock.level) button.SetFrameLevel(stock.level);
            original = undefined;
            applied = undefined;
            return true;
        });
    }

    return { fit, restore };
}
