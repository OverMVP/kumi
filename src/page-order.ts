import { ownedArray, ownedMap, type OwnedArray, type OwnedReadonlyArray } from "./owned-collections";

interface OrderedPage {
    readonly path: string;
    readonly order?: number;
}

// Lua 5.1 table.sort is unstable. Preserve declaration order within each
// batch, and skip the sort and index for the usual already-ordered list.
export function orderPages<T extends OrderedPage>(pages: OwnedArray<T>): OwnedArray<T> {
    for (let i = 1; i < pages.length; i++) {
        if ((pages[i - 1].order ?? 0) <= (pages[i].order ?? 0)) continue;
        const positions = ownedMap<string, number>();
        for (let j = 0; j < pages.length; j++) positions.set(pages[j].path, j);
        pages.sort((a, b) => {
            const order = (a.order ?? 0) - (b.order ?? 0);
            return order === 0 ? positions.get(a.path)! - positions.get(b.path)! : order;
        });
        break;
    }
    return pages;
}

// Both sources are already ordered. On equal priorities the older list wins.
export function mergePages<T extends OrderedPage>(first: OwnedReadonlyArray<T>, second: OwnedReadonlyArray<T>): OwnedArray<T> {
    const merged = ownedArray<T>();
    let left = 0;
    let right = 0;
    while (left < first.length && right < second.length) {
        if ((first[left].order ?? 0) <= (second[right].order ?? 0)) merged.push(first[left++]);
        else merged.push(second[right++]);
    }
    while (left < first.length) merged.push(first[left++]);
    while (right < second.length) merged.push(second[right++]);
    return merged;
}
