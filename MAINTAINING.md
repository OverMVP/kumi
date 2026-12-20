# Maintaining Kumi

## Check the release archive

Run the [SDK checks](CONTRIBUTING.md#check-a-change) and test the packaged project from a fresh directory. Set `KUMI_WOW_DOCS` before starting. The starter checks pack the SDK, install it outside the checkout and exercise the README in both clients' build modes.

```sh
npm run check:starter -- --readme --target retail
npm run check:starter -- --readme --target forever
npm pack --json
```

Record the filename and SHA-512 integrity from the last command. Check that the archive includes the CLI, builder sources, starter, its skills and README. Generated WoW data, build output, credentials and maintainer settings stay out of the package.

## Release an SDK version

1. Check the registry for previous versions and confirm the next number. Start from the current `develop` branch. Update the manifest, lockfile and changelog together.
2. Merge the reviewed release into `develop`. Run the archive checks, then open a pull request from `develop` to `main`. Wait for CI and verify the merged tree matches the tested tree.
3. Tag that commit as `v<version>`. Publish the verified package and check the registry version, latest tag and integrity. Create the GitHub release from the same tag and changelog section.
4. Merge `main` back into `develop`. If a step fails, record the commit, tag and registry state before retrying. An npm version cannot be reused.

## Publishing a fork

Choose a package name you control. Update the repository, homepage, issue tracker and package name in the manifest and regenerate the lockfile. Check the CLI substitutions in a fresh addon. Search scripts, guides, skills, badges and workflows for upstream names before publishing. Replace them with your own package and repository where appropriate. Keep the MIT license and copyright notice.

The release account, workflow permissions and npm trust settings belong to each repository. Configure them separately for your fork.
