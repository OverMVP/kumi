// Parts of a slot an event can change. A flush reads only the marked parts.
export const CONTENTS = 1;
export const COOLDOWN = 2;
export const COUNT = 4;
export const USABLE = 8;
export const CURRENT = 16;
export const PROC = 32;
export const RANGE = 64;
export const CHARGES = 128;
const PARTS = [CONTENTS, COOLDOWN, COUNT, USABLE, CURRENT, PROC, RANGE, CHARGES];
export const EVERYTHING = CONTENTS + COOLDOWN + COUNT + USABLE + CURRENT + PROC + RANGE + CHARGES;

// Lua 5.1 has no bitwise operators, so flags combine by arithmetic.
export function has(flags: number, part: number): boolean {
    return Math.floor(flags / part) % 2 === 1;
}

export function combine(flags: number, parts: number): number {
    if (flags === 0 || parts === EVERYTHING) return parts;
    if (parts === 0 || flags === parts || flags === EVERYTHING) return flags;
    let result = flags;
    for (const part of PARTS) if (has(parts, part) && !has(result, part)) result += part;
    return result;
}
