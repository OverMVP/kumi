# Kumi

Build World of Warcraft Retail addons with TypeScript and TSX. Kumi compiles to Lua 5.1 and includes a native UI renderer, reactive state, forms, validation, routing, and animations.

```sh
npx @overmvp/kumi init MyAddon
cd MyAddon
npm install
npm run check
npm run build
```

`npm install` installs the starter's pinned SDK version. `npm run build` uses Kumi's compiler and writes Lua and a TOC to `build/addons/MyAddon/`. The starter includes ESLint and a reactive counter. Building requires Node.js 24 or newer, Rust with Cargo, and `KUMI_WOW_DOCS` pointing to an exported set of Blizzard UI documentation for your Retail client.

[npm package](https://www.npmjs.com/package/@overmvp/kumi) · [Install and build](docs/getting-started.md) · [Kumi by example](docs/examples.md) · [Compiler](docs/compiler.md) · [MIT license](LICENSE)

[Working from a source checkout](docs/source-checkout.md)

## Styled native UI

Author layout in CSS and bind a compiled class in TSX.

```css
.panel { display: flex; padding: 8px; width: 220px; }
```

```tsx
<div className={styles.panel}><span>Raid checklist</span></div>
```

[Build the stylesheet and mount the component](docs/examples.md#build-a-styled-reactive-component).
