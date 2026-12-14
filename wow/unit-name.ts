import { ref, type ReadonlyRef } from "../src/reactivity";
import type { FontString } from "./frames";
import { useEvent } from "./hooks";
import { api, reveal } from "./native";
import { protectNative } from "./protect";
import { secretSafeEquals } from "./secret-ref";
import type { UnitModel } from "./unit";
import { installPart, type UnitPart } from "./unit-parts";

type NativeName = ReturnType<typeof api.UnitName>[0];
export interface UnitNames {
    readonly name: NativeName;
    readonly fullName?: NativeName;
}

const globals = api as typeof api & {
    readonly NameUtil?: {
        GetUnitFirstName?(this: void, unit: string): NativeName;
        GetFullNameWithoutRealm?(this: void, name: string, surname: string): string;
    };
    RegionalUniqueNamesEnabled?(this: void): boolean;
};

function firstName(unit: string) {
    return reveal(globals.NameUtil?.GetUnitFirstName?.(unit));
}
function fullName(first: string, surname: string) {
    return reveal(globals.NameUtil?.GetFullNameWithoutRealm?.(first, surname));
}

/** The second return is only a surname for players on clients with regional names. */
export function readUnitNames(this: void, unit: string): UnitNames {
    const [name, suffix] = api.UnitName(unit);
    const readable = reveal(name);
    if (
        readable === undefined ||
        readable.length === 0 ||
        reveal(globals.RegionalUniqueNamesEnabled?.()) !== true ||
        (unit !== "player" && reveal(api.UnitIsPlayer(unit)) !== true)
    )
        return { name };
    const [ok, short] = protectNative(firstName, unit);
    const first = ok && short !== undefined ? short : readable;
    if (first !== readable) return { name: first, fullName: readable };
    const surname = reveal(suffix);
    if (surname === undefined || surname.length === 0) return { name };
    const [formatted, full] = protectNative(fullName, first, surname);
    return { name, fullName: formatted && full !== undefined ? full : first + " " + surname };
}

function sameNames(previous: UnitNames | undefined, next: UnitNames | undefined) {
    return secretSafeEquals(previous?.name, next?.name) && secretSafeEquals(previous?.fullName, next?.fullName);
}

function createName(unit: UnitModel): UnitPart<ReadonlyRef<UnitNames | undefined>> {
    const source = ref<UnitNames | undefined>(undefined, { equals: sameNames });
    function refresh(this: void, present: boolean) {
        source.value = present ? readUnitNames(unit.token) : undefined;
    }
    function refreshVisible(this: void) {
        if (unit.visible.value) refresh(true);
    }
    if (!unit.parts.relative) {
        useEvent("UNIT_NAME_UPDATE", refreshVisible, { unit: unit.token });
        useEvent("PLAYER_REGEN_ENABLED", refreshVisible);
    }
    return { source, refresh };
}

export function useUnitName(this: void, unit: UnitModel) {
    const parts = unit.parts;
    if (parts.name === undefined) parts.name = installPart(unit, createName);
    return parts.name.source;
}

function writeName(text: FontString, value: NativeName | undefined) {
    text.SetText(value);
}

/** Opaque names flow directly to SetText. */
export function paintUnitName(this: void, text: FontString, names: UnitNames | undefined, surname: boolean) {
    const [ok] = protectNative(
        writeName,
        text,
        surname && names?.fullName !== undefined ? names.fullName : names?.name,
    );
    if (!ok) text.SetText("");
}
