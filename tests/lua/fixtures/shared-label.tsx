import { createElement, Fragment, type UIElement, type UINode } from "@kumi/core";

export function Row(props: { children?: UINode; width: number }) {
    return <div width={props.width}>{props.children}</div>;
}

export function Pair(props: { children?: readonly UIElement[]; value: string }) {
    if (props.children?.length !== 0) throw new Error("Expected fresh empty children");
    return <><span value={props.value} /><span value="!" /></>;
}
