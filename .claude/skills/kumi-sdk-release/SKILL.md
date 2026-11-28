---
name: kumi-sdk-release
description: Release a new version of the @overmvp/kumi package - release branch, version and changelog, checks, npm pack smoke test, merge to main, tag and npm publish. Use when the maintainer asks to publish a version.
---

# Release

Ask the maintainer to confirm the version before publishing: npm versions cannot be reused.

Follow the [release workflow](../../../CONTRIBUTING.md#release-an-sdk-version) for versioning, GitHub and npm publication, and consumer updates. Run `kumi-sdk-test` and the [release archive check](../../../CONTRIBUTING.md#check-the-release-archive). Record the exact package version and commit when a publication needs to be resumed.
