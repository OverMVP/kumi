import { ref, type ReadonlyRef } from "../src/reactivity";
import { ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import type { Frame, FrameParent } from "./frames";
import { layoutSizeParent, readLayoutParentSize } from "./layout-view";
import { hookLayoutSize } from "./native-hooks";

export interface CssParentSize {
    readonly width: ReadonlyRef<number | undefined>;
    readonly height: ReadonlyRef<number | undefined>;
}

interface Observer extends CssParentSize {
    users: number;
    stop: Cancel;
}

const parents = new WeakMap<Frame, Observer>();

/** One measurement per parent resize, independent of how many children reference its geometry. */
export function observeCssParent(this: void, parent: FrameParent, scope: RuntimeScope): Result<CssParentSize | undefined> {
    const frame = layoutSizeParent(parent);
    if (frame === undefined) return ok(undefined);
    let entry = parents.get(frame);
    if (entry === undefined) {
        const initial = readLayoutParentSize(frame);
        const width = ref(initial?.width);
        const height = ref(initial?.height);
        const hooks = hookLayoutSize(frame, () => {
            const next = readLayoutParentSize(frame);
            width.value = next?.width;
            height.value = next?.height;
        });
        if (!hooks.ok) return hooks;
        entry = { width, height, users: 0, stop: hooks.value };
        parents.set(frame, entry);
    }
    const size = entry;
    size.users++;
    function release() {
        if (--size.users !== 0) return;
        parents.delete(frame!);
        size.stop();
    }
    const cleanup = scope.onDispose(release);
    if (!cleanup.ok) { release(); return cleanup; }
    return ok(size);
}
