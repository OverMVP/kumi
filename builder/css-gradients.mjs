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
    let quote;
    for (let index = 0; index < body.length; index++) {
        const char = body[index];
        if (quote) {
            if (char === quote) quote = undefined;
            continue;
        }
        if (char === "'" || char === '"') quote = char;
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
