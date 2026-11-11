import { chain, fail, fold, map, ok, pipe, type Result } from "../src";

function parseNumber(text: string): Result<number> {
    const parsed = Number(text);
    return text.trim() !== "" && Number.isFinite(parsed) ? ok(parsed) : fail("Expected a number");
}

function divideBy(divisor: number) {
    return (value: number): Result<number> => divisor === 0 ? fail("Cannot divide by zero") : ok(value / divisor);
}

export const result: string = pipe(
    parseNumber("100"),
    chain(divideBy(2)),
    map(n => `Result: ${n.toFixed(0)}`),
    fold(reason => `Error: ${reason}`, value => value),
);
