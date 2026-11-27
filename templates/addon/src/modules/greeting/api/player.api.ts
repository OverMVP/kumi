import { api, readableApi, reveal } from "@kumi/wow";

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

/** Play an emote such as "WAVE", like typing /wave. False when the game does not allow it right now. */
export function performEmote(emote: string): boolean {
    const perform = api.C_ChatInfo?.PerformEmote;
    if (typeof perform === "function") return reveal(perform(emote)) === true;
    // Clients without C_ChatInfo.PerformEmote still have the older global.
    const legacy = (api as { DoEmote?: (this: void, token: string) => void }).DoEmote;
    if (typeof legacy !== "function") return false;
    legacy(emote);
    return true;
}
