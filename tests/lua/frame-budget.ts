import { createRuntime } from "../../src/runtime";
import { defineScheduling } from "@kumi/core";
import { useFrameBatch } from "@kumi/state";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function collectgarbage(this: void, operation: string): number;

const policies = defineScheduling({
    raid: { weight: 3, work: { health: { priority: "urgent", targetMs: 16, maxItems: 40 } } },
    plates: { weight: 2, work: { health: { priority: "urgent", targetMs: 33, maxItems: 12 } } },
});
let time = 0;
const runtime = createRuntime(() => () => {}, failure => error(failure.reason), undefined, {
    driver: { start: () => () => {}, nowMs: () => time, inCombat: () => true },
});
const frames = runtime.frameJobs;
const raid = runtime.scope();
const plates = runtime.scope();
raid.scheduling = policies.raid;
plates.scheduling = policies.plates;
const log: string[] = [];
let raidSlice = 0;
let plateSlice = 0;
let cost = 0.5;
type Slot = { revision: number; hp: number };
function queue(scope: typeof raid, name: string) {
    return useFrameBatch<Slot, { hp: number }, number>(scope.scheduling!.work.health, {
        scope, label: name, revision: slot => slot.revision,
        create: () => ({ hp: 100 }),
        merge: (data, hp) => { data.hp = hp; },
        apply: (slot, data) => {
            log.push(name);
            if (name === "raid") raidSlice = frames.remainingMs();
            else plateSlice = frames.remainingMs();
            time += cost;
            slot.hp = data.hp;
        },
    });
}
const r = queue(raid, "raid");
const p = queue(plates, "plates");
const member = { revision: 1, hp: 100 };
const plate = { revision: 1, hp: 100 };

// Raid has a shorter age target. A light first job releases the rest of the frame.
p.request(plate, 70);
r.request(member, 50);
frames.step();
if (log[0] !== "raid" || Math.abs(raidSlice - 1.2) > 0.001 || plateSlice !== 1.5)
    error("Weighted budget or unused-time return failed");

// The first dirty timestamp survives repeated hits and changes with the slot's owner.
time = 10;
p.request(plate, 60);
time = 30;
p.request(plate, 40);
r.request(member, 55);
frames.step();
if (log[2] !== "plates" || plate.hp !== 40 || Math.abs(plateSlice - 0.8) > 0.001)
    error("Coalescing reset pending time or did not use the latest HP");
time = 50;
p.request(plate, 10);
time = 80;
plate.revision++;
p.request(plate, 99);
r.request(member, 60);
frames.step();
if (log[4] !== "raid" || (plate.hp as number) !== 99) error("Rebound plate inherited an old deadline");

// If an indivisible native call uses an entire frame, older waiting work still gets a turn.
cost = 2.25;
p.request(plate, 30);
r.request(member, 45);
frames.step();
r.request(member, 40);
frames.step();
if (log[6] !== "raid" || log[7] !== "plates") error("Budget overrun starved the waiting plate");
frames.step();

// Repeated UNIT_HEALTH events on a queued member must not create temporary records.
r.request(member, 32);
for (let i = 0; i < 50; i++) r.request(member, i);
collectgarbage("collect");
collectgarbage("stop");
const before = collectgarbage("count");
for (let i = 0; i < 1000; i++) r.request(member, i % 100);
const delta = collectgarbage("count") - before;
collectgarbage("restart");
frames.step();
if (member.hp !== 99 || delta > 1) error("Warm requests grew heap by " + delta + " KiB");
raid.dispose();
plates.dispose();
print("Weighted split, age, reuse, overrun and warm requests passed. Heap delta KiB: " + delta);
