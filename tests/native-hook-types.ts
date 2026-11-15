import type { Cancel, Result, RuntimeScope } from "../src";
import { hookScript, hookSecureMethod, type Button, type Frame } from "../wow";

type DecoratedFrame = Frame & {
    readonly title: string;
    send(this: void, message: string): void;
    render(this: object, message: string): void;
};

export function checkNativeHooks(frame: Frame, button: Button, decorated: DecoratedFrame, scope: RuntimeScope) {
    const scripted: Result<Cancel> = hookScript(frame, "OnEnter", (self, motion) => {
        const entered: Frame = self;
        if (motion) entered.SetAlpha(1);
    }, scope);
    const secure: Result<Cancel> = hookSecureMethod(button, "SetAlpha", (self, alpha) => {
        const clicked: Button = self;
        clicked.SetAlpha(alpha);
    });
    hookSecureMethod(decorated, "render", (self, message) => self.render(message), scope);

    // @ts-expect-error The first public script map covers common frame scripts.
    hookScript(button, "OnClick", () => {}, scope);
    // @ts-expect-error Motion is a boolean.
    hookScript(frame, "OnLeave", (_self, _motion: string) => {}, scope);
    // @ts-expect-error Alpha is numeric.
    hookSecureMethod(frame, "SetAlpha", (_self, _alpha: string) => {}, scope);
    // @ts-expect-error Fields cannot be hooked.
    hookSecureMethod(decorated, "title", () => {}, scope);
    // @ts-expect-error Namespace-style functions do not take native self.
    hookSecureMethod(decorated, "send", () => {}, scope);
    // @ts-expect-error A namespace is not a native frame receiver.
    hookSecureMethod({ SetAlpha(this: object, _alpha: number) {} }, "SetAlpha", () => {}, scope);
    return [scripted, secure];
}
