# Maintaining Kumi

## Check the release archive

Run the [SDK checks](CONTRIBUTING.md#check-a-change) and test the packaged project from a fresh directory. Set `KUMI_WOW_DOCS` before starting. The starter checks pack the SDK, install it outside the checkout and exercise the README in both clients' build modes.

```sh
npm run check:starter -- --readme --target retail
npm run check:starter -- --readme --target forever
npx --yes --package=npm@11.21.3 -- npm pack --ignore-scripts --json
```

Record the filename and SHA-512 integrity from the last command. Check that the archive includes the CLI, builder sources, starter, its skills and README. Generated WoW data, build output, credentials and maintainer settings stay out of the package.

Compare the integrity with the Linux archive in the pull request's **sdk** job summary. Windows can pack the CLI as mode `0644` even though Git tracks it as `0755`. If the hashes differ, pack a clean checkout of the same commit on Linux with the pinned npm version and verify that it matches CI. Investigate any remaining difference before proceeding.

## Release an SDK version

1. Check the registry for previous versions and confirm the next number. Start from the current `develop` branch. Update the manifest, lockfile and changelog together.
2. Merge the reviewed release into `develop`. Run the archive checks, then open a pull request from `develop` to `main`. Wait for CI and verify the merged tree matches the tested tree.
3. Tag that commit as `v<version>` and push the tag. Wait for the push CI on `main` to pass.
4. Run [Publish to npm](.github/workflows/publish.yml) on `main` with that version (without the `v`) and the full `sha512-` integrity string from the verified Linux archive. Review the commit and inputs before approving the `npm` deployment. The workflow checks both refs and CI, repacks the same tree and compares integrity before publishing.
5. Check the registry version, latest tag, integrity and provenance. Create the GitHub release from the same tag and changelog section.
6. Merge `main` back into `develop`. If a step fails, record the commit, tag and registry state before retrying. An npm version cannot be reused.

## Trusted publishing

The workflow uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) on a GitHub-hosted runner. Configure a GitHub environment named `npm` with a required reviewer and a deployment policy limited to the `main` branch. In the npm package settings, authorize that repository, the workflow filename `publish.yml` and the same environment for publishing. No registry token is stored in this repository.

## Publishing a fork

Choose a package name you control. Update the repository, homepage, issue tracker and package name in the manifest and regenerate the lockfile. Check the CLI substitutions in a fresh addon. Search scripts, guides, skills, badges and workflows for upstream names before publishing. Replace them with your own package and repository where appropriate, including the repository guard, package name and tarball filename in the publish workflow. Keep the MIT license and copyright notice.

The release account, workflow permissions and npm trust settings belong to each repository. Configure them separately for your fork.
