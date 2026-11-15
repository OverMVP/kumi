import { ref, type Ref } from "../src/reactivity";
import { isSecret, type SecretValue } from "./native";

/** A secret operand always counts as changed. Compare readable operands normally. */
export function secretSafeEquals(this: void, previous: unknown, next: unknown): boolean {
    return !isSecret(previous) && !isSecret(next) && previous === next;
}

const secretRefOptions = { equals: secretSafeEquals };

/** Store a client value that may be secret without comparing restricted values. */
export function nativeRef<T>(this: void, value: T | SecretValue<T>): Ref<T | SecretValue<T>> {
    return ref<T | SecretValue<T>>(value, secretRefOptions);
}
