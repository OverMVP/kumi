import { luaString } from "./lua-string";
import { api, reveal, type LuaMultiReturn, type SecretValue } from "./native";

declare const $multi: (<Value extends unknown[]>(this: void, ...values: Value) => LuaMultiReturn<Value>) & {
    readonly __tstlExtension: "MultiFunction";
};

type MapPosition = {
    GetXY(this: object): LuaMultiReturn<[number | SecretValue<number>, number | SecretValue<number>]>;
};

/** Read the player's map coordinates as normalized fractions. Each axis may be unavailable independently. */
export function readPlayerMapPosition(this: void): LuaMultiReturn<[x: number | undefined, y: number | undefined]> {
    const maps = api.C_Map;
    if (!maps?.GetBestMapForUnit || !maps.GetPlayerMapPosition) return $multi(undefined, undefined);
    const map = reveal(maps.GetBestMapForUnit("player"));
    if (map === undefined) return $multi(undefined, undefined);
    const point = reveal(maps.GetPlayerMapPosition(map, "player")) as MapPosition | undefined;
    if (point === undefined) return $multi(undefined, undefined);
    const [x, y] = point.GetXY();
    return $multi(reveal(x), reveal(y));
}

/** Format normalized map coordinates using the client's Lua number formatting. */
export function formatMapCoordinates(this: void, x: number, y: number): string {
    return luaString.format("%.1f, %.1f", x * 100, y * 100);
}
