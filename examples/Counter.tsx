import { createElement, type Runtime } from "@kumi/core";
import { computed, ref, type ReadonlyRef } from "@kumi/state";
import { mountNative, type FrameParent } from "@kumi/wow";

interface CounterProps {
    limit: ReadonlyRef<number>;
    onClose?: (this: void) => void;
}

export function Counter({ limit, onClose }: CounterProps) {
    const count = ref(0);
    const label = computed(() => `Clicks: ${count.value}`);
    const disabled = computed(() => count.value >= limit.value);

    return (
        <div width={240} height={100} style={{ backgroundColor: "#1D222B" }}>
            <span anchor={{ point: "TOP", y: -8 }}>Kumi Starter</span>
            <span value={label} anchor={{ point: "TOP", y: -32 }} />
            <button width={104} height={24} disabled={disabled} anchor={{ point: "BOTTOMLEFT", x: 8, y: 8 }}
                onClick={() => { count.value++; }}>
                Add one
            </button>
            {onClose && <button width={104} height={24} anchor={{ point: "BOTTOMRIGHT", x: -8, y: 8 }} onClick={onClose}>
                Close
            </button>}
        </div>
    );
}

export function mountCounter(parent: FrameParent, runtime: Runtime, limit: ReadonlyRef<number>) {
    return mountNative(parent, runtime, () => <Counter limit={limit} />);
}
