import { createElement, type Element, type IntrinsicElements, type NativeIntrinsicElements, type NativeStyle, type UIElement } from "../src/elements";
import { resolveStyleClasses, type ClassNames } from "../src/style-classes";
import type { OwnedRecord } from "../src/owned-collections";

/** Reuse the compiler's fresh leaf props. Called functions and dynamic JSX keep
 * their borrowed inputs. No component registry or extra scope per instance. */
export function leafProps<Props extends object>(input: Props, source: string, plain?: boolean,
    extra?: string, second?: string, third?: string): Props {
    const props = plain !== undefined ? input : { ...input as OwnedRecord<Props> };
    const fields = props as Record<string, unknown>;
    fields[source] = undefined;
    if (extra !== undefined) fields[extra] = undefined;
    if (second !== undefined) fields[second] = undefined;
    if (third !== undefined) fields[third] = undefined;
    if (plain !== undefined) fields.children = [];
    return props;
}

// Only compiler-proven leaves can skip child normalization and getter discovery.
// The renderer still binds reactive values and resolves CSS variables per owner.
export function finishLeaf<K extends "frame" | "text" | "texture" | "cooldown" | "statusbar">(
    kind: K, input: NativeIntrinsicElements[K], plain?: boolean,
): Element<K> {
    if (!plain) return createElement(kind, input as IntrinsicElements[K]) as Element<K>;
    const props = input as { className?: ClassNames; style?: NativeStyle; children: UIElement[] };
    if (props.className !== undefined && typeof props.className !== "string") {
        const resolved = resolveStyleClasses(props.className, props.style);
        props.style = resolved.style;
        props.className = resolved.className;
    }
    return { kind, props: input, children: props.children } as Element<K>;
}

export function fallbackLeaf<Props extends object>(component: unknown, props: Props) {
    return createElement(component as (this: void, input: Props) => UIElement, props);
}

export { attachMediaReads, markMediaReads } from "../src/media-query";
