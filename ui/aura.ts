import { createElement, mergeRefs, type NativeIntrinsicElements, type UIElement } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { derived } from "../src/reactivity";
import type { AuraDispelTextureOptions } from "../wow/aura-button";
import type { AuraCandidateFilters, AuraGroupSort } from "../wow/aura-container";
import { useAuraList, type AuraListPlacement, type AuraUnitBinding } from "../wow/aura-list";
import { mountAuraButton, type AuraButtonRegions } from "../wow/aura-view";

export interface UnitAurasOptions {
    readonly filter: string;
    readonly limit: number;
    readonly size: number;
    readonly perRow?: number;
    readonly gap?: number;
    readonly sort?: AuraGroupSort;
    readonly candidateFilters?: AuraCandidateFilters;
    enabled?(this: void): boolean;
    owner?(this: void): number;
    render(this: void, aura: AuraButtonRegions): UIElement;
}

const topLeft: AuraListPlacement = { origin: "TOPLEFT", grow: ["Right", "Down"] };
export function useUnitAuras(this: void, unit: AuraUnitBinding, options: UnitAurasOptions) {
    const { size, limit, filter, candidateFilters } = options;
    const plan = { rules: { items: { filter, candidateFilters, enabled: true } }, filterRevision: 0 };
    const layout = { size, limit, perRow: options.perRow ?? limit, gap: options.gap ?? 0 };
    const buttonLayout = { width: size, height: size, optionalLabels: true };
    return useAuraList({
        unit,
        keys: ["items"],
        baseSize: size,
        plan: () => plan,
        layout: () => layout,
        placement: () => topLeft,
        sort: () => options.sort,
        enabled: options.enabled ?? (() => true),
        owner: options.owner,
        initialize: (button) => {
            const mounted = mountAuraButton(button, buttonLayout, options.render);
            if (!mounted.ok) throw new Error(mounted.reason);
        },
    });
}
interface Part {
    readonly aura: AuraButtonRegions;
}
export type AuraListProps = Omit<NativeIntrinsicElements["div"], "shown" | "children"> & {
    readonly source: ReturnType<typeof useAuraList>;
};
export type AuraLabelProps = Part & Omit<NativeIntrinsicElements["text"], "children" | "value" | "nativeTextFormat">;
export type AuraIconProps = Part & Omit<NativeIntrinsicElements["texture"], "src">;
export type AuraCooldownProps = Part & Omit<NativeIntrinsicElements["cooldown"], "value" | "deferMount">;
export type AuraDispelProps = Part &
    NativeIntrinsicElements["texture"] & { readonly dispelOptions?: AuraDispelTextureOptions };

function List(this: void, input: AuraListProps) {
    const { source, ref, ...rest } = input as OwnedRecord<AuraListProps>;
    const props: NativeIntrinsicElements["div"] = rest;
    props.ref = ref === undefined ? source.bind : mergeRefs(source.bind, ref);
    props.shown = derived(() => !source.suspended.value);
    return createElement("div", props);
}
function Icon(this: void, input: AuraIconProps) {
    const { aura, ref, ...rest } = input as OwnedRecord<AuraIconProps>;
    const props: Partial<NativeIntrinsicElements["texture"]> = rest;
    props.src = undefined;
    props.ref = ref === undefined ? aura.icon : mergeRefs(aura.icon, ref);
    return createElement("texture", props as NativeIntrinsicElements["texture"]);
}
function label(input: AuraLabelProps, key: "count" | "duration") {
    const { aura, ref, ...rest } = input as OwnedRecord<AuraLabelProps>;
    const props: NativeIntrinsicElements["text"] = rest;
    props.value = "";
    props.ref = ref === undefined ? aura[key] : mergeRefs(aura[key], ref);
    return createElement("text", props);
}
function Cooldown(this: void, input: AuraCooldownProps) {
    const { aura, ref, ...rest } = input as OwnedRecord<AuraCooldownProps>;
    const props: NativeIntrinsicElements["cooldown"] = rest;
    props.ref = ref === undefined ? aura.cooldown : mergeRefs(aura.cooldown, ref);
    return createElement("cooldown", props);
}
function DispelBorder(this: void, input: AuraDispelProps) {
    const { aura, dispelOptions, ref, ...rest } = input as OwnedRecord<AuraDispelProps>;
    const props: NativeIntrinsicElements["texture"] = rest;
    props.ref = (region) => {
        aura.dispel?.(region, dispelOptions);
        ref?.(region);
    };
    return createElement("texture", props);
}
export const Aura = {
    List,
    Icon,
    Cooldown,
    Stacks: (props: AuraLabelProps) => label(props, "count"),
    Duration: (props: AuraLabelProps) => label(props, "duration"),
    DispelBorder,
};
