import { ownedArray, ownedSet, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import type { RuntimeScope } from "../src/runtime";
import { canAccessRegion, isCombatLocked, isUnprotectedRegion } from "./frame-access";
import { frameStrata, type FrameStrata } from "./frame-layer";
import { createFrame, type Frame, type FrameEventRegistration } from "./frames";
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
    /** Reserve a matched key for the handler until its release. */
    readonly consume?: boolean;
}

export interface GlobalHotkeyOptions extends HotkeyCondition {
    readonly scope: "global";
    /** Addon-unique Lua function name that Bindings.xml calls with a command ID. */
    readonly dispatcher: string;
}

interface FrameHotkeys {
    readonly actions: HotkeyLookup;
    readonly options: FrameHotkeyOptions;
    readonly reservedKeys: OwnedReadonlyArray<string>;
    target?: Frame;
}

type Listener = Frame & FrameEventRegistration & {
    SetScript(this: object, event: "OnEvent", callback: Action): void;
};

const frames = ownedArray<FrameHotkeys>();
const held = ownedSet<string>();
const consumed = ownedSet<string>();
let listener: Frame | undefined;

/** Join a key with its held modifiers in the client's binding order, for example `ALT-CTRL-SHIFT-Q`. */
export function chord(key: string, alt: boolean, ctrl: boolean, shift: boolean, meta: boolean): string {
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
    const frame = listener;
    if (frame === undefined) return;
    const unlocked = reveal(api.InCombatLockdown()) === false;
    const shown = unlocked && (consumed.size > 0 || frames.some(entry => visible(entry.target)));
    if (!shown) clearHeld();
    if (shown) {
        if (reveal(frame.IsShown()) === false) setPropagation(frame, true);
        for (const entry of frames) {
            if (!visible(entry.target)) continue;
            for (const key of entry.reservedKeys) {
                if (reveal(api.IsKeyDown(key, true)) === true) trackHeld(frame, key);
            }
        }
    }
    frame.SetShown(shown);
}

function inputAvailable() {
    const focus = rawField<(this: void) => unknown>(api, "GetCurrentKeyBoardFocus");
    if (focus === undefined) return false;
    const target = focus();
    return !isSecret(target) && target === undefined;
}

function clearHeld() {
    held.clear();
    consumed.clear();
    listener?.SetScript("OnUpdate");
}

function setPropagation(frame: Frame, propagate: boolean): void {
    if (reveal(frame.GetPropagateKeyboardInput()) !== propagate) frame.SetPropagateKeyboardInput(propagate);
}

function trackHeld(frame: Frame, key: string): void {
    if (held.size === 0) frame.SetScript("OnUpdate", refreshHeld);
    held.add(key);
}

function releaseKey(this: void, frame: Frame, input: string) {
    if (reveal(api.InCombatLockdown()) !== false) return;
    const key = reveal(input);
    setPropagation(frame, key === undefined || !consumed.has(key));
    if (key !== undefined) {
        held.delete(key);
        if (consumed.delete(key)) refreshListener();
    }
    if (held.size === 0) listener?.SetScript("OnUpdate");
}

function refreshHeld(this: void) {
    let released = false;
    // The edit box can consume KeyUp after a shortcut moves focus into it.
    for (const key of held) if (reveal(api.IsKeyDown(key, true)) === false) {
        held.delete(key);
        if (consumed.delete(key)) released = true;
    }
    if (released) refreshListener();
    if (held.size === 0) listener?.SetScript("OnUpdate");
}

function actionFor(actions: HotkeyLookup, key: string) {
    const alt = reveal(api.IsAltKeyDown()), ctrl = reveal(api.IsControlKeyDown());
    const shift = reveal(api.IsShiftKeyDown()), meta = reveal(api.IsMetaKeyDown());
    if (typeof alt !== "boolean" || typeof ctrl !== "boolean" || typeof shift !== "boolean" || typeof meta !== "boolean") return;
    return actions[chord(key, alt, ctrl, shift, meta)];
}

// Wheel events belong to the hovered frame. They have no KeyUp and must never enter the keyboard repeat tracker.
function attachWheel(frame: Frame, entry: FrameHotkeys, scope: RuntimeScope) {
    if (!isUnprotectedRegion(frame)) return;
    const original = reveal(frame.IsMouseWheelEnabled?.());
    if (original === undefined) return;
    const enabled = () => entry.options.enabled?.() !== false;
    const hooked = hookScript(frame, "OnMouseWheel", (_, input) => {
        const delta = reveal(input);
        if (typeof delta !== "number" || delta === 0 || !visible(frame) || isCombatLocked() || !enabled() || !inputAvailable()) return;
        const action = actionFor(entry.actions, delta > 0 ? "MOUSEWHEELUP" : "MOUSEWHEELDOWN");
        action?.();
    }, scope);
    scope.report(hooked);
    if (!hooked.ok || original) return;
    const watch = scope.watchEffect(() => {
        const accept = enabled();
        if (isUnprotectedRegion(frame) && reveal(frame.IsMouseWheelEnabled()) !== accept) frame.EnableMouseWheel(accept);
    });
    scope.report(watch);
    scope.report(scope.onDispose(() => {
        if (isUnprotectedRegion(frame) && reveal(frame.IsMouseWheelEnabled()) === true) frame.EnableMouseWheel(false);
    }));
}

function onKeyDown(this: void, frame: Frame, input: string) {
    if (reveal(api.InCombatLockdown()) !== false) return;
    const key = reveal(input);
    if (typeof key !== "string" || held.has(key)) {
        setPropagation(frame, typeof key !== "string" || !consumed.has(key));
        return;
    }
    const reserved = frames.some(entry => entry.reservedKeys.includes(key));
    if (reserved) trackHeld(frame, key);
    if (!inputAvailable()) {
        setPropagation(frame, true);
        return;
    }
    const entry = foreground();
    const action = entry === undefined ? undefined : actionFor(entry.actions, key);
    const consume = action !== undefined && entry?.options.consume === true;
    setPropagation(frame, !consume);
    if (action === undefined) return;
    if (consume) {
        if (reveal(frame.GetPropagateKeyboardInput()) !== false) return;
        consumed.add(key);
    }
    if (!reserved) trackHeld(frame, key);
    action();
}

function prepareListener() {
    if (listener === undefined && frames.some(entry => visible(entry.target))) {
        const frame = createFrame("Frame", undefined, api.UIParent) as Listener;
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
        frame.RegisterEvent("PLAYER_REGEN_DISABLED");
        frame.RegisterEvent("PLAYER_REGEN_ENABLED");
        frame.SetScript("OnEvent", refreshListener);
        listener = frame;
    }
    refreshListener();
}

function requireSuccess(result: { ok: true } | { ok: false; reason: string }) {
    if (!result.ok) throw new Error(result.reason);
}

function scopedHotkeys(scope: RuntimeScope, actions: FrameHotkeys["actions"], options: FrameHotkeyOptions): FrameHotkeyRef {
    const reservedKeys = ownedArray<string>();
    let keyboard = false, wheel = false;
    for (const name of Object.keys(actions)) {
        const key = luaString.match(name, "[A-Z0-9_]+$");
        if (key === "MOUSEWHEELUP" || key === "MOUSEWHEELDOWN") wheel = true;
        else {
            keyboard = true;
            if (options.consume === true && key !== undefined && !reservedKeys.includes(key)) reservedKeys.push(key);
        }
    }
    const entry: FrameHotkeys = { actions, options, reservedKeys };
    const update = createProtectedLayoutUpdate(prepareListener, { scope, label: "Hotkey listener" });
    if (!update.ok) throw new Error(update.reason);
    const { request } = update.value;
    let attachment: RuntimeScope | undefined;
    function refresh() {
        if (!keyboard) return;
        if (listener === undefined) requireSuccess(request());
        else refreshListener();
    }
    requireSuccess(scope.onDispose(() => {
        const index = frames.indexOf(entry);
        if (index >= 0) frames.splice(index, 1);
        entry.target = undefined;
        refreshListener();
    }));
    if (keyboard) frames.push(entry);
    return frame => {
        if (!scope.isActive() || frame === entry.target) return;
        if (attachment !== undefined) requireSuccess(attachment.dispose());
        attachment = undefined;
        const target = frame !== undefined && canAccessRegion(frame) ? frame : undefined;
        entry.target = undefined;
        if (target !== undefined) {
            const own = scope.fork();
            if (keyboard) {
                const shown = hookScript(target, "OnShow", refresh, own);
                const hidden = shown.ok ? hookScript(target, "OnHide", refresh, own) : shown;
                if (!hidden.ok) {
                    own.dispose();
                    refresh();
                    throw new Error(hidden.reason);
                }
            }
            if (wheel) attachWheel(target, entry, own);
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

/** Handle keys on the foremost frame, wheel chords over the bound frame, or player-assigned WoW bindings. */
export function useHotkeys(this: void, actions: HotkeyActions, options: FrameHotkeyOptions): FrameHotkeyRef;
export function useHotkeys(this: void, actions: HotkeyActions, options: GlobalHotkeyOptions): void;
export function useHotkeys(this: void, actions: HotkeyActions, options: FrameHotkeyOptions | GlobalHotkeyOptions): FrameHotkeyRef | void {
    const scope = currentScope();
    if (scope === undefined || !scope.isActive()) throw new Error("useHotkeys requires an active scope");
    const lookup = collect(actions, options.scope === "frame");
    if (options.scope === "frame") return scopedHotkeys(scope, lookup, options);
    globalHotkeys(scope, lookup, options);
}
