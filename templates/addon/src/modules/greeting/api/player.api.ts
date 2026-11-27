import { api, readableApi } from "@kumi/wow";

// The api/ layer is the only place that calls WoW. Each function returns plain values.

/** The player's name. Undefined while the client keeps it hidden. */
export function readPlayerName(): string | undefined {
    const [name] = readableApi.UnitName("player");
    return name;
}

export function readPlayerLevel(): number {
    return api.UnitLevel("player");
}

/** The player's money in copper. */
export function readMoney(): number {
    return api.GetMoney();
}
