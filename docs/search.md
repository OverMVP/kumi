# Find a setting by name or route

Add **Find** to the [settings window](windows-and-pages.md). Searching for `alpha` should take the player to the opacity slider. Searching for `/settings` should offer every indexed field on that page. After the jump, a marker beside the matching label identifies the control. Leaving Settings clears the marker.

Start with the [settings grid](styling.md) and its [animated footer](animation.md). The following files belong to the same greeting module. Apply the complete files first, then the small diffs in order.

## Index the destinations

**`src/modules/greeting/model/finder.store.ts`**

```ts
import { createSearchIndex } from "@kumi/search";
import { defineStore, ref } from "@kumi/state";

export const settingsIndex = createSearchIndex(
    [
        { title: "Greeting", field: "style", path: "/settings", aliases: "tone pirate" },
        { title: "Show panel", field: "showHud", path: "/settings", aliases: "visibility" },
        { title: "Opacity", field: "opacity", path: "/settings", aliases: "alpha transparency" },
    ],
    { fields: ["title", "path", "aliases"], fuzzy: true, limit: 3 },
);

export const useFinder = defineStore("greetingFinder", () => {
    const field = ref("");
    return { field };
});
```

The field ID is the stable key. The title is the visible search result. Aliases cover vocabulary that differs from the UI. Each record also includes its route so a query can combine a path and a keyword.

The index lives outside the component. A direct call to `createSearchIndex` with literal records and options lets the compiler prepare normalized text and trigram postings at build time. Passing runtime data moves preparation to index creation. Index once per data set in either case.

The selection is transient. The first call to `useFinder()` opens a store shared by both pages. It has no provider dependencies and saves nothing across reloads. Keep the input and results local to Find.

## Search box behavior

**`src/modules/greeting/widgets/FindSetting.module.css`**

```css
.page {
    display: flex;
    flex-direction: column;
    padding: 16px;
    gap: 8px;
}

.query {
    height: 28px;
    font-size: 14px;
    background-color: var(--color-control);
    color: var(--color-text);
}

.message {
    font-size: 13px;
    text-align: left;
    color: var(--color-muted);
}
```

**`src/modules/greeting/widgets/FindSetting.tsx`**

```tsx
import { onDeactivated } from "@kumi/router";
import { useSearch } from "@kumi/search";
import { computed, ref } from "@kumi/state";
import { useWindow } from "@kumi/wow";
import { Button } from "../../../shared/ui/Button";
import { settingsIndex, useFinder } from "../model/finder.store";
import styles from "./FindSetting.module.css";

export function FindSetting() {
    const window = useWindow();
    const finder = useFinder();
    const search = useSearch(settingsIndex);
    const error = ref("");
    const hint = computed(() =>
        error.value !== ""
            ? error.value
            : search.active.value && search.results.value.length === 0
              ? "No matches"
              : "Find a greeting setting",
    );
    onDeactivated(search.clear);

    function open(path: string, field: string) {
        finder.field = field;
        const result = window.navigate(path);
        if (!result.ok) {
            finder.field = "";
            error.value = result.reason;
        }
    }

    function submit() {
        const match = search.flush();
        if (match) open(match.path, match.field);
    }

    return (
        <div className={styles.page}>
            <span className={styles.message} value={hint} />
            <input
                className={styles.query}
                value={search.input}
                onChange={(text) => {
                    error.value = "";
                    search.change(text);
                }}
                onEnter={submit}
                maxLetters={48}
            />
            {search.results.value.map((row) => (
                <Button key={row.field} label={row.title} onClick={() => open(row.path, row.field)} />
            ))}
        </div>
    );
}
```

`useSearch` coalesces changes within a frame. Enter calls `flush()` so a fast typist gets a match for the current text even when the frame job has yet to run. The first result starts selected. For arrow navigation, call `move(-1)` or `move(1)` and bind a highlight to `selected`. Moving past the end wraps around.

The button passes the record the player actually clicked. Set the destination before navigating because the page may mount synchronously. A failed navigation clears the marker and displays the reason. On departure, `clear()` cancels a pending query and resets input and results. The explicit empty-string check matters because Lua treats empty text as true.

## Mark the destination

Import the router hook and the store next to the existing imports.

**`src/modules/greeting/widgets/GreetingSettings.tsx`**

```diff
+import { onDeactivated } from "@kumi/router";
 import { computed } from "@kumi/state";
```

**`src/modules/greeting/widgets/GreetingSettings.tsx`**

```diff
+import { useFinder } from "../model/finder.store";
 import { usePanelMotion } from "../ui/animation";
```

Replace the original percentage binding. The slider and its percentage stay connected while the marker is visible.

**`src/modules/greeting/widgets/GreetingSettings.tsx`**

```diff
-    const percent = computed(() => "Opacity · " + level.value + "%");
+    const finder = useFinder();
+    onDeactivated(() => {
+        finder.field = "";
+    });
+    function mark(field: keyof Settings, label: string) {
+        return finder.field === field ? "> " + label : label;
+    }
+    const tone = computed(() => mark("style", "Greeting"));
+    const panel = computed(() => mark("showHud", "Show panel"));
+    const percent = computed(() => mark("opacity", "Opacity · " + level.value + "%"));
```

Bind the two remaining labels. The controls keep their original names and form bindings.

**`src/modules/greeting/widgets/GreetingSettings.tsx`**

```diff
-                            <span className={styles.label} value="Greeting" />
+                            <span className={styles.label} value={tone} />
```

**`src/modules/greeting/widgets/GreetingSettings.tsx`**

```diff
-                            <span className={styles.label} value="Show panel" />
+                            <span className={styles.label} value={panel} />
```

## Register the page

**`src/modules/greeting/greeting.module.ts`**

```diff
+import { FindSetting } from "./widgets/FindSetting";
 import { GreetingHud } from "./widgets/GreetingHud";
```

**`src/modules/greeting/greeting.module.ts`**

```diff
     views: [GreetingHud],
+    pages: [{ path: "/find", title: "Find", component: FindSetting, order: 15 }],
```

Run `npm run check` and rebuild. Use the default 460 px window for the five tabs. A narrower shell needs a separate layout for navigation.

| Action | Expected result |
| --- | --- |
| Type `alpha` and press Enter immediately | Settings opens at the grid with `> Opacity` beside the slider. |
| Open Home, then Settings | The marker has cleared. |
| Return to Find and type `unmatched` | Find starts empty, then shows **No matches**. |
| Type `/settings visibilty` and click **Show panel** | A spelling correction finds the switch. Its value stays unchanged. |

## Dynamic data

Build a new index when indexed fields, row identities, ordering, membership or locale change. For temporary availability, pass a predicate to `index.query(text, accept)` inside a query function supplied to `useSearch`. Call `refresh()` when external data changes. Validate the destination again before navigating to a plugin page.

`query` returns an independent result array. Use it for reactive snapshots. For synchronous consumers, `queryInto(text, output, accept)` clears and reuses a separate dense buffer. Consume those results before querying again. Keep predicates pure and synchronous.

## Ranking and cost

- `fields[0]` names the title. All specified string fields contribute to matches. Missing and non-string values are skipped. The default limit is eight. Empty or punctuation-only ASCII queries produce no matches.
- `normalizeSearchText` splits ASCII punctuation and camel-case boundaries and folds ASCII and Russian and Ukrainian letters. Tokens preserve other Unicode characters. Transliteration and stemming are outside the index. Supply aliases as another field.
- Every term must occur somewhere in the record. An exact title ranks highest, then title prefixes and phrases, then contextual matches. Equal scores retain input order. Filtering happens before truncation.
- Exact matching scans prepared strings and maintains a bounded set of the best results. With `fuzzy: true`, an empty result triggers a second chance. Unique words share trigram postings. Each eligible query token (at least four distinct padded trigrams, up to 64) picks one best candidate by Dice overlap with at least two shared grams. Corrected terms run through the same ranking once. Short tokens and ambiguous misspellings can yield no match.
- Scratch scores and votes belong to the index. Tokenization and result snapshots still allocate. The search controller already schedules a single [frame job](runtime-performance.md#frame-jobs) for a burst of input.

Use an exact lookup for navigation by a complete ID. Fuzzy suggestions are for human selection. Always verify that a route or action is still available before opening it.
