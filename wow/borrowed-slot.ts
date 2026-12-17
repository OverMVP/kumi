import type { CssTokenRecipe } from "../src/css-v1";
import type { Element } from "../src/elements";
import type { OwnedReadonlyArray, OwnedRecord } from "../src/owned-collections";
import type { ReadonlyRef } from "../src/reactivity";
import { fail, type Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { bindAbsolutePosition } from "./absolute-position";
import type { Frame } from "./frames";
import { readLayoutValue, validateLayoutParent } from "./layout-view";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { isSecret, reveal } from "./native";
import { clearLogicalGroup, mountLogicalGroup, mountViewNode, type LogicalGroup } from "./view-nodes";

export type BorrowedSlot = ReadonlyRef<{ readonly frame: Frame; readonly placementOnly?: true } | undefined>;

const attachments = weakKeys({});
const positioning = new Set(["position", "left", "right", "top", "bottom", "margin", "autoMargin"]);

function show(frame: Frame): Failure | undefined {
    if (reveal(frame.IsShown()) === true) return;
    frame.Show();
    if (reveal(frame.IsShown()) !== true) return fail("The client did not show the borrowed frame");
}

function hide(frame: Frame): Failure | undefined {
    if (reveal(frame.IsShown()) === false) return;
    frame.Hide();
    if (reveal(frame.IsShown()) !== false) return fail("The client did not hide the borrowed frame");
}

function confirmRightInset(frame: Frame, parent: Frame, inset: number): Failure | undefined {
    const [point, relative, edge, x] = frame.GetPoint(1);
    const ownPoint = reveal(point);
    const offset = reveal(x);
    if (reveal(frame.GetNumPoints()) !== 1 || ownPoint === undefined || !ownPoint.endsWith("RIGHT")
        || reveal(relative) !== parent || reveal(edge) !== ownPoint
        || offset === undefined || !Number.isFinite(offset) || Math.abs(offset + inset) > Math.max(1e-6, Math.abs(inset) * 1e-6)) {
        return fail("The client did not apply the borrowed frame right inset");
    }
}

function rightOnly(recipes?: readonly CssTokenRecipe[]) {
    if (recipes === undefined) return false;
    return (recipes as OwnedReadonlyArray<CssTokenRecipe>).every(recipe => {
        const path = recipe.path as OwnedReadonlyArray<string | number>;
        return path.length === 1 && path[0] === "right";
    });
}

function invalidSide(side: unknown) {
    return side !== undefined && (isSecret(side) || typeof side !== "number" || !Number.isFinite(side));
}

/** Place a caller-owned frame on request. Moving it to another slot cancels the previous layout. */
export function bindBorrowedSlot(this: void, parent: Frame, source: BorrowedSlot, scope: RuntimeScope, group: LogicalGroup,
    props: Element<"slot">["props"], animated: boolean) {
    const { style, anchor, width, height, fullWidth, opacity, shown, nodeRef } = props;
    const rawRight = style?.right;
    const liveRight = !isSecret(rawRight) && typeof rawRight === "object" && rawRight !== null;
    if (style?.position !== "absolute" || Object.entries(style).some(([key, value]) => value !== undefined && !positioning.has(key)
        && !(key === "styleTokens" && liveRight && rightOnly(style.styleTokens)))
        || animated || anchor !== undefined || props.cssVars !== undefined
        || width !== undefined || height !== undefined || fullWidth || opacity !== undefined || shown !== undefined || nodeRef !== undefined) {
        return fail("A borrowed slot supports only static CSS absolute positioning");
    }
    const { left, right, top, bottom, margin, autoMargin } = style;
    const centered = Array.isArray(autoMargin) ? autoMargin as unknown as readonly [boolean, boolean, boolean, boolean] : undefined;
    if ((liveRight && left !== undefined)
        || invalidSide(left) || (!liveRight && invalidSide(right)) || invalidSide(top) || invalidSide(bottom)
        || (margin !== undefined && margin !== 0 && (!Array.isArray(margin)
            || (margin as unknown as OwnedReadonlyArray<unknown>).some(side => side !== 0)))
        || (autoMargin !== undefined && centered === undefined)
        || (left !== undefined && right !== undefined && !(centered?.[1] && centered[3]))
        || (top !== undefined && bottom !== undefined && !(centered?.[0] && centered[2]))) {
        return fail("A borrowed slot must retain the frame's own dimensions");
    }
    const branch = mountLogicalGroup(scope, group);
    let active: { frame: Frame; owner: RuntimeScope; placementOnly: boolean } | undefined;
    let handled: BorrowedSlot["value"];
    let placedRight: number | undefined;

    function release(this: void) {
        const previous = active;
        if (previous === undefined) return;
        active = undefined;
        setRawField(attachments, previous.frame, undefined);
        clearLogicalGroup(branch);
        previous.owner.dispose();
    }

    const cleanup = scope.onDispose(() => {
        const frame = active?.placementOnly === false ? active.frame : undefined;
        release();
        if (frame !== undefined && reveal(frame.GetParent()) === parent) frame.Hide();
    });
    if (!cleanup.ok) return cleanup;
    const observed = scope.watchEffect(() => {
        const request = source.value;
        // A transfer leaves the prior request in the caller's ref but retires this slot's lease.
        if (request === handled && active === undefined) return;
        const nextRight = liveRight && request !== undefined ? readLayoutValue(right) : undefined;
        if (nextRight?.ok === false) return nextRight;
        const inset = typeof nextRight?.value === "number" ? nextRight.value : undefined;
        if (nextRight !== undefined && (request?.placementOnly !== true || inset === undefined || !Number.isFinite(inset))) {
            return fail("A live borrowed slot right inset requires placement-only ownership and a finite number");
        }
        if (request === handled && inset === placedRight) return;
        if (request === undefined) {
            const previous = active;
            if (previous !== undefined && !previous.placementOnly) {
                const { frame } = previous;
                const currentParent = frame.GetParent();
                if (isSecret(currentParent)) return fail("The borrowed frame parent is unreadable");
                if (currentParent === parent) {
                    const shown = reveal(frame.IsShown());
                    if (shown === undefined) return fail("The borrowed frame visibility is unreadable");
                    const hidden = scope.protect(() => hide(frame));
                    const failure = hidden.ok ? hidden.value : hidden;
                    if (failure !== undefined) {
                        if (!shown || active !== previous || reveal(frame.GetParent()) !== parent) return failure;
                        const restored = scope.protect(() => show(frame));
                        const restoreFailure = restored.ok ? restored.value : restored;
                        return restoreFailure === undefined ? failure : fail(failure.reason + ". Could not show the borrowed frame: " + restoreFailure.reason);
                    }
                }
            }
            if (active === previous) release();
            handled = request;
            placedRight = undefined;
            return;
        }
        const { frame } = request;
        const anchor = validateLayoutParent(frame, parent);
        if (!anchor.ok) return anchor;
        const previousParent = frame.GetParent();
        if (isSecret(previousParent)) return fail("The borrowed frame parent is unreadable");
        const placementOnly = request.placementOnly === true;
        const retained = liveRight && active?.frame === frame && active.placementOnly && placementOnly && previousParent === parent;
        const previousShown = placementOnly ? undefined : reveal(frame.IsShown());
        if (!placementOnly && previousShown === undefined) return fail("The borrowed frame visibility is unreadable");
        if (active?.frame === frame && active.placementOnly === false && previousParent === parent && previousShown === true) {
            handled = request;
            return;
        }
        type FramePoint = Parameters<Frame["SetPoint"]>;
        const points: { point: FramePoint[0]; relative: FramePoint[1]; edge: FramePoint[2]; x: number | undefined; y: number | undefined }[] = [];
        const count = reveal(frame.GetNumPoints());
        if (count === undefined) return fail("The borrowed frame anchors are unreadable");
        for (let index = 1; index <= count; index++) {
            const [rawPoint, relative, edge, x, y] = frame.GetPoint(index);
            const point = reveal(rawPoint);
            if (point === undefined || isSecret(relative) || isSecret(edge) || isSecret(x) || isSecret(y)) {
                return fail("The borrowed frame anchor is unreadable");
            }
            points.push({ point, relative: reveal(relative) as Frame | undefined, edge: reveal(edge), x: reveal(x), y: reveal(y) });
        }
        const owner = scope.fork();
        const replaced = active?.placementOnly === false && active.frame !== frame ? active.frame : undefined;
        let changedPoints = false;
        let hidReplaced = false;
        const placed = scope.protect(() => {
            if (previousParent !== parent) frame.SetParent(anchor.value);
            if (reveal(frame.GetParent()) !== parent) return fail("The client did not adopt the frame for the native slot");
            changedPoints = true;
            frame.ClearAllPoints();
            const fixed = liveRight ? { ...style as OwnedRecord<typeof style>, right: inset } : style;
            const failure = bindAbsolutePosition(frame, parent, owner, fixed, undefined, undefined)
                ?? (inset === undefined ? undefined : confirmRightInset(frame, parent, inset))
                ?? (placementOnly ? undefined : show(frame));
            if (failure !== undefined) return failure;
            if (!scope.isActive()) return fail("The borrowed slot was disposed during attachment");
            if (reveal(frame.GetParent()) !== parent) return fail("The borrowed frame moved during attachment");
            if (replaced !== undefined && active?.frame === replaced && reveal(replaced.GetParent()) === parent) {
                const shown = reveal(replaced.IsShown());
                if (shown === undefined) return fail("The replaced frame visibility is unreadable");
                if (shown) {
                    hidReplaced = true;
                    const failure = hide(replaced);
                    if (failure !== undefined) return failure;
                }
            }
            if (!scope.isActive()) return fail("The borrowed slot was disposed during replacement");
        });
        const failure = placed.ok ? placed.value : placed;
        if (failure !== undefined) {
            owner.dispose();
            const restored = scope.protect(() => {
                const currentParent = frame.GetParent();
                if (isSecret(currentParent) || currentParent !== previousParent) frame.SetParent(reveal(previousParent) as Frame | undefined);
                const restoredParent = frame.GetParent();
                if (isSecret(restoredParent) || restoredParent !== previousParent) return fail("The original parent was not restored");
                if (changedPoints) {
                    frame.ClearAllPoints();
                    for (const { point, relative, edge, x, y } of points) frame.SetPoint(point, relative, edge, x, y);
                }
                if (previousShown !== undefined && reveal(frame.IsShown()) !== previousShown) frame.SetShown(previousShown);
                if (hidReplaced && replaced !== undefined && active?.frame === replaced && reveal(replaced.GetParent()) === parent) {
                    return show(replaced);
                }
            });
            const restoreFailure = restored.ok ? restored.value : restored;
            return restoreFailure === undefined ? failure : fail(failure.reason + ". Could not restore the borrowed frame: " + restoreFailure.reason);
        }
        handled = request;
        placedRight = inset;
        if (retained) owner.dispose();
        else {
            rawField<(this: void) => void>(attachments, frame)?.();
            release();
            setRawField(attachments, frame, release);
            active = { frame, owner, placementOnly };
            mountViewNode(owner, branch, "slot", frame, props);
        }
    });
    return observed.ok ? undefined : observed;
}
