import { currentScope } from "../src/reactive-scope";
import type { RuntimeScope } from "../src/runtime";
import { createEventDispatcher } from "./event-dispatcher";
import { canAccessRegion } from "./frame-access";
import { createFrame, type Frame } from "./frames";
import { chord } from "./hotkeys";
import { hookScript } from "./native-hooks";
import { api, reveal } from "./native";
import { unlocked } from "./secure-transaction";

type CaptureRef = (this: void, frame?: Frame) => void;

export interface KeyCaptureOptions {
    /** Read current state here. Keys pass to the game while this returns false. */
    enabled?(this: void): boolean;
    /** Combat has started and the capture stopped. The client forbids keyboard focus changes in combat. */
    onCombat?(this: void): void;
}

const events = createEventDispatcher();
const modifierKeys = new Set(["LSHIFT", "RSHIFT", "LCTRL", "RCTRL", "LALT", "RALT", "LMETA", "RMETA", "UNKNOWN"]);
const mouseKeys: Partial<Record<string, string>> = { MiddleButton: "BUTTON3", Button4: "BUTTON4", Button5: "BUTTON5" };

function held(): { alt: boolean; ctrl: boolean; shift: boolean; meta: boolean } | undefined {
    const alt = reveal(api.IsAltKeyDown()), ctrl = reveal(api.IsControlKeyDown());
    const shift = reveal(api.IsShiftKeyDown()), meta = reveal(api.IsMetaKeyDown());
    if (typeof alt !== "boolean" || typeof ctrl !== "boolean" || typeof shift !== "boolean" || typeof meta !== "boolean") return undefined;
    return { alt, ctrl, shift, meta };
}

/**
 * Receive every key, mouse button 3–5 and wheel step on the bound frame as a binding chord such as `SHIFT-F` or
 * `CTRL-MOUSEWHEELUP`. While the frame is shown and `enabled` holds, captured keys do not reach the game; otherwise
 * each key passes through. Escape arrives as `ESCAPE` and so bypasses the shared dismissal stack. Modifier keys
 * alone pass through. Mouse buttons need mouse input on the frame. Combat releases the keyboard and calls
 * `onCombat`; the capture resumes after combat while the frame stays shown.
 */
export function useKeyCapture(this: void, onKey: (this: void, chord: string) => void, options: KeyCaptureOptions = {}): CaptureRef {
    const current = currentScope();
    if (current === undefined || !current.isActive()) throw new Error("useKeyCapture requires an active scope");
    const scope = current;
    let attachment: RuntimeScope | undefined;
    let target: Frame | undefined;
    let listener: Frame | undefined;

    const enabled = () => options.enabled?.() !== false;
    function shown() {
        return target !== undefined && canAccessRegion(target) && reveal(target.IsVisible()) === true;
    }
    function capturing() {
        return shown() && unlocked() && enabled();
    }
    function onKeyDown(this: void, frame: Frame, input: string) {
        if (!unlocked()) return;
        const key = reveal(input);
        const take = typeof key === "string" && !modifierKeys.has(key) && shown() && enabled();
        frame.SetPropagateKeyboardInput(!take);
        if (take) deliver(key);
    }

    function prepareListener() {
        if (listener !== undefined) return listener;
        // A separate frame can be hidden during lockdown without changing protected keyboard focus.
        const frame = createFrame("Frame", undefined, api.UIParent);
        frame.Hide();
        frame.EnableMouse(false);
        frame.EnableKeyboard(true);
        frame.SetScript("OnKeyDown", onKeyDown);
        listener = frame;
        return frame;
    }

    function refresh() {
        const frame = target;
        if (frame === undefined || !capturing()) {
            release();
            return;
        }
        const keyboard = prepareListener();
        const strata = reveal(frame.GetFrameStrata());
        const level = reveal(frame.GetFrameLevel());
        if (strata !== undefined) keyboard.SetFrameStrata(strata);
        if (level !== undefined) keyboard.SetFrameLevel(level);
        keyboard.SetPropagateKeyboardInput(false);
        keyboard.Show();
        frame.EnableMouseWheel(true);
    }
    function release() {
        listener?.Hide();
        const frame = target;
        if (frame === undefined || !canAccessRegion(frame) || !unlocked()) return;
        frame.EnableMouseWheel(false);
    }
    function deliver(key: string) {
        const modifiers = held();
        if (modifiers === undefined || !scope.isActive()) return;
        onKey(chord(key, modifiers.alt, modifiers.ctrl, modifiers.shift, modifiers.meta));
    }

    const combat = events.on(scope, "PLAYER_REGEN_DISABLED", () => {
        const wasCapturing = listener !== undefined && reveal(listener.IsShown()) === true;
        release();
        if (wasCapturing) options.onCombat?.();
    });
    if (!combat.ok) throw new Error(combat.reason);
    const peace = events.on(scope, "PLAYER_REGEN_ENABLED", refresh);
    if (!peace.ok) throw new Error(peace.reason);
    const watched = scope.watch(enabled, refresh);
    if (!watched.ok) throw new Error(watched.reason);
    const cleanup = scope.onDispose(() => {
        release();
        listener?.SetScript("OnKeyDown");
        listener = undefined;
        target = undefined;
    });
    if (!cleanup.ok) throw new Error(cleanup.reason);

    return frame => {
        if (!scope.isActive() || frame === target) return;
        release();
        attachment?.dispose();
        attachment = undefined;
        target = frame !== undefined && canAccessRegion(frame) ? frame : undefined;
        if (target === undefined) return;
        const own = scope.fork();
        attachment = own;
        const hooks = [
            hookScript(target, "OnShow", refresh, own),
            hookScript(target, "OnHide", release, own),
            hookScript(target, "OnMouseDown", (_self, input) => {
                const key = mouseKeys[reveal(input) ?? ""];
                if (key !== undefined && capturing()) deliver(key);
            }, own),
            hookScript(target, "OnMouseWheel", (_self, delta) => {
                const step = reveal(delta);
                if (typeof step === "number" && step !== 0 && capturing()) deliver(step > 0 ? "MOUSEWHEELUP" : "MOUSEWHEELDOWN");
            }, own),
        ];
        for (const hook of hooks) {
            if (hook.ok) continue;
            own.dispose();
            attachment = undefined;
            target = undefined;
            throw new Error(hook.reason);
        }
        refresh();
    };
}
