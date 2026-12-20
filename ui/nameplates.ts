import { createElement, type Element, type ElementRef, type NativeStyle, type UIElement, type UINode } from "../src/elements";
import type { ClassNames } from "../src/style-classes";
import { mapOwnedRows } from "../src/keyed-list";
import { ownedArray, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { fail, type Failure } from "../src/result";
import { currentScope, watch } from "../src/reactive-scope";
import { isRef, type ReadonlyRef } from "../src/reactivity";
import type { Frame, FontString } from "../wow/frames";
import { paintUnitName, type UnitNames } from "../wow/unit-name";
import { useCastBar, type CastSource } from "../wow/cast-presentation";
import { Aura, type AuraListProps } from "./aura";
import { CastBar } from "./cast-bar";
import { UnitHealth, type UnitHealthProps } from "./unit-health";

interface Slot {
    readonly index: number;
    readonly shown: ReadonlyRef<boolean>;
}
/** Sources for the built-in parts. Pick only the fields used by your plate. */
export interface NameplatePartSources {
    readonly health: UnitHealthProps["unit"]["health"];
    readonly maxHealth: UnitHealthProps["unit"]["maxHealth"];
    readonly revision: ReadonlyRef<number>;
    readonly identity: ReadonlyRef<UnitNames | undefined>;
    readonly cast: CastSource;
    readonly auras: AuraListProps["source"];
}

interface Driver<S extends Slot> {
    readonly slots: ReadonlyRef<readonly S[]>;
    bind(this: void, index: number, frame: Frame | undefined, owner: NoInfer<S>): void;
    bindSurface(this: void, index: number, frame: Frame | undefined, owner: NoInfer<S>): void;
    presentSurface(this: void, owner: NoInfer<S>): boolean;
}

interface StyleProps {
    readonly className?: ClassNames;
}
type Part<S> = (this: void, slot: S) => UIElement;
type Surface<S> = (this: void, slot: S, children: readonly UIElement[]) => UIElement;

// JSX evaluates children before Root. Keep the recipe in a keyed fragment so normalization
// preserves it until the keyed row has its own reactive scope and its own native refs.
type Build<S> = (this: void, slot: S) => UIElement | Failure;
interface Recipe<S> {
    readonly plate: boolean;
    readonly build: Build<S>;
}
function recipe<S>(build: Build<S>, plate = false): Element<"fragment"> {
    const props: Recipe<S> = { plate, build };
    return { kind: "fragment", key: "nameplate", props, children: [] };
}

function readRecipe<S>(node: UIElement, plate: boolean): Build<S> | undefined {
    if (node.kind !== "fragment") return;
    const props = node.props as unknown as Recipe<S>;
    if (props.plate === plate && typeof props.build === "function") return props.build;
}

// Leave the driver unbound so the stock visual stays available on a composition error.
function invalid(failure: Failure): Element<"fragment"> {
    currentScope()?.report(failure);
    return { kind: "fragment", props: {}, children: [] };
}

function Plate<S extends Slot>(this: void, props: StyleProps & { children?: UINode; render?: Surface<S> }) {
    const parts = ownedArray<Build<S>>();
    const children = props.children as OwnedReadonlyArray<UIElement> | undefined;
    if (children !== undefined) {
        for (const child of children) {
            const build = readRecipe<S>(child, false);
            if (build === undefined) return recipe<S>(() => fail("Expected a Nameplates part inside Plate"), true);
            parts.push(build);
        }
    }
    return recipe<S>((slot) => {
        const layers = ownedArray<UIElement>();
        for (const build of parts) {
            const layer = build(slot);
            if ("ok" in layer) return layer;
            layers.push(layer);
        }
        if (props.render !== undefined) return props.render(slot, layers);
        return createElement("div", { className: props.className, shown: slot.shown }, layers);
    }, true);
}

const center = { point: "CENTER" } as const;
const carrier: NativeStyle = { display: "flex", alignItems: "center", justifyContent: "center" };

function mountedPlate<S extends Slot>(driver: Driver<S>, slot: S, surface: UIElement | Failure): UIElement {
    if ("ok" in surface) return invalid(surface);
    if (surface.kind !== "frame") return invalid(fail("Nameplates.Plate must render a frame"));
    const { index } = slot;
    const { ref, onShow } = surface.props;
    const bind: ElementRef<"frame"> = frame => driver.bind(index, frame, slot);
    const bindSurface: ElementRef<"frame"> = frame => {
        driver.bindSurface(index, frame, slot);
        ref?.(frame);
    };
    const present = () => {
        onShow?.();
        driver.presentSurface(slot);
    };
    const props = { ...surface.props as OwnedRecord<typeof surface.props>, ref: bindSurface, onShow: present };
    const node: Element<"frame"> = { ...surface as OwnedRecord<Element<"frame">>, props };
    return {
        kind: "frame", key: index,
        props: { width: 1, height: 1, style: carrier, nativeRelativeLayout: true, anchor: center, ref: bind },
        children: [node],
    };
}

function Root<S extends Slot>(this: void, props: { driver: Driver<S>; children: UINode }) {
    const { driver } = props;
    const children = props.children as OwnedReadonlyArray<UIElement>;
    const build = children.length === 1 ? readRecipe<S>(children[0]!, true) : undefined;
    if (build === undefined) return invalid(fail("Nameplates.Root expects one Nameplates.Plate"));
    return createElement("div", { width: 1, height: 1 },
        mapOwnedRows(() => driver.slots.value, slot => slot.index, slot => mountedPlate(driver, slot, build(slot))));
}

function Health(this: void, props: StyleProps & { smooth?: boolean }) {
    return recipe<NameplatePartSources>(slot => {
        if (!isRef(slot.health) || !isRef(slot.maxHealth) || !isRef(slot.revision)) {
            return fail("Nameplates.Health needs health, maxHealth and revision refs on the slot");
        }
        return UnitHealth({
            className: props.className, smooth: props.smooth,
            unit: { health: slot.health, maxHealth: slot.maxHealth, resetKey: slot.revision },
        });
    });
}

function Name(this: void, props: StyleProps) {
    return recipe<NameplatePartSources>(slot => {
        if (!isRef(slot.identity)) return fail("Nameplates.Name needs an identity ref on the slot");
        let label: FontString | undefined;
        function paint(this: void) {
            if (label !== undefined) paintUnitName(label, slot.identity.value, false);
        }
        watch(() => slot.identity.value, paint);
        return createElement("span", { className: props.className, value: "", ref: text => {
            label = text;
            paint();
        } });
    });
}

function Cast<S>(this: void, props: StyleProps & { render?: Part<S> }) {
    if (props.render !== undefined) return recipe(props.render);
    return recipe<NameplatePartSources>(slot => {
        if (!isRef(slot.cast?.display)) return fail("Nameplates.Cast needs a CastSource on slot.cast");
        const cast = useCastBar(slot.cast);
        return CastBar.Progress({ cast, className: props.className, shown: cast.shown });
    });
}
function Auras<S>(this: void, props: StyleProps & { render?: Part<S> }) {
    if (props.render !== undefined) return recipe(props.render);
    return recipe<NameplatePartSources>(slot => {
        if (typeof slot.auras?.bind !== "function" || !isRef(slot.auras.suspended)) {
            return fail("Nameplates.Auras needs an aura list source on slot.auras");
        }
        return Aura.List({ source: slot.auras, className: props.className });
    });
}
function Custom<S>(this: void, props: { render: Part<S> }) {
    return recipe(props.render);
}

/** A reusable visual per driver slot. Parts mount in the slot's own scope. */
export const Nameplates = { Root, Plate, Health, Name, Cast, Auras, Custom };
