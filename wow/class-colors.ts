import type { RGB } from "../utils/colors";
import { isFiniteNumber } from "../utils/number";
import { api, isSecret, reveal, type LuaMultiReturn, type SecretValue } from "./native";
import { protectNative } from "./protect";

declare const $multi: (<const Values extends unknown[]>(this: void, ...values: Values) => LuaMultiReturn<Values>) & {
    readonly __tstlExtension: "MultiFunction";
};

type ClassFile = string | SecretValue<string>;
type Channel = number | SecretValue<number>;
type ChannelResult = [found: true, red: Channel, green: Channel, blue: Channel] | [found: false];
type Channels = LuaMultiReturn<ChannelResult>;
type ClientColor = LuaMultiReturn<[source: "color", red: Channel, green: Channel, blue: Channel] | [source: "missing" | "unavailable"]>;

const protectChannels = protectNative as <Value>(
    this: void, run: (this: void, value: Value) => Channels, value: Value
) => LuaMultiReturn<[success: true, ...ChannelResult] | [success: false, error: unknown]>;

interface CachedColor {
    readonly native?: Readonly<RGB>;
    readonly readableFallback?: Readonly<RGB>;
}

export interface ClassColorLookup {
    /** Share a finite, readable class color for arithmetic or comparison. */
    read(this: void, classFile?: ClassFile): Readonly<RGB> | undefined;
    /** Forward native channels as-is to a native API that accepts secret values. */
    native(this: void, classFile?: ClassFile): Channels;
    clear(this: void): void;
}

function isChannel(this: void, value: unknown): value is Channel {
    return isSecret(value) || isFiniteNumber(value);
}

function channels(this: void, value: unknown): Channels {
    if (isSecret(value) || typeof value !== "object" || value === null || api.canaccesstable?.(value) === false) return $multi(false);
    const { r, g, b } = value as { readonly r?: unknown; readonly g?: unknown; readonly b?: unknown };
    if (isChannel(r) && isChannel(g) && isChannel(b)) return $multi(true, r, g, b);
    return $multi(false);
}

function clientColor(this: void, classFile: ClassFile): ClientColor {
    const lookup = api.C_ClassColor?.GetClassColor as ((this: void, name: ClassFile) => unknown) | undefined;
    if (lookup === undefined) return $multi("missing");
    const [ok, value] = protectNative(lookup, classFile);
    if (!ok) return $multi("unavailable");
    if (!isSecret(value) && value === undefined) return $multi("missing");

    const [readable, found, r, g, b] = protectChannels(channels, value);
    if (readable && found) return $multi("color", r, g, b);
    return $multi("unavailable");
}

function raidColor(this: void, name: string): Channels {
    const colors = reveal(api.RAID_CLASS_COLORS);
    if (colors === undefined || api.canaccesstable?.(colors) === false) return $multi(false);
    return channels(colors[name]);
}

function readableRGB(this: void, r: Channel, g: Channel, b: Channel): Readonly<RGB> | undefined {
    const red = reveal(r), green = reveal(g), blue = reveal(b);
    if (isFiniteNumber(red) && isFiniteNumber(green) && isFiniteNumber(blue)) return [red, green, blue];
}

/** Own a session cache that can be shared by native and readable class-color consumers. */
export function createClassColorLookup(this: void): ClassColorLookup {
    const cache = new Map<string, CachedColor>();

    function read(this: void, classFile?: ClassFile) {
        const name = reveal(classFile);
        if (typeof name !== "string") return;
        const cached = cache.get(name);
        if (cached !== undefined) return cached.native ?? cached.readableFallback;

        const [source, r, g, b] = clientColor(name);
        const color = source === "color" ? readableRGB(r, g, b) : undefined;
        if (color !== undefined) {
            cache.set(name, { native: color });
            return color;
        }

        const [ok, found, red, green, blue] = protectChannels(raidColor, name);
        const fallback = ok && found ? readableRGB(red, green, blue) : undefined;
        if (fallback !== undefined) {
            // The readable fallback must not mask a native color with opaque channels.
            cache.set(name, source === "missing" ? { native: fallback } : { readableFallback: fallback });
        }
        return fallback;
    }

    function native(this: void, classFile?: ClassFile): Channels {
        const secret = isSecret(classFile);
        const name = !secret && typeof classFile === "string" ? classFile : undefined;
        if (!secret && name === undefined) return $multi(false);

        const known = name === undefined ? undefined : cache.get(name)?.native;
        if (known !== undefined) return $multi(true, known[0], known[1], known[2]);

        const [source, r, g, b] = clientColor(classFile!);
        if (source === "color") {
            if (name !== undefined) {
                const color = readableRGB(r, g, b);
                if (color !== undefined) cache.set(name, { native: color });
            }
            return $multi(true, r, g, b);
        }
        if (source !== "missing" || name === undefined) return $multi(false);

        const [ok, found, red, green, blue] = protectChannels(raidColor, name);
        if (!ok || !found) return $multi(false);
        const color = readableRGB(red, green, blue);
        if (color !== undefined) cache.set(name, { native: color });
        return $multi(true, red, green, blue);
    }

    return { read, native, clear: () => cache.clear() };
}

let defaultLookup: ClassColorLookup | undefined;

/** Returns a shared, readable RGB tuple for a WoW class file token. */
export function readClassColor(this: void, classFile?: ClassFile): Readonly<RGB> | undefined {
    return (defaultLookup ??= createClassColorLookup()).read(classFile);
}
