# Kumi

Kumi lets you write World of Warcraft addons in TypeScript and TSX, the way you would write a web app with Vue or React. Kumi's own compiler turns your code into plain Lua 5.1 that the game runs. There is no runtime interpreter and no JavaScript engine in the game.

You get:

- **Components in TSX** that update themselves when data changes.
- **Stores** for state, with saving to SavedVariables built in.
- **Modules and services** with dependency injection, so a big addon stays organized.
- **A window with pages** from files in `src/app/routes`.
- **Plugins** that players turn on or off in the addon list, and parts that load only when needed.
- **Forms, animations, SCSS styles** and a typed WoW API.
- **Clear rules**: ESLint and the compiler tell you when code is in the wrong place.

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

## Start a project

You need Node.js 24 or newer and Rust with Cargo. Kumi also needs Blizzard's UI documentation export to know the WoW API; point `KUMI_WOW_DOCS` at it.

```powershell
npx --yes @overmvp/kumi init MyAddon
cd MyAddon
npm install
npm run check
npm run build -- --target forever
npm run link -- "D:/Games/World of Warcraft/_forever_/Interface/AddOns"
```

Log in, type `/myaddon`, and the addon's window opens. Change some code, run `npm run build` again and `/reload` in the game.

## Learn Kumi

Read the guides in order the first time:

1. [Getting started](docs/getting-started.md): create, build and run an addon.
2. [Project structure](docs/project-structure.md): where each kind of code goes.
3. [Modules and services](docs/modules-and-services.md)
4. [Stores](docs/stores.md): state, saving, sharing between modules.
5. [Components](docs/components.md)
6. [Reactivity and hooks](docs/reactivity-and-hooks.md)
7. [Styling](docs/styling.md)
8. [Forms](docs/forms.md)
9. [Animation](docs/animation.md)
10. [Windows and pages](docs/windows-and-pages.md)
11. [Plugins](docs/plugins.md)
12. [The WoW API](docs/wow-api.md): calling the game, secret values, secure buttons.
13. [Configuration and CLI](docs/configuration.md)
14. [Rules](docs/rules.md): what ESLint and the compiler enforce, and why.
15. [Advanced](docs/advanced.md): low-level views, secure builders, native hooks.

Working on Kumi itself? See [Contributing](CONTRIBUTING.md) and [the compiler notes](docs/compiler.md).

## License

MIT
