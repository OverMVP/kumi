# Prepare the 0.1.0 release

Draft checklist. Keep 0.1.0 under **Unreleased** in the [changelog](../CHANGELOG.md) until the owner approves the release.

## Verify the candidate

The starter and API examples have passed typechecks with preinstalled tooling. Record the final typecheck, builder test, and Lua fixture results for the selected release commit.

- [x] Verify the partial DI initialization fix. Standalone `d543ec6` passed typecheck and the Lua 5.1 lifecycle fixture for failed attempts, cleanup, retries, and cached imports. The KumiUI port `3c29d096` and Streamer Mode pilot `ee15d52d` also passed their focused Lua checks, including four setup failures under strict mocks.
- [ ] Select a commit from `develop` that includes `d543ec6` and record its SHA, environment, and Retail API export build. The starter TOC currently targets Retail 12.1.5 (`120105`). Prepare `release/0.1.0` using the [contribution guide](../CONTRIBUTING.md#branches-and-releases).
- [ ] Run the following commands from a clean checkout. The owner supplies Node.js with npm, Cargo, a matching Blizzard documentation export, and a Lua 5.1-compatible interpreter. The clean run is pending. `--skip-install` is for preinstalled checks.
- [ ] Keep the documented public API aligned with the selected commit and check the [license](../LICENSE) and [contribution guide](../CONTRIBUTING.md).
- [ ] Record the check results and outstanding client checks before the owner decides whether to release. In particular, confirm the starter in Retail if making an in-client claim. Record any separate combat, taint, and input checks for native integrations.

```sh
npm run check:starter -- --docs "/path/to/BlizzardInterfaceCode"
node --test builder/generated-output.test.mjs builder/jsx-form.test.mjs
node --test builder/lua-builtin-values.test.mjs builder/lua-loop-closures.test.mjs builder/lua-truthiness.test.mjs builder/no-static-ref-read.test.mjs
cargo fmt --manifest-path builder/Cargo.toml -- --check
```

The starter command includes `npm ci`, locked Rust declaration generation, `npm run check`, local TypeScriptToLua compilation, TOC copy, and `npm run test:lua -- --require-lua`. It writes declarations to `build/types/wow-api.d.ts` and assembles `build/starter/KumiStarter/KumiStarter.lua` and `build/starter/KumiStarter/KumiStarter.toc`. Keep generated declarations, compiled files, and the client documentation export out of the commit. For Rust changes, also run `cargo clippy --locked --manifest-path builder/Cargo.toml`.

## Tag after approval

1. Confirm the [package](../package.json) and [builder](../builder/Cargo.toml) versions match 0.1.0 and the changelog has the approved release notes. Confirm the proposed tag `0.1.0` is available.
2. After the owner approves, merge the release branch into `main` with its commit history. Verify the merged source matches the validated candidate and rerun checks if it differs.
3. Create an annotated `0.1.0` tag on the reviewed merge commit. The owner publishes the tag and any release notes or attached artifacts. The npm package is private.
4. Merge `main` back into `develop` following the contribution guide.
