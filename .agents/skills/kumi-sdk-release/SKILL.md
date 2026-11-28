---
name: kumi-sdk-release
description: Release @overmvp/kumi through a develop to main pull request, test the npm archive, publish and synchronize main back into develop. Use when the maintainer asks to publish a version.
---

# Release

Ask the maintainer to confirm the version before publishing: npm versions cannot be reused.

Follow the [release workflow](../../../CONTRIBUTING.md#release-an-sdk-version) for versioning, GitHub and npm publication, and consumer updates. Run `kumi-sdk-test` and the [release archive check](../../../CONTRIBUTING.md#check-the-release-archive). Record the exact package version and commit when a publication needs to be resumed.
