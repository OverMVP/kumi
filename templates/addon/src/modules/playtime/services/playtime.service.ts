import { Injectable } from "@kumi/core";
import { readGameTime } from "../api/clock.api";

@Injectable()
export class PlaytimeService {
    now(): number {
        return readGameTime();
    }

    elapsed(start: number, now: number): number {
        return Math.max(0, now - start);
    }

    /** The longer of the saved record and this session. */
    record(longest: number, session: number): number {
        return Math.max(longest, Math.floor(session));
    }
}
