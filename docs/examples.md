# Kumi by example

Start with the [npm addon template](getting-started.md). The examples below show how to grow a single-screen addon into a small feature with styled UI, a service, shared state, and pages.

The starter config resolves core, state, and WoW imports. When adding another SDK entry point, add it to `compilerOptions.paths` in `tsconfig.json`. For example, map `@kumi/form` to `./node_modules/@overmvp/kumi/form/index.ts` and `@kumi/router` to `./node_modules/@overmvp/kumi/router/index.ts`.

## Organize a feature

```text
src/
  app/
    main.tsx                    # Create the runtime, resolve modules, mount the addon
  features/
    checklist/
      checklist.module.ts       # Declare providers and exports
      checklist.service.ts      # Actions and access to the feature state
      checklist.store.ts        # Defaults and persistence
      ui/
        ChecklistPanel.tsx      # Native TSX and bindings
        panel.css               # Authored styles
  routes/
    layout.tsx                  # Shared navigation and shell
    page.tsx                    # Checklist
    settings/
      page.tsx                  # Settings form
```

The feature owns its model, service and views. The app supplies WoW-specific inputs such as persistence. Routes receive resolved services and own the lifetimes of their mounted pages.

## Build a styled reactive component

Author layout and paint in CSS. The component below keeps its toggle local and gives the button a computed label.

```css
/* panel.css */
.panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 220px;
  padding: 8px;
  background-color: #182232;
}

.caption {
  font-size: 14px;
  color: #e5ecf7;
}
```

For this example, add `postcss` with `npm install -D postcss`. Save this small stylesheet generator at `scripts/styles.mjs`, run `node scripts/styles.mjs` before `npm run check` and `npm run build`, and regenerate when the CSS changes.

```js
import { readFileSync, writeFileSync } from "node:fs"
import postcss from "postcss"
import { compileCssDeclarations } from "@overmvp/kumi/builder/css-v1.mjs"

const dir = new URL("../src/features/checklist/ui/", import.meta.url)
const input = new URL("panel.css", dir)
const classes = {}
postcss.parse(readFileSync(input, "utf8")).walkRules(rule => {
    const name = rule.selector.slice(1)
    if (!/^\.[a-z][a-z0-9-]*$/i.test(rule.selector)) throw rule.error("Expected one local class")
    const declarations = rule.nodes.filter(node => node.type === "decl")
    classes[name] = { className: name, ...compileCssDeclarations(declarations) }
})
writeFileSync(new URL("panel.styles.ts", dir),
    'import type { StyleClass } from "@kumi/core"\n' +
    'export default ' + JSON.stringify(classes, null, 2) +
    ' satisfies Record<string, StyleClass>\n')
```

For SCSS, install `sass` as a dev dependency and pass its compiled CSS to `postcss.parse`. The Lua build still imports the generated TypeScript class table.

Apply the generated classes in TSX. Mount the component with `mountNative(parent, runtime, () => <ChecklistPanel />, { cssFlow: true })` from the addon's entry.

```tsx
import { createElement } from "@kumi/core"
import { computed, ref } from "@kumi/state"
import styles from "./panel.styles"

export function ChecklistPanel() {
    const done = ref(false)
    const caption = computed(() => done.value ? "Ready" : "Mark ready")

    return (
        <div className={styles.panel}>
            <span className={styles.caption}>Raid checklist</span>
            <button height={24} value={caption}
                onClick={() => { done.value = !done.value }} />
        </div>
    )
}
```

Kumi updates the bound label on the mounted button. Use `anchor` when you need WoW's explicit region attachment. For example, `anchor={{ point: "TOPRIGHT", x: -8, y: -8 }}` places a close button relative to its parent, outside CSS flow. See [native layout and SCSS](css-v1.md) and [reactive JSX](reactive-jsx.md).

## Create a service and initialize its module

Move state out of the component when more than one page needs it. Here the module owns the service, and each view can bind its `done` ref without rerunning the whole page.

```ts
// checklist.service.ts
import { ref } from "@kumi/state"

export class ChecklistService {
    readonly done = ref(false)

    toggle() {
        this.done.value = !this.done.value
    }
}
```

```ts
// checklist.module.ts
import { defineModule } from "@kumi/core"
import { ChecklistService } from "./checklist.service"

export const ChecklistModule = defineModule({
    id: "example/checklist",
    imports: [],
    providers: [ChecklistService],
    exports: { checklist: ChecklistService },
})
```

```ts
// In src/app/main.tsx, before mounting the UI
import { createModuleContainer } from "@kumi/core"
import { protect } from "@kumi/wow"
import { ChecklistModule } from "../features/checklist/checklist.module"

const modules = createModuleContainer(protect)
const feature = modules.resolve(ChecklistModule)
if (feature.ok) {
    const { checklist } = feature.value
    // Pass checklist.done to the mounted view and call checklist.toggle() from a button.
}
```

Use a class when the service owns actions or lifecycle. A provider can also use a factory or accept a host input. See [module providers, injection and lifecycle](modules.md) and the [native addon entry pattern](../examples/addon-entry.ts).

## Keep editing, navigation and feedback separate

- **Store and persistence.** Use `createStateStore(defaults, storage)` for shared values, bind `store.field("showHints")` to the view, and commit changes with `store.set` or `store.patch`. [Save flat fields with WoW SavedVariables](state.md).
- **Form and validation.** Use `useForm` for the editable draft, `form.register` to bind a control, and `form.submit(save)` to validate before saving. Use a typed validator or a schema from `@kumi/validate`. [Runnable form component](../examples/AliasForm.tsx) · [Form and store values](form-values.md).
- **Routing.** Add `page.tsx` for each screen and a `layout.tsx` for shared navigation. Generate the route registry with `npm exec -- kumi pack routes --routes-dir src/routes`. Pass resolved services through the route context. [Page, layout and typed navigation examples](routing.md).
- **Animation and motion.** Use `useAnimation(presets.popIn())` on a completion badge and play it when the last item is checked. Use a scoped `Transition` for page enter and exit. [Animation presets, native refs and reduced motion](animation.md) · [Animated route layout](routing.md#page-and-layout).
- **Localization.** Configure one resolver with `configureTranslation` and call `useT()` in views or use the route context's `t` function. Keep message catalogs in the addon. [Translated route example](routing.md#page-and-layout) · [Translation API](../translate/index.ts).

## More native recipes

| Task | Example |
| --- | --- |
| Display and recycle lists, bind text, sliders, checkboxes and other native controls | [Keyed list](../examples/KeyedList.tsx) · [Intrinsic controls](../examples/IntrinsicControls.tsx) · [Reactive text](text-children.md) |
| Use CSS tokens, paint states and media queries | [Native CSS](css-v1.md) · [State styles](style-states.md) |
| Subscribe to game events or observe existing scripts without replacing them | [Module event handlers](modules.md#constructor-injection-and-event-handlers) · [Scoped native hooks](native-hooks.md) |
| Position overlays or update a frame protected by combat rules | [Layers](layering.md) · [Protected layout](protected-layout.md) · [Closing windows with Escape](special-window.md) |
| Read native handles safely | [Element refs and traversal](element-nodes.md) · [Native element events](element-events.md) |
| Use a texture, atlas or packaged asset | [Asset pipeline](assets.md) · [Display controls](../examples/DisplayControls.tsx) |
| Work with Lua multi-return, stateful iterators and host calls | [Compiler and Lua ABI](compiler.md) · [Protection and native APIs](api.md) |
