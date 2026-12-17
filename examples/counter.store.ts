import { batch, computed, defineStore, readonly, ref } from "@kumi/state";

export const COUNTER_DEFAULTS = { alias: "Attempts", showTotal: true };

export const useCounterStore = defineStore(
    "attemptCounter",
    () => {
        const count = ref(0);
        const alias = ref(COUNTER_DEFAULTS.alias);
        const showTotal = ref(COUNTER_DEFAULTS.showTotal);
        const label = computed(() => (showTotal.value ? alias.value + ": " + count.value : alias.value));

        function increment(this: void) {
            return batch(() => {
                count.value += 1;
            });
        }

        return { count: readonly(count), alias, showTotal, label, increment };
    },
    { persist: { pick: ["count", "alias", "showTotal"] } },
);
