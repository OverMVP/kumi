import type { NativeStyle } from "./elements";
import { mergeCssTokens } from "./css-tokens";
import type { StateStyleVariant } from "./style-states";

export interface StyleClass extends NativeStyle {
    readonly className: string;
}

export type ClassNames = string | StyleClass | readonly (string | StyleClass)[];

export function resolveStyleClasses(this: void, classes: Exclude<ClassNames, string>, inline?: NativeStyle) {
    const entries: readonly (string | StyleClass)[] = Array.isArray(classes) ? classes : [classes as StyleClass];
    const names: string[] = [];
    const style: NativeStyle = {};
    const states: StateStyleVariant[] = [];
    for (const entry of entries) {
        if (typeof entry === "string") {
            if (entry !== "") names.push(entry);
            continue;
        }
        const { className, stateStyles, ...base } = entry;
        names.push(className);
        const tokens = mergeCssTokens(style.styleTokens, base);
        Object.assign(style, base);
        style.styleTokens = tokens;
        if (stateStyles !== undefined) for (const state of stateStyles) states.push(state);
    }
    if (inline !== undefined) {
        const tokens = mergeCssTokens(style.styleTokens, inline);
        Object.assign(style, inline);
        style.styleTokens = tokens;
    }
    if (inline?.stateStyles !== undefined) for (const state of inline.stateStyles) states.push(state);
    if (states.length > 0) style.stateStyles = states;
    return { className: names.join(" "), style };
}
