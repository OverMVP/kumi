import { ownedArray, ownedSet, type OwnedRecord } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import type { RuntimeScope } from "../src/runtime";
import { canAccessRegion } from "./frame-access";
import { frameStrata, type FrameStrata } from "./frame-layer";
import { createFrame, type Frame } from "./frames";
import { luaString } from "./lua-string";
import { rawField, setRawField } from "./lua-table";
import { hookScript } from "./native-hooks";
import { api, isSecret, reveal } from "./native";
import { createProtectedLayoutUpdate } from "./protected-layout";

type Action = (this: void) => void;
type FrameHotkeyRef = (this: void, frame?: Frame) => void;
export type HotkeyActions = Readonly<Record<string, Action>>;
type HotkeyLookup = OwnedRecord<Record<string, Action | undefined>>;

interface HotkeyCondition {
    /** Decide whether this scope accepts input. Read current state here. */
    enabled?(this: void): boolean;
}

export interface FrameHotkeyOptions extends HotkeyCondition {
    readonly scope: "frame";
}

export interface GlobalHotkeyOptions extends HotkeyCondition {
    readonly scope: "global";
    /** Addon-unique Lua function name that Bindings.xml calls with a command ID. */
    readonly dispatcher: string;
}

interface FrameHotkeys {
    readonly actions: HotkeyLookup;
    readonly options: FrameHotkeyOptions;
    target?: Frame;
}

const frames = ownedArray<FrameHotkeys>();
const held = ownedSet<string>();
let listener: Frame | undefined;

function chord(key: string, alt: boolean, ctrl: boolean, shift: boolean, meta: boolean): string {
    return (alt ? "ALT-" : "") + (ctrl ? "CTRL-" : "") + (shift ? "SHIFT-" : "") + (meta ? "META-" : "") + key;
}

function normalizeChord(input: string): string | undefined {
    const parts = input.toUpperCase().split("-");
    const key = parts.pop();
    if (key === undefined || luaString.match(key, "^[A-Z0-9_]+$") === undefined) return;
    const modifiers = ownedSet<string>();
    for (const part of parts) {
        if (part !== "ALT" && part !== "CTRL" && part !== "SHIFT" && part !== "META" || modifiers.has(part)) return;
        modifiers.add(part);
    }
    return chord(key, modifiers.has("ALT"), modifiers.has("CTRL"), modifiers.has("SHIFT"), modifiers.has("META"));
}

function collect(actions: HotkeyActions, local: boolean) {
    const lookup = {} as HotkeyLookup;
    for (const [name, action] of Object.entries(actions as OwnedRecord<HotkeyActions>)) {
        const key = local ? normalizeChord(name) : luaString.match(name, "^[A-Za-z0-9_]+$");
        if (key === undefined || lookup[key] !== undefined || typeof action !== "function") throw new Error("Invalid or repeated hotkey: " + name);
        lookup[key] = action;
    }
    return lookup;
}

function visible(target: Frame | undefined): target is Frame {
    return canAccessRegion(target) && reveal(target.IsVisible()) === true;
}

function foreground(): FrameHotkeys | undefined {
    let highest: FrameHotkeys | undefined;
    let highestStrata = -1;
    let highestLevel = -1;
    for (const entry of frames) {
        const target = entry.target;
        if (!visible(target) || entry.options.enabled?.() === false) continue;
        const strata = frameStrata.indexOf(reveal(target.GetFrameStrata()) as FrameStrata);
        const level = reveal(target.GetFrameLevel());
        if (strata < 0 || level === undefined || strata < highestStrata || strata === highestStrata && level < highestLevel) continue;
        highest = entry;
        highestStrata = strata;
        highestLevel = level;
    }
    return highest;
}

function refreshListener() {
    const shown = frames.some(entry => visible(entry.target));
    if (!shown) clearHeld();
    listener?.SetShown(shown);
}

function inputAvailable() {
    if (reveal(api.InCombatLockdown()) !== false) return false;
    const focus = rawField<(this: void) => unknown>(api, "GetCurrentKeyBoardFocus");
    if (focus === undefined) return false;
    const target = focus();
    return !isSecret(target) && target === undefined;
}

function clearHeld() {
    held.clear();
    listener?.SetScript("OnUpdate");
}

function releaseKey(this: void, _: Frame, input: string) {
    const key = reveal(input);
    if (key !== undefined) held.delete(key);
    if (held.size === 0) listener?.SetScript("OnUpdate");
}

function refreshHeld(this: void) {
    // The edit box can consume KeyUp after a shortcut moves focus into it.
    for (const key of held) if (reveal(api.IsKeyDown(key, true)) === false) held.delete(key);
    if (held.size === 0) listener?.SetScript("OnUpdate");
}

function onKeyDown(this: void, frame: Frame, input: string) {
    const key = reveal(input);
    if (typeof key !== "string" || !inputAvailable() || held.has(key)) return;
    const alt = reveal(api.IsAltKeyDown()), ctrl = reveal(api.IsControlKeyDown());
    const shift = reveal(api.IsShiftKeyDown()), meta = reveal(api.IsMetaKeyDown());
    if (typeof alt !== "boolean" || typeof ctrl !== "boolean" || typeof shift !== "boolean" || typeof meta !== "boolean") return;
    const action = foreground()?.actions[chord(key, alt, ctrl, shift, meta)];
    if (action === undefined) return;
    held.add(key);
    frame.SetScript("OnUpdate", refreshHeld);
    action();
}

function prepareListener() {
    if (listener === undefined && frames.some(entry => visible(entry.target))) {
        const frame = createFrame("Frame", undefined, api.UIParent);
        frame.Hide();
        frame.EnableMouse(false);
        frame.EnableKeyboard(true);
        frame.SetPropagateKeyboardInput(true);
        if (reveal(frame.GetPropagateKeyboardInput()) !== true) {
            frame.EnableKeyboard(false);
            throw new Error("Could not set keyboard propagation");
        }
        frame.SetScript("OnKeyDown", onKeyDown);
        frame.SetScript("OnKeyUp", releaseKey);
        listener = frame;
    }
    refreshListener();
}

function requireSuccess(result: { ok: true } | { ok: false; reason: string }) {
    if (!result.ok) throw new Error(result.reason);
}

function scopedHotkeys(scope: RuntimeScope, actions: FrameHotkeys["actions"], options: FrameHotkeyOptions): FrameHotkeyRef {
    const entry: FrameHotkeys = { actions, options };
    const update = createProtectedLayoutUpdate(prepareListener, { scope, label: "Hotkey listener" });
    if (!update.ok) throw new Error(update.reason);
    const { request } = update.value;
    let attachment: RuntimeScope | undefined;
    function refresh() {
        if (listener === undefined) requireSuccess(request());
        else refreshListener();
    }
    requireSuccess(scope.onDispose(() => {
        const index = frames.indexOf(entry);
        if (index >= 0) frames.splice(index, 1);
        entry.target = undefined;
        refreshListener();
    }));
    frames.push(entry);
    return frame => {
        if (!scope.isActive() || frame === entry.target) return;
        if (attachment !== undefined) requireSuccess(attachment.dispose());
        attachment = undefined;
        const target = frame !== undefined && canAccessRegion(frame) ? frame : undefined;
        entry.target = undefined;
        if (target !== undefined) {
            const own = scope.fork();
            const shown = hookScript(target, "OnShow", refresh, own);
            const hidden = shown.ok ? hookScript(target, "OnHide", refresh, own) : shown;
            if (!hidden.ok) {
                own.dispose();
                refresh();
                throw new Error(hidden.reason);
            }
            attachment = own;
            entry.target = target;
        }
        refresh();
    };
}

function globalHotkeys(scope: RuntimeScope, actions: FrameHotkeys["actions"], options: GlobalHotkeyOptions): void {
    const name = options.dispatcher;
    if (luaString.match(name, "^[A-Za-z_][A-Za-z0-9_]*$") === undefined) throw new Error("Invalid hotkey dispatcher name");
    const existing = rawField(api, name);
    if (isSecret(existing) || existing !== undefined) throw new Error("Hotkey dispatcher name is already in use: " + name);

    function dispatch(this: void, id: unknown) {
        if (isSecret(id) || typeof id !== "string" || !scope.isActive() || options.enabled?.() === false) return;
        const action = actions[id];
        action?.();
    }
    requireSuccess(scope.onDispose(() => {
        if (reveal(rawField(api, name)) === dispatch) setRawField(api, name, undefined);
    }));
    setRawField(api, name, dispatch);
}

/** Observe chords on the foremost bound frame, or dispatch player-assigned WoW bindings. */
export function useHotkeys(this: void, actions: HotkeyActions, options: FrameHotkeyOptions): FrameHotkeyRef;
export function useHotkeys(this: void, actions: HotkeyActions, options: GlobalHotkeyOptions): void;
export function useHotkeys(this: void, actions: HotkeyActions, options: FrameHotkeyOptions | GlobalHotkeyOptions): FrameHotkeyRef | void {
    const scope = currentScope();
    if (scope === undefined || !scope.isActive()) throw new Error("useHotkeys requires an active scope");
    const lookup = collect(actions, options.scope === "frame");
    if (options.scope === "frame") return scopedHotkeys(scope, lookup, options);
    globalHotkeys(scope, lookup, options);
}
