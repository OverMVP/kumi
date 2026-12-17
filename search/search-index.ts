import { ownedArray, type OwnedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { grams, normalizeSearchText, prepareSearch, type SearchPlan } from "./prepare";

export interface SearchOptions<T> {
    /** First field is the display title. The other fields provide context and aliases. */
    readonly fields: readonly (keyof T & string)[];
    readonly fuzzy?: boolean;
    readonly limit?: number;
}
export interface SearchIndex<T> {
    /** Independent snapshot of the best matches in stable order. */
    query(this: void, text: string, accept?: (this: void, item: T) => boolean): readonly T[];
    /** Reuse a caller-owned dense output array. Keep it separate from the source. */
    queryInto(this: void, text: string, output: T[], accept?: (this: void, item: T) => boolean): void;
}

function matcher(plan: SearchPlan) {
    const buffer = ownedArray<string>();
    const hits = ownedArray<number>();
    const touched = ownedArray<number>();
    for (let i = 0; i < plan.words.length; i++) hits.push(0);

    function closest(this: void, word: string) {
        const count = grams(word, buffer);
        if (count < 4) return word;
        let size = 0;
        for (let i = 0; i < count; i++) {
            const start = plan.offsets[buffer[i]];
            if (start === undefined) continue;
            const end = start + plan.postings[start];
            for (let j = start + 1; j <= end; j++) {
                const id = plan.postings[j];
                if (hits[id] === 0) {
                    touched[size] = id;
                    size++;
                }
                hits[id] += 1;
            }
        }
        let best = word;
        let score = 0.39;
        for (let i = 0; i < size; i++) {
            const id = touched[i];
            const dice = 2 * hits[id] / (count + plan.sizes[id]);
            if (hits[id] >= 2 && dice > score) {
                best = plan.words[id];
                score = dice;
            }
            hits[id] = 0;
        }
        return best;
    }
    return closest;
}

function rank(title: string, text: string, phrase: string, terms: OwnedReadonlyArray<string>) {
    if (title === phrase) return 10000;
    let score = title.startsWith(phrase) ? 5000 : title.includes(phrase) ? 3000 : text.includes(phrase) ? 1000 : 0;
    for (const word of terms) {
        if (title.startsWith(word)) score += 12;
        else if (title.includes(word)) score += 8;
        else if (text.includes(word)) score += 1;
        else return -1;
    }
    return score;
}

function buildIndex<T extends object>(this: void, rows: readonly T[], options: SearchOptions<T>, prepared?: SearchPlan): SearchIndex<T> {
    const items = rows as OwnedReadonlyArray<T>;
    const plan = prepared ?? prepareSearch(items, options.fields as OwnedReadonlyArray<keyof T & string>, options.fuzzy === true);
    const closest = plan.words.length > 0 ? matcher(plan) : undefined;
    const scores = ownedArray<number>();
    const limit = Math.max(1, Math.floor(options.limit ?? 8));

    function collect(phrase: string, terms: OwnedArray<string>, output: OwnedArray<T>, accept?: (this: void, item: T) => boolean) {
        for (let i = 0; i < plan.texts.length; i++) {
            const score = rank(plan.titles[i], plan.texts[i], phrase, terms);
            if (score < 0 || (output.length === limit && scores[limit - 1] >= score)) continue;
            const item = items[i];
            if (accept !== undefined && !accept(item)) continue;
            let at = Math.min(output.length, limit - 1);
            while (at > 0 && scores[at - 1] < score) {
                scores[at] = scores[at - 1];
                output[at] = output[at - 1];
                at--;
            }
            scores[at] = score;
            output[at] = item;
        }
    }

    function queryInto(this: void, input: string, target: T[], accept?: (this: void, item: T) => boolean) {
        const output = target as OwnedArray<T>;
        if (target === rows) throw new Error("Search results need a separate buffer");
        while (output.length > 0) output.pop();
        const phrase = normalizeSearchText(input);
        if (phrase === "") return;
        const terms = phrase.split(" ") as OwnedArray<string>;
        collect(phrase, terms, output, accept);
        if (output.length !== 0 || closest === undefined) return;
        let changed = false;
        for (let i = 0; i < terms.length; i++) {
            const replacement = closest(terms[i]);
            if (replacement !== terms[i]) {
                changed = true;
                terms[i] = replacement;
            }
        }
        if (changed) collect(terms.join(" "), terms, output, accept);
    }

    function query(this: void, input: string, accept?: (this: void, item: T) => boolean) {
        const output = ownedArray<T>();
        queryInto(input, output, accept);
        return output;
    }
    return { query, queryInto };
}

/** Build once per data snapshot. Literal catalogs can be indexed at compile time. */
export const createSearchIndex: <T extends object>(this: void, items: readonly T[], options: SearchOptions<T>) => SearchIndex<T> = buildIndex;
