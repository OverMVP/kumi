# Kumi

Build World of Warcraft Retail addons with TypeScript and TSX. Kumi compiles to Lua 5.1 and includes a native UI renderer, reactive state, forms, validation, routing, and animations.

```sh
npx @overmvp/kumi init MyAddon
cd MyAddon
npm install
npm run check
npm run build
```

The starter is Kumi Demo, a six-slot action bar with an editor, saved settings, SCSS, and ESLint. Building requires Node.js 24 or newer, Rust with Cargo, and `KUMI_WOW_DOCS` pointing to an exported set of Blizzard UI documentation for your Retail client.

[Source and documentation](https://github.com/OverMVP/kumi) · [MIT license](https://opensource.org/license/mit)
