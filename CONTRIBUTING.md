# Contributing to Kumi

## Set up

```powershell
git clone git@github.com:OverMVP/kumi.git
cd kumi
npm ci
$env:KUMI_WOW_DOCS = "D:/WoW/BlizzardInterfaceCode"   # the WoW API export
```

You need Node.js 24, Rust with Cargo, and Lua 5.1 for the tests: `lua5.1`, `luajit`, or Python with `lupa` (set `KUMI_PYLIBS` to its folder).

## Check a change

```powershell
npm run check                                   # TypeScript
npm run test:unit                               # builder and build-script tests
npm run test:lua -- --require-lua               # Lua 5.1 fixtures through the native compiler
cargo fmt --manifest-path builder/Cargo.toml -- --check
cargo clippy --manifest-path builder/Cargo.toml
```

For changes to the starter, the CLI or the compiler, also try a fresh project. The fastest way links the SDK checkout:

```powershell
node scripts/kumi-cli.mjs init ../KumiStand
cd ../KumiStand
npm pkg set devDependencies.@overmvp/kumi=file:../kumi
npm install
npm run check
npm run build -- --target forever
```

## Code rules

- Keep portable code (JSX, reactivity, layout, DI, stores) in `src/`, `state/`, `form/`, `router/` and `animation/`. WoW calls, secret values and protected writes belong in `wow/`.
- The compiler accepts a subset of TypeScript. Write SDK code the same way addon code is written: see [Rules](docs/rules.md).
- Public APIs get a short documentation comment and an entry in the guides.

## Commits

Use `type(scope): imperative summary`, for example `feat(wow): add useCombat`. Types: `feat`, `fix`, `docs`, `refactor`, `test`, `build`, `chore`. Explain in the body why the change is needed when the subject is not enough.

## Branches and releases

`develop` is the integration branch. Start feature, fix and chore branches from it and merge them back with `--no-ff`.

To release a version:

1. Create `release/<version>` from `develop`.
2. Set the version in `package.json`, update `CHANGELOG.md`, run every check and build a fresh project from `npm pack`.
3. Merge the release branch into `main`, tag the merge `v<version>` and publish with `npm publish`.
4. Merge `main` back into `develop`.

## Updating the WoW API

Keep the previous declarations, run `kumi-pack wow-api --diff` against the new export, review removed and changed signatures, and record the client build in the commit body.
