import type { MediaStyleVariant, NativeStyle } from "./elements";
import { mergeCssTokens } from "./css-tokens";
import { ownedArray, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord } from "./owned-collections";
import type { StateStyleVariant } from "./style-states";

export interface StyleClass extends NativeStyle {
    readonly className: string;
}

export type ClassNames = string | StyleClass | readonly (string | StyleClass)[];

export function resolveStyleClasses(this: void, classes: Exclude<ClassNames, string>, inline?: NativeStyle) {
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
