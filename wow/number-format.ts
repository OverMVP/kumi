import { api, reveal, type SecretValue } from "./native";

/** Format a readable number with the client's grouping separators. */
export function formatWoWNumber(this: void, value: number | SecretValue<number> | undefined): string | undefined {
    const readable = reveal(value);
    if (typeof readable !== "number" || !Number.isFinite(readable)) return undefined;
    return api.BreakUpLargeNumbers?.(readable) ?? String(readable);
}
