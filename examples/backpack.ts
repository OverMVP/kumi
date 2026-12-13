import { createFrameJob, type RuntimeScope } from "@kumi/core";
import { readBagContainerDelta, type BagContainer } from "@kumi/wow";

export function watchBackpack(scope: RuntimeScope, paint: (this: void, bag?: BagContainer) => void) {
    let previous: BagContainer | undefined;
    return createFrameJob(scope, () => {
        const next = readBagContainerDelta(0, previous);
        if (!next.ok) return next;
        if (next.value === previous) return;
        previous = next.value;
        paint(previous);
    }, { label: "Refresh backpack" });
}
