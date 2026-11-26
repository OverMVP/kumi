import { api, reveal } from "./native";

/** Read the cursor's first result when the client exposes it. */
export function readCursorKind(this: void): string | undefined {
    const read = api.GetCursorInfo;
    if (read === undefined) return undefined;
    return reveal(read()[0]);
}
