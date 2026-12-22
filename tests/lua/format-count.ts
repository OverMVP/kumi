import { formatCount, type CountForms } from "@kumi/utils";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

let checks = 0;
function check(this: void, actual: string, expected: string, note?: string) {
    checks++;
    if (actual !== expected) error((note ?? "formatCount") + " expected " + expected + ", got " + actual);
}

check(formatCount(0, "item"), "0 items");
check(formatCount(1, "item"), "1 item");
check(formatCount(1234, "item"), "1,234 items");
const entries: CountForms = ["entry", "entries"];
check(formatCount(1, entries), "1 entry");
check(formatCount(21, entries), "21 entries");

const lots: CountForms = ["лот", "лота", "лотов"];
check(formatCount(0, lots), "0 лотов");
check(formatCount(1, lots), "1 лот");
check(formatCount(2, lots), "2 лота");
check(formatCount(5, lots), "5 лотов");
check(formatCount(11, lots), "11 лотов");
check(formatCount(14, lots), "14 лотов");
check(formatCount(21, lots), "21 лот");
check(formatCount(24, lots), "24 лота");
check(formatCount(112, lots), "112 лотов", "Russian counts ending in 12 use the many form");
check(formatCount(1023, lots, " "), "1 023 лота");
check(formatCount(-21, lots), "-21 лот");

print("format-count: " + checks + " checks passed");
