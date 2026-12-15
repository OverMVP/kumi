const directions = new Map([
    ["to right", ["HORIZONTAL", false]], ["90deg", ["HORIZONTAL", false]],
    ["to left", ["HORIZONTAL", true]], ["270deg", ["HORIZONTAL", true]],
    ["to top", ["VERTICAL", false]], ["0deg", ["VERTICAL", false]],
    ["to bottom", ["VERTICAL", true]], ["180deg", ["VERTICAL", true]],
]);

export function argumentsOf(value, name = "linear-gradient") {
    if (!value.startsWith(name + "(") || !value.endsWith(")")) return;
    const body = value.slice(name.length + 1, -1);
    const result = [];
    let depth = 0;
    let start = 0;
    for (let index = 0; index < body.length; index++) {
        const char = body[index];
        if (char === "(") depth++;
        if (char === ")") {
            depth--;
            if (depth < 0) return;
        }
        if (char === "," && depth === 0) {
            result.push(body.slice(start, index).trim());
            start = index + 1;
        }
    }
    if (depth !== 0) return;
    result.push(body.slice(start).trim());
    return result;
}

function gradient(value) {
    const args = argumentsOf(value);
    if (args === undefined) return;
    const direction = directions.get(args[0]?.replace(/\s+/gu, " "));
    if (direction !== undefined) args.shift();
    const [axis, reverse] = direction ?? directions.get("to bottom");
    return { axis, reverse, stops: args };
}

export function parseLinearGradient(value, readColor) {
    const input = gradient(value);
    if (input?.stops.length !== 2) return;
    const [first, last] = input.stops.map(readColor);
    if (first === undefined || last === undefined) return;
    const { axis, reverse } = input;
    return { gradient: { axis, min: reverse ? last : first, max: reverse ? first : last } };
}

export function parseMaskGradient(value, readColor) {
    const input = gradient(value);
    if (input === undefined || input.stops.length < 2) return;
    const stops = [];
    for (const stop of input.stops) {
        const [, color, percentage] = /^([\s\S]*?)(?:\s+((?:\d+(?:\.\d+)?|\.\d+))%)?$/u.exec(stop);
        const literal = readColor(color);
        const position = percentage === undefined ? undefined : Number(percentage) / 100;
        if (literal === undefined || (position !== undefined && position > 1)) return;
        stops.push({ position, alpha: literal.length === 9 ? Number.parseInt(literal.slice(7), 16) : 255 });
    }
    stops[0].position ??= 0;
    stops.at(-1).position ??= 1;
    let previous = 0;
    for (let index = 1; index < stops.length; index++) {
        const stop = stops[index];
        if (stop.position === undefined) continue;
        stop.position = Math.max(stop.position, stops[previous].position);
        for (let gap = previous + 1; gap < index; gap++) {
            const start = stops[previous].position;
            stops[gap].position = start + (stop.position - start) * (gap - previous) / (index - previous);
        }
        previous = index;
    }
    return { gradient: { axis: input.axis, reverse: input.reverse, stops } };
}
