/** Abbreviate a finite value using K, M, or B and preserve its sign. */
export function formatCompactAmount(this: void, value: number, decimals = 2): string {
    if (!Number.isFinite(value)) return "-";
    const absolute = Math.abs(value);
    if (absolute >= 1e6) {
        const digits = Number.isInteger(decimals) && decimals >= 0 && decimals <= 20 ? decimals : 2;
        return absolute >= 1e9 ? (value / 1e9).toFixed(digits) + "B" : (value / 1e6).toFixed(digits) + "M";
    }
    if (absolute >= 1e3) return (value / 1e3).toFixed(1) + "K";
    return String(Math.floor(value + 0.5));
}

export type DurationRounding = "nearest" | "up" | "down";

export function formatPercent(this: void, fraction: number, digits: number): string {
    return (fraction * 100).toFixed(digits) + "%";
}

export function formatDuration(this: void, seconds: number, rounding: DurationRounding = "nearest"): string {
    const duration = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    const whole = rounding === "up" ? Math.ceil(duration) : rounding === "down" ? Math.floor(duration) : Math.round(duration);
    const remainder = whole % 60;
    return `${Math.floor(whole / 60)}:${remainder < 10 ? "0" : ""}${remainder}`;
}

function twoDigits(this: void, value: number): string {
    return (value < 10 ? "0" : "") + String(value);
}

/** Format elapsed time as MM:SS, adding hours when needed. */
export function formatClock(this: void, seconds: number): string {
    const elapsed = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
    const hours = Math.floor(elapsed / 3600);
    const minutes = Math.floor(elapsed / 60) % 60;
    const clock = twoDigits(minutes) + ":" + twoDigits(elapsed % 60);
    return hours > 0 ? String(hours) + ":" + clock : clock;
}

export function formatInteger(this: void, value: number, separator = ","): string {
    let remaining = Math.abs(value);
    if (remaining > 9_007_199_254_740_991 || !Number.isInteger(remaining)) return String(value);

    let tail = "";
    while (remaining >= 1000) {
        const group = "00" + String(remaining % 1000);
        tail = separator + group.slice(-3) + tail;
        remaining = Math.floor(remaining / 1000);
    }
    return (value < 0 ? "-" : "") + String(remaining) + tail;
}

/** Round to whole copper and split the absolute amount, preserving the sign separately. */
export function splitMoney(this: void, copper: number) {
    const rounded = Math.round(copper);
    const amount = Math.abs(rounded);
    return { negative: rounded < 0, gold: Math.floor(amount / 10000), silver: Math.floor(amount / 100) % 100, copper: amount % 100 };
}
