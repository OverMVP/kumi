# Contributing to kumi

Use the [source checkout guide](docs/source-checkout.md) to set up the SDK. Keep changes focused and update the relevant [developer guide](docs/examples.md) or [implementation note](docs/agents/implementation.md) when a contract changes.

## Verify your change

Generate declarations from an installed client or its complete API export. Run `npm ci`, `npm run check`, and `cargo fmt --manifest-path builder/Cargo.toml -- --check`. Run Clippy for Rust changes. Use the same WoW flavor when comparing API changes. Validate compiler and template changes against a [fresh generated addon](docs/releasing.md#verify-the-exact-archive).

## Commits

Use `type(scope): imperative summary`. Common types are `feat`, `fix`, `docs`, `refactor`, `test`, `build`, and `chore`. Name the affected area, such as `wow`, `core`, or `pack`. Explain why a change is needed in the body when the subject alone is insufficient.

Maintainer commits start with one 💎 before the subject. Contributors use the same format without the marker.

```text
fix(wow): preserve nilable event arguments
💎 feat(pack): generate declarations from the installed client
💎 chore(wow): sync API with 12.1.5.70783
```

Review the staged diff before committing. Keep extracts, generated declarations, build output, game binaries, credentials, and unrelated assets out of the index. If a secret is ever committed, rotate it immediately and coordinate removal with the maintainer.

## Branches and releases

`develop` is the integration branch. Start feature, fix, chore, and release branches from its current tip. Open development pull requests against `develop`.

`main` holds the released history. To ship a version:

1. Create `release/<version>` from `develop`.
2. Prepare the version, run checks, and build the release from that branch.
3. Merge the release branch into `main` with its commit history and tag the merge on `main`.
4. Merge `main` back into `develop` so release fixes and version changes are part of the next development cycle.

## Updating WoW API support

Keep the previous declarations in `build/types` and run `kumi-pack wow-api --diff` after the client updates. Review removed signatures, changed payload positions, and new restrictions first. Typecheck against the new build. If the generator and adapter already support it, downstream addons can rebuild directly. Start a branch from `develop` for a small `chore(wow)` compatibility update or a `fix(wow)` change to the generator or runtime. Record the client build and the relevant changes in the commit body.
