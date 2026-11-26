# Kumi

Build World of Warcraft Retail addons with TypeScript, TSX, and SCSS. Use decorators for modules and services. Kumi compiles to Lua 5.1 and includes native UI, reactive state, forms, routing, and animations.

Follow the [Quick Bar tutorial](templates/addon/README.md) to create the demo, load it in WoW, and work through its components, SCSS, textures, store, forms, and router. The tutorial uses the starter from Kumi 0.2.0 and includes local archive commands for releases that are still ahead of npm.

With a release containing the Quick Bar starter available on npm, run the following from the directory where you want to create your addon.

```sh
npx @overmvp/kumi init MyAddon
cd MyAddon
npm install
npm run check
npm run build
```

The starter creates Kumi Demo, a configurable bar for items, toys, and spells. Building requires Node.js 24 or newer, Rust with Cargo, and `KUMI_WOW_DOCS` pointing to a complete Blizzard UI documentation export for the targeted Retail client.

[npm package](https://www.npmjs.com/package/@overmvp/kumi) · [Install and build](docs/getting-started.md) · [Kumi by example](docs/examples.md) · [Compiler](docs/compiler.md) · [MIT license](LICENSE)

[Working from a source checkout](docs/source-checkout.md)

## Styled native UI

Author layout in SCSS and bind a compiled class in TSX.

```scss
.panel { display: flex; padding: 8px; width: 220px; }
```

```tsx
<div className={styles.panel}><span>Raid checklist</span></div>
```

[Build the stylesheet and mount the component](docs/examples.md#create-a-reactive-ui-component).
