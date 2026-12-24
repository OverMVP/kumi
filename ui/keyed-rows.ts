import { type OwnedReadonlyArray } from "../src/owned-collections";
import { followRef } from "../src/reactive-scope";
import type { ReadonlyRef } from "../src/reactivity";

// Keep the mounted list stable while bindings read the latest row for their key.
export function useKeyedRows<Row, Key extends number | string>(
    rows: ReadonlyRef<readonly Row[]>,
    key: (this: void, row: Row) => Key,
) {
    const current = followRef(() => {
        const index: Record<string | number, Row | undefined> = {};
        for (const row of rows.value as OwnedReadonlyArray<Row>) index[key(row)] = row;
        return index;
    });
    const list = followRef(() => rows.value, {
        equals: (a, b) => (a as OwnedReadonlyArray<Row>).length === (b as OwnedReadonlyArray<Row>).length &&
            (a as OwnedReadonlyArray<Row>).every((row, i) => key(row) === key((b as OwnedReadonlyArray<Row>)[i])),
    });
    return { list, read: (id: Key) => current.value[id] };
}
