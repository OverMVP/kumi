import { hostFrames } from "../src/frame-scheduler";
import { ownedMap, type OwnedMap, type OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { RGB } from "../utils";
import { asTexture, canAccessRegion, canWriteRegion } from "./frame-access";
import type { Button, FontString, Frame, Texture } from "./frames";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { reveal } from "./native";
import { hookScript, hookSecureMethod } from "./native-hooks";
import type { NativeSkinSurface, NativeSkinText } from "./native-window-skin";
import { protect } from "./protect";

export interface NativeButtonChromeStyle {
    readonly normal: NativeSkinSurface;
    readonly pressed: NativeSkinSurface;
    readonly selected: NativeSkinSurface;
    readonly disabled: NativeSkinSurface;
    readonly highlight: Readonly<RGB>;
    readonly label: NativeSkinText;
    readonly disabledLabel: NativeSkinText;
}

export interface NativeButtonChromeOptions {
    /** Artwork carrying meaning that stays driven by the native control. */
    readonly keep?: readonly string[];
    readonly label?: true;
    readonly arrow?: string;
}

interface ChromeArtwork {
    readonly highlight: Texture;
    arrow?: Texture;
}

interface PaintOps {
    panel(this: void, frame: Frame, style: NativeSkinSurface): Result<boolean>;
    text(this: void, label: FontString, style: NativeSkinText): Result<boolean>;
    alpha(this: void, art: Texture): number | undefined;
    fade(this: void, art: Texture, alpha: number): void;
    owns(this: void, art: Texture): boolean;
}

interface ControlChrome {
    readonly scope: RuntimeScope;
    readonly art: ChromeArtwork;
    readonly faded: OwnedMap<Texture, true>;
    pressed: boolean;
    selected: boolean;
    style: NativeButtonChromeStyle;
    options: NativeButtonChromeOptions;
}

interface DropdownChrome extends Button {
    IsMenuOpen(this: DropdownChrome): boolean;
    OnMenuOpened(this: DropdownChrome, menu: Frame): void;
    OnMenuClosed(this: DropdownChrome, menu: Frame): void;
}

const controlsArt = weakKeys({});

export function isButtonChromeTexture(this: void, host: Frame, texture: Texture): boolean {
    const art = rawField<ChromeArtwork>(controlsArt, host);
    return art !== undefined && (art.highlight === texture || art.arrow === texture);
}

const dropdownChanges = ["OnMenuOpened", "OnMenuClosed"] as const;

function artwork(button: Button, layer: "HIGHLIGHT" | "OVERLAY") {
    const art = button.CreateTexture(undefined, layer);
    setRawField(art, "ignoreInLayout", true);
    art.Hide();
    return art;
}

function readLabel(control: Button) {
    const own = reveal(control.GetFontString()) as FontString | undefined;
    if (canAccessRegion(own)) return own;
    const named = reveal(rawField<FontString>(control, "Text")) ?? reveal(rawField<FontString>(control, "ButtonText"));
    if (canAccessRegion(named) && reveal(named.IsObjectType("FontString")) === true) return named;
}

function menuOpen(control: Button) {
    const dropdown = control as DropdownChrome;
    return typeof reveal(dropdown.IsMenuOpen) === "function" && reveal(dropdown.IsMenuOpen()) === true;
}

/** Reversible chrome for confirmed native buttons. It leaves scripts, handles and semantic textures in place. */
export function createNativeButtonChrome(this: void, scope: RuntimeScope, ops: PaintOps) {
    const controls = ownedMap<Button, ControlChrome>();

    function update(control: Button, entry: ControlChrome): Result<boolean> {
        if (!canWriteRegion(control)) return ok(false);
        const enabled = reveal(control.IsEnabled());
        if (typeof enabled !== "boolean") return ok(false);
        const { style, art, options } = entry;
        const current = !enabled ? style.disabled : entry.pressed ? style.pressed
            : entry.selected || menuOpen(control) ? style.selected : style.normal;
        const surface = ops.panel(control, current);
        if (!surface.ok || !surface.value) return surface;
        const [r, g, b] = style.highlight;
        art.highlight.SetColorTexture(r, g, b, 0.13);
        art.highlight.SetShown(enabled);
        if (art.arrow !== undefined) {
            art.arrow.SetAlpha(enabled ? 1 : 0.45);
            art.arrow.SetShown(options.arrow !== undefined);
        }
        if (options.label === true) {
            const label = readLabel(control);
            if (label !== undefined) {
                const painted = ops.text(label, enabled ? style.label : style.disabledLabel);
                if (!painted.ok) return painted;
            }
        }
        return ok(true);
    }

    function observe(control: Button, entry: ControlChrome) {
        function released(this: void) {
            entry.pressed = false;
            return update(control, entry);
        }
        function resized(this: void) {
            hostFrames(entry.scope).queue(entry, () => {
                const applied = update(control, entry);
                if (!applied.ok) return applied;
            }, { lane: "normal", label: "Resize native button chrome" });
        }
        const hooks = [
            hookScript(control, "OnMouseDown", () => {
                entry.pressed = true;
                return update(control, entry);
            }, entry.scope),
            hookScript(control, "OnMouseUp", released, entry.scope),
            hookScript(control, "OnHide", released, entry.scope),
            hookScript(control, "OnEnable", released, entry.scope),
            hookScript(control, "OnDisable", released, entry.scope),
            hookScript(control, "OnSizeChanged", resized, entry.scope),
        ];
        for (const hook of hooks) {
            if (!hook.ok) return hook;
        }
        const dropdown = control as DropdownChrome;
        for (const method of dropdownChanges) {
            if (typeof reveal(dropdown[method]) !== "function") continue;
            const watched = hookSecureMethod(dropdown, method, () => update(control, entry), entry.scope);
            if (!watched.ok) return watched;
        }
        const cleanup = entry.scope.onDispose(() => hostFrames(entry.scope).cancel(entry));
        return cleanup.ok ? ok(undefined) : cleanup;
    }

    function paint(this: void, control: Button, style: NativeButtonChromeStyle, options: NativeButtonChromeOptions,
        selected = false): Result<boolean> {
        const painted = protect(() => {
            if (!scope.isActive() || !canWriteRegion(control) || reveal(control.IsShown()) !== true) return ok(false);
            const keep = ownedMap<Texture, true>();
            for (const key of (options.keep ?? []) as OwnedReadonlyArray<string>) {
                const texture = asTexture(reveal(rawField<Texture>(control, key)));
                if (texture !== undefined) keep.set(texture, true);
            }
            const fades = ownedMap<Texture, number>();
            for (const region of [...control.GetRegions()]) {
                const texture = asTexture(region);
                if (texture === undefined || keep.get(texture) || reveal(texture.IsObjectType("MaskTexture")) === true
                    || reveal(rawField(texture, "ignoreInLayout")) === true) continue;
                const alpha = ops.alpha(texture);
                if (alpha === undefined) return ok(false);
                fades.set(texture, alpha);
            }
            let entry = controls.get(control);
            if (entry === undefined) {
                const enabled = reveal(control.IsEnabled());
                if (typeof enabled !== "boolean") return ok(false);
                const prepared = ops.panel(control, !enabled ? style.disabled : selected || menuOpen(control) ? style.selected : style.normal);
                if (!prepared.ok || !prepared.value) return prepared;
                let art = rawField<ChromeArtwork>(controlsArt, control);
                if (art === undefined) {
                    art = { highlight: artwork(control, "HIGHLIGHT") };
                    art.highlight.SetAllPoints(control);
                    setRawField(controlsArt, control, art);
                }
                entry = { scope: scope.fork(), art, faded: ownedMap<Texture, true>(), pressed: false, selected, style, options };
                const watched = observe(control, entry);
                if (!watched.ok) { entry.scope.dispose(); return watched; }
                controls.set(control, entry);
            }
            entry.style = style;
            entry.options = options;
            entry.selected = selected;
            if (options.arrow !== undefined) {
                let arrow = entry.art.arrow;
                if (arrow === undefined) {
                    arrow = artwork(control, "OVERLAY");
                    arrow.SetSize(10, 10);
                    arrow.SetPoint("RIGHT", control, "RIGHT", -5, 0);
                    entry.art.arrow = arrow;
                }
                arrow.SetTexture(options.arrow);
            }
            const applied = update(control, entry);
            if (!applied.ok || !applied.value) return applied;
            for (const [texture, alpha] of fades) {
                ops.fade(texture, alpha);
                if (ops.owns(texture)) entry.faded.set(texture, true);
            }
            return ok(true);
        });
        return painted.ok ? painted.value : painted;
    }

    function restore(this: void) {
        let complete = true;
        for (const [control, entry] of controls) {
            let ready = canWriteRegion(control);
            for (const [texture] of entry.faded) if (ops.owns(texture)) ready = false;
            if (!ready) { complete = false; continue; }
            entry.scope.dispose();
            entry.art.highlight.Hide();
            entry.art.arrow?.Hide();
            controls.delete(control);
        }
        return complete;
    }
    return { paint, restore, has: (frame: Frame) => controls.get(frame as Button) !== undefined };
}
