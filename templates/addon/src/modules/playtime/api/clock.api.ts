import { api } from "@kumi/wow";

/** Seconds since the client started. Differences measure elapsed time. */
export function readGameTime(): number {
    return api.GetTime();
}
