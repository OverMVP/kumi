# __ADDON_NAME__

A minimal World of Warcraft Retail addon written in TypeScript and TSX. Clicking the button increments its count.

Install Node.js 24, Rust with Cargo, and a complete Blizzard documentation export from the target Retail client. Point `KUMI_WOW_DOCS` to that export.

```sh
npm install
npm run check
npm run build
npm run link -- "<path-to-WoW-Retail>/Interface/AddOns"
```

The build produces a native Lua 5.1 addon in `build/addons/__ADDON_NAME__`. The link command expects the AddOns directory to exist.
