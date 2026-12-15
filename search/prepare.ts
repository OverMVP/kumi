import type { OwnedArray, OwnedReadonlyArray } from "../src/owned-collections";

function list<T>(): OwnedArray<T> {
    const values: T[] = [];
    return values as OwnedArray<T>;
}

export interface SearchPlan {
    titles: OwnedArray<string>;
    texts: OwnedArray<string>;
    words: OwnedArray<string>;
    sizes: OwnedArray<number>;
    offsets: Record<string, number | undefined>;
    postings: OwnedArray<number>;
}

const lower = "abcdefghijklmnopqrstuvwxyz";
const capitals = "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯІЇЄҐ";
const small = "абвгдеёжзийклмнопрстуфхцчшщъыьэюяіїєґ";
const bytes = "Я".charCodeAt(0) === 208;

function next(text: string, start: number) {
    const lead = text.charCodeAt(start);
    if (!bytes) return start + (lead >= 55296 && lead <= 56319 ? 2 : 1);
    return start + (lead >= 240 ? 4 : lead >= 224 ? 3 : lead >= 192 ? 2 : 1);
}

/** Split field names and routes. Never run locale-specific lower() on UTF-8 bytes. */
export function normalizeSearchText(this: void, value: string): string {
    let output = "";
    let space = false;
    let previousLower = false;
    for (let i = 0; i < value.length;) {
        const end = next(value, i);
        const code = value.charCodeAt(i);
        const letter = value.slice(i, end);
        i = end;
        const latin = code >= 65 && code <= 90;
        const lowercase = code >= 97 && code <= 122;
        if (code < 128 && !latin && !lowercase && (code < 48 || code > 57)) {
            space = output.length > 0;
            previousLower = false;
            continue;
        }
        const offset = code >= 128 ? capitals.indexOf(letter) : -1;
        if (space || (previousLower && latin && i < value.length && value.charCodeAt(i) >= 97 && value.charCodeAt(i) <= 122)) output += " ";
        space = false;
        previousLower = lowercase || (code >= 128 && small.indexOf(letter) >= 0);
        if (latin) output += lower.charAt(code - 65);
        else if (offset >= 0) output += small.slice(offset, offset + (bytes ? 2 : 1));
        else output += letter;
    }
    return output;
}

// Each word has two boundary markers. A repeated gram only casts one vote.
export function grams(this: void, word: string, buffer: OwnedArray<string>): number {
    const text = "^" + word + "$";
    let count = 0;
    let a = 0;
    let b = 1;
    let c = next(text, b);
    while (c < text.length && count < 64) {
        const end = next(text, c);
        const gram = text.slice(a, end);
        let seen = false;
        for (let i = 0; i < count; i++) {
            if (buffer[i] === gram) { seen = true; break; }
        }
        if (!seen) {
            buffer[count] = gram;
            count++;
        }
        a = b;
        b = c;
        c = end;
    }
    return count;
}

export function prepareSearch<T extends object>(this: void, items: OwnedReadonlyArray<T>,
    fields: OwnedReadonlyArray<string>, fuzzy: boolean): SearchPlan {
    const plan: SearchPlan = {
        titles: list<string>(), texts: list<string>(),
        words: list<string>(), sizes: list<number>(),
        offsets: {}, postings: list<number>(),
    };
    const seen: Record<string, boolean | undefined> = {};
    const buckets: Record<string, OwnedArray<number> | undefined> = {};
    const keys = list<string>();
    const buffer = list<string>();
    for (const item of items) {
        let text = "";
        let title = "";
        for (let i = 0; i < fields.length; i++) {
            const raw = (item as Record<string, unknown>)[fields[i]];
            if (typeof raw !== "string") continue;
            const field = normalizeSearchText(raw);
            if (i === 0) title = field;
            if (field !== "") text = text === "" ? field : text + " " + field;
        }
        plan.titles.push(title);
        plan.texts.push(text);
        if (!fuzzy || text === "") continue;
        for (const word of text.split(" ")) {
            const key = ":" + word;
            if (seen[key]) continue;
            seen[key] = true;
            const count = grams(word, buffer);
            if (count < 3) continue;
            const index = plan.words.length;
            plan.words.push(word);
            plan.sizes.push(count);
            for (let i = 0; i < count; i++) {
                const gram = buffer[i];
                let bucket = buckets[gram];
                if (bucket === undefined) {
                    bucket = list<number>();
                    buckets[gram] = bucket;
                    keys.push(gram);
                }
                bucket.push(index);
            }
        }
    }
    for (const key of keys) {
        const bucket = buckets[key];
        if (bucket === undefined) continue;
        plan.offsets[key] = plan.postings.length;
        plan.postings.push(bucket.length);
        for (const id of bucket) plan.postings.push(id);
    }
    return plan;
}
