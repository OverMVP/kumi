import { createRuntime } from "../../src/runtime";
import { createFramePool } from "kumi/ui";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
const scope = createRuntime(() => () => {}).scope();
const pool = createFramePool<{ index: number }>(scope, "recent");
for (let index = 1; index <= 40; index++) pool.register(index, { index }, false);
if (pool.acquire() !== undefined) error("Mounted before frame ref");
for (let index = 1; index <= 40; index++) pool.setReady(index, true);
const first = pool.acquire();
const old = pool.generation(1);
if (first?.index !== 1 || old === undefined) error("First mount order");
const other = pool.acquire();
if (other?.index !== 2) error("Initial mounts must start in registration order");
let generation = pool.generation(2);
for (let mob = 0; mob < 29; mob++) {
    if (!pool.release(2, generation) || pool.peek() !== other || pool.acquire() !== other)
        error("Rotated into a cold slot while a prepared plate was available");
    if (pool.release(2, generation)) error("A delayed removal stole a recycled slot");
    generation = pool.generation(2);
}
pool.release(2, generation);
const fifo = createFramePool<{ index: number }>();
fifo.register(1, first);
fifo.register(2, other);
fifo.acquire();
fifo.release(1);
if (fifo.peek() !== other) error("Default pool should preserve FIFO order");
pool.setReady(2, false);
pool.setReady(21, false);
pool.setReady(40, false);
if (pool.available() !== 36 || pool.peek()?.index !== 3) error("Detached slots stayed in the queue");
pool.setReady(1, false);
pool.release(1, old);
for (let index = 0; index < 36; index++) {
    const slot = pool.acquire();
    if (slot === undefined || slot.index === 1 || slot.index === 2 || slot.index === 21 || slot.index === 40)
        error("Blocked slot reused");
}
if (pool.acquire() !== undefined) error("Overbooked pool");
pool.setReady(1, true);
pool.setReady(1, true);
if (pool.acquire() !== first || pool.available() !== 0) error("Did not reuse the original frame exactly once");
if (pool.release(1, old)) error("A late release stole the next owner's frame");
const current = pool.generation(1);
pool.clear();
pool.register(1, { index: 1 });
pool.acquire(1);
if (current === undefined || pool.release(1, current)) error("Old lifetime released a new mount");
scope.dispose();
if (pool.get(1) !== undefined || pool.available() !== 0 || pool.register(1, first))
    error("Disposed pool retained frames");
print("40 frame pool: readiness, parking, recycling and owner disposal OK");
