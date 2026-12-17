# Contributing to Kumi

## Set up

Use Node.js 24 or later, Rust with Cargo and a [WoW API export](docs/getting-started.md#what-you-need). Run the following in PowerShell, Bash or Zsh.

```sh
git clone git@github.com:OverMVP/kumi.git
cd kumi
npm ci
```

Set `KUMI_WOW_DOCS` in the same terminal. Replace the sample path with your export.

**Windows PowerShell**

```powershell
$env:KUMI_WOW_DOCS = "D:/WoW/BlizzardInterfaceCode"
```

**macOS or Linux**

```sh
export KUMI_WOW_DOCS="$HOME/WoW/BlizzardInterfaceCode"
```

The first SDK check generates `build/types/wow-api.d.ts` if missing. To refresh it after switching exports, run `node scripts/kumi-cli.mjs pack wow-api`. A changed public contract needs review before updating the [baseline](docs/public-api.json).

The Lua fixtures run with Lua 5.1, LuaJIT or Python with `lupa.lua51`. The starter and course interactions require Lupa. The runners try `python` and `python3`. Set `KUMI_PYLIBS` to the directory containing the package if needed.

## Check a change

```sh
npm run check                                   # types, public API, documentation and links
npm run test:unit                               # builder and build-script tests
npm run test:lua -- --require-lua               # Lua 5.1 fixtures through the native compiler
npm run test:performance                        # allocation budgets, diagnostics, generated Lua and standalone examples
cargo fmt --manifest-path builder/Cargo.toml -- --check
cargo clippy --manifest-path builder/Cargo.toml
```

To run an addon's fixtures, pass its workspace and the test files to the same Lua runner. Converted textures go to `build/native-tests/assets` in the SDK checkout. The runner leaves the installed addon's assets untouched.

```sh
node scripts/lua-tests.mjs --require-lua --workspace ../MyAddon ../MyAddon/tests/hud.ts
```

Run `npm run docs:api` to generate the [SDK reference](docs/reference.md). For course changes, run `npm run course -- all` to build every chapter.

After editing the README walkthrough, run `npm run check:starter -- --readme --target forever` and repeat with `--target retail`. The check installs a local package in a temporary project, applies each step from the Markdown and builds it. With Python and `lupa`, it also loads each build under the WoW mock.

For changes to the starter, the CLI or the compiler, you can also link a fresh project directly to the checkout.

```sh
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

`develop` is the integration branch. Start work branches from it and merge them back locally with `--no-ff` after checks and review. The maintainer pushes `develop` to GitHub.

### Release an SDK version

1. Pull the current `develop` and prepare version and changelog changes on a branch from it. Update `package.json`, `package-lock.json` and `CHANGELOG.md` together. Check the version history on npm before choosing a version.
2. Run the SDK checks, commit the release as `chore(release): <version>`, and merge the preparation branch into local `develop`. Use `npm pack --json` on the integrated release tree and keep the archive and its integrity value. [Check the archive in a fresh Forever project](#check-the-release-archive).
3. The maintainer pushes `develop`. Open the release pull request from `develop` into `main` and merge it through GitHub. Fetch `origin` and fast-forward local `main` to `origin/main`. Confirm the resulting tree matches the tested archive's source, then create and push `v<version>` for that tree.
4. Run `npm whoami`, then publish the tested archive with `npm publish <archive> --access public`. Use `--browser=false` if the maintainer needs the confirmation URL in the terminal. Merge the updated `main` back into local `develop` and hand it to the maintainer for push.
5. Verify `main`, `develop` and `v<version>` on GitHub with `git ls-remote`. Check the npm version, `dist-tags` and `dist.integrity` against the tested archive. If one publication is blocked, record the exact commit and package version so the remaining publication can resume from the same source.
6. Update SDK versions and lockfiles in the addon projects covered by the release. For a `file:` dependency, check that it resolves to the released source. Rebuild those projects from their normal entry points and refresh the affected Codebase Memory indexes.

### Check the release archive

From the SDK checkout, set `$archive` to the file reported by `npm pack`. Use a fresh directory for `ReleaseCheck`.

```powershell
$archive = (Resolve-Path './overmvp-kumi-<version>.tgz').Path
npx --yes --package $archive kumi init ../ReleaseCheck
Push-Location ../ReleaseCheck
npm install --save-dev $archive
npm run check
npm run build -- --target forever
Pop-Location
```

## Updating the WoW API

Keep the previous declarations, run `kumi-pack wow-api --diff` against the new export, review removed and changed signatures, and record the client build in the commit body.
