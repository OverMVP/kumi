import { ownedMap } from "../../src";

declare function error(this: void, message: string): never;

const map = ownedMap<string, number>();
const empty = map.entries();
if (!empty.next().done) error("An empty iterator must finish");

map.set("first", 1);
if (!empty.next().done) error("An exhausted empty iterator must stay finished after insertion");

const entries = map.entries();
const first = entries.next();
if (first.done || first.value[0] !== "first") error("The iterator must yield the first entry");

map.set("second", 2);
const second = entries.next();
if (second.done || second.value[0] !== "second") error("An active iterator must see appended entries");

if (!entries.next().done) error("The iterator must finish after its last entry");
map.set("third", 3);
if (!entries.next().done) error("An exhausted iterator must stay finished after insertion");
