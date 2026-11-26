
# Kumi

Build World of Warcraft Retail addons with TypeScript, TSX, and SCSS. Kumi compiles to Lua 5.1 and includes native UI, reactive state, forms, routing, and animations.

```sh
npx @overmvp/kumi init MyAddon
cd MyAddon
npm install
npm run check
npm run build
```

The starter creates Kumi Demo, a configurable bar for items, toys, and spells. Building requires Node.js 24 or newer, Rust with Cargo, and `KUMI_WOW_DOCS` pointing to a complete Blizzard UI documentation export for the targeted Retail client.

[Getting started](https://github.com/OverMVP/kumi/blob/main/docs/getting-started.md) · [Examples and guides](https://github.com/OverMVP/kumi/blob/main/docs/examples.md) · [npm package](https://www.npmjs.com/package/@overmvp/kumi)
