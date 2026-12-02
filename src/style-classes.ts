import type { MediaStyleVariant, NativeStyle } from "./elements";
import { mergeCssTokens } from "./css-tokens";
import { ownedArray, type OwnedArray, type OwnedLuaArray, type OwnedReadonlyArray, type OwnedRecord } from "./owned-collections";
import type { StateStyleVariant } from "./style-states";

export interface StyleClass extends NativeStyle {
    readonly className: string;
}

export type ClassNames = string | StyleClass | readonly (string | StyleClass)[];
export type ClassValue = string | StyleClass | boolean | null | undefined | readonly ClassValue[];

function appendClasses(values: readonly ClassValue[], output: OwnedArray<string | StyleClass>) {
    // Lua arrays can have missing slots. Enumerate present indices and sort them
    // to preserve argument order across both the web and native runtimes.
    const entries = Object.entries(values as OwnedLuaArray<ClassValue>);
    entries.sort(([left], [right]) => Number(left) - Number(right));
    for (const [, value] of entries) {
        if (typeof value === "string" && value !== "") output.push(value);
        if (typeof value !== "object" || value === null) continue;
        if ("className" in value) output.push(value);
        else appendClasses(value, output);
    }
}

/** Compose ordered class names and generated styles, skipping empty conditions. */
export function clsx(this: void, ...values: readonly ClassValue[]): readonly (string | StyleClass)[] {
    const output = ownedArray<string | StyleClass>();
    appendClasses(values, output);
    return output;
}

export function resolveStyleClasses(this: void, classes: Exclude<ClassNames, string>, inline?: NativeStyle) {
    if (inline === undefined && !Array.isArray(classes)) {
        // Use the rest object as the resolved style. Each element keeps its own copy.
        const { className, stateStyles, mediaStyles, ...base } = classes as OwnedRecord<StyleClass>;
        const style: NativeStyle = base;
        style.styleTokens = base.styleTokens;
        if (stateStyles !== undefined) {
            const states: StateStyleVariant[] = [];
            for (const state of stateStyles as OwnedReadonlyArray<StateStyleVariant>) states.push(state);
            if (states.length > 0) style.stateStyles = states;
        }
        if (mediaStyles !== undefined) {
            const media = ownedArray<MediaStyleVariant>();
            for (const variant of mediaStyles as OwnedReadonlyArray<MediaStyleVariant>) media.push(variant);
            style.mediaStyles = media;
        }
        return { className, style };
    }
    const list: readonly (string | StyleClass)[] = Array.isArray(classes) ? classes : [classes as StyleClass];
    const entries = list as OwnedReadonlyArray<string | StyleClass>;
    const names: string[] = [];
    const style: NativeStyle = {};
    const states: StateStyleVariant[] = [];
    let media: OwnedArray<MediaStyleVariant> | undefined;
    for (const entry of entries) {
        if (typeof entry === "string") {
            if (entry !== "") names.push(entry);
            continue;
        }
        const { className, stateStyles, mediaStyles, ...base } = entry as OwnedRecord<StyleClass>;
        names.push(className);
        const tokens = mergeCssTokens(style.styleTokens, base);
        Object.assign(style, base);
        style.styleTokens = tokens;
        if (stateStyles !== undefined) for (const state of stateStyles as OwnedReadonlyArray<StateStyleVariant>) states.push(state);
        if (mediaStyles !== undefined) {
            media ??= ownedArray<MediaStyleVariant>();
            for (const variant of mediaStyles as OwnedReadonlyArray<MediaStyleVariant>) media.push(variant);
        }
    }
    if (inline !== undefined) {
        const tokens = mergeCssTokens(style.styleTokens, inline);
        Object.assign(style, inline as OwnedRecord<NativeStyle>);
        style.styleTokens = tokens;
    }
    if (inline?.stateStyles !== undefined) {
        for (const state of inline.stateStyles as OwnedReadonlyArray<StateStyleVariant>) states.push(state);
    }
    if (states.length > 0) style.stateStyles = states;
    if (media !== undefined) {
        if (inline?.mediaStyles !== undefined) {
            for (const variant of inline.mediaStyles as OwnedReadonlyArray<MediaStyleVariant>) media.push(variant);
        }
        style.mediaStyles = media;
    }
    return { className: names.join(" "), style };
}
