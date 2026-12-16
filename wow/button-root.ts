import type { Element } from "../src/elements";
import type { Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { ElementTooltipPort } from "./element-events";
import type { Button, Frame } from "./frames";

/** @internal Only a standalone control can own its native parent and placement. */
export type HostedButton = Element<"button"> & {
    buttonRoot?: {
        tooltip?(this: void): ElementTooltipPort;
        parent(this: void): Frame | undefined;
        attach(this: void, scope: RuntimeScope, button: Button, parent: Frame): Failure | undefined;
    };
};
