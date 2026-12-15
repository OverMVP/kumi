# Kumi

[![npm](https://img.shields.io/npm/v/@overmvp/kumi?color=2f6fdd&label=npm)](https://www.npmjs.com/package/@overmvp/kumi)
[![license](https://img.shields.io/npm/l/@overmvp/kumi?color=2f6fdd)](LICENSE)
[![node](https://img.shields.io/node/v/@overmvp/kumi?color=2f6fdd)](https://nodejs.org)
![Lua 5.1](https://img.shields.io/badge/output-Lua%205.1-2f6fdd)

**Write World of Warcraft addons in TypeScript and TSX, the way you would write a web app with Vue or React.**

Kumi compiles your code to plain Lua 5.1 that the game runs. There is no interpreter and no JavaScript engine inside the client: components, stores and bindings become Lua functions and native frames.

## Design principles

1. At runtime, developers should pay only for the behavior their interface needs. Abstractions the compiler can resolve should disappear from the build.
2. Compute values shared by multiple instances once within their common lifetime.
3. **Compile static interface structure once. When creating an instance, perform only the work that depends on that instance.**

Share plans and immutable data. Each mounted instance owns its native regions, subscriptions, refs and cleanup. See [the compiler rules](docs/rules.md#static-structure-and-ownership).

```tsx
export const useCounter = defineStore("counter", () => {
    const clicks = ref(0);
    function click() { clicks.value += 1; }
    return { clicks: readonly(clicks), click };
}, { persist: { pick: ["clicks"] } });

export function CounterButton() {
    const counter = useCounter();
    const { clicks } = storeToRefs(counter);
    return <Button label={computed(() => "Clicked " + String(clicks.value) + " times")} onClick={counter.click} />;
}
```

## What you get

| | |
| --- | --- |
| **Components in TSX** | A component sets up once. After that, only the native properties whose data changed are updated. |
| **Stores** | State, derived values and actions, saved to SavedVariables with one option. |
| **Modules and services** | Dependency injection, feature manifests and lazy parts keep a large addon organized. |
| **Windows and pages** | A routed settings window built from files in `src/app/routes`. |
| **Plugins** | Optional parts that players turn on or off in the AddOns list. |
| **Styles, forms, animation** | CSS modules with design tokens, form state, and native animation groups. |
| **A typed WoW API** | Generated declarations, secret-value handling, secure buttons, Blizzard frame takeovers and combat-safe changes to borrowed frames. |
| **Rules you can rely on** | ESLint, `kumi check` and the compiler tell you when code is in the wrong place. |

## Built for the game client

An addon shares the game's Lua state, frame time and garbage collector with everything else on screen. Kumi is designed around that:

- **Reuse on frequent updates.** Stable event subscriptions reuse their listener snapshots. Numeric status bar bindings and repeated frame jobs can update without new Lua tables.
- **One reactive flush per frame.** Updates run together after the frame's events and before it is drawn, including updates that cause other updates, within a time budget of 4 ms (2 ms in combat).
- **Fine-grained bindings.** A health change rewrites one status bar value, not a component.
- **Lua that reads like Lua.** Optional chaining, nullish fallbacks and object spreads compile to plain expressions instead of closures where the semantics allow.
- **Measurable.** A benchmark fixture and in-game mount profiling hooks show what a change costs.

On a reference HUD of 150 action buttons, mounting retains about 1.2 MB, and updating every icon takes one frame and no garbage.

## Updating a busy interface

Bag events often arrive in bursts. Create a [frame job](docs/runtime-performance.md#frame-jobs) once for an open view and schedule it when bag 0 changes. The reader checks live slots, shares unchanged entries and returns the previous snapshot when the entire bag matches.

```ts
import { createFrameJob, type RuntimeScope } from "@kumi/core";
import { readBagContainerDelta, type BagContainer } from "@kumi/wow";

export function watchBackpack(scope: RuntimeScope, paint: (this: void, bag?: BagContainer) => void) {
    let previous: BagContainer | undefined;
    return createFrameJob(scope, () => {
        const next = readBagContainerDelta(0, previous);
        if (!next.ok) return next;
        if (next.value === previous) return;
        previous = next.value;
        paint(previous);
    }, { label: "Refresh backpack" });
}
```

Check the result of `watchBackpack(scope, paint)`. On success, call `result.value.schedule()` once to load the backpack and again on each relevant event. Disposing the scope releases queued work. The [complete example](examples/backpack.ts) keeps the previous snapshot local to this view.

For an offline archive, declare `MyAddonDB` in the TOC, then write one character after login. The [archive example](examples/archive.ts) keeps sparse numeric slot keys intact.

```ts
import { savedVariablesStorage } from "@kumi/wow";

type Archive = { slots: Record<number, boolean> };
const bags = savedVariablesStorage({
    global: "MyAddonDB",
    key: "bags",
    defaults: { selected: "", records: {} as Record<string, Archive> },
});

export function saveCharacter(guid: string, archive: Archive) {
    return bags.writeEntry("records", guid, archive);
}
```

Use `bags.writeFields({ selected: guid })` to change only the selection. Check each returned `Result` before updating the UI. See [incremental saves](docs/stores.md#incremental-saves) for ownership and rollback.

Use [`@hot` and `@noalloc`](docs/rules.md#lua-allocation-diagnostics) on functions whose local allocations matter. See [runtime performance](docs/runtime-performance.md) for native hooks, cast clocks, skin updates and the Lua regression suite.

The [starter ESLint rules](templates/addon/config/eslint/README.md) also flag repeated copies in frequent event handlers and reactive callbacks without annotations. Run `node scripts/check-hot-path-work.mjs` in a newly generated addon to exercise those checks. Run `npm run test:performance` in the SDK checkout to verify the examples, emitted Lua and allocation budgets.

## How it works

```text
TypeScript / TSX ──► frontend (TypeScript API) ──► records ──► kumi-pack (Rust) ──► Lua 5.1 bundles
                     types, rules, JSX lists,                   Lua shape, upvalue
                     getters, decorators                        limits, runtime
```

The frontend checks types and Kumi's rules and lowers JSX and decorators. The Rust backend writes the Lua and links shared modules into `KumiShared.lua`. See [the compiler notes](docs/compiler.md).

## Start a project

You need Node.js 24 or newer and Rust with Cargo. Kumi reads Blizzard's UI documentation export to know the WoW API: point `KUMI_WOW_DOCS` at it.

```powershell
npx --yes @overmvp/kumi init MyAddon
cd MyAddon
npm install
npm run check
npm run build -- --target forever
npm run link -- "D:/Games/World of Warcraft/_forever_/Interface/AddOns"
```

Log in and type `/myaddon` to open the addon's window. After a code change, run `npm run build` again and `/reload` in the game.

## Documentation

Start with the [1.0 guide and migration checklist](docs/sdk-1.md). The [combat UI example](examples/CombatParts.tsx) combines a health bar, an aura list, an action slot and a setting through public imports.

**Basics**

1. [Getting started](docs/getting-started.md): create, build and run an addon.
2. [Project structure](docs/project-structure.md): where each kind of code goes.
3. [Modules and services](docs/modules-and-services.md)
4. [Stores](docs/stores.md): state, saving, sharing between modules.

**Building UI**

5. [Components](docs/components.md)
6. [Reactivity and hooks](docs/reactivity-and-hooks.md)
7. [Styling](docs/styling.md)
8. [Forms](docs/forms.md)
9. [Animation](docs/animation.md)
10. [Windows and pages](docs/windows-and-pages.md) and [headless search](docs/search.md)

**The game**

11. [Plugins](docs/plugins.md)
12. [The WoW API](docs/wow-api.md): calling the game, secret values, secure buttons.

**Reference**

13. [Configuration and CLI](docs/configuration.md)
14. [Rules](docs/rules.md): what ESLint and the compiler enforce, and why.
15. [Advanced](docs/advanced.md): low-level views, secure builders, native hooks, scheduling and memory diagnostics.
16. [Development tools](docs/devtools.md): the frame, job and event recorder for a development build.

Working on Kumi itself? See [Contributing](CONTRIBUTING.md), [the compiler notes](docs/compiler.md) and [the reactivity and compiler audit](docs/reactivity-compiler-audit.md).

## License

MIT
