# Kumi by example

Build the [Quick Bar starter](../templates/addon/README.md) first. It puts startup in `src/app`, reusable controls in `src/shared/ui`, and the feature under `src/modules/quick-bar`. The feature separates its model, native API adapters, services, and widgets. The tutorial traces these slices from the entry point to a protected action slot.

## Create a reactive UI component

Put these styles in `src/shared/ui/Counter.module.scss`. `npm run check` and `npm run build` emit typed style modules from files ending in `.module.scss`.

```scss
.counter {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 220px;
  padding: 8px;
  background-color: #182232;
}

.label {
  color: #e5ecf7;
  font-size: 13px;
}

.add { width: 96px; }
```

Create `src/shared/ui/Counter.tsx` next to it and import the compiled style by its path under `src`.

```tsx
import { computed, ref } from "@kumi/state"
import styles from "@kumi/styles/shared/ui/Counter"
import { Button } from "./Button"
import controls from "@kumi/styles/shared/ui/Controls"

export function Counter() {
  const count = ref(0)
  const label = computed(() => "Count " + String(count.value))

  return (
    <div className={styles.counter}>
      <span className={styles.label} value={label} />
      <Button className={[controls.control, styles.add]} label="Add" onClick={() => { count.value += 1 }} />
    </div>
  )
}
```

Render `<Counter />` in a mounted editor view. Kumi observes the label's dependency and updates it when the count changes. The starter uses automatic JSX. For reactive collections, put a [stable key on each row](components.md#lists).

## Create a service and resolve its module

Share values between pages through a service. Add `src/modules/counter/services/counter.service.ts` with the state and action.

```ts
import { Injectable } from "@kumi/core"
import { ref } from "@kumi/state"

@Injectable()
export class CounterService {
  readonly count = ref(0)

  increment() {
    this.count.value += 1
  }
}
```

Expose the service from `src/modules/counter/counter.module.ts`.

```ts
import { Module, ModuleType } from "@kumi/core"
import { CounterService } from "./services/counter.service"

const metadata = {
  id: "example/counter",
  providers: [CounterService],
  exports: { counter: CounterService },
} as const

@Module(metadata)
export class CounterModule extends ModuleType<typeof metadata> {}
```

Add `CounterModule` to the root module's `imports`. A view can receive the service through its feature controller and pass its ref and action to a shared control. A host that needs to read the public service directly can call `modules.resolve(CounterModule)` on its module container and check the returned `Result`. See [constructor injection and lifecycle](modules.md#constructor-injection-and-event-handlers).

Add an SDK package to `compilerOptions.paths` if the starter has no alias for it. For instance, map `@kumi/translate` to `./node_modules/@overmvp/kumi/translate/index.ts`.

## Follow a task

| To do this | Read or open this |
| --- | --- |
| Style and mount a native view | [Native SCSS](css-v1.md) · [State styles](style-states.md) · [Components and keyed lists](components.md) |
| Hold local or shared state and save it in WoW | [State and SavedVariables](state.md) · [Demo setup store](../templates/addon/src/modules/quick-bar/model/quick-bar.store.ts) |
| Edit form values or apply changes on Save | [Validation](components.md#form-state-and-validation) · [Form value boundaries](form-values.md) · [Demo appearance page](../templates/addon/src/modules/quick-bar/widgets/appearance/AppearancePage.tsx) |
| Switch between pages and share a layout | [Routing](routing.md) · [Demo router](../templates/addon/src/modules/quick-bar/services/mount-quick-bar-editor.tsx) |
| Show textures, tooltips, and feedback | [Images](assets.md) · [Element events](element-events.md) · [Animation](animation.md) |
| Work with native frames and protection | [Protected layout](protected-layout.md) · [Secure buttons](secure-builders.md) · [Demo HUD](../templates/addon/src/modules/quick-bar/api/hud.ts) |
| Read native handles safely | [Element refs and traversal](element-nodes.md) |
| Subscribe to game events or observe existing scripts | [Module event handlers](modules.md#constructor-injection-and-event-handlers) · [Native hooks](native-hooks.md) |
| Translate labels and format game values | [Translation](api.md#translation) · [Formatting](api.md#text-numbers-and-formatting) |
| Split the addon into bundles | [Compiler](compiler.md) · [Bundle placement and load order](shared-lua-runtime.md) |
