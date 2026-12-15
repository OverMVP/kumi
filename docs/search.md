# Headless search

Import `createSearchIndex` from `@kumi/search`. A search index ranks a dense array of records and returns the original records. You own the input widget, row rendering, routes and focus. The index works without a mounted UI or WoW APIs.

```ts
import { createSearchIndex } from "@kumi/search";

const settings = createSearchIndex([
    { title: "Debuff size", path: "/party-frames/auras", aliases: "размер дебафа" },
    { title: "Debuff size", path: "/raid-frames/auras", aliases: "размер дебафа" },
], { fields: ["title", "path", "aliases"], fuzzy: true, limit: 8 });

const hits = settings.query("raid debufx size");
// hits[0].path === "/raid-frames/auras"
```

The compiler recognizes a direct call to the SDK function, including a renamed import. Inline data and options composed of literal strings, numbers, booleans, arrays and records allow it to emit normalized strings and the trigram dictionary in the Lua chunk. Dynamic values, getters, spreads and references to other variables use the same preparation code at runtime. The compiler only evaluates SDK preparation code. Large catalogs trade additional Lua bytes for less work during interaction.

## Search box behavior

```ts
import { useSearch } from "@kumi/search";

const search = useSearch(settings);
search.change("debuff");
search.move(1);
const chosen = search.flush();
search.clear();
```

Inside a component, pass `search.input` and `search.change` to your text input. Render `search.results.value.map(...)` using stable keys. Bind highlighting to `search.selected` and show results while `search.active` is true. Input changes share one scoped frame job. Arrow handlers call `move(-1)` or `move(1)`. The first hit starts selected. Moving past an end wraps around. On Enter, `flush()` evaluates pending input immediately and returns the selected item or `undefined`. Clearing and disposing cancel pending work. Without a scope, input runs synchronously.

You can also pass a query function returning a new array, such as `useSearch((text: string) => index.query(text, available))`. Call `refresh()` when external data changes. The controller does not observe arbitrary data or navigate on its own.

## Dynamic data

Build once for a snapshot of your data. Rebuild when indexed fields, row identities, order, membership or locale change. Keep visibility and permissions in an optional predicate if they change frequently.

```ts
type Page = { title: string; path: string; enabled: boolean };

function pageSearch(pages: readonly Page[]) {
    const index = createSearchIndex(pages, { fields: ["title", "path"], limit: 5 });
    const output: Page[] = [];
    const available = (page: Page) => page.enabled;
    return (query: string) => {
        index.queryInto(query, output, available);
        return output;
    };
}
```

`query(text, accept?)` creates an independent array, useful for committing a new reactive snapshot. `queryInto(text, output, accept?)` clears and reuses a separate dense buffer. Consume it before the next call. Keep predicates pure and synchronous. Avoid querying the same index recursively from a predicate.

## Ranking and cost

- `fields[0]` names the title. All specified string fields contribute to matches. Missing and non-string values are skipped. The default limit is eight. Empty or punctuation-only ASCII queries produce no matches.
- `normalizeSearchText` splits ASCII punctuation and camel-case boundaries and folds ASCII and Russian and Ukrainian letters. Tokens preserve other Unicode characters. Transliteration and stemming are outside the index. Supply aliases as another field.
- Every term must occur somewhere in the record. An exact title ranks highest, then title prefixes and phrases, then contextual matches. Equal scores retain input order. Filtering happens before truncation.
- Exact matching scans prepared strings and maintains a bounded set of the best results. With `fuzzy: true`, an empty result triggers a second chance. Unique words share trigram postings. Each eligible query token (at least four distinct padded trigrams, up to 64) picks one best candidate by Dice overlap with at least two shared grams. Corrected terms run through the same ranking once. Short tokens and ambiguous misspellings can yield no match.
- Scratch scores and votes belong to the index. Tokenization and result snapshots still allocate. Coalesce input events with a [frame job](runtime-performance.md#frame-jobs) for large lists. Cancel or flush pending work before confirming a selection.

Use an exact lookup for navigation by a complete ID. Fuzzy suggestions are for human selection. Always verify that a route or action is still available before opening it.
