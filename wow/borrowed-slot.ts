import type { ReadonlyRef } from "../src/reactivity";
import { fail, type Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Frame } from "./frames";
import { validateLayoutParent } from "./layout-view";
import { weakKeys } from "./lua-table";
import { isSecret, reveal } from "./native";

export type BorrowedSlot = ReadonlyRef<{ readonly frame: Frame } | undefined>;

const attachments = weakKeys(new LuaMap<Frame, (this: void) => void>());

/** Place a caller-owned frame on request. Moving it to another slot cancels the previous layout. */
export function bindBorrowedSlot(this: void, parent: Frame, source: BorrowedSlot, scope: RuntimeScope,
    place: (this: void, frame: Frame, owner: RuntimeScope) => Failure | undefined, showByDefault: boolean) {
    let active: { frame: Frame; owner: RuntimeScope } | undefined;
    let handled: BorrowedSlot["value"];

    function release(hide: boolean) {
        const previous = active;
        if (previous === undefined) return;
        active = undefined;
        attachments.delete(previous.frame);
        previous.owner.dispose();
        if (hide && reveal(previous.frame.GetParent()) === parent) previous.frame.Hide();
    }

    const cleanup = scope.onDispose(() => release(true));
    if (!cleanup.ok) return cleanup;
    const observed = scope.watchEffect(() => {
        const request = source.value;
        if (request === handled) return;
        const frame = request?.frame;
        if (frame === undefined) {
            release(true);
            handled = request;
            return;
        }
        const anchor = validateLayoutParent(frame, parent);
        if (!anchor.ok) return anchor;
        const previousParent = frame.GetParent();
        if (isSecret(previousParent)) return fail("The borrowed frame parent is unreadable");
        if (active?.frame === frame && previousParent === parent) {
            if (showByDefault && reveal(frame.IsShown()) !== true) frame.Show();
            handled = request;
            return;
        }
        const points: Parameters<Frame["SetPoint"]>[] = [];
        const count = reveal(frame.GetNumPoints());
        if (count === undefined) return fail("The borrowed frame anchors are unreadable");
        for (let index = 1; index <= count; index++) {
            const [rawPoint, relative, edge, x, y] = frame.GetPoint(index);
            const point = reveal(rawPoint);
            if (point === undefined || isSecret(relative) || isSecret(edge) || isSecret(x) || isSecret(y)) {
                return fail("The borrowed frame anchor is unreadable");
            }
            points.push([point, reveal(relative) as Frame | undefined, reveal(edge), reveal(x), reveal(y)]);
        }
        const owner = scope.fork();
        let changedPoints = false;
        const placed = scope.protect(() => {
            if (previousParent !== parent) frame.SetParent(anchor.value);
            if (reveal(frame.GetParent()) !== parent) return fail("The client did not adopt the frame for the native slot");
            changedPoints = true;
            frame.ClearAllPoints();
            return place(frame, owner);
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
                    for (const [point, relative, edge, x, y] of points) frame.SetPoint(point, relative, edge, x, y);
                }
            });
            const restoreFailure = restored.ok ? restored.value : restored;
            return restoreFailure === undefined ? failure : fail(failure.reason + ". Could not restore the borrowed frame: " + restoreFailure.reason);
        }
        attachments.get(frame)?.();
        release(true);
        attachments.set(frame, () => release(false));
        active = { frame, owner };
        handled = request;
        if (showByDefault && reveal(frame.IsShown()) !== true) frame.Show();
    });
    return observed.ok ? undefined : observed;
}
