export type DurationRounding = "nearest" | "up" | "down";

export function formatDuration(this: void, seconds: number, rounding: DurationRounding = "nearest"): string {
    const duration = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    const whole = rounding === "up" ? Math.ceil(duration) : rounding === "down" ? Math.floor(duration) : Math.round(duration);
    const remainder = whole % 60;
    return `${Math.floor(whole / 60)}:${remainder < 10 ? "0" : ""}${remainder}`;
}
