---
name: kumi-sdk-release
description: Release a new version of the @overmvp/kumi package - release branch, version and changelog, checks, npm pack smoke test, merge to main, tag and npm publish. Use when the maintainer asks to publish a version.
---

# Release

Ask the maintainer to confirm the version before publishing: npm versions cannot be reused.

1. `git checkout develop && git pull`, then `git checkout -b release/<version>`.
2. Set `"version"` in `package.json`. Move the `Unreleased` section of `CHANGELOG.md` under the version.
3. Run every check (kumi-sdk-test skill) and `cargo fmt`/`cargo clippy`.
4. `npm pack`, then create a project from the archive and build it:

   ```powershell
   npx --yes --package ./overmvp-kumi-<version>.tgz kumi init ../ReleaseCheck
   cd ../ReleaseCheck
   npm install --save-dev ../kumi/overmvp-kumi-<version>.tgz
   npm run check
   npm run build -- --target forever
   ```

5. Commit `chore(release): <version>`, merge into `main` with `--no-ff`, tag `v<version>`, push `main` and the tag.
6. `npm publish` (the maintainer's npm login is needed; `npm whoami` checks it).
7. Merge `main` back into `develop` and push.
