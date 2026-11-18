import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { checkFrameworkParity } from "./check-parity.mjs";

const exceptions = JSON.stringify({ "AGENTS.md": "Repository-specific contribution instructions." });

function git(cwd, ...args) {
    execFileSync("git", args, { cwd, stdio: "pipe", windowsHide: true });
}

function commit(cwd) {
    git(cwd, "add", "--", ".");
    git(cwd, "-c", "user.name=Kumi fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "Fixture snapshot");
}

async function checkouts(t) {
    const temp = await realpath(tmpdir());
    const parent = await mkdtemp(join(temp, "kumi-parity-"));
    t.after(async () => {
        assert.equal(dirname(await realpath(parent)), temp);
        await rm(parent, { recursive: true });
    });
    const app = join(parent, "kumi-ui");
    const vendored = join(app, "kumi");
    const standalone = join(parent, "kumi");
    await mkdir(vendored, { recursive: true });
    await mkdir(standalone);
    git(app, "init", "-q");
    git(standalone, "init", "-q");
    for (const root of [vendored, standalone]) {
        await writeFile(join(root, ".gitattributes"), "*.ts text eol=lf\n");
        await writeFile(join(root, "feature.ts"), "export const feature = 1;\n");
        await writeFile(join(root, "parity-allowlist.json"), exceptions);
        await writeFile(join(root, "AGENTS.md"), root === standalone ? "Standalone" : "Bundled");
        commit(root);
    }
    return { vendored, standalone };
}

test("checks both indexes and canonical worktree content for the shared tracked paths", async t => {
    const { vendored, standalone } = await checkouts(t);
    await writeFile(join(vendored, "untracked.ts"), "local only");
    await writeFile(join(vendored, "feature.ts"), "export const feature = 1;\r\n");
    assert.deepEqual(checkFrameworkParity(vendored, standalone), { files: 4, exceptions: 1 });
    git(vendored, "add", "--", "untracked.ts");
    assert.throws(() => checkFrameworkParity(vendored, standalone), /tracked paths:\nuntracked\.ts/);
    git(vendored, "restore", "--staged", "--", "untracked.ts");

    await writeFile(join(vendored, "feature.ts"), "export const feature = 2;\n");
    assert.throws(() => checkFrameworkParity(vendored, standalone), /tracked paths:\nfeature\.ts/);
    git(vendored, "add", "--", "feature.ts");
    assert.throws(() => checkFrameworkParity(vendored, standalone), /tracked paths:\nfeature\.ts/);
    git(vendored, "rm", "--force", "--", "feature.ts");
    assert.throws(() => checkFrameworkParity(vendored, standalone), /tracked paths:\nfeature\.ts/);
});

test("the exception list can shrink and a removed entry cannot return", async t => {
    const { vendored, standalone } = await checkouts(t);
    const allowlist = join(vendored, "parity-allowlist.json");
    await writeFile(allowlist, JSON.stringify({ "feature.ts": "New exception" }));
    assert.throws(() => checkFrameworkParity(vendored, standalone), /allowlist\.json grew at feature\.ts/);
    await writeFile(allowlist, "{}\n");
    commit(vendored);
    assert.throws(() => checkFrameworkParity(vendored, standalone), /tracked paths:\nAGENTS\.md/);
    await writeFile(allowlist, exceptions);
    assert.throws(() => checkFrameworkParity(vendored, standalone), /allowlist\.json grew at AGENTS\.md/);
});

test("reports missing peers according to the checkout and environment", async t => {
    const { vendored, standalone } = await checkouts(t);
    const isolated = join(dirname(standalone), "outside", "kumi");
    await mkdir(isolated, { recursive: true });
    git(isolated, "init", "-q");
    for (const root of [vendored, isolated]) {
        await mkdir(join(root, "scripts"));
        await copyFile(new URL("./check-parity.mjs", import.meta.url), join(root, "scripts", "check-parity.mjs"));
    }
    const missing = join(isolated, "missing");
    const run = (cwd, peer, reason) => spawnSync(process.execPath, ["scripts/check-parity.mjs"], {
        cwd, windowsHide: true, encoding: "utf8", env: { ...process.env, KUMI_PARITY_PEER: peer, KUMI_PARITY_SKIP: reason },
    });
    const appError = run(vendored, missing);
    assert.equal(appError.status, 1);
    assert.match(appError.stderr, /needs the other checkout/);
    const appSkip = run(vendored, missing, "CI checkout unavailable");
    assert.equal(appSkip.status, 0);
    assert.match(appSkip.stdout, /^SKIP \(Kumi parity peer not found\. Reason: CI checkout unavailable\)/);
    const standaloneSkip = run(isolated);
    assert.equal(standaloneSkip.status, 0);
    assert.match(standaloneSkip.stdout, /^Kumi parity SKIPPED: peer not found/);
    const standaloneError = run(isolated, missing, "explicit peers are required");
    assert.equal(standaloneError.status, 1);
    assert.match(standaloneError.stderr, /needs the other checkout/);
});
