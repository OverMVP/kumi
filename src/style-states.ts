import type { CssTokenRecipe } from "./css-v1";
import { mergeCssTokens } from "./css-tokens";
import type { OwnedArray, OwnedReadonlyArray } from "./owned-collections";

export type StyleState = "hover" | "active" | "focus" | "disabled" | "checked" | `state(${string})`;

export interface CssLinearGradient {
    readonly axis: "HORIZONTAL" | "VERTICAL";
    readonly min: string;
    readonly max: string;
}

export interface StatePaint {
    color?: string;
    backgroundColor?: string;
    borderColor?: string;
    opacity?: number;
    backgroundImage?: Readonly<{ path: string } | { atlas: string } | { gradient: CssLinearGradient }>;
    styleTokens?: readonly CssTokenRecipe[];
}

export interface StateStyleVariant {
    readonly when: readonly StyleState[];
    readonly paint: Readonly<StatePaint>;
}

export interface PreparedStyleStates {
    /** Complete cached paint for the current flags. Treat the returned snapshot as immutable. */
    current(this: void): Readonly<StatePaint>;
    /** Whether a state appears in any variant and needs to be observed by the host. */
    needs(this: void, state: StyleState): boolean;
    isActive(this: void, state: StyleState): boolean;
    /** Update a flag and return the new cached snapshot only if its paint changed. */
    set(this: void, state: StyleState, on: boolean): Readonly<StatePaint> | undefined;
}

interface StyleRule {
    readonly mask: number;
    readonly paint: Readonly<StatePaint>;
    readonly order: number;
    readonly priority: number;
}

const nativeBits: Readonly<Record<StyleState, number>> = { hover: 1, active: 2, focus: 4, disabled: 8, checked: 16 };

function has(mask: number, bit: number) {
    // Use arithmetic masks on Lua 5.1.
    return mask % (bit * 2) >= bit;
}

function matches(required: number, active: number) {
    while (required !== 0) {
        if (required % 2 === 1 && active % 2 === 0) return false;
        required = Math.floor(required / 2);
        active = Math.floor(active / 2);
    }
    return true;
}

export function sameBackgroundImage(left: StatePaint["backgroundImage"], right: StatePaint["backgroundImage"]) {
    if (left === right) return true;
    if (left === undefined || right === undefined) return false;
    if ("path" in left) return "path" in right && left.path === right.path;
    if ("atlas" in left) return "atlas" in right && left.atlas === right.atlas;
    return "gradient" in right && left.gradient.axis === right.gradient.axis
        && left.gradient.min === right.gradient.min && left.gradient.max === right.gradient.max;
}

function sameTokens(left: StatePaint["styleTokens"], right: StatePaint["styleTokens"]) {
    if (left === right) return true;
    if (left === undefined || right === undefined) return false;
    const before = left as OwnedReadonlyArray<CssTokenRecipe>;
    const after = right as OwnedReadonlyArray<CssTokenRecipe>;
    return before.length === after.length && before.every((recipe, index) => recipe === after[index]);
}

/** Compile state conditions once. More conditions win, then disabled, then author order. */
export function prepareStyleStates(this: void, base: Readonly<StatePaint>, variants: readonly StateStyleVariant[]): PreparedStyleStates {
    let needed = 0;
    let bits = nativeBits;
    let nextBit = 32;
    const rules = (variants as OwnedReadonlyArray<StateStyleVariant>).map((variant, order) => {
        const { when, paint } = variant;
        let mask = 0;
        let count = 0;
        for (const state of when as OwnedReadonlyArray<StyleState>) {
            if (bits[state] === undefined) {
                if (bits === nativeBits) bits = { ...nativeBits };
                (bits as Record<StyleState, number>)[state] = nextBit;
                nextBit *= 2;
            }
            const bit = bits[state];
            if (!has(mask, bit)) { mask += bit; count++; }
            if (!has(needed, bit)) needed += bit;
        }
        return { mask, paint, order, priority: count * 2 + (has(mask, bits.disabled) ? 1 : 0) };
    }) as OwnedArray<StyleRule>;
    rules.sort((left, right) => left.priority === right.priority ? left.order - right.order : left.priority - right.priority);

    const paints: Partial<Record<number, Readonly<StatePaint>>> = {};
    const snapshots: Readonly<StatePaint>[] = [base];

    function resolve(mask: number) {
        let { color, backgroundColor, borderColor, opacity, backgroundImage, styleTokens } = base;
        for (const rule of rules) {
            if (!matches(rule.mask, mask)) continue;
            const { paint } = rule;
            color = paint.color ?? color;
            backgroundColor = paint.backgroundColor ?? backgroundColor;
            borderColor = paint.borderColor ?? borderColor;
            opacity = paint.opacity ?? opacity;
            backgroundImage = paint.backgroundImage ?? backgroundImage;
            if (styleTokens !== undefined || paint.styleTokens !== undefined) styleTokens = mergeCssTokens(styleTokens, paint);
        }
        for (const paint of snapshots) {
            if (paint.color === color && paint.backgroundColor === backgroundColor && paint.borderColor === borderColor && paint.opacity === opacity
                && sameBackgroundImage(paint.backgroundImage, backgroundImage) && sameTokens(paint.styleTokens, styleTokens)) return paint;
        }
        const paint: StatePaint = {};
        if (color !== undefined) paint.color = color;
        if (backgroundColor !== undefined) paint.backgroundColor = backgroundColor;
        if (borderColor !== undefined) paint.borderColor = borderColor;
        if (opacity !== undefined) paint.opacity = opacity;
        if (backgroundImage !== undefined) paint.backgroundImage = backgroundImage;
        if (styleTokens !== undefined) paint.styleTokens = styleTokens;
        snapshots.push(paint);
        return paint;
    }

    // Only cache combinations actually reached when a component declares custom flags.
    for (let mask = 0; mask <= (bits === nativeBits ? needed : 0); mask++) {
        if (matches(mask, needed)) paints[mask] = resolve(mask);
    }

    let active = 0;
    return {
        current: () => paints[active]!,
        needs: state => bits[state] !== undefined && has(needed, bits[state]),
        isActive: state => bits[state] !== undefined && has(active, bits[state]),
        set: (state, on) => {
            const bit = bits[state];
            if (bit === undefined || !has(needed, bit) || has(active, bit) === on) return;
            const previous = paints[active];
            active += on ? bit : -bit;
            const next = paints[active] ?? (paints[active] = resolve(active));
            return next === previous ? undefined : next;
        },
    };
}
