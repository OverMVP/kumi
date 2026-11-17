import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const sharingErrors = new Set(["EPERM", "EACCES", "EBUSY"]);
const retryDelays = [5, 10, 20, 40];

async function matchesText(path, contents) {
    try {
        const current = await readFile(path, "utf8");
        return current === contents || current.replaceAll("\r\n", "\n") === contents;
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return false;
    }
}

async function publishText(temporary, path, contents) {
    let original;
    for (let attempt = 0; ; attempt++) {
        try {
            await rename(temporary, path);
            return;
        } catch (error) {
            original ??= error;
            if (await matchesText(path, contents).catch(() => false)) {
                await unlink(temporary);
                return;
            }
            // Windows can reject replacement while a reader holds the destination.
            const delay = retryDelays[attempt];
            if (process.platform !== "win32" || !sharingErrors.has(error.code) || delay === undefined) throw original;
            await wait(delay);
        }
    }
}

/** Publish complete generated text. In check mode, return false for missing or stale output. */
export async function writeGeneratedText(path, contents, { check = false } = {}) {
    if (await matchesText(path, contents)) return true;
    if (check) return false;

    const parent = dirname(path);
    await mkdir(parent, { recursive: true });
    const temporary = join(parent, `.generated-${randomUUID()}.tmp`);
    const file = await open(temporary, "wx");
    try {
        try {
            await file.writeFile(contents, "utf8");
        } finally {
            await file.close();
        }

        await publishText(temporary, path, contents);
        return true;
    } catch (error) {
        await unlink(temporary).catch(() => {});
        throw error;
    }
}
