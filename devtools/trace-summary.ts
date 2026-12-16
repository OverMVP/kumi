import type { OwnedReadonlyArray } from "@kumi/core";

export function megabytes(kib: number): string {
    return String(Math.round(kib / 102.4) / 10) + " MB";
}

export function round(value: number): number {
    return Math.round(value * 10) / 10;
}

export function plain(value: number): string {
    return String(round(value));
}

export function heapRange(rows: OwnedReadonlyArray<{ readonly heap: number }>, dropKiB: number) {
    let minHeap = 0;
    let maxHeap = 0;
    let drops = 0;
    for (let index = 0; index < rows.length; index++) {
        const heap = rows[index]!.heap;
        if (heap <= 0) continue;
        minHeap = minHeap === 0 ? heap : Math.min(minHeap, heap);
        maxHeap = Math.max(maxHeap, heap);
        if (index > 0 && rows[index - 1]!.heap - heap >= dropKiB) drops++;
    }
    return { minHeap, maxHeap, drops };
}
