import type { OwnedArray } from "./owned-collections";

/** Source is retained so a later class, media query or live token can override a compiled template. */
export interface GridPlan {
    readonly source: string;
    readonly tracks: readonly GridTrack[];
}

export type GridTrack =
    | { kind: "fixed"; size: number }
    | { kind: "auto" }
    | { kind: "fraction"; factor: number; minimum?: number; repeat?: "auto-fit" | "auto-fill" };

// Bound explicit tracks and column spans before allocating repeated track lists.
const maxTracks = 1024;

function isSpace(character: string): boolean {
    return character === " " || character === "\t" || character === "\n" || character === "\r" || character === "\f";
}

function endOfDigits(value: string, start: number): number {
    let end = start;
    while (end < value.length) {
        const character = value.charAt(end);
        if (character < "0" || character > "9") break;
        end += 1;
    }
    return end;
}

function skipSign(value: string, start: number): number {
    const character = value.charAt(start);
    return character === "+" || character === "-" ? start + 1 : start;
}

function readNumber(value: string, integer = false): number | undefined {
    const start = skipSign(value, 0);
    let end = endOfDigits(value, start);
    if (!integer && value.charAt(end) === ".") {
        const decimalStart = end + 1;
        end = endOfDigits(value, decimalStart);
        if (end === decimalStart) return undefined;
    }
    if (end === start) return undefined;
    if (!integer && value.charAt(end) === "e") {
        const exponent = skipSign(value, end + 1);
        end = endOfDigits(value, exponent);
        if (end === exponent) return undefined;
    }
    if (end !== value.length) return undefined;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : undefined;
}

function readCount(value: string): number | undefined {
    const count = readNumber(value, true);
    return count !== undefined && count > 0 && count <= maxTracks ? count : undefined;
}

function readLength(value: string): number | undefined {
    if (value.endsWith("px")) return readNumber(value.slice(0, -2));
    return readNumber(value) === 0 ? 0 : undefined;
}

function readFraction(value: string): number | undefined {
    return value.endsWith("fr") ? readNumber(value.slice(0, -2)) : undefined;
}

class GridInput {
    private position = 0;
    private readonly value: string;
    constructor(value: string) {
        this.value = value;
    }

    skipSpace(): boolean {
        const start = this.position;
        while (isSpace(this.peek())) this.position += 1;
        return this.position > start;
    }

    take(character: string): boolean {
        if (this.peek() !== character) return false;
        this.position += 1;
        return true;
    }

    readWord(): string {
        const start = this.position;
        let character = this.peek();
        while (character !== "" && !isSpace(character) && character !== "(" && character !== ")" && character !== ",") {
            this.position += 1;
            character = this.peek();
        }
        return this.value.slice(start, this.position);
    }

    atEnd(): boolean {
        return this.position === this.value.length;
    }

    readTracks(allowRepeat: boolean, columns = false): OwnedArray<GridTrack> | undefined {
        const tracks = [] as GridTrack[] as OwnedArray<GridTrack>;
        this.skipSpace();
        while (!this.atEnd() && this.peek() !== ")") {
            const word = this.readWord();
            if (word === "repeat") {
                if (!allowRepeat || !this.readRepeat(tracks, columns)) return undefined;
            } else {
                const track = this.readTrack(word);
                if (track === undefined || tracks.length === maxTracks) return undefined;
                tracks.push(track);
            }
            const separated = this.skipSpace();
            if (!separated && !this.atEnd() && this.peek() !== ")") return undefined;
        }
        return tracks.length > 0 ? tracks : undefined;
    }

    private peek(): string {
        return this.value.charAt(this.position);
    }

    private readTrack(word: string): GridTrack | undefined {
        if (word === "minmax") return this.readMinmax();
        if (word === "auto") return { kind: "auto" };
        const factor = readFraction(word);
        if (factor !== undefined) return { kind: "fraction", factor };
        const size = readLength(word);
        return size !== undefined ? { kind: "fixed", size } : undefined;
    }

    private readRepeat(tracks: OwnedArray<GridTrack>, columns: boolean): boolean {
        if (!this.take("(")) return false;
        this.skipSpace();
        const word = this.readWord();
        this.skipSpace();
        if (!this.take(",")) return false;
        const pattern = this.readTracks(false);
        if (pattern === undefined || !this.take(")")) return false;
        if (columns && (word === "auto-fit" || word === "auto-fill")) {
            const track = pattern[0];
            this.skipSpace();
            if (tracks.length !== 0 || !this.atEnd() || pattern.length !== 1 || track.kind !== "fraction"
                || track.minimum === undefined || track.minimum <= 0 || track.factor <= 0) return false;
            track.repeat = word;
            tracks.push(track);
            return true;
        }
        const count = readCount(word);
        if (count === undefined || count * pattern.length > maxTracks - tracks.length) return false;
        for (let repetition = 0; repetition < count; repetition += 1) {
            for (const track of pattern) tracks.push(track);
        }
        return true;
    }

    private readMinmax(): GridTrack | undefined {
        if (!this.take("(")) return undefined;
        this.skipSpace();
        const minimum = readLength(this.readWord());
        this.skipSpace();
        if (minimum === undefined || !this.take(",")) return undefined;
        this.skipSpace();
        const factor = readFraction(this.readWord());
        this.skipSpace();
        if (factor === undefined || !this.take(")")) return undefined;
        return { kind: "fraction", factor, minimum };
    }
}

export function parseGridTracks(this: void, value: string, columns = false): readonly GridTrack[] | undefined {
    const input = new GridInput(value.toLowerCase());
    const tracks = input.readTracks(true, columns);
    return input.atEnd() ? tracks : undefined;
}

export function parseGridSpan(this: void, value: string): number | undefined {
    const input = new GridInput(value.toLowerCase());
    input.skipSpace();
    if (input.readWord() !== "span" || !input.skipSpace()) return undefined;
    const count = readCount(input.readWord());
    input.skipSpace();
    return input.atEnd() ? count : undefined;
}

export interface GridPlacement {
    start?: number;
    span: number;
}

/** Positive one-based lines. Internally the solver works in zero-based cells. */
export function parseGridPlacement(this: void, value: string): GridPlacement | undefined {
    const text = value.trim().toLowerCase();
    const slash = text.indexOf("/");
    const first = slash < 0 ? text : text.slice(0, slash).trim();
    const last = slash < 0 ? "auto" : text.slice(slash + 1).trim();
    const start = readCount(first);
    const leading = start === undefined && first !== "auto" ? parseGridSpan(first) : undefined;
    if (start === undefined && first !== "auto" && leading === undefined) return;
    if (last === "auto") return { start, span: leading ?? 1 };
    const line = readNumber(last, true);
    if (line !== undefined && line <= maxTracks + 1) {
        const from = start ?? line - (leading ?? 1);
        if (from > 0 && line > from) return { start: from, span: line - from };
        return;
    }
    const span = parseGridSpan(last);
    if (span === undefined || leading !== undefined || (start ?? 1) + span > maxTracks + 1) return;
    return { start, span };
}
