import { ref, watch, type Equality, type Ref, type WatchOptions } from "@kumi/state";
import { api, nativeRef, secretSafeEquals, type SecretValue } from "@kumi/wow";
import type { RuntimeScope } from "../src";

export function checkRefEqualityTypes(scope: RuntimeScope) {
    const equals: Equality<number> = (previous, next) => previous === next;
    const options: WatchOptions<number> = { immediate: true, equals };
    const count = ref(1, { equals });
    scope.watch(() => count.value, () => {}, true);
    scope.watch(() => count.value, () => {}, options);
    watch(() => count.value, () => {}, true);
    watch(() => count.value, () => {}, { equals: false });

    const health: Ref<number | SecretValue<number>> = nativeRef(api.UnitHealth("player"));
    const guarded: Ref<number | SecretValue<number>> = ref(health.value, { equals: secretSafeEquals });
    scope.watch(() => guarded.value, () => {}, { equals: secretSafeEquals });

    // @ts-expect-error A comparator must accept the ref's value type.
    ref(1, { equals: (previous: string, next: string) => previous === next });
    // @ts-expect-error Comparators return boolean or use false to disable comparison.
    watch(() => count.value, () => {}, { equals: () => 1 });
    // @ts-expect-error A native ref preserves the opaque type of restricted values.
    return health.value + 1;
}
