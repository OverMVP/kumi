import { createElement, type StyleClass } from "@kumi/core";
import { computed, ref, type ReadonlyRef } from "@kumi/state";

interface CounterProps {
    limit: ReadonlyRef<number>;
    className: StyleClass;
}

// Each button owns its count. A new mount starts at zero.
export function Counter({ limit, className }: CounterProps) {
    const count = ref(0);
    const label = computed(() => `Clicks: ${count.value}`);
    const disabled = computed(() => count.value >= limit.value);

    function increment() {
        count.value += 1;
    }

    return (
        <button className={className} disabled={disabled} onClick={increment}>
            <span value={label} />
        </button>
    );
}
