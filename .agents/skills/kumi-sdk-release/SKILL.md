---
name: kumi-sdk-release
description: Release @overmvp/kumi through a develop to main pull request, test the npm archive, publish and synchronize main back into develop. Use when the maintainer asks to publish a version.
---

# Release

Ask the maintainer to confirm the version before publishing: npm versions cannot be reused.

Follow the [release workflow](../../../MAINTAINING.md#release-an-sdk-version) for versioning, GitHub and npm publication, and consumer updates. Run `kumi-sdk-test` and the [release archive check](../../../MAINTAINING.md#check-the-release-archive). Use the protected workflow after main CI succeeds. Check npm integrity and provenance after publication. Record the exact package version and commit when a publication needs to be resumed.
