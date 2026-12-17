import { useFrameJob, type Failure } from "@kumi/core";
import { readBagContainerDelta, type BagContainer } from "@kumi/wow";

export function useBackpack(paint: (this: void, bag?: BagContainer) => void | Failure) {
    let previous: BagContainer | undefined;
    return useFrameJob(
        () => {
            const next = readBagContainerDelta(0, previous);
            if (!next.ok) return next;
            if (next.value === previous) return;
            const failure = paint(next.value);
            if (failure !== undefined) return failure;
            previous = next.value;
        },
        { label: "Refresh backpack" },
    );
}
