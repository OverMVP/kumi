import { createElement, Fragment, type UIElement } from "@kumi/core";

export function Pair(props: { children?: readonly UIElement[]; value: string }) {
    if (props.children?.length !== 0) throw new Error("Expected fresh empty children");
    return <><span value={props.value} /><span value="!" /></>;
}
