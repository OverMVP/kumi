
# Release the Kumi SDK

Start with the candidate commit on `release/<version>`. Check the package version and update the [changelog](../CHANGELOG.md). The public npm package is `@overmvp/kumi`.

## Verify the exact archive

1. Run the SDK checks from a clean checkout with a matching [Blizzard API export](source-checkout.md#generate-wow-types-and-check-the-sdk).
2. Run `npm pack --dry-run` to review the payload, then `npm pack` to create the archive. Keep generated Lua, extracted client files, installed dependencies, and local paths out of the package.
3. Create a fresh project from that archive and use the same archive as the project's development dependency during verification.

```sh
npm exec --package="/absolute/path/to/overmvp-kumi-VERSION.tgz" -- kumi init ReleaseSmoke
cd ReleaseSmoke
npm install --save-dev "/absolute/path/to/overmvp-kumi-VERSION.tgz"
npm run check
npm run build
```

Check that the output folder contains the Lua chunk and matching TOC. Verify the default slot count, assignments, persistence, and locked-combat edits on the Lua stand or in the client, and record which environment each result came from.

## Publish the reviewed package

After release approval, merge the validated source to `main`, tag that revision, and publish the verified archive with `npm publish <archive> --access public`. Confirm that npm reports the expected version and integrity and that a fresh `npx` can find it. Bring `main` back into `develop`. [Git workflow](../CONTRIBUTING.md#branches-and-releases)
