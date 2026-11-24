import type { RuntimeScope } from "../src/runtime";
import type { Frame } from "./frames";
import { validateLayoutParent } from "./layout-view";
import { reveal } from "./native";

/** Place the frame supplied on each update without taking ownership of it. */
export function bindContainedFrame(this: void, parent: Frame, scope: RuntimeScope, read: (this: void) => Frame | undefined) {
    return scope.watchEffect(() => {
        const frame = read();
        if (frame === undefined) return;
        const anchor = validateLayoutParent(frame, parent);
        if (!anchor.ok) return anchor;
        const [rawWidth, rawHeight] = frame.GetSize();
        const [rawAvailableWidth, rawAvailableHeight] = anchor.value.GetSize();
        const width = reveal(rawWidth) ?? 0;
        const height = reveal(rawHeight) ?? 0;
        const availableWidth = reveal(rawAvailableWidth) ?? 0;
        const availableHeight = reveal(rawAvailableHeight) ?? 0;
        if (width > 0 && height > 0) {
            const scale = Math.min(availableWidth / width, availableHeight / height);
            if (Number.isFinite(scale) && scale > 0) frame.SetScale(scale);
        }
        frame.ClearAllPoints();
        frame.SetPoint("CENTER", anchor.value, "CENTER");
    });
}
