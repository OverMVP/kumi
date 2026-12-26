declare function error(this: void, message: string): never;

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

let total = 0;
for (let outer = 0; outer < 5; outer++) {
    if (outer === 1) continue;
    for (let inner = 0; inner < 3; inner++) {
        if (inner === 1) break;
        total += outer;
    }
}
check(total === 9, "An inner break must not exit the outer continue wrapper");
for (let index = 0; index < 5; index++) {
    if (index === 0) continue;
    if (index === 3) break;
    total += index;
}
check(total === 12, "A loop with both exits still needs a break flag");

class Driver {
    amount = 0;
    update(value: number) {
        this.amount += value;
    }
}

interface Session {
    drivers: (Driver | undefined)[];
}

let keys = 0;
let calls = 0;
function dispatch(session?: Session) {
    session?.drivers[keys++]?.update(++calls);
}
const driver = new Driver();
dispatch();
dispatch({ drivers: [] });
dispatch({ drivers: [driver, driver] });
check(keys === 2 && calls === 1 && driver.amount === 1, "Guard keys, arguments and method receivers");

const source = [7, 11, 13];
const first: number[] = [];
const second: number[] = [];
const targets = [first, second];
let cursor = 0;
targets[cursor].push(source[cursor++]);
const length = first.push(source[cursor++]);
check(cursor === 2 && length === 2 && first[0] === 7 && first[1] === 11 && second.length === 0,
    "Resolve push receiver before lifting updates and return the new length");

export {};
