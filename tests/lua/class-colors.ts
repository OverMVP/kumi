import { createClassColorLookup, readClassColor } from "../../wow/class-colors";
import { api, isSecret, type SecretValue } from "../../wow/native";

declare function error(this: void, message: string): never;
declare function setmetatable<T extends object>(this: void, value: T, meta: {
    __index(this: void, target: T, key: unknown): unknown;
}): T;

function check(condition: unknown, message: string) {
    if (!condition) error(message);
}

type Key = string | SecretValue<string>;
type Channel = number | SecretValue<number>;
const client = api as unknown as {
    C_ClassColor?: { GetClassColor(this: void, key: Key): unknown };
    RAID_CLASS_COLORS?: Record<string, { r: Channel; g: Channel; b: Channel } | undefined>;
    issecretvalue(this: void, value: unknown): boolean;
    canaccesstable(this: void, value: unknown): boolean;
};
const secretKey = {} as unknown as SecretValue<string>;
const secretRed = {} as unknown as SecretValue<number>;
const restricted = {};
const redacted = { r: secretRed, g: 0.25, b: 0.5 };
client.issecretvalue = value => value === secretKey || value === secretRed;
client.canaccesstable = value => value !== restricted;

let queried = 0, raidReads = 0;
let priestColor: unknown = redacted;
client.C_ClassColor = { GetClassColor(key) {
    queried++;
    if (key === secretKey) return redacted;
    if (key === "PRIEST") return priestColor;
    if (key === "ROGUE") return undefined;
    if (key === "WARLOCK") return restricted;
    if (key === "DRUID") error("client failure");
    if (key === "EVOKER") return { r: 0.7, g: 0.5 };
    if (key === "MAGE") return { r: 0, g: 0.2, b: 0.4 };
} };
client.RAID_CLASS_COLORS = setmetatable({}, { __index(_table, key) {
    check(typeof key === "string", "RAID lookup must only get readable class keys");
    raidReads++;
    if (key !== "UNKNOWN") return { r: 0.5, g: 0.6, b: 0.7 };
} });

const lookup = createClassColorLookup();
const [found, r, g, b] = lookup.native("MAGE");
check(found && r === 0 && g === 0.2 && b === 0.4, "Native channels, including zero");
const mage = lookup.read("MAGE");
check(mage?.[2] === 0.4 && lookup.read("MAGE") === mage && queried === 1, "Native and readable share the cached tuple");

lookup.clear();
const nextMage = lookup.read("MAGE");
check(nextMage !== mage && nextMage?.[0] === 0 && lookup.native("MAGE")[0] && queried === 2, "Clear and read-first lookup");
check(readClassColor("MAGE")?.[1] === 0.2 && readClassColor("MAGE") !== undefined && queried === 3, "Standalone default readable cache");

check(lookup.read("ROGUE")?.[0] === 0.5 && lookup.native("ROGUE")[0] && raidReads === 1 && queried === 4,
    "Definitive native miss shares the readable RAID color");
const beforeSecret = queried;
check(lookup.read(secretKey) === undefined && queried === beforeSecret, "Readable mode skips a secret key");
for (let i = 0; i < 2; i++) {
    const [available, red, green, blue] = lookup.native(secretKey);
    check(available && red === secretRed && green === 0.25 && blue === 0.5, "Secret key and channels forward unchanged");
}
check(queried === beforeSecret + 2 && raidReads === 1, "Secret keys skip both caches and RAID");

const priest = lookup.read("PRIEST");
const afterPriest = queried;
check(priest?.[0] === 0.5 && lookup.read("PRIEST") === priest && queried === afterPriest, "Readable RAID fallback is reused");
const [priestFound, priestRed] = lookup.native("PRIEST");
check(priestFound && isSecret(priestRed) && queried === afterPriest + 1, "Readable fallback leaves native opaque channels available");
priestColor = { r: 0.75, g: 0.25, b: 0.5 };
const [priestReadable, nextPriestRed] = lookup.native("PRIEST");
check(priestReadable && nextPriestRed === 0.75 && lookup.read("PRIEST")?.[0] === 0.75 && queried === afterPriest + 2,
    "A later readable native color replaces the readable RAID fallback");

for (const key of ["WARLOCK", "DRUID", "EVOKER"]) {
    const before = raidReads;
    check(!lookup.native(key)[0] && raidReads === before, "Inaccessible, failed and malformed client results never query RAID natively");
    check(lookup.read(key)?.[0] === 0.5 && !lookup.native(key)[0] && raidReads === before + 1,
        "Readable fallback does not enter the native cache");
}
const misses = queried;
check(!lookup.native("UNKNOWN")[0] && lookup.read("UNKNOWN") === undefined && queried === misses + 2, "Misses are never cached");
const last = queried;
check(!lookup.native()[0] && lookup.read() === undefined && queried === last, "An absent key skips native lookup");

client.C_ClassColor = undefined;
lookup.clear();
const [raidFound, raidRed] = lookup.native("MAGE");
check(raidFound && raidRed === 0.5 && lookup.read("MAGE")?.[0] === 0.5, "Missing API uses and shares RAID colors");
check(!lookup.native(secretKey)[0], "Missing API leaves a secret key unavailable");
