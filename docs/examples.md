
# Kumi by example

Build the [default npm starter](getting-started.md) first. It contains one feature module for the bar. The entry starts the addon; the feature owns the service, store, HUD, editor, and styles.

```text
src/
  app/main.tsx           Starts the addon and reports activation errors
  bar/
    bar.module.ts       Resolves the provider with a runtime, events, and scope
    actions.ts          Reads the WoW cursor, item info, and cooldowns
    state.ts            Saves appearance and slot IDs
    editor.tsx          Renders the action and appearance routes
    hud.ts              Owns the secure WoW buttons
    bar.scss            Defines editor classes
scripts/build.mjs       Generates styles, compiles Lua, and copies the TOC
```

## Create a reactive UI component

Add these classes to the starter's `src/bar/bar.scss`. `npm run check` and `npm run build` generate their typed class table.

```scss
$gap: 8px;

.counter {
  display: flex;
  flex-direction: column;
  gap: $gap;
  width: 220px;
  padding: 8px;
  background-color: #182232;
}

.counterLabel {
  color: #e5ecf7;
  font-size: 13px;
}
```

```tsx
// src/bar/Counter.tsx
import { computed, ref } from "@kumi/state"
import styles from "../../build/bar.styles"

export function Counter() {
  const count = ref(0)
  const label = computed(() => "Clicks: " + String(count.value))

  return (
    <div className={styles.counter}>
      <span className={styles.counterLabel} value={label} />
      <button height={24} onClick={() => { count.value += 1 }}>Count</button>
    </div>
  )
}
```

Mount it with `mountNative(parent, runtime, () => <Counter />, { cssFlow: true })`. Kumi tracks the label's dependency and updates it when the count changes. The starter's automatic JSX supplies the factory. For reactive collections use a [stable key on each row](components.md#lists).

## Create a service and resolve its module

Put the service in `src/bar/counter.service.ts` when more than one view needs the same state.

```ts
import { ref } from "@kumi/state"

export class CounterService {
  readonly count = ref(0)

  increment() {
    this.count.value += 1
  }
}
```

Register it from a module and expose just the service views need.

```ts
import { defineModule } from "@kumi/core"
import { CounterService } from "./counter.service"

export const CounterModule = defineModule({
  id: "example/counter",
  providers: [CounterService],
  exports: { counter: CounterService },
})
```

The addon entry can call `startAddon(CounterModule)`. The SDK resolves the root after login, and the successful activation exposes `counter`. A host with an existing [module container](modules.md#module-declarations) can call `modules.resolve(CounterModule)` directly and check the returned `Result`.

To use an SDK package that the starter has not mapped, add it to `compilerOptions.paths`. For example, map `@kumi/translate` to `./node_modules/@overmvp/kumi/translate/index.ts`.

## Follow a task

| To do this | Read or open this |
| --- | --- |
| Style and mount a native view | [Native SCSS](css-v1.md) · [Components and lists](components.md) · [State styles](style-states.md) |
| Hold local or shared state and save it in WoW | [State and SavedVariables](state.md) · [Demo store](../templates/addon/src/bar/state.ts) |
| Edit a form and apply changes on Save | [Validation](components.md#form-state-and-validation) · [Form value boundaries](form-values.md) · [Demo editor](../templates/addon/src/bar/editor.tsx) |
| Switch between pages and share a layout | [Routing](routing.md) · [Demo editor](../templates/addon/src/bar/editor.tsx) |
| Show textures, tooltips, and feedback | [Images](assets.md) · [Native element events](element-events.md) · [Animation](animation.md) |
| Work with native frames and protection | [Protected layout](protected-layout.md) · [Secure buttons](secure-builders.md) · [Demo HUD](../templates/addon/src/bar/hud.ts) |
| Add scoped events and observe native handlers | [Module lifecycle](modules.md#provider-lifetime) · [Native hooks](native-hooks.md) |
| Translate labels and format read-only game values | [Translation](api.md#translation) · [Formatting](api.md#text-numbers-and-formatting) |
| Split the addon into bundles | [Compiler](compiler.md) · [Bundle placement and load order](shared-lua-runtime.md) |
