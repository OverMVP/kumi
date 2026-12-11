/** Format seconds as 1:05 or 1:02:05. */
export function formatDuration(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const rest = total % 60;
    const pad = (value: number) => (value < 10 ? "0" + String(value) : String(value));
    return hours > 0 ? String(hours) + ":" + pad(minutes) + ":" + pad(rest) : String(minutes) + ":" + pad(rest);
}

/** Format copper as 12g 34s 56c, leaving out empty leading units. */
export function formatMoney(copper: number): string {
    const value = Math.max(0, Math.floor(copper));
    const gold = Math.floor(value / 10000);
    const silver = Math.floor((value % 10000) / 100);
    const rest = value % 100;
    if (gold > 0) return String(gold) + "g " + String(silver) + "s " + String(rest) + "c";
    if (silver > 0) return String(silver) + "s " + String(rest) + "c";
    return String(rest) + "c";
}
