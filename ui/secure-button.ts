import { createElement, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";

type NativeButton = NativeIntrinsicElements["button"];
type Surface = Omit<
    NativeButton,
    | "unstyled"
    | "secureUnit"
    | "secureUnitMenu"
    | "secureUnitPing"
    | "secureAction"
    | "secureMacro"
    | "secureClickTarget"
    | "secureActionSlot"
>;
export type SecureUnitButtonProps = Surface & { readonly unit: string; readonly menu?: true; readonly ping?: true };
export type SecureActionButtonProps = Surface &
    (
        | {
              readonly action: NonNullable<NativeButton["secureAction"]>;
              readonly macro?: never;
              readonly clickTarget?: never;
          }
        | {
              readonly action?: never;
              readonly macro: NonNullable<NativeButton["secureMacro"]>;
              readonly clickTarget?: never;
          }
        | { readonly action?: never; readonly macro?: never; readonly clickTarget: string }
    );

export function SecureUnitButton(this: void, input: SecureUnitButtonProps) {
    const { unit, menu, ping, ...rest } = input as OwnedRecord<SecureUnitButtonProps>;
    const props: NativeButton = rest;
    props.unstyled = true;
    props.secureUnit = unit;
    props.secureUnitMenu = menu;
    props.secureUnitPing = ping;
    return createElement("button", props);
}
export function SecureActionButton(this: void, input: SecureActionButtonProps) {
    const { action, macro, clickTarget, ...rest } = input as OwnedRecord<SecureActionButtonProps>;
    const props: NativeButton = rest;
    props.unstyled = true;
    props.secureAction = action;
    props.secureMacro = macro;
    props.secureClickTarget = clickTarget;
    return createElement("button", props);
}
