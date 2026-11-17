import assert from "node:assert/strict";
import fs, { mkdtemp, readFile, readdir, rmdir, stat, unlink, utimes, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { writeGeneratedText } from "./generated-output.mjs";

async function workspace(t) {
    const root = await mkdtemp(join(tmpdir(), "kumi-generated-output-"));
    t.after(async () => {
        for (const name of await readdir(root)) await unlink(join(root, name));
        await rmdir(root);
    });
    return root;
}

test("checks missing and stale files without creating or rewriting output", async t => {
    const root = await workspace(t);
    const output = join(root, "style.ts");
    const contents = "export default {};\n";
    const crlf = "export default {};\r\n";

    assert.equal(await writeGeneratedText(join(root, "uncreated", "style.ts"), contents, { check: true }), false);
    assert.deepEqual(await readdir(root), []);

    assert.equal(await writeGeneratedText(output, "old\n"), true);
    assert.equal(await writeGeneratedText(output, contents, { check: true }), false);
    assert.equal(await readFile(output, "utf8"), "old\n");

    await writeFile(output, crlf);
    const time = new Date("2024-01-01T00:00:00.000Z");
    await utimes(output, time, time);
    const { mtimeMs } = await stat(output);
    assert.equal(await writeGeneratedText(output, contents, { check: true }), true);
    assert.equal(await writeGeneratedText(output, contents), true);
    assert.equal(await readFile(output, "utf8"), crlf);
    assert.equal((await stat(output)).mtimeMs, mtimeMs);
    assert.deepEqual(await readdir(root), ["style.ts"]);
});

test("concurrent publishers expose complete old or new files to readers", async t => {
    const root = await workspace(t);
    const output = join(root, "style.ts");
    const old = "old output\n".repeat(4096);
    const contents = "new generated output\n".repeat(8192);
    await writeFile(output, old);

    let publishing = true;
    const snapshots = new Set();
    const reader = (async () => {
        do {
            snapshots.add(await readFile(output, "utf8").catch(error => error));
        } while (publishing);
    })();
    const publishMany = () => Array.from({ length: 32 }, () => writeGeneratedText(output, contents));
    const writers = await Promise.allSettled(publishMany());
    publishing = false;
    await reader;

    for (const result of writers) {
        if (result.status === "fulfilled") {
            assert.equal(result.value, true);
        } else {
            // A continuous reader can keep the file locked beyond the retry window on Windows.
            assert.equal(process.platform, "win32");
            assert.equal(result.reason.syscall, "rename");
            assert.match(result.reason.code, /^(EPERM|EACCES|EBUSY)$/);
        }
    }
    assert.ok(snapshots.size > 0 && [...snapshots].every(text => text === old || text === contents));
    assert.equal(await readFile(output, "utf8"), writers.some(result => result.status === "fulfilled") ? contents : old);
    assert.deepEqual(await readdir(root), ["style.ts"]);

    assert.ok((await Promise.all(publishMany())).every(Boolean));
    assert.equal(await readFile(output, "utf8"), contents);
    assert.deepEqual(await readdir(root), ["style.ts"]);
});

test("recovers matching or transient rename failures and surfaces the first error on exhaustion", async t => {
    const root = await workspace(t);
    const output = join(root, "style.ts");
    const peer = join(root, "peer.ts");
    const unrelated = join(root, ".generated-keep.tmp");
    const contents = "new output\n";
    await writeFile(output, "old output\n");
    await writeFile(unrelated, "keep");

    let mode = "permanent";
    let attempts = 0;
    const rename = fs.rename;
    const failure = Object.assign(new Error("first rename failed"), { code: "EPERM" });
    const retryFailure = Object.assign(new Error("later rename failed"), { code: "EBUSY" });
    const simulated = t.mock.method(fs, "rename", async (temporary, destination) => {
        attempts++;
        assert.equal(dirname(temporary), root);
        assert.equal(destination, output);
        assert.equal(await readFile(temporary, "utf8"), contents);
        if (mode === "peer") await rename(peer, destination);
        if (mode === "transient" && attempts === 2) return rename(temporary, destination);
        throw attempts === 1 ? failure : retryFailure;
    });
    syncBuiltinESMExports();
    try {
        await assert.rejects(writeGeneratedText(output, contents), error => error === failure);
        assert.equal(attempts, process.platform === "win32" ? 5 : 1);
        assert.equal(await readFile(output, "utf8"), "old output\n");
        assert.deepEqual((await readdir(root)).sort(), [".generated-keep.tmp", "style.ts"]);

        mode = "peer";
        attempts = 0;
        await writeFile(peer, "new output\r\n");
        assert.equal(await writeGeneratedText(output, contents), true);
        assert.equal(attempts, 1);
        assert.equal(await readFile(output, "utf8"), "new output\r\n");

        if (process.platform === "win32") {
            mode = "transient";
            attempts = 0;
            await writeFile(output, "old output\n");
            assert.equal(await writeGeneratedText(output, contents), true);
            assert.equal(attempts, 2);
            assert.equal(await readFile(output, "utf8"), contents);
        }

        assert.equal(await readFile(unrelated, "utf8"), "keep");
        assert.deepEqual((await readdir(root)).sort(), [".generated-keep.tmp", "style.ts"]);
    } finally {
        simulated.mock.restore();
        syncBuiltinESMExports();
    }
});
