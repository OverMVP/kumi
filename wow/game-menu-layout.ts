import { ownedArray, ownedMap, type OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { canWriteRegion, readFrameHeight, readFrameScale, readFrameWidth } from "./frame-access";
import type { Frame } from "./frames";
import { visitGameMenuButtons } from "./game-menu";
import { captureNativeAnchors, restoreNativeAnchors, type NativeAnchor } from "./native-placement";
import { rawField, setRawField } from "./lua-table";
import { reveal } from "./native";
import { readNativeSkinRegion } from "./native-window-skin";
import { finishProtectedRestore } from "./protected-layout";
import { protect } from "./protect";

export interface GameMenuLayoutOptions {
    readonly width: number;
    readonly header: number;
    readonly inset: number;
    readonly verticalPadding: number;
    readonly gap: number;
    /** Gap between groups marked by Blizzard's Game Menu layout. Defaults to gap. */
    readonly sectionGap?: number;
    readonly button: number;
    readonly footer: number;
}

interface MenuGeometry {
    readonly width: number;
    readonly height: number;
    readonly anchors?: readonly NativeAnchor[];
}

interface MenuPlacement {
    readonly original: MenuGeometry;
    readonly applied: MenuGeometry;
}

export interface NativeGameMenuLayout {
    apply(this: void, options: GameMenuLayoutOptions): Result<boolean>;
    restore(this: void): Result<boolean>;
}

/** Exclude an addon-owned decoration from Blizzard's Game Menu layout. */
export function markGameMenuDecoration(this: void, frame: Frame) {
    setRawField(frame, "ignoreInLayout", true);
}

function readGeometry(frame: Frame, readAnchors: boolean): MenuGeometry | undefined {
    if (!canWriteRegion(frame)) return;
    const width = readFrameWidth(frame);
    const height = readFrameHeight(frame);
    if (width === undefined || height === undefined || !Number.isFinite(width) || !Number.isFinite(height)) return;
    const anchors = readAnchors ? captureNativeAnchors(frame) : undefined;
    if (readAnchors && anchors === undefined) return;
    return { width, height, anchors };
}

function equalAnchors(first: readonly NativeAnchor[] | undefined, second: readonly NativeAnchor[] | undefined) {
    if (first === undefined || second === undefined) return first === second;
    const left = first as OwnedReadonlyArray<NativeAnchor>;
    const right = second as OwnedReadonlyArray<NativeAnchor>;
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
        const a = left[index];
        const b = right[index];
        if (a.point !== b.point || a.target !== b.target || a.relative !== b.relative ||
            (a.x ?? 0) !== (b.x ?? 0) || (a.y ?? 0) !== (b.y ?? 0)) return false;
    }
    return true;
}

/** Reposition the live stock buttons and header while leaving their scripts and input ownership with Blizzard. */
export function createNativeGameMenuLayout(this: void, menu: Frame, scope: RuntimeScope): Result<NativeGameMenuLayout> {
    const placements = ownedMap<Frame, MenuPlacement>();

    function place(frame: Frame, current: MenuGeometry, applied: MenuGeometry) {
        const prior = placements.get(frame);
        const original = prior?.original;
        const anchored = equalAnchors(current.anchors, applied.anchors);
        if (anchored && current.width === applied.width && current.height === applied.height) return;
        placements.set(frame, {
            original: original === undefined || prior === undefined ? current : {
                width: frame === menu || current.width === prior.applied.width ? original.width : current.width,
                height: current.height === prior.applied.height ? original.height : current.height,
                anchors: equalAnchors(current.anchors, prior.applied.anchors) ? original.anchors : current.anchors,
            },
            applied,
        });
        if (!anchored && applied.anchors !== undefined) restoreNativeAnchors(frame, applied.anchors);
        if (current.width !== applied.width || current.height !== applied.height) frame.SetSize(applied.width, applied.height);
    }

    function apply(this: void, layout: GameMenuLayoutOptions): Result<boolean> {
        if (!scope.isActive()) return ok(false);
        const placed = protect(() => {
            const base = readGeometry(menu, false);
            const header = readNativeSkinRegion("Frame", "Header", menu);
            if (base === undefined || header === undefined) return false;
            const headerBase = readGeometry(header, true);
            if (headerBase === undefined) return false;
            const buttons = ownedArray<{ frame: Frame; base: MenuGeometry; index: number; sectionStart: boolean }>();
            const sectionExtra = Math.max(0, (layout.sectionGap ?? layout.gap) - layout.gap);
            let ready = true;
            const visited = visitGameMenuButtons(menu, frame => {
                if (reveal(frame.IsShown()) !== true) return;
                const buttonBase = readGeometry(frame, true);
                const index = reveal(rawField(frame, "layoutIndex"));
                if (buttonBase === undefined || typeof index !== "number" || !Number.isFinite(index)) { ready = false; return; }
                // AddSection marks the next pooled button with topPadding.
                const padding = sectionExtra > 0 ? reveal(rawField(frame, "topPadding")) : undefined;
                buttons.push({ frame, base: buttonBase, index, sectionStart: typeof padding === "number" && padding > 0 });
            });
            if (!visited.ok) return visited;
            if (!ready || buttons.length === 0) return false;
            const baseHeight = layout.header + 2 * layout.verticalPadding + buttons.length * layout.button +
                (buttons.length - 1) * layout.gap + layout.footer + 2;
            const width = layout.width - 2 * layout.inset;
            const parent = readNativeSkinRegion("Frame", "UIParent");
            if (parent === undefined) return false;
            const parentScale = readFrameScale(parent);
            const menuScale = readFrameScale(menu);
            const screenHeight = readFrameHeight(parent);
            const screenWidth = readFrameWidth(parent);
            if (width <= 0 || baseHeight <= 0 || parentScale === undefined || parentScale <= 0 || menuScale === undefined ||
                menuScale <= 0 || screenHeight === undefined || screenWidth === undefined) return false;
            const scale = menuScale / parentScale;
            const maxHeight = (screenHeight - 40) / scale;
            if (baseHeight > maxHeight || layout.width * scale > screenWidth) return false;
            buttons.sort((left, right) => left.index - right.index);
            let sections = 0;
            for (let index = 1; index < buttons.length; index += 1) {
                if (buttons[index].sectionStart) sections += 1;
            }
            const extra = sections > 0 ? Math.min(sectionExtra, Math.floor((maxHeight - baseHeight) / sections)) : 0;
            const height = baseHeight + sections * extra;
            place(menu, base, { width: layout.width, height });
            place(header, headerBase, { width: layout.width, height: layout.header,
                anchors: [{ point: "TOP", target: menu, relative: "TOP", x: 0, y: 0 }] });
            let y = -layout.header - layout.verticalPadding;
            for (let index = 0; index < buttons.length; index += 1) {
                const { frame, base: buttonBase, sectionStart } = buttons[index];
                if (index > 0) y -= layout.gap + (sectionStart ? extra : 0);
                place(frame, buttonBase, { width, height: layout.button,
                    anchors: [{ point: "TOP", target: menu, relative: "TOP", x: 0, y }] });
                y -= layout.button;
            }
            return true;
        });
        if (!placed.ok) return placed;
        return typeof placed.value === "boolean" ? ok(placed.value) : placed.value;
    }

    function restore(this: void): Result<boolean> {
        return protect(() => {
            if (!canWriteRegion(menu)) return false;
            let complete = true;
            for (const [frame, { original, applied }] of placements) {
                const current = readGeometry(frame, original.anchors !== undefined);
                if (current === undefined) { complete = false; continue; }
                if (original.anchors !== undefined && equalAnchors(current.anchors, applied.anchors)) restoreNativeAnchors(frame, original.anchors);
                const width = current.width === applied.width ? original.width : current.width;
                const height = current.height === applied.height ? original.height : current.height;
                if (width !== current.width || height !== current.height) frame.SetSize(width, height);
                placements.delete(frame);
            }
            return complete;
        });
    }
    const cleanup = scope.onDispose(() => finishProtectedRestore(restore));
    return cleanup.ok ? ok({ apply, restore }) : cleanup;
}
