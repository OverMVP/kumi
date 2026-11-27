# Reactivity and hooks

## Refs and computed values

```ts
import { computed, ref, watch } from "@kumi/state";

const count = ref(0);                         // a value that can change
const label = computed(() => count.value + " items");   // follows count
count.value = 5;                              // label updates
```

- `ref(value)` holds a value. Read and write it through `.value`.
- `computed(() => ...)` recalculates when a ref it read changes. Its `.value` is a `Result`: check `.ok` before using `.value.value`, or pass the computed value straight to JSX, which handles it.
- `watch(() => source, next => { ... })` runs code after the source changes.
- `watchEffect(() => { ... })` reruns code whenever a ref it reads changes.

Kumi runs watchers on the next frame, together, so several changes in a row cause one update.

## Hooks

Call hooks during the setup of a component or a store. They stop when the component unmounts or the store closes.

| Hook | What it does |
| --- | --- |
| `useEvent(event, handler)` | Runs `handler` for a WoW event. |
| `useNow(seconds)` | A ref with the game time, updated every `seconds`. |
| `useCombat()` | A ref that is `true` during combat. |
| `useSlashCommand(["/myaddon"], handler)` | Registers a slash command. |
| `onCleanup(fn)` | Runs `fn` when the component or store goes away. |
| `useWindow()` | Opens, closes and navigates the addon window. |
| `usePlugins()` | Lists plugins and turns them on or off. |

```ts
export const useClock = defineStore("clock", () => {
    const now = useNow(1);
    const inCombat = useCombat();
    useEvent("PLAYER_LEVEL_UP", level => { print("Level " + String(level)); });
    return { now, inCombat };
});
```

Page components have two more hooks, `onActivated` and `onDeactivated`. See [Windows and pages](windows-and-pages.md).
