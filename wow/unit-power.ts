import type { StatusBarValue } from "../src/elements";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { rgbToHex } from "../utils/colors";
import { useEvent } from "./hooks";
import { api, isSecret, reveal, type SecretValue } from "./native";
import { protectNative } from "./protect";
import { statusBarValue } from "./status-bar";
import type { UnitModel } from "./unit";
import { installPart, type PowerPart } from "./unit-parts";

export interface UnitPowerType {
    readonly id: number | undefined;
    readonly token: string | undefined;
    readonly color: string | undefined;
    readonly palette?: true;
}

export interface UnitPowerSource {
    readonly power: ReadonlyRef<StatusBarValue>;
    readonly maxPower: ReadonlyRef<StatusBarValue>;
    readonly hasPower: ReadonlyRef<boolean>;
    readonly powerType: ReadonlyRef<UnitPowerType | undefined>;
    readonly resetKey: ReadonlyRef<number>;
}

type Color = Readonly<{ r: number; g: number; b: number }>;
const globals = api as typeof api & {
    readonly PowerBarColor?: Readonly<Partial<Record<string | number, Color>>>;
};

function rgb(r?: number, g?: number, b?: number) {
    if (typeof r !== "number" || typeof g !== "number" || typeof b !== "number") return;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return rgbToHex([r, g, b]);
}

function paletteColor(key: string | number) {
    const color = reveal(reveal(globals.PowerBarColor)?.[key]);
    if (color === undefined || api.canaccesstable?.(color) === false) return;
    return rgb(reveal(color.r), reveal(color.g), reveal(color.b));
}

function powerColor(key: string | number | undefined) {
    if (key === undefined) return;
    const [ok, color] = protectNative(paletteColor, key);
    if (ok) return color;
}

/** Preserve native token colors and allow a unit-specific RGB override when no palette entry exists. */
export function readUnitPowerType(this: void, unit: string, previous?: UnitPowerType): UnitPowerType {
    const [type, powerToken, rawR, rawG, rawB] = api.UnitPowerType(unit);
    const token = reveal(powerToken);
    const id = reveal(type);
    if (previous?.palette && previous.token === token && previous.id === id) return previous;
    const color = powerColor(token);
    if (color !== undefined) return { id, token, color, palette: true };
    const override = rgb(reveal(rawR), reveal(rawG), reveal(rawB));
    return { id, token, color: override === undefined ? powerColor(id) : override };
}

function reading(value: number | SecretValue<number>, minimum: number): StatusBarValue {
    if (isSecret(value)) return statusBarValue(value);
    return typeof value === "number" && Number.isFinite(value) && value >= minimum ? value : 0;
}

function createPower(unit: UnitModel): PowerPart {
    const token = unit.token;
    const relative = unit.parts.relative;
    const power = ref<StatusBarValue>(0);
    const maxPower = ref<StatusBarValue>(1);
    const hasPower = ref(false);
    const resetKey = ref(0);
    const powerType = ref<UnitPowerType | undefined>(undefined);

    function update(reset: boolean) {
        if (reset || relative || !hasPower.value) {
            const max = reading(api.UnitPowerMax(token), 1);
            const available = max !== 0;
            if (reset || available !== hasPower.value) resetKey.value++;
            hasPower.value = available;
            maxPower.value = available ? max : 1;
        }
        power.value = hasPower.value ? reading(api.UnitPower(token), 0) : 0;
    }

    function refresh(this: void, present: boolean) {
        if (present) {
            // A new owner still snaps the meter, but an identical palette needs no restyle.
            refreshType(true);
            update(true);
            return;
        }
        powerType.value = undefined;
        hasPower.value = false;
        maxPower.value = 1;
        power.value = 0;
        resetKey.value++;
    }

    function refreshType(details: boolean) {
        const previous = powerType.value;
        const next = readUnitPowerType(token, details ? undefined : previous);
        const changed = previous?.id !== next.id || previous?.token !== next.token;
        if (previous === undefined || changed || previous.color !== next.color || previous.palette !== next.palette)
            powerType.value = next;
        return changed;
    }

    function poll(this: void, unknownOwner: boolean, details: boolean) {
        const changed = refreshType(details || unknownOwner);
        update(unknownOwner || changed);
    }

    if (!relative) {
        const filter = { unit: token };
        useEvent(
            "UNIT_POWER_UPDATE",
            () => {
                if (unit.visible.value) update(false);
            },
            filter,
        );
        useEvent(
            "UNIT_MAXPOWER",
            () => {
                if (unit.visible.value) update(true);
            },
            filter,
        );
        useEvent(
            "UNIT_DISPLAYPOWER",
            () => {
                if (unit.visible.value) refresh(true);
            },
            filter,
        );
    }
    return { source: { power, maxPower, hasPower, powerType, resetKey }, refresh, poll };
}

/** One set of resource subscriptions per unit, shared by every resource reader. */
export function useUnitPower(this: void, unit: UnitModel): UnitPowerSource {
    const parts = unit.parts;
    if (parts.power === undefined) parts.power = installPart(unit, createPower);
    return parts.power.source;
}
