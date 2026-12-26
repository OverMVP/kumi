import { createElement, type StyleClass } from "@kumi/core";
import { computed, ref, watch, type ReadonlyRef } from "@kumi/state";

interface CounterProps {
    readonly limit: ReadonlyRef<number>;
    onLimitReached?(this: void, count: number): void;
    readonly className: StyleClass;
}

// Each button owns its count. A new mount starts at zero.
export function Counter({ limit, className, onLimitReached }: CounterProps) {
    const count = ref(0);
    const label = computed(() => `Clicks: ${count.value}`);
    const isAtLimit = computed(() => count.value >= limit.value);

    // The limit can also change from outside this component.
    watch(isAtLimit, reached => {
        if (reached) onLimitReached?.(count.value);
    });

    function increment() {
        count.value += 1;
    }

    return (
        <button className={className} disabled={isAtLimit} onClick={increment}>
            <span value={label} />
        </button>
    );
}
