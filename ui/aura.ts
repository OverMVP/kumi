import { mergeRefs, type NativeIntrinsicElements, type UIElement } from "../src/elements";
import { derived } from "../src/reactivity";
import { attachMediaReads, fallbackLeaf, finishLeaf, leafProps, markMediaReads } from "./native-leaf";
import type { AuraDispelTextureOptions, PreparedAuraAnimation } from "../wow/aura-button";
import type { AuraCandidateFilters, AuraGroupSort } from "../wow/aura-container";
import { useAuraList, type AuraListPlacement, type AuraUnitBinding } from "../wow/aura-list";
import { mountAuraButton, type AuraButtonRegions } from "../wow/aura-view";
import { reveal, type SecretValue } from "../wow/native";

export type AuraStackRule = "any" | "equal" | "atLeast";

/** Call for an existing aura. Zero applications means the single active instance. */
export function matchesAuraStacks(this: void, rule: AuraStackRule, threshold: number,
    applications: number | SecretValue<number> | undefined): boolean {
    if (rule === "any") return true;
    const count = reveal(applications);
    if (typeof count !== "number") return false;
    const stacks = count === 0 ? 1 : count;
    return rule === "equal" ? stacks === threshold : stacks >= threshold;
}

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
    NativeIntrinsicElements["texture"] & { readonly dispelOptions?: AuraDispelTextureOptions; readonly shownAnimation?: PreparedAuraAnimation };

function list(input: AuraListProps, plain?: boolean) {
    const { source, ref } = input;
    const props: NativeIntrinsicElements["div"] = leafProps(input, "source", plain);
    props.ref = ref === undefined ? source.bind : mergeRefs(source.bind, ref);
    props.shown = derived(() => !source.suspended.value);
    return finishLeaf("frame", props, plain);
}
function icon(input: AuraIconProps, plain?: boolean) {
    const { aura, ref } = input;
    const props: Partial<NativeIntrinsicElements["texture"]> = leafProps(input, "aura", plain);
    props.src = undefined;
    props.ref = ref === undefined ? aura.icon : mergeRefs(aura.icon, ref);
    return finishLeaf("texture", props as NativeIntrinsicElements["texture"], plain);
}
function label(input: AuraLabelProps, key: "count" | "duration", plain?: boolean) {
    const { aura, ref } = input;
    const props: NativeIntrinsicElements["text"] = leafProps(input, "aura", plain);
    props.value = "";
    props.ref = ref === undefined ? aura[key] : mergeRefs(aura[key], ref);
    return finishLeaf("text", props, plain);
}
function cooldown(input: AuraCooldownProps, plain?: boolean) {
    const { aura, ref } = input;
    const props: NativeIntrinsicElements["cooldown"] = leafProps(input, "aura", plain);
    props.ref = ref === undefined ? aura.cooldown : mergeRefs(aura.cooldown, ref);
    return finishLeaf("cooldown", props, plain);
}
function border(input: AuraDispelProps, plain?: boolean) {
    const { aura, dispelOptions, shownAnimation, ref } = input;
    const props: NativeIntrinsicElements["texture"] = leafProps(input, "aura", plain, "dispelOptions", "shownAnimation");
    props.ref = (region) => {
        aura.dispel?.(region, dispelOptions, shownAnimation);
        ref?.(region);
    };
    return finishLeaf("texture", props, plain);
}
const List = (props: AuraListProps) => list(props);
const DispelBorder = (props: AuraDispelProps) => border(props);
const Icon = (props: AuraIconProps) => icon(props);
const Cooldown = (props: AuraCooldownProps) => cooldown(props);
const Stacks = (props: AuraLabelProps) => label(props, "count");
const Duration = (props: AuraLabelProps) => label(props, "duration");
export const Aura = { List, Icon, Cooldown, Stacks, Duration, DispelBorder };

/** @internal Entry for self-closing SDK JSX only. Members may have been replaced. */
export function jsxAuraPart(component: unknown, props: AuraIconProps | AuraLabelProps | AuraCooldownProps | AuraListProps | AuraDispelProps, plain: boolean): UIElement {
    const mark = markMediaReads();
    if (component === Icon) return attachMediaReads(icon(props as AuraIconProps, plain), mark);
    if (component === Cooldown) return attachMediaReads(cooldown(props as AuraCooldownProps, plain), mark);
    if (component === Stacks) return attachMediaReads(label(props as AuraLabelProps, "count", plain), mark);
    if (component === Duration) return attachMediaReads(label(props as AuraLabelProps, "duration", plain), mark);
    if (component === List) return attachMediaReads(list(props as AuraListProps, plain), mark);
    if (component === DispelBorder) return attachMediaReads(border(props as AuraDispelProps, plain), mark);
    return fallbackLeaf(component, props);
}
