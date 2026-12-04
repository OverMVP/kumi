import { hexToRGB, hexToRGBA, rgbaToHex } from "../../utils/colors";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

let checks = 0;
function check(condition: boolean, message: string) {
    checks += 1;
    if (!condition) error(message);
}
function close(actual: number | undefined, expected: number) {
    return actual !== undefined && Math.abs(actual - expected) < 0.0001;
}

const opaque = hexToRGBA("#65666b");
check(opaque !== undefined && close(opaque[0], 0x65 / 255) && close(opaque[2], 0x6b / 255), "reads the RGB of #rrggbb");
check(close(opaque?.[3], 1), "#rrggbb is opaque");

const translucent = hexToRGBA("#65666B91");
check(translucent !== undefined && close(translucent[1], 0x66 / 255), "reads the RGB of #rrggbbaa in either case");
check(close(translucent?.[3], 0x91 / 255), "reads the alpha of #rrggbbaa");
check(close(hexToRGBA("00000000")?.[3], 0), "accepts a color without #, and zero alpha");

check(hexToRGBA("#6566") === undefined, "rejects a short color");
check(hexToRGBA("#65666b9") === undefined, "rejects seven digits");
check(hexToRGBA("#65666bzz") === undefined, "rejects a non-hex alpha");
check(hexToRGBA("#g5666b") === undefined, "rejects a non-hex channel");

check(hexToRGB("#65666b91") === undefined, "hexToRGB still takes six digits only");
const rgb = hexToRGB("#65666b");
check(rgb !== undefined && close(rgb[1], 0x66 / 255), "hexToRGB reads six digits");

const roundTrip = hexToRGBA(rgbaToHex(0.2, 0.4, 0.6, 0.5));
check(roundTrip !== undefined && close(roundTrip[3], 128 / 255), "reads the alpha rgbaToHex writes");

print("hex colors ok (" + String(checks) + " checks)");
