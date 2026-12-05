import type { LuaMultiReturn } from "@kumi/wow-generated";
import { ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { readKeyringBagId } from "./bag-containers";
import { asTexture, canAccessRegion } from "./frame-access";
import type { FontString, Frame, Texture } from "./frames";
import { rawField } from "./lua-table";
import { api, isSecret, reveal } from "./native";
import { visitNativeFramePool } from "./native-frame-pool";
import { hookSecureFunction, hookSecureMethod } from "./native-hooks";
import { readNativeSkinRegion } from "./native-window-skin";
import { protect } from "./protect";

type FrameObserver = (this: void, frame: Frame) => void;
type RegistryHandler = (this: void, owner: object, frame: Frame) => void;
type NativeNext = (this: void, table: object, previous?: string | number) => LuaMultiReturn<[key: string | number | undefined, value: unknown]>;

interface MenuRegistry {
    RegisterCallback(this: MenuRegistry, event: string, callback: RegistryHandler, owner: object): void;
    UnregisterCallback(this: MenuRegistry, event: string, owner: object): void;
}

const menuShown = "MenuProxy.OnShow";
const menuHidden = "MenuProxy.OnHide";

/** Observe Blizzard's exposed menu frames, keeping the manager and menu description private. */
export function observeNativeMenuFrames(this: void, scope: RuntimeScope, shown: FrameObserver, hidden: FrameObserver): Result<boolean> {
    const raw = reveal(rawField(api, "EventRegistry"));
    if (typeof raw !== "object" || raw === null) return ok(false);
    const registry = raw as MenuRegistry;
    if (typeof reveal(registry.RegisterCallback) !== "function" || typeof reveal(registry.UnregisterCallback) !== "function") {
        return ok(false);
    }

    const owner = {};
    let active = true;
    function unregister(this: void) {
        active = false;
        const show = protect(() => registry.UnregisterCallback(menuShown, owner));
        const hide = protect(() => registry.UnregisterCallback(menuHidden, owner));
        if (!show.ok) return show;
        if (!hide.ok) return hide;
    }
    const cleanup = scope.onDispose(unregister);
    if (!cleanup.ok) return cleanup;
    const registered = protect(() => {
        registry.RegisterCallback(menuShown, (_, candidate) => {
            const frame = reveal(candidate);
            if (active && canAccessRegion(frame)) shown(frame);
        }, owner);
        registry.RegisterCallback(menuHidden, (_, candidate) => {
            const frame = reveal(candidate);
            if (active && frame !== undefined) hidden(frame);
        }, owner);
    });
    if (!registered.ok) {
        cleanup.value();
        unregister();
        return registered;
    }
    return ok(true);
}

/** Visit only the stock anonymous backdrop textures attached by MenuStyle1/2. */
export function visitNativeMenuBackdrops(this: void, frame: Frame, visit: (this: void, texture: Texture) => Failure | void): Result<void> {
    const walked = protect(() => {
        if (!canAccessRegion(frame)) return;
        for (const raw of [...frame.GetRegions()]) {
            const texture = asTexture(raw);
            if (texture === undefined) continue;
            const atlas = reveal(texture.GetAtlas());
            if (atlas !== "common-dropdown-bg" && atlas !== "common-dropdown-c-bg") continue;
            const failure = visit(texture);
            if (failure !== undefined) return failure;
        }
    });
    return walked.ok ? walked.value ?? ok(undefined) : walked;
}

/** Read the currently shown native keyring without opening or reparenting a container. */
export function readNativeKeyring(this: void): Frame | undefined {
    const bag = readKeyringBagId();
    const shown = reveal(rawField<(this: void, bag: number) => Frame | undefined>(api, "ContainerFrameUtil_GetShownFrameForID"));
    if (bag === undefined || typeof shown !== "function") return;
    const frame = protect(() => {
        const found = reveal(shown(bag));
        if (canAccessRegion(found) && reveal(found.IsVisible()) === true) return found;
    });
    return frame.ok ? frame.value : undefined;
}

const keyringCommands = ["ToggleBag", "OpenBag", "CloseBag"] as const;

/** Schedule a keyring lookup after native bag commands. */
export function observeNativeKeyring(this: void, scope: RuntimeScope, refresh: (this: void) => void): Result<void> {
    const keyring = readKeyringBagId();
    if (keyring === undefined) return ok(undefined);
    const owner = scope.fork();
    for (const command of keyringCommands) {
        if (typeof reveal(rawField(api, command)) !== "function") continue;
        const hook = hookSecureFunction(command, candidate => {
            if (reveal(candidate) === keyring) refresh();
        }, owner);
        if (!hook.ok) { owner.dispose(); return hook; }
    }
    if (typeof reveal(rawField(api, "CloseAllBags")) === "function") {
        const closed = hookSecureFunction("CloseAllBags", refresh, owner);
        if (!closed.ok) { owner.dispose(); return closed; }
    }
    return ok(undefined);
}

export function hasNativeChatBubbles(this: void): boolean {
    return typeof reveal(api.C_ChatBubbles?.GetAllChatBubbles) === "function";
}

/** Visit the visible public bubbles without requesting forbidden instances. */
export function visitNativeChatBubbles(this: void, visit: FrameObserver): Result<void> {
    return protect(() => {
        if (!hasNativeChatBubbles()) return;
        const frames = reveal(api.C_ChatBubbles.GetAllChatBubbles(false));
        if (typeof frames !== "object" || frames === null) return;
        let index = 1;
        while (true) {
            const raw = rawField<Frame>(frames, index);
            if (!isSecret(raw) && raw === undefined) return;
            index++;
            const frame = reveal(raw);
            if (canAccessRegion(frame) && reveal(frame.IsVisible()) === true) visit(frame);
        }
    });
}

/** Find the native bubble's text region through its stock body frame. */
export function readNativeChatBubbleText(this: void, bubble: Frame): FontString | undefined {
    const text = protect(() => {
        if (!canAccessRegion(bubble)) return;
        const [raw] = bubble.GetChildren();
        const child = reveal(raw) as Frame | undefined;
        if (canAccessRegion(child)) return readNativeSkinRegion("FontString", "String", child);
    });
    return text.ok ? text.value : undefined;
}

interface AlertFrame extends Frame {
    UpdateAnchors(this: AlertFrame): void;
}

const lootAlertSystems = ["LootAlertSystem", "LootUpgradeAlertSystem", "NewCosmeticAlertFrameSystem"] as const;

/** Visit the native loot and appearance toast pools without walking UIParent. */
export function visitNativeLootToasts(this: void, visit: FrameObserver): Result<void> {
    for (const name of lootAlertSystems) {
        const system = reveal(rawField(api, name));
        const pool = rawField(system, "alertFramePool");
        const result = visitNativeFramePool(pool, toast => {
            if (reveal(toast.IsVisible()) === true) visit(toast);
        });
        if (!result.ok) return result;
    }
    return ok(undefined);
}

/** Refresh when Blizzard lays out a new or dequeued toast. */
export function observeNativeLootToasts(this: void, scope: RuntimeScope, refresh: (this: void) => void): Result<void> {
    const alerts = readNativeSkinRegion("Frame", "AlertFrame") as AlertFrame | undefined;
    if (alerts === undefined || typeof reveal(alerts.UpdateAnchors) !== "function") return ok(undefined);
    const hook = hookSecureMethod(alerts, "UpdateAnchors", refresh, scope);
    return hook.ok ? ok(undefined) : hook;
}

const widgetContainers = ["UIWidgetTopCenterContainerFrame", "UIWidgetBelowMinimapContainerFrame",
    "UIWidgetPowerBarContainerFrame", "UIWidgetCenterDisplayFrame"] as const;
const widgetBars = ["Bar", "LeftBar", "RightBar"] as const;

/** Visit the documented HUD widget bars. Keep nameplate and third-party containers out of the scan. */
export function visitNativeHudWidgetBars(this: void, visit: FrameObserver): Result<void> {
    const iterate = reveal(rawField<NativeNext>(api, "next"));
    if (typeof iterate !== "function") return ok(undefined);
    return protect(() => {
        for (const path of widgetContainers) {
            const host = readNativeSkinRegion("Frame", path);
            const widgets = reveal(rawField(host, "widgetFrames"));
            if (typeof widgets !== "object" || widgets === null) continue;
            let previous: string | number | undefined;
            while (true) {
                const [rawKey, rawWidget] = iterate(widgets, previous);
                const key = reveal(rawKey);
                if (key === undefined) break;
                previous = key;
                const widget = reveal(rawWidget) as Frame | undefined;
                if (!canAccessRegion(widget)) continue;
                for (const name of widgetBars) {
                    const bar = readNativeSkinRegion("Frame", name, widget);
                    if (bar !== undefined && reveal(bar.IsObjectType("StatusBar")) === true
                        && reveal(bar.IsVisible()) === true) visit(bar);
                }
            }
        }
    });
}
