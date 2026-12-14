import { createElement, type UIElement } from "@kumi/core";
import { SecureUnitButton, SecureActionButton } from "kumi/ui";
declare function error(this: void, reason: string): never;
const unit: UIElement = (
    <SecureUnitButton unit="party1" menu ping>
        <text value="Party" />
    </SecureUnitButton>
);
const cast: UIElement = <SecureActionButton action={{ kind: "spell", id: 123 }} />;
const proxy: UIElement = <SecureActionButton clickTarget="MyTarget" />;
if (
    unit.kind !== "button" ||
    unit.props.secureUnit !== "party1" ||
    !unit.props.secureUnitMenu ||
    !unit.props.secureUnitPing ||
    unit.children.length !== 1
)
    error("Unit button lost native inputs");
if (cast.kind !== "button" || !cast.props.secureAction || cast.props.secureUnit !== undefined)
    error("Expected a single action");
if (proxy.kind !== "button" || proxy.props.secureClickTarget !== "MyTarget" || proxy.props.secureAction !== undefined)
    error("Expected a single click target");
