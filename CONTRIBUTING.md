# Contributing to Kumi

Use [Issues](https://github.com/OverMVP/kumi/issues/new/choose) for bugs and feature requests and [Discussions](https://github.com/OverMVP/kumi/discussions) for questions. Follow the [code of conduct](CODE_OF_CONDUCT.md). Report potential vulnerabilities [privately](SECURITY.md).

## Set up

Use Node.js 24 or later, Rust with Cargo and a [WoW API export](docs/getting-started.md#what-you-need). Run the following in PowerShell, Bash or Zsh.

[Fork Kumi](https://github.com/OverMVP/kumi/fork) and clone your fork. Replace `YOUR-USERNAME` with your GitHub login.

```sh
git clone git@github.com:YOUR-USERNAME/kumi.git
cd kumi
git remote add upstream https://github.com/OverMVP/kumi.git
git fetch upstream develop
git switch --no-track -c feature/my-change upstream/develop
npm ci
```

CI checks against the [12.1.7 API export, build 71586](https://github.com/Gethe/wow-ui-source/tree/1b7e7107d1f403ecbffa334516e711861f8eb15e/Interface/AddOns/Blizzard_APIDocumentationGenerated). Use that build to reproduce the public contract check. Set `KUMI_WOW_DOCS` in the same terminal. Replace the sample path with your export.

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

## Try a local SDK build

From a configured SDK checkout, create an addon next to it and install the local SDK. Pick a fresh directory name.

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

## Pull requests

Push your branch to your fork with `git push -u origin HEAD`. Open a pull request from your fork to `OverMVP/kumi:develop`. Only [@OverMVP](https://github.com/OverMVP) can push to branches in the upstream repository or merge pull requests. New changes to a pull request require a fresh review from @OverMVP.

Describe the behavior you changed, the steps to verify it and any remaining client checks. Please keep API exports, generated builds, credentials and game files out of the diff.

The [CI workflow](.github/workflows/ci.yml) checks the SDK, compiles the Lua fixtures and runs the packaged starter on both targets. A mock cannot certify in-game behavior. Include the client build for observations made in WoW.

See [Maintaining Kumi](MAINTAINING.md) for packaging, releases and fork setup.

## Updating the WoW API

Keep the previous declarations, run `kumi-pack wow-api --diff` against the new export, review removed and changed signatures, and record the client build in the commit body.
