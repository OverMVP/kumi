import { fail, ok as success, type Result } from "../../src/result";

declare function error(this: void, message: string): never;
declare function collectgarbage(this: void, mode: "collect" | "stop" | "restart" | "count"): number;

let calls = 0;
function read(i: number): Result<number | false | undefined> {
    calls++;
    if (i < 0) return fail("negative");
    if (i === 0) return success(undefined);
    if (i === 1) return success(false);
    return success(i);
}

function sample(i: number) {
    const result = read(i);
    if (!result.ok) return result.reason;
    return result.value;
}

function forward(i: number): Result<number | false | undefined> {
    const result = read(i);
    if (!result.ok) return result;
    return success(result.value);
}

function callback(i: number): Result<number> {
    return success(i + 1);
}
function capture() {
    const result = callback(4);
    return () => result;
}

function escaped(i: number): Result<number> {
    return success(i);
}

function keep(i: number) {
    const result = escaped(i);
    return { result };
}

// A single escaping call disqualifies the producer for every caller.
function mixed() {
    const result = escaped(12);
    return result.ok ? result.value : -1;
}

function localFactory(i: number): Result<number> {
    return success(i * 2);
}

function custom(i: number): Result<number> {
    const ok = localFactory;
    return ok(i);
}

function test() {
    const doubled = custom(3);
    if (!doubled.ok || doubled.value !== 6 || mixed() !== 12) error("custom or mixed result");
    if (sample(-1) !== "negative" || sample(0) !== undefined || sample(1) !== false || calls !== 3) error("result fields");
    const forwarded = forward(-1);
    if (forwarded.ok || forwarded.reason !== "negative") error("failed forwarding");
    const captured = capture()();
    if (!captured.ok || captured.value !== 5) error("captured result");
    const saved = keep(42).result;
    if (!saved.ok || saved.value !== 42) error("escaping result");
    let sum = 0;
    for (let i = 2; i < 100; i++) sample(i);
    collectgarbage("collect");
    collectgarbage("stop");
    const start = collectgarbage("count");
    for (let i = 2; i <= 10001; i++) {
        const result = read(i);
        if (result.ok && typeof result.value === "number") sum += result.value;
    }
    const used = collectgarbage("count") - start;
    collectgarbage("restart");
    if (sum !== 50015000 || used > 1) error("Unexpected sum or boxed results: " + sum + " / " + used);
}

test();
