# Contributing to kumi

Read [AGENTS.md](AGENTS.md) before changing the project. Keep changes focused and update the architecture notes there when you make a change.

## Verify your change

Generate declarations from an installed client or its complete API export. Run `npm ci`, `npm run check`, and `cargo fmt --manifest-path builder/Cargo.toml -- --check`. Run Clippy for Rust changes. Use the same WoW flavor when comparing API changes.

## Commits

Use `type(scope): imperative summary`. Common types are `feat`, `fix`, `docs`, `refactor`, `test`, `build`, and `chore`. Name the affected area, such as `wow`, `core`, or `pack`. Explain why a change is needed in the body when the subject alone is insufficient.

Maintainer commits start with one 💎 before the subject. Contributors use the same format without the marker.

```text
fix(wow): preserve nilable event arguments
💎 feat(pack): generate declarations from the installed client
💎 chore(wow): sync API with 12.1.5.70783
```

Review the staged diff before committing. Keep extracts, generated declarations, build output, game binaries, credentials, and unrelated assets out of the index. If a secret is ever committed, rotate it immediately and coordinate removal with the maintainer.

## Updating WoW API support

Keep the previous declarations in `build/types` and run `kumi-pack wow-api --diff` after the client updates. Review removed signatures, changed payload positions, and new restrictions first. Typecheck against the new build. If the generator and adapter already support it, downstream addons can rebuild directly. Use a small `chore(wow)` commit for baseline or compatibility updates and `fix(wow)` for changes to the generator or runtime behavior. Record the client build and the relevant changes in the commit body.
