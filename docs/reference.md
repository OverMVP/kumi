# SDK reference

Use the module table to choose an import. In a [configured SDK checkout](../CONTRIBUTING.md#set-up), run `npm run docs:api` and open `build/reference/index.html` to look up a symbol, its parameters and its source. The same command writes `build/reference/api.json` for documentation tools. Both files work offline.

## SDK modules

| Import | Task | Inputs and result | Combat considerations | Example |
| --- | --- | --- | --- | --- |
| `@kumi/core` | Schedule work shared by a view | Give `useFrameJob` a callback and label. Call `schedule()` for each change. Pending requests share a run. | A frame budget limits the work started. A job can still run in combat and must respect protected operations. | [Backpack refresh](../examples/backpack.ts) |
| `@kumi/state` | Share a setting across views | Pass a stable ID, setup function and optional persistence policy to `defineStore`. Read a ref through `.value`. | Store readable settings. Keep secret health and power values on supported native bindings. | [Counter store](../examples/counter.store.ts) |
| `@kumi/form` | Edit settings before saving | Supply defaults and a validator to `useForm`. Bind the registered field and submit through a save callback. | Saving a draft and applying a protected layout are separate operations. Defer the latter during lockdown. | [Counter settings](forms.md) |
| `@kumi/validate` | Check imported or saved data | Build a schema once. Branch on `safeParse(input).success` to get data or field issues. | Comparisons require readable input. Validation cannot reveal a secret value. | [Opacity field](../examples/opacity.ts) |
| `@kumi/translate` | Format localized text | Install a key resolver with `configureTranslation`. Call the function returned by `useT()` with a key and optional values. | Translate ordinary labels. Leave protected combat data out of string formatting. | [Opacity label](../examples/opacity.ts) |
| `@kumi/utils` | Format a counter or duration | Pass a number and noun forms to `formatCount` or elapsed seconds to `formatClock`. Both return text. | Use readable values. Leave secret values on supported native bindings. | [Count forms](reference.md#format-a-count) |
| `@kumi/router` | Manage a cached page | Register a callback with `onDeactivated` in page setup to reset transient state when leaving. | Navigating away does not end lockdown. Avoid changing protected frames in page cleanup. | [Clear a search](search.md#search-box-behavior) |
| `@kumi/search` | Find a page or a field | Give `createSearchIndex` stable records and use `useSearch` to query them. Keep route and field IDs on the match. | Index readable metadata once. Keep expensive rebuilds outside combat event handlers. | [Settings search](search.md) |
| `@kumi/animation` | Animate a panel | Pass a duration in seconds and a starting opacity to `presets.fadeIn`. Bind the resulting plan with `useAnimation` from `@kumi/wow`. | Animate a decorative region independently of secure hit targets. | [Panel motion](../examples/animation.ts) |
| `@kumi/devtools` | Diagnose a slow frame | Use a development trace to inspect frame durations, event counts and module work. Compare samples from the same encounter. | Distinguish loading screens from combat spikes. Avoid collecting restricted payloads. | [Session trace](devtools.md) |
| `kumi/ui` | Bind health to a unit | Pass a unit token to `useUnit`. Give the model to `UnitHealth` and style the native bar through a CSS module. | Let the binding forward restricted values. A roster slot may change occupants mid-fight. | [Party frames](course.md#6-party-frames) |
| `@kumi/wow` | Attach a view to a nameplate | Resolve the host with `nameplateHost`, attach with `useAttachedView` and detach when the plate disappears. | A host can disappear or be recycled. Leave protected Blizzard controls in place. | [Target nameplate](course.md#4-a-target-nameplate) |

The starter also resolves `@kumi/ui` to `kumi/ui`. Use `kumi/ui` for new imports. The compiler provides project-specific paths such as `@kumi/routes` and `@kumi/styles/...` during the addon build. See [file-based routes](windows-and-pages.md) and [CSS modules](styling.md).

## Validate and translate a setting

[The opacity example](../examples/opacity.ts) accepts a number from 0 through 100. A missing field or a string from an old profile produces an error label. Zero is a valid setting. The schema and the translator are shared across calls.

Install the resolver once in your addon entry, before opening the settings window.

`src/app/main.ts`

```ts
import { configureTranslation } from "@kumi/translate";

configureTranslation(key => {
    if (key === "Opacity") return "Непрозрачность";
    if (key === "Invalid opacity") return "Некорректная прозрачность";
    return key;
});
```

A function obtained from `useT()` before installation uses the new resolver on its next call. Installing a resolver does not refresh strings that have already been rendered. For a live language switch, read the locale from a ref inside the reactive label. Calling `configureTranslation()` restores the default behavior of returning each key unchanged.

## Format a count

Use `formatCount` from `@kumi/utils` for a standalone integer and noun. Pass a regular English singular to append `s` for plural counts. Supply two forms for an explicit singular and plural, or three forms for the Russian integer rule. The addon chooses the words and active language. Keep the forms outside the render callback.

```ts
import { formatCount, type CountForms } from "@kumi/utils";

const entries: CountForms = ["entry", "entries"];
const lots: CountForms = ["лот", "лота", "лотов"];

formatCount(2, "item");        // "2 items"
formatCount(21, entries);      // "21 entries"
formatCount(112, lots);        // "112 лотов"
formatCount(1023, lots, " ");  // "1 023 лота"
```

The sign is preserved and the absolute count selects the form. The last argument uses the same grouping separator as `formatInteger`. Translate a whole phrase when its grammar changes the case or placement of the noun.

## Read the catalog

Search by name or import path. Each declaration has one card. A re-export opens that card and keeps the alternative import visible. The source link points to the declaration file and the line number identifies the definition in the current checkout.

- **Example import** means a named import occurs in a TypeScript file under `examples/`. This includes type-only imports.
- **Lua scenario** links to a specific behavior and its assertion in the compiled Lua suite or the starter harness. A scenario covers the stated behavior only. It can exercise code from a guide without a standalone file in `examples/`.
- **Declaration only** means neither of those references is recorded. Other tests may still cover the symbol.

Run `npm run check` to compare the catalog and public contract, then [run the tests](../CONTRIBUTING.md) to verify behavior. Generating the catalog does not execute Lua. Client-specific checks, including combat lockdown, still require WoW.
