import { createElement, type Element, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { minimapButtonRoot, type MinimapLauncherOptions } from "../wow/minimap-launcher";
import type { HostedButton } from "../wow/button-root";

type ButtonProps = NativeIntrinsicElements["button"];

export type MinimapButtonProps = Omit<ButtonProps,
    "unstyled" | "anchor" | "nativeBinding" | "secureAction" | "secureActionSlot" | "secureMacro" | "secureClickTarget" |
    "secureUnit" | "secureUnitMenu" | "secureUnitPing" | "onMove" | "onMoveEnd" | "onMoveCancel" |
    "onDrag" | "onDragEnd" | "onDragCancel" | "onReceiveDrag" | "onClick" | "value"
> & MinimapLauncherOptions & {
    onClick?(this: void): void;
    onRightClick?(this: void): void;
};

/** Use as a module view root. The button itself mounts on the live minimap. */
function MinimapButton(this: void, input: MinimapButtonProps): Element<"button"> {
    const { persistKey, direction, square, inset, draggable, onClick, onRightClick, ...rest } =
        input as OwnedRecord<MinimapButtonProps>;
    const props: ButtonProps = rest;
    props.unstyled = true;
    if (onClick !== undefined || onRightClick !== undefined) {
        props.onClick = event => {
            if (event.button === "RightButton") onRightClick?.();
            else if (event.button === "LeftButton") onClick?.();
        };
    }
    const node: HostedButton = createElement("button", props);
    node.buttonRoot = minimapButtonRoot({ persistKey, direction, square, inset, draggable }, onRightClick !== undefined);
    return node;
}

export const Minimap = { Button: MinimapButton } as const;
